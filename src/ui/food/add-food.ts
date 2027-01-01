import { Array as Arr, Effect, Layer, Number as Num, Result, Schema, String as Str } from 'effect'
import { Command, Component, Mount, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import type { FoodDayView } from '../../api/views.ts'
import { InstantSchema, isInstant } from '../../caffeine/intake.ts'
import {
  eaten,
  helpingTyped,
  HelpingJson,
  kcalAgree,
  MAX_FOODS,
  typedOf,
  TypedHelpingJson,
} from '../../food/food.ts'
import type { Helping, TypedHelping } from '../../food/food.ts'
import { fmt, unbroken } from '../../format.ts'
import { MEAL_KINDS } from '../../meals/meal.ts'
import type { MealKind } from '../../meals/meal.ts'
import type { Eaten } from '../../nutrition/eaten.ts'
import { AskNote } from '../assistant/ask-note.ts'
import { shrunk } from '../assistant/photo.ts'
import { RevealPanel } from '../body/reveal-panel.ts'
import { Icon } from '../kit/icons.ts'
import { Api, failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { amountOf, DayFoods, INTO } from './day-foods.ts'
import { Ways } from './ways.ts'
import { theMeal } from './words.ts'
import { DeleteFood, LogFood } from './writes.ts'

// Adding to the food diary (/repas): a photo or a sentence that Claude reads, a recent food, or a
// food typed by hand, into a list checked before « Ajouter ». The list's lines are kept as typed;
// the grams recompute from the values read. On today's page, with no list being made, a recent is
// added at its tap, with « Annuler ». A list goes with the day shown and its meal: the one chosen
// for it (a meal's own « Ajouter » below chooses it too), else the clock's as the server last said
// it. The other ways to a meal, then the day's meals, are drawn under it.

// A photo is made this small before it leaves, which also drops the place the phone wrote in it
const PHOTO_EDGE = 1568

const Field = Schema.Literals(['name', 'amount', 'kcal', 'carb', 'protein', 'fat'])
type FieldName = typeof Field.Type

const LineJson = Schema.Struct({
  key: Schema.Finite,
  fields: TypedHelpingJson,
  guessed: Schema.Boolean,
})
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
  // A meal's « Ajouter » in the day below; then the choice let go
  AddedTo: { meal: Meal },
  ClearedMeal: {},
  SubmittedDraft: {},
  // through: the lines sent are those keyed under it; null for a recent's tap
  LoggedFoods: {
    said: Schema.String,
    undo: Schema.NullOr(InstantSchema),
    through: Schema.NullOr(Schema.Finite),
  },
  ClickedUndo: {},
  SucceededUndo: {},
  // A write of the list, or of a recent's tap and its « Annuler »
  FailedWrite: { reason: Schema.String, of: Schema.Literals(['list', 'tap']) },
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

const SHORT_MEALS: Record<MealKind, string> = {
  breakfast: 'Petit-déj',
  lunch: 'Déjeuner',
  snack: 'Collation',
  dinner: 'Dîner',
}

const NOTHING_READ = 'Rien à manger trouvé là-dessus.'

// The food « Annuler » deletes: the one just added
const undoOf = (foods: ReadonlyArray<{ readonly id: string }>) => {
  const id = foods[0]?.id
  return id !== undefined && isInstant(id) ? id : null
}

// The kcal of a helping as eaten
const kcalOf = (helping: Helping) => eaten(helping).nutrients.kcal

// What the recent's button says under its name: 150 g · 96 kcal
const recentSaid = (helping: Helping) => {
  const amount = helping.quantity === null ? null : amountOf(helping.quantity)
  const kcal = `${fmt(kcalOf(helping))} kcal`
  return unbroken(amount === null ? kcal : `${amount} · ${kcal}`)
}

// The draft's total, from the lines that read: 640 kcal, 38 g de protéines
const totalOf = (helpings: ReadonlyArray<Helping>) => {
  const added = Arr.map(helpings, eaten)
  const kcal = Num.sumAll(Arr.map(added, (food) => food.nutrients.kcal))
  const proteins = Arr.map(added, (food) => food.nutrients.protein_g)
  const protein = Num.sumAll(Arr.map(proteins, (g) => g ?? 0))
  const atLeast = Arr.some(proteins, (g) => g === null) ? 'au moins ' : ''
  return unbroken(`${fmt(kcal)} kcal, ${atLeast}${fmt(protein)} g de protéines`)
}

// The figures' basis, as a field's label says it
const basisOf = (of: TypedHelping['of']) => {
  return of === null ? 'en tout' : unbroken(`pour ${fmt(of.per, 1)} ${of.unit}`)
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
          fields.of.unit
        ),
      h.span(`${fmt(helping === null ? null : kcalOf(helping))} kcal`),
      h.button
        .attrs({ type: 'button', 'aria-label': `Retirer : ${fields.name}` })
        .class('icon-button')
        .on('click', AddFoodMessage.ClickedRemove({ key }))
        .children(Icon(h, 'x', 18))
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
  // Each failure is told beside its own control: the reading, the list, a recent's tap
  readError: Schema.NullOr(Schema.String),
  listError: Schema.NullOr(Schema.String),
  tapError: Schema.NullOr(Schema.String),
  draft: Schema.Array(LineJson),
  next: Schema.Finite,
  // The meal chosen for this list; none: the clock's (props.meal)
  meal: Schema.NullOr(Meal),
  hand: TypedHelpingJson,
  handError: Schema.NullOr(Schema.String),
  // What was just added, and the food « Annuler » deletes
  added: Schema.NullOr(Schema.Struct({ said: Schema.String, undo: Schema.NullOr(InstantSchema) })),
  // How many times a meal's « Ajouter » was tapped: each brings the field into view
  asks: Schema.Finite,
})

