import { Array as Arr, Effect, Layer, Number as Num, Result, Schema, String as Str } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import { eaten, helpingTyped, HelpingJson, kcalAgree, typedOf } from '../../food/food.ts'
import type { Helping, TypedHelping } from '../../food/food.ts'
import { fmt } from '../../format.ts'
import { MEAL_KINDS } from '../../meals/meal.ts'
import type { MealKind } from '../../meals/meal.ts'
import { AskNote } from '../assistant/ask-note.ts'
import { shrunk } from '../assistant/photo.ts'
import { Api } from '../rpc.ts'

import { amountOf } from './day-foods.ts'
import { DeleteFood, LogFood, REFETCH_BUDGET, failureOf } from './writes.ts'

// Adding to the food diary (/repas): a photo or a sentence that Claude reads, a recent food, or a
// food typed by hand, into a list checked before « Ajouter ». The list's lines are kept as typed;
// the grams recompute from the values read. On today's page, with no list being made, a recent is
// added at its tap, with « Annuler ».

// A photo is made this small before it leaves, which also drops the place the phone wrote in it
const PHOTO_EDGE = 1568

const Field = Schema.Literals(['name', 'amount', 'kcal', 'carb', 'protein', 'fat'])
type FieldName = typeof Field.Type

const TypedJson = Schema.Struct({
  name: Schema.String,
  amount: Schema.String,
  kcal: Schema.String,
  carb: Schema.String,
  protein: Schema.String,
  fat: Schema.String,
  of: Schema.NullOr(
    Schema.Struct({ per: Schema.Finite, unit: Schema.Literals(['g', 'ml', 'portion']) })
  ),
})

const LineJson = Schema.Struct({ key: Schema.Finite, fields: TypedJson, guessed: Schema.Boolean })
type Line = typeof LineJson.Type

const Meal = Schema.Literals(MEAL_KINDS)
const ReadJson = Schema.Struct({ helping: HelpingJson, guessed: Schema.Boolean })

const EMPTY_HAND: TypedHelping = {
  name: '',
  amount: '',
  kcal: '',
  carb: '',
  protein: '',
  fat: '',
  of: null,
}

const AddFoodMessage = UiSchema.TaggedEnum({
  UpdatedText: { text: Schema.String },
  SubmittedSay: {},
  ChoseFiles: { files: Schema.Array(Schema.instanceOf(File)) },
  ReadFoods: { foods: Schema.Array(ReadJson) },
  FailedRead: { reason: Schema.String },
  ClickedRecent: { index: Schema.Finite },
  UpdatedHand: { field: Field, value: Schema.String },
  SubmittedHand: {},
  UpdatedLine: { key: Schema.Finite, field: Field, value: Schema.String },
  ClickedRemove: { key: Schema.Finite },
  SelectedMeal: { meal: Meal },
  SubmittedDraft: {},
  LoggedFoods: { said: Schema.String, undo: Schema.NullOr(InstantSchema) },
  ClickedUndo: {},
  SucceededUndo: {},
  FailedWrite: { reason: Schema.String },
})
type Message = typeof AddFoodMessage.Type

// A photo, a sentence, or both, read by Claude on the server: nothing is saved
class ReadFoods extends Command.Service<ReadFoods>()('food/ReadFoods', {
  args: { text: Schema.NullOr(Schema.String), file: Schema.NullOr(Schema.instanceOf(File)) },
  success: AddFoodMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api
      return ({ text, file }) =>
        (file === null
          ? api.ReadFood({ text: text ?? '', photo: null })
          : Effect.flatMap(shrunk(file, PHOTO_EDGE), (photo) => api.ReadFood({ text, photo }))
        ).pipe(
          Effect.match({
            onSuccess: (foods) => AddFoodMessage.ReadFoods({ foods }),
            onFailure: (error) =>
              AddFoodMessage.FailedRead({
                reason: error._tag === 'PhotoError' ? error.message : failureOf(error),
              }),
          })
        )
    })
  )
}

// Where a food goes, as the button says it
const INTO: Record<MealKind, string> = {
  breakfast: 'au petit-déjeuner',
  lunch: 'au déjeuner',
  snack: 'à la collation',
  dinner: 'au dîner',
}

const SHORT_MEALS: Record<MealKind, string> = {
  breakfast: 'Petit-déj',
  lunch: 'Déjeuner',
  snack: 'Collation',
  dinner: 'Dîner',
}

const NOTHING_READ = 'Rien à manger trouvé là-dessus.'

const isInstant = Schema.is(InstantSchema)

// The food « Annuler » deletes: the one just added
const undoOf = (foods: ReadonlyArray<{ readonly id: string }>) => {
  const id = foods[0]?.id
  return id !== undefined && isInstant(id) ? id : null
}

// The kcal of a helping as eaten
const kcalOf = (helping: Helping) => eaten(helping).nutrients?.kcal ?? null

// What the recent's button says under its name: 150 g · 96 kcal
const recentSaid = (helping: Helping) => {
  const amount = helping.quantity === null ? null : amountOf(helping.quantity)
  const kcal = `${fmt(kcalOf(helping))} kcal`
  return amount === null ? kcal : `${amount} · ${kcal}`
}

// The draft's total, from the lines that read: 640 kcal, 38 g de protéines
const totalOf = (helpings: ReadonlyArray<Helping>) => {
  const added = Arr.map(helpings, eaten)
  const kcal = Num.sumAll(Arr.map(added, (food) => food.nutrients?.kcal ?? 0))
  const proteins = Arr.map(added, (food) => food.nutrients?.protein_g ?? null)
  const protein = Num.sumAll(Arr.map(proteins, (g) => g ?? 0))
  const atLeast = Arr.some(proteins, (g) => g === null) ? 'au moins ' : ''
  return `${fmt(kcal)} kcal, ${atLeast}${fmt(protein)} g de protéines`
}

// The figures' basis, as a field's label says it
const basisOf = (of: TypedHelping['of']) => {
  if (of === null) {
    return 'en tout'
  }
  return of.unit === 'portion'
    ? `pour ${fmt(of.per, 1)} portion`
    : `pour ${fmt(of.per, 1)} ${of.unit}`
}

const lineNote = (line: Line, helping: Helping | null) => {
  const notes = [
    line.guessed ? 'estimé à l’œil, corrige le poids' : null,
    helping !== null && !kcalAgree(helping.nutrients)
      ? 'les calories ne collent pas aux macros (normal pour l’alcool), à vérifier'
      : null,
  ]
  return Arr.filter(notes, (note) => note !== null)
}

// A field of a food: its label, its input
const FoodField = (
  h: Html.H<Message>,
  label: string,
  value: string,
  numeric: boolean,
  changed: (value: string) => Message
) =>
  h.label(
    label,
    h.input
      .attrs(numeric ? { inputmode: 'decimal' } : { maxlength: '200' })
      .value(value)
      .on('input', ({ value: typed }) => changed(typed))
  )

// The name and the figures of a food, behind « Corriger » or in « Saisir à la main »
const FoodFields = (
  h: Html.H<Message>,
  fields: TypedHelping,
  changed: (field: FieldName, value: string) => Message
) => [
  FoodField(h, 'Nom', fields.name, false, (value) => changed('name', value)),
  FoodField(h, `kcal ${basisOf(fields.of)}`, fields.kcal, true, (value) => changed('kcal', value)),
  FoodField(h, 'Protéines', fields.protein, true, (value) => changed('protein', value)),
  FoodField(h, 'Glucides', fields.carb, true, (value) => changed('carb', value)),
  FoodField(h, 'Lipides', fields.fat, true, (value) => changed('fat', value)),
]