// A meal's « Ajouter » brings into view the list being made, which then goes to that meal; without one,
// the way to add, the finger in its field: the sentence's, else the name typed by hand, opened
const ShowAsked = Mount.make('ShowAsked', {}, (node: HTMLElement) =>
  Effect.sync(() => {
    const add = node.closest('.food-add')
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    const draft = add?.querySelector('.food-draft-card')
    if (draft !== null && draft !== undefined) {
      draft.scrollIntoView({ block: 'start', behavior })
      return
    }
    const hand = add?.querySelector('details.food-hand')
    const field = add?.querySelector<HTMLElement>('.food-say textarea')
    if (field === null || field === undefined) {
      hand?.setAttribute('open', '')
    }
    const target = field ?? add?.querySelector<HTMLElement>('.food-hand input')
    target?.focus({ preventScroll: true })
    add?.scrollIntoView({ block: 'start', behavior })
  }).pipe(Effect.as(Component.noop))
)

// The list being made, one block brought into view on a phone when it appears
const Draft = (h: Html.H<Message>, model: Model, meal: MealKind | null) => {
  const read = Arr.map(model.draft, (line) => helpingTyped(line.fields))
  const helpings = Arr.flatMap(read, (result) => (Result.isSuccess(result) ? [result.success] : []))
  return h.div
    .class('card food-draft-card')
    .onMount(RevealPanel())
    .children(
      h.h3(meal === null ? 'À ajouter' : `À ajouter ${INTO[meal]}`),
      h.ul
        .class('lines')
        .attr('aria-label', 'À ajouter')
        .children(Arr.map(model.draft, (line) => DraftLine(h, line))),
      h.fieldset.class('food-meal').children(
        h.legend('Pour quel repas'),
        h.div.class('food-meal-choices').children(
          Arr.map(MEAL_KINDS, (kind) =>
            h.label.key(kind).children(
              h.input
                .attrs({ type: 'radio', name: 'food-meal' })
                .class('sr-only')
                .checked(meal === kind)
                .on('change', AddFoodMessage.SelectedMeal({ meal: kind })),
              SHORT_MEALS[kind]
            )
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
          .children(meal === null ? 'Ajouter' : `Ajouter ${INTO[meal]}`)
      ),
      model.listError !== null && h.p.class('error').attr('role', 'alert').children(model.listError)
    )
}

// One field that takes words, the photo beside it, and what leaves said under it
const Ask = (h: Html.H<Message>, model: Model, assistant: boolean) =>
  h.div.class('ask').children(
    assistant && [
      h.form
        .class('food-say')
        .on('submit', AddFoodMessage.SubmittedSay())
        .children(
          h.label.class('icon-button food-photo', model.reading && 'busy').children(
            h.input
              .attrs({ type: 'file', accept: 'image/*' })
              .class('sr-only')
              .disabled(model.reading)
              .value('')
              .on('change', ({ files }) => AddFoodMessage.ChoseFiles({ files })),
            Icon(h, 'camera', 22),
            h.span.class('sr-only').children('Prendre une photo')
          ),
          h.label.class('food-say-field').children(
            h.span.class('sr-only').children('Ce que tu as mangé'),
            h.textarea
              .attrs({
                placeholder:
                  model.meal === null ? 'Qu’as-tu mangé ?' : `Qu’as-tu mangé ${INTO[model.meal]} ?`,
                maxlength: '4000',
                rows: '1',
              })
              .disabled(model.reading)
              .value(model.text)
              .on('input', ({ value }) => AddFoodMessage.UpdatedText({ text: value }))
          ),
          h.button
            .attrs({ type: 'submit', 'aria-label': model.reading ? 'Lecture…' : 'Lire' })
            .class('icon-button food-send')
            .disabled(model.reading)
            .children(Icon(h, 'arrow-up', 22))
        ),
      model.readError !== null &&
        h.p.class('error').attr('role', 'alert').children(model.readError),
    ],
    AskNote(h, {
      assistant,
      leaves: 'Ce que tu envoies part chez Anthropic pour être lu. Health ne garde pas la photo.',
      without:
        'Pour lire ici, Health a besoin de ton abonnement Claude. En attendant, envoie la photo à Claude dans son app, il l’ajoute ici.',
    })
  )

// The meal a « Ajouter » of the day chose, before any list: said, and let go with its cross
const ChosenMeal = (h: Html.H<Message>, model: Model) =>
  model.meal !== null &&
  model.draft.length === 0 &&
  h.p.class('food-for').children(
    h.span(`Pour ${theMeal(model.meal)}`),
    h.button
      .attrs({ type: 'button', 'aria-label': 'Laisser l’heure choisir le repas' })
      .class('icon-button')
      .on('click', AddFoodMessage.ClearedMeal())
      .children(Icon(h, 'x', 16))
  )

// The foods eaten often, one tap each, on one line that scrolls
const Recents = (h: Html.H<Message>, recents: ReadonlyArray<Helping>, pending: boolean) =>
  recents.length > 0 &&
  h.div.class('food-recents').children(
    h.h3('Souvent'),
    h.div.class('food-chips').children(
      Arr.map(recents, (helping, index) =>
        h.button
          .key(String(index))
          .attrs({ type: 'button' })
          .class('food-chip')
          .disabled(pending)
          .on('click', AddFoodMessage.ClickedRecent({ index }))
          .children(Icon(h, 'plus', 16), h.span(helping.name), h.small(recentSaid(helping)))
      )
    )
  )

// Where « Ajouté… » goes, above the recents and brought into view on a phone: what was just added
// and its « Annuler », or why a recent was not
const Added = (h: Html.H<Message>, model: Model) => [
  model.added !== null &&
    h.div
      .class('food-added')
      .onMount(RevealPanel())
      .children(
        h.p.class('status good').attr('role', 'status').children(model.added.said),
        model.added.undo !== null &&
          h.button
            .attr('type', 'button')
            .class('link')
            .disabled(model.pending)
            .on('click', AddFoodMessage.ClickedUndo())
            .children('Annuler')
      ),
  model.tapError !== null &&
    h.p.class('error').attr('role', 'alert').onMount(RevealPanel()).children(model.tapError),
]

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
    // The day's foods, drawn by meal under the adding
    eaten: Json<Eaten>(),
    again: Json<FoodDayView['again']>(),
  }),
  model: AddFoodModel,
  message: AddFoodMessage,
  // Back never brings a question or a write in flight with it, nor a tap that moves the page
  restore: (model) => UiStruct.evolve(model, { pending: false, reading: false, asks: 0 }),
}).make({
  init: () => ({
    text: '',
    reading: false,
    pending: false,
    readError: null,
    listError: null,
    tapError: null,
    draft: [],
    next: 0,
    meal: null,
    hand: EMPTY_HAND,
    handError: null,
    added: null,
    asks: 0,
  }),
  update: ($, message) => {
    // One question at a time
    const read = (text: string | null, file: File | null) =>
      $.model.reading
        ? $.model
        : $.evolve({ reading: true, readError: null }).run(ReadFoods.make({ text, file }))
    // Lines join the list, each with a key of its own, under the meal chosen if any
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
    // One write at a time: a double tap never logs a food twice. through: the lines sent, those
    // keyed under it; null for a recent's tap, which « Annuler » can take back
    const log = (input: Parameters<typeof LogFood.make>[0], through: number | null) =>
      $.model.pending
        ? $.model
        : $.evolve({ pending: true, listError: null, tapError: null, added: null }).run(
            LogFood.make(input).pipe(
              Command.match({
                onSuccess: ({ foods }) =>
                  AddFoodMessage.LoggedFoods({
                    said: saidOf(foods[0]?.meal ?? 'snack', foods),
                    undo: through === null ? undoOf(foods) : null,
                    through,
                  }),
                onFailure: (error) =>
                  AddFoodMessage.FailedWrite({
                    reason: failureOf(error),
                    of: through === null ? 'tap' : 'list',
                  }),
              }),
              Command.afterRefetch(REFETCH_BUDGET)
            )
          )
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
          ? $.evolve({ reading: false, readError: NOTHING_READ })
          : $.evolve({ reading: false, text: '', ...joined(foods) }),
      FailedRead: ({ reason }) => $.evolve({ reading: false, readError: reason }),
      // Today, with no list being made, a tap adds the food to the meal chosen, else to the
      // server's clock's
      ClickedRecent: ({ index }) => {
        const helping = $.props.recents[index]
        if (helping === undefined) {
          return $.model
        }
        const { meal } = $.model
        return $.props.day === $.props.today && $.model.draft.length === 0
          ? log({ foods: [helping], ...(meal === null ? {} : { day: $.props.day, meal }) }, null)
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
      AddedTo: ({ meal }) => $.evolve({ meal, asks: $.model.asks + 1 }),
      ClearedMeal: () => $.evolve({ meal: null }),
      // The list goes with the day shown and the meal it shows
      SubmittedDraft: () => {
        // Said here, the list kept: the call's own schema would throw on it in the browser
        if ($.model.draft.length > MAX_FOODS) {
          return $.evolve({ listError: `${MAX_FOODS} aliments au plus.` })
        }
        const read = Result.all(Arr.map($.model.draft, (line) => helpingTyped(line.fields)))
        if (Result.isFailure(read)) {
          return $.evolve({ listError: read.failure })
        }
        const meal = $.model.meal ?? $.props.meal
        if (meal === null) {
          return $.evolve({ listError: 'Choisis le repas.' })
        }
        const foods = read.success
        return Arr.isReadonlyArrayNonEmpty(foods)
          ? log({ day: $.props.day, meal, foods }, $.model.next)
          : $.model
      },
      // The lines sent leave the list, with the meal chosen for them; what joined since stays
      LoggedFoods: ({ said, undo, through }) =>
        $.evolve({
          pending: false,
          added: { said, undo },
          meal: null,
          ...(through === null
            ? {}
            : { draft: Arr.filter($.model.draft, (line) => line.key >= through) }),
        }),
      ClickedUndo: () => {
        const undo = $.model.added?.undo ?? null
        return undo === null || $.model.pending
          ? $.model
          : $.evolve({ pending: true, tapError: null }).run(
              DeleteFood.make({ day: $.props.day, id: undo }).pipe(
                Command.match({
                  onSuccess: () => AddFoodMessage.SucceededUndo(),
                  onFailure: (error) =>
                    AddFoodMessage.FailedWrite({ reason: failureOf(error), of: 'tap' }),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            )
      },
      SucceededUndo: () => $.evolve({ pending: false, added: null }),
      FailedWrite: ({ reason, of }) =>
        $.evolve(
          of === 'list'
            ? { pending: false, listError: reason }
            : { pending: false, tapError: reason }
        ),
    })
  },
  // Asking, the meal chosen, the list being made, what was just added, the recents, by hand;
  // then the other ways, and the day's meals
  view: (h, model) => {
    const { day, today, eaten, again, recents, assistant } = h.props
    const meal = model.meal ?? h.props.meal
    // What leads to another page waits for the list, or for what Claude reads, which it would lose
    const leads = model.draft.length === 0 && !model.reading
    return h.div.class('food-adding').children(
      h.section.class('food-add').children(
        // Drawn again on each meal's « Ajouter », and only then: a line removed never moves the page
        model.asks === 0
          ? h.h2.class('sr-only').children('Ajouter')
          : h.h2
              .key(`asked ${model.asks}`)
              .class('sr-only')
              .onMount(ShowAsked())
              .children('Ajouter'),
        ChosenMeal(h, model),
        Ask(h, model, assistant),
        model.draft.length > 0 && Draft(h, model, meal),
        Added(h, model),
        Recents(h, recents, model.pending),
        ByHand(h, model)
      ),
      leads && Ways(h, { day, today, meal, again }),
      DayFoods(h, {
        key: day,
        props: { day, today, eaten, leads },
        onEmit: { AddedTo: (added) => AddFoodMessage.AddedTo({ meal: added.meal }) },
      })
    )
  },
})

export const AddFood = AddFoodNoDeps.pipe(
  Component.provide(Layer.mergeAll(ReadFoods.layer, LogFood.layer, DeleteFood.layer))
)