const DraftLine = (h: Html.H<Message>, line: Line) => {
  const read = helpingTyped(line.fields)
  const helping = Result.isSuccess(read) ? read.success : null
  const { key, fields } = line
  const changed = (field: FieldName, value: string) =>
    AddFoodMessage.UpdatedLine({ key, field, value })
  return h.li.key(String(key)).children(
    h.div.class('line-main').children(
      fields.name,
      Arr.map(lineNote(line, helping), (note) => h.small(note))
    ),
    h.div.class('line-side').children(
      fields.of !== null &&
        h.label.class('food-grams').children(
          h.input
            .attrs({ inputmode: 'decimal', 'aria-label': `Quantité de ${fields.name}` })
            .value(fields.amount)
            .on('input', ({ value }) => changed('amount', value)),
          fields.of.unit === 'portion' ? 'portion' : fields.of.unit
        ),
      h.span(`${fmt(helping === null ? null : kcalOf(helping))} kcal`),
      h.button
        .attrs({ type: 'button', 'aria-label': `Retirer : ${fields.name}` })
        .class('secondary')
        .on('click', AddFoodMessage.ClickedRemove({ key }))
        .children('Retirer')
    ),
    h.details
      .class('line-more')
      .children(
        h.summary('Corriger'),
        h.div.class('line-edit').children(FoodFields(h, fields, changed))
      )
  )
}

type Model = typeof AddFoodModel.Type

const AddFoodModel = Schema.Struct({
  // The sentence, as typed: kept until Claude has read it
  text: Schema.String,
  reading: Schema.Boolean,
  pending: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
  draft: Schema.Array(LineJson),
  next: Schema.Finite,
  meal: Schema.NullOr(Meal),
  hand: TypedJson,
  handError: Schema.NullOr(Schema.String),
  // What was just added, and the food « Annuler » deletes
  added: Schema.NullOr(Schema.Struct({ said: Schema.String, undo: Schema.NullOr(InstantSchema) })),
})

const Draft = (h: Html.H<Message>, model: Model) => {
  const read = Arr.map(model.draft, (line) => helpingTyped(line.fields))
  const helpings = Arr.flatMap(read, (result) => (Result.isSuccess(result) ? [result.success] : []))
  return [
    h.ul
      .class('lines food-draft')
      .attr('aria-label', 'À ajouter')
      .children(Arr.map(model.draft, (line) => DraftLine(h, line))),
    h.fieldset.class('food-meal').children(
      h.legend('Pour quel repas'),
      Arr.map(MEAL_KINDS, (meal) =>
        h.label.key(meal).children(
          h.input
            .attrs({ type: 'radio', name: 'food-meal' })
            .class('visually-hidden')
            .checked(model.meal === meal)
            .on('change', AddFoodMessage.SelectedMeal({ meal })),
          SHORT_MEALS[meal]
        )
      )
    ),
    h.div.class('food-draft-end').children(
      h.p(totalOf(helpings)),
      h.button
        .attr('type', 'button')
        .class('primary')
        .disabled(model.pending)
        .on('click', AddFoodMessage.SubmittedDraft())
        .children(model.meal === null ? 'Ajouter' : `Ajouter ${INTO[model.meal]}`)
    ),
  ]
}

const Ask = (h: Html.H<Message>, model: Model, assistant: boolean) =>
  h.div.class('ask').children(
    assistant && [
      h.label.class('file-button', model.reading && 'busy').children(
        h.input
          .attrs({ type: 'file', accept: 'image/*' })
          .class('visually-hidden')
          .disabled(model.reading)
          .value('')
          .on('change', ({ files }) => AddFoodMessage.ChoseFiles({ files })),
        'Prendre une photo'
      ),
      h.form
        .class('food-say')
        .on('submit', AddFoodMessage.SubmittedSay())
        .children(
          h.label(
            'Ou écris ce que tu as mangé',
            h.textarea
              .attrs({ placeholder: '200 g de skyr, une banane', maxlength: '4000' })
              .value(model.text)
              .on('input', ({ value }) => AddFoodMessage.UpdatedText({ text: value }))
          ),
          h.button
            .attr('type', 'submit')
            .class('secondary')
            .disabled(model.reading)
            .children(model.reading ? 'Lecture…' : 'Lire')
        ),
    ],
    AskNote(h, {
      assistant,
      leaves: 'Ce que tu envoies part chez Anthropic pour être lu. Health ne garde pas la photo.',
      without:
        'Pour lire ici, Health a besoin de ton abonnement Claude. En attendant, envoie la photo à Claude dans son app, il l’ajoute ici.',
    })
  )

const Recents = (h: Html.H<Message>, recents: ReadonlyArray<Helping>, pending: boolean) =>
  recents.length > 0 &&
  h.div.class('food-recents').children(
    h.h3('Récents'),
    Arr.map(recents, (helping, index) =>
      h.button
        .key(String(index))
        .attrs({ type: 'button' })
        .class('secondary')
        .disabled(pending)
        .on('click', AddFoodMessage.ClickedRecent({ index }))
        .children(helping.name, h.small(recentSaid(helping)))
    )
  )

const ByHand = (h: Html.H<Message>, model: Model) =>
  h.details.class('food-hand').children(
    h.summary('Saisir à la main'),
    h.form
      .class('line-edit')
      .on('submit', AddFoodMessage.SubmittedHand())
      .children(
        FoodFields(h, model.hand, (field, value) => AddFoodMessage.UpdatedHand({ field, value })),
        FoodField(h, 'Quantité en g (facultatif)', model.hand.amount, true, (value) =>
          AddFoodMessage.UpdatedHand({ field: 'amount', value })
        ),
        h.button.attr('type', 'submit').class('secondary').children('Mettre dans la liste'),
        model.handError !== null &&
          h.p.class('error').attr('role', 'alert').children(model.handError)
      )
  )

// A meal's foods, said back: « au déjeuner : Skyr, 150 g. »
const saidOf = (
  meal: MealKind,
  foods: ReadonlyArray<{ name: string; amount: number | null; unit: string | null }>
) => {
  const [only] = foods
  const amount = only === undefined || foods.length > 1 ? null : amountOf(only)
  const names = Arr.join(
    Arr.map(foods, (food) => food.name),
    ', '
  )
  return `Ajouté ${INTO[meal]} : ${names}${amount === null ? '' : `, ${amount}`}.`
}

const AddFoodNoDeps = Html.component({
  name: 'AddFood',
  props: Schema.Struct({
    day: Schema.String,
    today: Schema.String,
    // Today's meal by the clock; none on another day, where it is asked
    meal: Schema.NullOr(Meal),
    recents: Json<ReadonlyArray<Helping>>(),
    assistant: Schema.Boolean,
  }),
  model: AddFoodModel,
  message: AddFoodMessage,
  // Back never brings a question or a write in flight with it
  restore: (model) => UiStruct.evolve(model, { pending: false, reading: false }),
}).make({
  init: ($) => ({
    text: '',
    reading: false,
    pending: false,
    error: null,
    draft: [],
    next: 0,
    meal: $.props.meal,
    hand: EMPTY_HAND,
    handError: null,
    added: null,
  }),
  update: ($, message) => {
    // One question at a time
    const read = (text: string | null, file: File | null) =>
      $.model.reading
        ? $.model
        : $.evolve({ reading: true, error: null }).run(ReadFoods.make({ text, file }))
    // Lines join the list, each with a key of its own
    const joined = (lines: ReadonlyArray<{ helping: Helping; guessed: boolean }>) => ({
      draft: [
        ...$.model.draft,
        ...Arr.map(lines, ({ helping, guessed }, index) => ({
          key: $.model.next + index,
          fields: typedOf(helping),
          guessed,
        })),
      ],
      next: $.model.next + lines.length,
    })
    // One write at a time: a double tap never logs a food twice
    const log = (input: Parameters<typeof LogFood.make>[0], undoable: boolean) =>
      $.model.pending
        ? $.model
        : $.evolve({ pending: true, error: null, added: null }).run(
            LogFood.make(input).pipe(
              Command.match({
                onSuccess: ({ foods }) =>
                  AddFoodMessage.LoggedFoods({
                    said: saidOf(foods[0]?.meal ?? 'snack', foods),
                    undo: undoable ? undoOf(foods) : null,
                  }),
                onFailure: (error) => AddFoodMessage.FailedWrite({ reason: failureOf(error) }),
              }),
              Command.afterRefetch(REFETCH_BUDGET)
            )
          )
    const otherDay = $.props.day === $.props.today ? {} : { day: $.props.day }
    return AddFoodMessage.match(message, {
      UpdatedText: ({ text }) => $.evolve({ text }),
      SubmittedSay: () => (Str.trim($.model.text) === '' ? $.model : read($.model.text, null)),
      ChoseFiles: ({ files: [file] }) =>
        file === undefined
          ? $.model
          : read(Str.trim($.model.text) === '' ? null : $.model.text, file),
      // The sentence read stays until it gave something to eat
      ReadFoods: ({ foods }) =>
        foods.length === 0
          ? $.evolve({ reading: false, error: NOTHING_READ })
          : $.evolve({ reading: false, text: '', ...joined(foods) }),
      FailedRead: ({ reason }) => $.evolve({ reading: false, error: reason }),
      ClickedRecent: ({ index }) => {
        const helping = $.props.recents[index]
        if (helping === undefined) {
          return $.model
        }
        return otherDay.day === undefined && $.model.draft.length === 0
          ? log({ foods: [helping] }, true)
          : $.evolve(joined([{ helping, guessed: false }]))
      },
      UpdatedHand: ({ field, value }) => $.evolve({ hand: { ...$.model.hand, [field]: value } }),
      SubmittedHand: () => {
        const helping = helpingTyped($.model.hand)
        return Result.isFailure(helping)
          ? $.evolve({ handError: helping.failure })
          : $.evolve({
              hand: EMPTY_HAND,
              handError: null,
              ...joined([{ helping: helping.success, guessed: false }]),
            })
      },
      UpdatedLine: ({ key, field, value }) =>
        $.evolve({
          draft: Arr.map($.model.draft, (line) =>
            line.key === key ? { ...line, fields: { ...line.fields, [field]: value } } : line
          ),
        }),
      ClickedRemove: ({ key }) =>
        $.evolve({ draft: Arr.filter($.model.draft, (line) => line.key !== key) }),
      SelectedMeal: ({ meal }) => $.evolve({ meal }),
      SubmittedDraft: () => {
        const read = Result.all(Arr.map($.model.draft, (line) => helpingTyped(line.fields)))
        if (Result.isFailure(read)) {
          return $.evolve({ error: read.failure })
        }
        if ($.model.meal === null) {
          return $.evolve({ error: 'Choisis le repas.' })
        }
        const foods = read.success
        return Arr.isReadonlyArrayNonEmpty(foods)
          ? log({ ...otherDay, meal: $.model.meal, foods }, false)
          : $.model
      },
      LoggedFoods: ({ said, undo }) =>
        $.evolve({
          pending: false,
          added: { said, undo },
          // A list added is done with; a recent tapped alone leaves it as it was
          ...(undo === null ? { draft: [] } : {}),
        }),
      ClickedUndo: () => {
        const undo = $.model.added?.undo ?? null
        return undo === null || $.model.pending
          ? $.model
          : $.evolve({ pending: true, error: null }).run(
              DeleteFood.make({ day: $.props.day, id: undo }).pipe(
                Command.match({
                  onSuccess: () => AddFoodMessage.SucceededUndo(),
                  onFailure: (error) => AddFoodMessage.FailedWrite({ reason: failureOf(error) }),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            )
      },
      SucceededUndo: () => $.evolve({ pending: false, added: null }),
      FailedWrite: ({ reason }) => $.evolve({ pending: false, error: reason }),
    })
  },
  view: (h, model) =>
    h.section
      .class('card food-add')
      .children(
        h.h2('Ajouter'),
        Ask(h, model, h.props.assistant),
        Recents(h, h.props.recents, model.pending),
        model.added !== null && [
          h.p.class('status good').children(model.added.said),
          model.added.undo !== null &&
            h.p(
              h.button
                .attr('type', 'button')
                .class('secondary')
                .disabled(model.pending)
                .on('click', AddFoodMessage.ClickedUndo())
                .children('Annuler')
            ),
        ],
        model.error !== null && h.p.class('error').attr('role', 'alert').children(model.error),
        ByHand(h, model),
        model.draft.length > 0 && Draft(h, model)
      ),
})

export const AddFood = AddFoodNoDeps.pipe(
  Component.provide(Layer.mergeAll(ReadFoods.layer, LogFood.layer, DeleteFood.layer))
)
