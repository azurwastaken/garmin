import { Array as Arr, Layer, Option, Result, Schema, String as Str, Struct } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Mount } from 'effect/ui'
import { Html, HtmlCommand, HtmlSubscription } from 'effect/ui/html'

import { PhotoJson } from '../../assistant/attachment.ts'
import { ClockSchema, DRINK_KINDS, DRINKS } from '../../caffeine/intake.ts'
import type { DrinkKind } from '../../caffeine/intake.ts'
import { isDay, parisWall } from '../../days.ts'
import type { Feature } from '../../features.ts'
import { eaten, helpingTyped, typedOf } from '../../food/food.ts'
import type { Helping } from '../../food/food.ts'
import { dayWords, fmt, longDay, plural, spanWords, unbroken, withYear } from '../../format.ts'
import { PAIN_KIND_LABEL, PAIN_KINDS } from '../../journal/body-terms.ts'
import { MEAL_KINDS, MEAL_LABELS } from '../../meals/meal.ts'
import { dueIn } from '../../memory/due.ts'
import { periodSaid, STATUS_KINDS, STATUS_WORDS } from '../../morning/status.ts'
import type { StatusPeriod } from '../../morning/status.ts'
import { DraftJson, isQuestion } from '../../say/said.ts'
import type { Draft } from '../../say/said.ts'
import { AskNote } from '../assistant/ask-note.ts'
import { LogCaffeine, USUAL_DRINK } from '../caffeine/cafe-card.ts'
import { AmountInput } from '../kit/amount-input.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import { whenWords } from '../memory/words.ts'
import { GetSayBox } from '../queries/get-say-box.ts'
import { AppRoute } from '../routes.ts'
import { failureOf } from '../rpc.ts'

import {
  AskSay,
  HideToast,
  TOAST_MS,
  KeepAsIs,
  KeepDrafts,
  KeptJson,
  PreparePhoto,
  RowJson,
  SayBoxMessage,
  UndoKept,
} from './commands.ts'
import type { Kept, Row, SayMessage } from './commands.ts'
import { Correction, goalKind, GoalMain, isGoal, secondOf } from './goal-draft.ts'
import { StandOnKeyboard } from './stand-on-keyboard.ts'

// « Dis-moi », the one field for anything: a popover (id `say`) any `popovertarget="say"` opens, as
// `/` or Ctrl+K do from anywhere. What is typed or photographed goes to Claude, and comes back as
// drafts, each changed in place, dropped or kept with a tap; a question gets a short answer. Nothing
// is saved before the tap. Once all is kept it closes, and « C'est noté. » offers to undo it.

const StateJson = Schema.Union([
  Schema.TaggedStruct('Writing', {}),
  Schema.TaggedStruct('Reading', { said: Schema.String, thumbnail: Schema.NullOr(Schema.String) }),
  Schema.TaggedStruct('Sorted', {
    // Over the drafts; empty when nothing came of it, or for a photo alone
    said: Schema.String,
    rows: Schema.Array(RowJson),
    // The last draft, taken away with none kept: it can be given back
    taken: Schema.NullOr(RowJson),
    answer: Schema.NullOr(Schema.String),
    dropped: Schema.Array(Schema.String),
    // When it was said: a thing's words changed here are dated as of it
    at: Schema.Finite,
    // What was kept of it so far, for « Annuler »
    kept: Schema.Array(KeptJson),
  }),
  Schema.TaggedStruct('Answered', {
    // The question, over its answer
    said: Schema.String,
    answer: Schema.String,
    dropped: Schema.Array(Schema.String),
  }),
  Schema.TaggedStruct('Failed', { reason: Schema.String }),
])
type State = typeof StateJson.Type

const ModelJson = Schema.Struct({
  open: Schema.Boolean,
  // A mouse and a keyboard: Enter sends, Shift+Enter makes a line; on a phone Enter is a line
  desktop: Schema.Boolean,
  // As typed: kept when the box closes, until it is read
  text: Schema.String,
  photo: Schema.NullOr(Schema.Struct({ photo: PhotoJson, thumbnail: Schema.String })),
  state: StateJson,
  // The question in flight: an answer to one dropped (« Laisse tomber ») is not shown
  asked: Schema.Finite,
  // The next key, of a row or of a toast
  next: Schema.Finite,
  // One write at a time
  pending: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
  // « C'est noté. » with what « Annuler » takes back; while that failed, why, and it stays
  toast: Schema.NullOr(
    Schema.Struct({
      id: Schema.Finite,
      receipts: Schema.Array(KeptJson),
      error: Schema.NullOr(Schema.String),
    })
  ),
})
type Model = typeof ModelJson.Type

const WRITING: State = { _tag: 'Writing' }
const isDraft = Schema.is(DraftJson)

type MealDraft = Extract<Draft, { kind: 'food' }>
// The drafts changed in place, under their words; a goal's has its own way (goal-draft.ts)
type PlainDraft = Exclude<Draft, { kind: 'goal_log' | 'goal_value' }>

// The first food whose figures cannot be, as the food page says it (« Riz : la quantité va de… »)
const refusedFood = ({ foods }: MealDraft) =>
  Option.getOrNull(
    Arr.findFirst(foods, ({ helping }) => Result.getFailure(helpingTyped(typedOf(helping))))
  )

// Why a draft changed in place cannot be kept yet; null when it can. Nothing of it leaves before
const unready = (draft: Draft): string | null => {
  const refused = draft.kind === 'food' ? refusedFood(draft) : null
  if (refused !== null) {
    return refused
  }
  if (draft.kind === 'status' && draft.to !== null && draft.to < draft.from) {
    return 'Son dernier jour tombe avant le premier.'
  }
  if (draft.kind === 'note' && (draft.body?.since ?? draft.day) > draft.day) {
    return 'Cette douleur commence après le jour de la note.'
  }
  return isDraft(draft) ? null : 'Ce brouillon est incomplet, complète-le.'
}

const KIND_LABEL: Record<PlainDraft['kind'], string> = {
  food: 'Repas',
  coffee: 'Café',
  thing: 'À retenir',
  note: 'Note',
  status: 'Période',
}
// Each kind in the colour and the drawing of the place that keeps it
const KIND_LOOK: Record<Draft['kind'], { readonly place: string; readonly icon: IconName }> = {
  food: { place: 'meals', icon: 'utensils' },
  coffee: { place: 'meals', icon: 'coffee' },
  thing: { place: 'day', icon: 'notebook-pen' },
  note: { place: 'health', icon: 'heart-pulse' },
  status: { place: 'day', icon: 'calendar' },
  goal_log: { place: 'ahead', icon: 'compass' },
  goal_value: { place: 'ahead', icon: 'compass' },
}

// The control a tap takes away leaves the focus to the one that comes in its place
const Edit = Html.ref('Edit', 'button')
const Restore = Html.ref('Restore', 'button')
const silent = () => Component.noop
const focusEdit = (key: number) => HtmlCommand.focus(Edit.at(String(key)), silent)
const focusRestore = HtmlCommand.focus(Restore, silent)

const AND = new Intl.ListFormat('fr', { type: 'conjunction' })

const partsOn = (features: ReadonlyArray<Feature>) => (feature: Feature) =>
  Arr.contains(features, feature)

// What a question carries besides its words: the facts of the parts that are on (say/facts.ts),
// the week's sessions and load always, and what is kept of the reader once something is
const askedOf = (photo: boolean, { about, features }: Omit<Box, 'assistant'>) => {
  const on = partsOn(features)
  return AND.format([
    'Ta question',
    ...(photo ? ['ta photo'] : []),
    ...(on('today') ? ['tes nuits'] : []),
    'tes séances',
    ...(on('nutrition') ? ['tes repas', 'ton poids'] : []),
    ...(on('today') ? ['une maladie ou une blessure notée'] : []),
    ...(on('today') && on('body') ? ['tes douleurs'] : []),
    ...(on('memory') ? ['ce que tu as noté'] : []),
    ...(about ? ['ce que tu gardes à ton sujet (santé comprise)'] : []),
    ...(on('goals') ? ['tes objectifs'] : []),
  ])
}

// What leaves for Claude, true to the case, before anything is sent
export const leavesOf = (text: string, photo: boolean, box: Omit<Box, 'assistant'>) => {
  if (isQuestion(text)) {
    return `${askedOf(photo, box)} partent chez Claude.`
  }
  const sent = [
    ...(photo && Str.trim(text) === '' ? [] : ['ce que tu écris']),
    ...(photo ? ['ta photo'] : []),
    ...(partsOn(box.features)('goals') ? ['la liste de tes objectifs'] : []),
  ]
  return `${Str.capitalize(AND.format(sent))} ${sent.length > 1 ? 'partent' : 'part'} chez Claude.`
}

const rowsOf = (drafts: ReadonlyArray<Draft>, next: number): ReadonlyArray<Row> =>
  Arr.map(drafts, (draft, index) => ({ key: next + index, draft, editing: false, error: null }))

const withRows = (state: State, change: (rows: ReadonlyArray<Row>) => ReadonlyArray<Row>) =>
  state._tag === 'Sorted' ? { ...state, rows: change(state.rows) } : state

const rowsIn = (state: State): ReadonlyArray<Row> => (state._tag === 'Sorted' ? state.rows : [])

// --- The drafts

const today = (at: number) => parisWall(at).day

// A period on file in words, as « Remplace la période du … » ends: its days, never « aujourd’hui »
const periodDays = ({ from, to }: StatusPeriod, day: string) =>
  to === undefined
    ? `du ${withYear(longDay, from, day)}, sans fin`
    : spanWords(longDay, from, to, day)

// The foods of a meal, each with its grams and its calories; those guessed said once
const FoodMain = (h: Html.H<SayMessage>, draft: MealDraft) => [
  h.ul
    .class('draft-foods')
    .children(
      Arr.map(draft.foods, ({ helping }, index) =>
        h.li
          .key(String(index))
          .children(
            h.span(helping.name),
            h.span
              .class('figures')
              .children(
                `${fmt(helping.quantity?.amount ?? null)} g, ${fmt(eaten(helping).nutrients.kcal)} kcal`
              )
          )
      )
    ),
  Arr.some(draft.foods, ({ guessed }) => guessed) &&
    h.small(draft.foods.length === 1 ? 'Quantité estimée à l’œil' : 'Quantités estimées à l’œil'),
]

const DraftMain = (h: Html.H<SayMessage>, draft: PlainDraft, at: number) => {
  switch (draft.kind) {
    case 'food': {
      return [
        h.p(`${MEAL_LABELS[draft.meal]}, ${dayWords(draft.day, today(at))}`),
        ...FoodMain(h, draft),
      ]
    }
    case 'coffee': {
      return [
        h.p(DRINKS[draft.drink].label),
        h.small(
          `${fmt(draft.mg)} mg, ${draft.clock === null ? 'maintenant' : `${dayWords(draft.day, today(at))} à ${draft.clock}`}`
        ),
      ]
    }
    case 'thing': {
      const due = dueIn(draft.text, at)
      return [h.p(draft.text), h.small(due === null ? 'sans date' : whenWords(due, today(at)))]
    }
    case 'note': {
      const { body } = draft
      const pinned =
        body === null
          ? ''
          : `, sur ta carte du corps, ${draft.where ?? ''} à ${body.pain} sur 10, ${PAIN_KIND_LABEL[body.kind]}${body.since === undefined ? '' : `, depuis ${dayWords(body.since, today(at))}`}`
      return [
        h.p(draft.text),
        h.small(`${Str.capitalize(dayWords(draft.day, today(at)))}${pinned}`),
      ]
    }
    case 'status': {
      const { replaces } = draft
      return [
        h.p(
          `${periodSaid({ kind: draft.status, from: draft.from, to: draft.to }, today(at))}${draft.to === null ? ', jusqu’à nouvel ordre' : ''}`
        ),
        h.small(draft.note),
        replaces !== null &&
          replaces.from === draft.from &&
          replaces.kind === draft.status &&
          h.small(`Remplace la période ${periodDays(replaces, today(at))}.`),
      ]
    }
  }
}

const edited = (key: number, draft: Draft) => SayBoxMessage.EditedDraft({ key, draft })

const Select = <A extends string>(
  h: Html.H<SayMessage>,
  label: string,
  value: A,
  options: ReadonlyArray<readonly [A, string]>,
  chose: (value: A) => SayMessage
) =>
  h.label(
    label,
    h.select
      .value(value)
      .on('change', ({ value: picked }) => {
        const found = Arr.findFirst(options, ([option]) => option === picked)
        return Option.isSome(found) ? chose(found.value[0]) : undefined
      })
      .children(
        Arr.map(options, ([option, text]) =>
          h.option.key(option).attr('value', option).children(text)
        )
      )
  )

const TextField = (
  h: Html.H<SayMessage>,
  label: string,
  value: string,
  typed: (value: string) => SayMessage
) =>
  h.label(
    label,
    h.input
      .attrs({ maxlength: '2000' })
      .value(value)
      .on('input', ({ value: text }) => typed(text))
  )

const DayField = (
  h: Html.H<SayMessage>,
  label: string,
  value: string | null,
  picked: (day: string | null) => SayMessage | undefined
) =>
  h.label(
    label,
    h.input
      .attrs({ type: 'date' })
      .value(value ?? '')
      .on('input', ({ value: day }) =>
        day === '' || isDay(day) ? picked(day === '' ? null : day) : undefined
      )
  )

const isClock = Schema.is(ClockSchema)

// When a drink was had: its hour, none for now, and with an hour its day
const DrinkWhen = (
  h: Html.H<SayMessage>,
  draft: Extract<Draft, { kind: 'coffee' }>,
  options: { readonly today: string; readonly picked: (draft: Draft) => SayMessage }
) => [
  h.label(
    'Heure (vide si c’est maintenant)',
    h.input
      .attrs({ type: 'time' })
      .value(draft.clock ?? '')
      .on('input', ({ value }) => {
        if (value === '') {
          return options.picked({ ...draft, clock: null, day: options.today })
        }
        return isClock(value) ? options.picked({ ...draft, clock: value }) : undefined
      })
  ),
  draft.clock !== null &&
    DayField(h, 'Jour', draft.day, (day) =>
      day === null ? undefined : options.picked({ ...draft, day })
    ),
]

// A food's quantity as typed: no longer guessed by eye
const weighed = (
  helping: Helping,
  quantity: NonNullable<Helping['quantity']>,
  amount: number | null
): MealDraft['foods'][number] => ({
  helping: { ...helping, quantity: { ...quantity, amount: amount ?? 0 } },
  guessed: false,
})

// The foods of a meal changed: the quantity of each, and those that were not eaten; the last one
// stays, the draft's own cross drops the meal
const FoodsEdit = (h: Html.H<SayMessage>, key: number, draft: MealDraft) =>
  h.ul.class('draft-foods').children(
    Arr.map(draft.foods, ({ helping }, index) => {
      const { name, quantity } = helping
      return h.li.key(String(index)).children(
        h.span(name),
        quantity !== null &&
          h.label.class('draft-grams').children(
            AmountInput(h, {
              key: `${key}-${index}`,
              props: { label: `Quantité de ${name}`, value: quantity.amount },
              onEmit: {
                Typed: ({ value }) =>
                  edited(key, {
                    ...draft,
                    foods: Arr.map(draft.foods, (food, at) =>
                      at === index ? weighed(helping, quantity, value) : food
                    ),
                  }),
              },
            }),
            quantity.unit
          ),
        draft.foods.length > 1 &&
          h.button
            .attrs({ type: 'button', 'aria-label': `Retirer : ${name}` })
            .class('icon-button')
            .on('click', () => {
              const foods = Arr.remove(draft.foods, index)
              return Arr.isReadonlyArrayNonEmpty(foods)
                ? edited(key, { ...draft, foods })
                : undefined
            })
            .children(Icon(h, 'x', 18))
      )
    })
  )

// A draft changed in place: the meal, its day and its foods, the drink and its hour, the words, the
// period
const DraftEdit = (h: Html.H<SayMessage>, key: number, draft: PlainDraft, at: number) => {
  switch (draft.kind) {
    case 'food': {
      return [
        Select(
          h,
          'Repas',
          draft.meal,
          Arr.map(MEAL_KINDS, (meal) => [meal, MEAL_LABELS[meal]] as const),
          (meal) => edited(key, { ...draft, meal })
        ),
        DayField(h, 'Jour', draft.day, (day) =>
          day === null ? undefined : edited(key, { ...draft, day })
        ),
        FoodsEdit(h, key, draft),
      ]
    }
    case 'coffee': {
      return [
        Select(
          h,
          'Boisson',
          draft.drink,
          Arr.flatMap(DRINK_KINDS, (drink): ReadonlyArray<readonly [DrinkKind, string]> => {
            const mg = DRINKS[drink].mg
            return mg === null ? [] : [[drink, `${DRINKS[drink].label} (${mg} mg)`]]
          }),
          (drink) => edited(key, { ...draft, drink, mg: DRINKS[drink].mg ?? draft.mg })
        ),
        ...DrinkWhen(h, draft, { today: today(at), picked: (changed) => edited(key, changed) }),
      ]
    }
    case 'thing': {
      return TextField(h, 'À retenir', draft.text, (text) => edited(key, { ...draft, text }))
    }
    case 'note': {
      const { body } = draft
      return [
        TextField(h, 'Note', draft.text, (text) => edited(key, { ...draft, text })),
        DayField(h, 'Jour', draft.day, (day) =>
          day === null ? undefined : edited(key, { ...draft, day })
        ),
        ...(body === null
          ? []
          : [
              Select(
                h,
                'Douleur',
                body.kind,
                Arr.map(PAIN_KINDS, (kind) => [kind, PAIN_KIND_LABEL[kind]] as const),
                (kind) => edited(key, { ...draft, body: { ...body, kind } })
              ),
              DayField(h, 'Depuis (vide si tu ne sais pas)', body.since ?? null, (since) =>
                edited(key, {
                  ...draft,
                  body: since === null ? Struct.omit(body, ['since']) : { ...body, since },
                })
              ),
            ]),
      ]
    }
    case 'status': {
      return [
        Select(
          h,
          'Période',
          draft.status,
          Arr.map(
            STATUS_KINDS,
            (status) => [status, Str.capitalize(STATUS_WORDS[status])] as const
          ),
          (status) => edited(key, { ...draft, status })
        ),
        DayField(h, 'Depuis', draft.from, (from) =>
          from === null ? undefined : edited(key, { ...draft, from })
        ),
        DayField(h, 'Jusqu’au (vide si tu ne sais pas)', draft.to, (to) =>
          edited(key, { ...draft, to })
        ),
      ]
    }
  }
}

// A goal's words, or the correction in their place
const GoalBody = (
  h: Html.H<SayMessage>,
  row: Pick<Row, 'editing' | 'key'> & { readonly draft: Exclude<Draft, PlainDraft> },
  day: string
) => {
  const { key, draft, editing } = row
  return editing
    ? Correction(h, {
        key: `correction ${key}`,
        props: { draft, today: day },
        onEmit: {
          Corrected: (event) => SayBoxMessage.CorrectedDraft({ key, draft: event.draft }),
          Closed: () => SayBoxMessage.ClickedEdit({ key }),
        },
      })
    : GoalMain(h, draft, day)
}

// Not kept half corrected
const isCorrecting = ({ draft, editing }: Row) => editing && isGoal(draft)

// A draft on its line: what it is, what it says, and its three actions (« Garder » alone when it
// is the only one: the foot's button keeps it)
const DraftItem = (
  h: Html.H<SayMessage>,
  row: Row,
  options: { readonly at: number; readonly pending: boolean; readonly alone: boolean }
) => {
  const { key, draft, editing } = row
  const look = KIND_LOOK[draft.kind]
  return h.li
    .key(String(key))
    .class('draft')
    .attr('data-place', look.place)
    .attr('aria-labelledby', `say-draft-${key}`)
    .children(
      h.span
        .class('draft-kind')
        .children(
          Icon(h, look.icon, 16),
          h.span
            .attr('id', `say-draft-${key}`)
            .children(isGoal(draft) ? goalKind(draft) : KIND_LABEL[draft.kind])
        ),
      isGoal(draft)
        ? GoalBody(h, { key, draft, editing }, today(options.at))
        : h.div.class('draft-main').children(DraftMain(h, draft, options.at)),
      h.div.class('draft-side').children(
        !options.alone &&
          !isCorrecting(row) &&
          h.button
            .attrs({ type: 'button' })
            .class('draft-keep')
            .disabled(options.pending)
            .on('click', SayBoxMessage.ClickedKeep({ key }))
            .children('Garder'),
        h.button
          .ref(Edit.at(String(key)))
          .attrs({ type: 'button', 'aria-label': 'Modifier', 'aria-expanded': `${editing}` })
          .class('icon-button')
          .disabled(options.pending && !editing)
          .on('click', SayBoxMessage.ClickedEdit({ key }))
          .children(Icon(h, 'pencil', 18)),
        h.button
          .attrs({ type: 'button', 'aria-label': 'Retirer' })
          .class('icon-button')
          .disabled(options.pending)
          .on('click', SayBoxMessage.ClickedDrop({ key }))
          .children(Icon(h, 'x', 18))
      ),
      editing &&
        !isGoal(draft) &&
        h.div.class('draft-edit').children(DraftEdit(h, key, draft, options.at)),
      row.error !== null && h.p.class('error').attr('role', 'alert').children(row.error)
    )
}

const Dropped = (h: Html.H<SayMessage>, dropped: ReadonlyArray<string>) =>
  Arr.isReadonlyArrayNonEmpty(dropped) &&
  h.div
    .class('say-dropped')
    .children(
      h.p.class('note').children('Pas repris'),
      h.ul.children(Arr.map(dropped, (reason, index) => h.li.key(String(index)).children(reason)))
    )

// Not while a draft is being kept: what comes back of it has to find its drafts
const Again = (h: Html.H<SayMessage>, pending: boolean) =>
  h.button
    .attrs({ type: 'button' })
    .class('secondary')
    .disabled(pending)
    .on('click', SayBoxMessage.ClickedNewSay())
    .children('Dire autre chose')

const AsIsButton = (h: Html.H<SayMessage>, disabled: boolean) =>
  h.button
    .attrs({ type: 'button' })
    .class('secondary')
    .disabled(disabled)
    .on('click', SayBoxMessage.ClickedKeepAsIs())
    .children('Garder tel quel dans la mémoire')

// What came of what was said: its drafts, the way back to the last one taken away, or nothing
const Drafts = (
  h: Html.H<SayMessage>,
  { rows, taken, at }: Extract<State, { _tag: 'Sorted' }>,
  pending: boolean
) => {
  if (Arr.isReadonlyArrayNonEmpty(rows)) {
    const alone = rows.length === 1
    return [
      h.p.class('say-count').children(`${plural(rows.length, 'brouillon')} à relire`),
      h.ul
        .class('drafts')
        .attr('aria-label', 'À garder')
        .children(Arr.map(rows, (row) => DraftItem(h, row, { at, pending, alone }))),
    ]
  }
  return taken === null
    ? h.p.class('say-lead').children('Rien à garder là-dedans.')
    : [
        h.p.class('say-count').children('Brouillon retiré'),
        h.button
          .ref(Restore)
          .attr('type', 'button')
          .class('secondary')
          .on('click', SayBoxMessage.ClickedRestore())
          .children(Icon(h, 'rotate-ccw', 18), 'Rétablir le brouillon'),
      ]
}

// `asIs`: the words that came to nothing can go to the memory as they are
const Sorted = (
  h: Html.H<SayMessage>,
  state: Extract<State, { _tag: 'Sorted' }>,
  options: { readonly pending: boolean; readonly asIs: boolean }
) => {
  const { pending } = options
  const { said, rows, taken } = state
  const alone = rows.length === 1
  return [
    h.div
      .class('say-body')
      .children(
        Str.isNonEmpty(said) && h.p.class('say-told').children(`«\u00A0${said}\u00A0»`),
        state.answer !== null && h.p.class('answer').children(unbroken(state.answer)),
        Drafts(h, state, pending),
        Dropped(h, state.dropped)
      ),
    h.div.class('say-foot').children(
      Arr.isReadonlyArrayNonEmpty(rows) &&
        !Arr.some(rows, isCorrecting) &&
        h.button
          .attrs({ type: 'button' })
          .class('primary')
          .disabled(pending)
          .on('click', SayBoxMessage.ClickedKeepAll())
          .children(alone ? 'Garder' : 'Tout garder'),
      taken !== null &&
        h.button
          .attrs({ type: 'button' })
          .class('primary')
          .on('click', SayBoxMessage.ClickedClose())
          .children('Fermer'),
      options.asIs && !Arr.isReadonlyArrayNonEmpty(rows) && AsIsButton(h, pending),
      Again(h, pending)
    ),
  ]
}

// --- The field

interface Box {
  readonly assistant: boolean
  readonly features: ReadonlyArray<Feature>
  // Something of « À mon sujet » goes with a question (Profile.told('answers'))
  readonly about: boolean
}

const PHOTO_INPUT = 'say-file'

// What one can say, for an empty field: a tap writes it, to send or to change
const examplesOf = (box: Box): ReadonlyArray<string> => {
  const on = partsOn(box.features)
  return [
    ...(box.assistant && on('nutrition') ? ['deux œufs et une tartine ce matin'] : []),
    ...(on('memory') ? ['rappeler le garage lundi matin'] : []),
    ...(box.assistant ? ['je peux courir ce soir ?'] : []),
  ]
}

// What the empty field says first: what it takes, or why Claude does not read it
const leadOf = (box: Box) => {
  if (box.assistant) {
    return 'Un repas, un café, une chose à ne pas oublier, une question. Écris comme ça vient, je range.'
  }
  return Arr.contains(box.features, 'memory') ? NO_CLAUDE : NOTHING_KEEPS
}

const Examples = (h: Html.H<SayMessage>, box: Box) =>
  Arr.isReadonlyArrayNonEmpty(examplesOf(box)) &&
  h.ul
    .class('say-examples')
    .attr('aria-label', 'Par exemple')
    .children(
      Arr.map(examplesOf(box), (example) =>
        h.li.key(example).children(
          h.button
            .attrs({ type: 'button' })
            .on('click', SayBoxMessage.UpdatedText({ text: example }))
            .children(`«\u00A0${example}\u00A0»`)
        )
      )
    )

// What can be said without typing, while the field is empty: only the parts on
const Shortcuts = (h: Html.H<SayMessage>, box: Box, pending: boolean) => {
  const on = partsOn(box.features)
  return h.div.class('say-shortcuts').children(
    box.assistant &&
      on('nutrition') &&
      h.label
        .attr('for', PHOTO_INPUT)
        .attr('data-place', 'meals')
        .children(Icon(h, 'camera', 18), 'Photo d’un repas'),
    on('caffeine') &&
      h.button
        .attrs({ type: 'button' })
        .attr('data-place', 'meals')
        .disabled(pending)
        .on('click', SayBoxMessage.ClickedUsualCoffee())
        .children(Icon(h, 'coffee', 18), `Un ${Str.toLowerCase(DRINKS[USUAL_DRINK].label)}`),
    on('body') &&
      h.a
        .attr('href', AppRoute.Body.href())
        .attr('data-place', 'health')
        .on('click', SayBoxMessage.ToggledBox({ open: false }))
        .children(Icon(h, 'person-standing', 18), 'Une douleur'),
    on('blood') &&
      h.a
        .attr('href', AppRoute.Blood.href())
        .attr('data-place', 'health')
        .on('click', SayBoxMessage.ToggledBox({ open: false }))
        .children(Icon(h, 'test-tube', 18), 'Une prise de sang')
  )
}

const PhotoControl = (h: Html.H<SayMessage>, photo: Model['photo']) => [
  h.label.class('say-photo').children(
    photo === null
      ? [Icon(h, 'camera', 20), h.span.class('sr-only').children('Photo')]
      : h.img.attrs({ src: photo.thumbnail, alt: 'Ta photo' }),
    h.input
      .attrs({ type: 'file', accept: 'image/*', id: PHOTO_INPUT })
      .class('sr-only')
      .value('')
      .on('change', ({ files }) => SayBoxMessage.ChoseFiles({ files }))
  ),
  photo !== null &&
    h.button
      .attrs({ type: 'button', 'aria-label': 'Retirer la photo' })
      .class('icon-button')
      .on('click', SayBoxMessage.ClickedRemovePhoto())
      .children(Icon(h, 'x', 18)),
]

const NO_CLAUDE = 'Claude ne lit pas ici. Ce que tu écris va tel quel dans ta mémoire.'
const NOTHING_KEEPS =
  'Claude ne lit pas ici et la Mémoire est éteinte. Rien ne se garde depuis ce champ.'

// The field's hint: with a photo, the word it may want (how much, which meal)
const placeholderOf = (box: Box, photo: boolean) => {
  if (!box.assistant) {
    return 'Écris ici'
  }
  return photo ? 'Un mot si tu veux, « 60 g au dîner »' : 'Écris ici, ou prends une photo'
}

const sendLabel = (box: Box, failed: boolean) => {
  if (!box.assistant) {
    return 'Garder dans la mémoire'
  }
  return failed ? 'Réessayer' : 'Envoyer'
}

const Field = (h: Html.H<SayMessage>, model: Model, box: Box) => {
  const memory = Arr.contains(box.features, 'memory')
  const empty = Str.trim(model.text) === '' && model.photo === null
  const send = box.assistant ? SayBoxMessage.SubmittedSay() : SayBoxMessage.ClickedKeepAsIs()
  const failed = model.state._tag === 'Failed' ? model.state.reason : null
  const writable = box.assistant || memory
  return [
    h.div.class('say-body').children(
      empty &&
        failed === null &&
        h.div
          .class('say-start')
          .children(
            h.p.class('say-lead').children(leadOf(box)),
            Examples(h, box),
            Shortcuts(h, box, model.pending)
          ),
      failed !== null &&
        h.p
          .class('say-failed')
          .attr('role', 'alert')
          .children(Icon(h, 'circle-alert', 18), h.span(failed))
    ),
    h.form
      .class('say-form')
      .on('submit', send)
      .children(
        h.div.class('say-compose').children(
          h.textarea
            .class('say-field')
            .attrs({
              'aria-label': 'Dis-moi',
              placeholder: placeholderOf(box, model.photo !== null),
              rows: '2',
              maxlength: '4000',
              enterkeyhint: model.desktop ? 'send' : 'enter',
              autofocus: '',
            })
            .disabled(!writable)
            .value(model.text)
            .on('input', ({ value }) => SayBoxMessage.UpdatedText({ text: value }))
            .on(
              'keydown',
              (key) =>
                key.key === 'Enter' && !key.shift && !key.composing && model.desktop
                  ? send
                  : undefined,
              { preventDefault: true }
            ),
          h.div.class('say-tools').children(
            box.assistant && PhotoControl(h, model.photo),
            writable &&
              h.button
                .attrs({ type: 'submit' })
                .class('primary say-send')
                .disabled(empty || model.pending)
                .children(sendLabel(box, failed !== null), Icon(h, 'arrow-up', 18))
          )
        ),
        failed !== null && memory && AsIsButton(h, model.pending || Str.trim(model.text) === ''),
        box.assistant &&
          h.div.class('say-note').children(
            AskNote(h, {
              assistant: true,
              leaves: leavesOf(model.text, model.photo !== null, box),
              without: NO_CLAUDE,
            })
          )
      ),
  ]
}

const Reading = (h: Html.H<SayMessage>, state: Extract<State, { _tag: 'Reading' }>) => [
  h.div
    .class('say-body')
    .children(
      h.blockquote
        .class('say-said')
        .children(
          state.thumbnail !== null && h.img.attrs({ src: state.thumbnail, alt: 'Ta photo' }),
          Str.isNonEmpty(state.said) && h.p(state.said)
        ),
      h.p.class('say-wait').attr('role', 'status').children('Claude lit…'),
      h.div
        .class('say-ghosts')
        .attr('aria-hidden', 'true')
        .children(h.i.key('1'), h.i.key('2'), h.i.key('3'))
    ),
  h.div
    .class('say-foot')
    .children(
      h.button
        .attrs({ type: 'button' })
        .class('secondary')
        .on('click', SayBoxMessage.ClickedDropReading())
        .children('Laisse tomber')
    ),
]

const Body = (h: Html.H<SayMessage>, model: Model, box: Box) => {
  const { state } = model
  switch (state._tag) {
    case 'Writing':
    case 'Failed': {
      return Field(h, model, box)
    }
    case 'Reading': {
      return Reading(h, state)
    }
    case 'Sorted': {
      return Sorted(h, state, {
        pending: model.pending,
        asIs: Arr.contains(box.features, 'memory') && Str.isNonEmpty(Str.trim(model.text)),
      })
    }
    case 'Answered': {
      return [
        h.div
          .class('say-body')
          .children(
            Str.isNonEmpty(state.said) &&
              h.p.class('say-asked').children(`«\u00A0${state.said}\u00A0»`),
            h.p.class('answer').children(unbroken(state.answer)),
            Dropped(h, state.dropped)
          ),
        h.div.class('say-foot').children(Again(h, model.pending)),
      ]
    }
  }
}

// --- The model's changes

// Back never brings a write or a question in flight with it, nor « Annuler » without its timer
export const restored = (model: Model): Model => ({
  ...model,
  open: false,
  pending: false,
  toast: null,
  state: model.state._tag === 'Reading' ? WRITING : model.state,
})

const boxOf = (read: AsyncResult.AsyncResult<Box, unknown>): Box =>
  AsyncResult.isSuccess(read) ? read.value : { assistant: false, features: [], about: false }

const SayBoxNoDeps = Html.component({
  name: 'SayBox',
  model: ModelJson,
  message: SayBoxMessage,
  queries: { box: { query: GetSayBox, args: () => ({}) } },
  restore: restored,
}).make({
  init: () => ({
    open: false,
    desktop: false,
    text: '',
    photo: null,
    state: WRITING,
    asked: 0,
    next: 0,
    pending: false,
    error: null,
    toast: null,
  }),
  update: ($, message) => {
    const model = $.model
    // What was kept, said by « C’est noté. » with « Annuler » for a while
    const noted = (receipts: ReadonlyArray<Kept>, fields: Partial<Model>) =>
      $.evolve({
        ...fields,
        toast: { id: model.next, receipts, error: null },
        next: model.next + 1,
      }).run(HideToast.make({ toast: model.next }))
    // All kept: the box closes and says so
    const finish = (receipts: ReadonlyArray<Kept>) =>
      noted(receipts, {
        open: false,
        text: '',
        photo: null,
        state: WRITING,
        pending: false,
        error: null,
      })
    const ask = () => {
      const empty = Str.trim(model.text) === '' && model.photo === null
      return empty || model.pending
        ? model
        : $.evolve({
            state: {
              _tag: 'Reading',
              said: Str.trim(model.text),
              thumbnail: model.photo?.thumbnail ?? null,
            },
            asked: model.asked + 1,
            error: null,
          }).run(
            AskSay.make({
              asked: model.asked + 1,
              text: model.text,
              photo: model.photo?.photo ?? null,
              about: boxOf($.queries.box).about,
            })
          )
    }
    const withRow = (key: number, change: (row: Row) => Row) =>
      withRows(model.state, (rows) => Arr.map(rows, (row) => (row.key === key ? change(row) : row)))
    const keepRows = (rows: ReadonlyArray<Row>) => {
      const kept = model.state._tag === 'Sorted' ? model.state.kept : []
      const refused = ({ key, draft }: Row) => {
        const before = Arr.takeWhile(rows, (row) => row.key !== key)
        return unready(draft) ?? secondOf(draft, [...kept, ...Arr.map(before, (row) => row.draft)])
      }
      const ready = Arr.filter(rows, (row) => refused(row) === null)
      const asked = new Set(Arr.map(rows, (row) => row.key))
      const marked = withRows(model.state, (all) =>
        Arr.map(all, (row) =>
          asked.has(row.key) ? { ...row, error: refused(row) ?? row.error } : row
        )
      )
      return model.pending || !Arr.isReadonlyArrayNonEmpty(ready)
        ? $.evolve({ state: marked })
        : $.evolve({ state: marked, pending: true, error: null }).run(
            KeepDrafts.make({ rows: Arr.map(ready, ({ key, draft }) => ({ key, draft })) })
          )
    }
    return SayBoxMessage.match(message, {
      ToggledBox: ({ open }) => $.evolve({ open }),
      PressedOpen: () => $.evolve({ open: true }),
      ChangedPointer: ({ desktop }) => $.evolve({ desktop }),
      UpdatedText: ({ text }) => $.evolve({ text }),
      ChoseFiles: ({ files }) => {
        const [file] = files
        return file === undefined
          ? model
          : $.evolve({ error: null }).run(PreparePhoto.make({ file }))
      },
      ReadyPhoto: (photo) => $.evolve({ photo }),
      ClickedRemovePhoto: () => $.evolve({ photo: null }),
      SubmittedSay: ask,
      ClickedDropReading: () => $.evolve({ state: WRITING, asked: model.asked + 1 }),
      SortedSaid: ({ asked, drafts, answer, dropped, at }) => {
        if (asked !== model.asked) {
          return model
        }
        // Nothing came of it: the words stay, to keep as they are or to say again
        const empty = answer === null && !Arr.isReadonlyArrayNonEmpty(drafts)
        const said = model.state._tag === 'Reading' && !empty ? model.state.said : ''
        const state: State =
          answer !== null && !Arr.isReadonlyArrayNonEmpty(drafts)
            ? { _tag: 'Answered', said, answer, dropped }
            : {
                _tag: 'Sorted',
                said,
                rows: rowsOf(drafts, model.next),
                taken: null,
                answer,
                dropped,
                at,
                kept: [],
              }
        return $.evolve({
          state,
          ...(empty ? {} : { text: '', photo: null }),
          next: model.next + drafts.length,
        })
      },
      FailedSay: ({ asked, reason }) =>
        asked === model.asked ? $.evolve({ state: { _tag: 'Failed', reason } }) : model,
      ClickedKeepAsIs: () =>
        model.pending || Str.trim(model.text) === ''
          ? model
          : $.evolve({ pending: true, error: null }).run(KeepAsIs.make({ text: model.text })),
      KeptAsIs: ({ receipt }) => finish([receipt]),
      ClickedUsualCoffee: () =>
        model.pending
          ? model
          : $.evolve({ pending: true, error: null }).run(
              LogCaffeine.make({ kind: USUAL_DRINK }).pipe(
                Command.match({
                  onSuccess: (intake) =>
                    SayBoxMessage.KeptAsIs({ receipt: { kind: 'coffee', time: intake.time } }),
                  onFailure: (error) => SayBoxMessage.FailedWrite({ reason: failureOf(error) }),
                })
              )
            ),
      ClickedKeep: ({ key }) => keepRows(Arr.filter(rowsIn(model.state), (row) => row.key === key)),
      ClickedKeepAll: () => keepRows(rowsIn(model.state)),
      ClickedDrop: ({ key }) => {
        const { state } = model
        if (model.pending || state._tag !== 'Sorted') {
          return model
        }
        const rows = Arr.filter(state.rows, (row) => row.key !== key)
        const taken = Arr.findFirst(state.rows, (row) => row.key === key)
        if (Option.isNone(taken) || Arr.isReadonlyArrayNonEmpty(rows)) {
          return $.evolve({ state: { ...state, rows } })
        }
        return Arr.isReadonlyArrayNonEmpty(state.kept)
          ? finish(state.kept)
          : $.evolve({
              state: { ...state, rows, taken: { ...taken.value, editing: false } },
            }).run(focusRestore)
      },
      ClickedRestore: () => {
        const { state } = model
        return state._tag === 'Sorted' && state.taken !== null
          ? $.evolve({ state: { ...state, rows: [state.taken], taken: null } }).run(
              focusEdit(state.taken.key)
            )
          : model
      },
      ClickedClose: () => $.evolve({ open: false, state: WRITING, error: null }),
      ClickedEdit: ({ key }) => {
        const closes = Arr.some(rowsIn(model.state), (row) => row.key === key && row.editing)
        return $.evolve({
          state: withRow(key, (row) => ({ ...row, editing: !row.editing })),
        }).run(...(closes ? [focusEdit(key)] : []))
      },
      EditedDraft: ({ key, draft }) =>
        $.evolve({ state: withRow(key, (row) => ({ ...row, draft, error: null })) }),
      CorrectedDraft: ({ key, draft }) =>
        $.evolve({
          state: withRow(key, (row) => ({ ...row, draft, editing: false, error: null })),
        }).run(focusEdit(key)),
      KeptDrafts: ({ kept, failed }) => {
        // The drafts are never left while one is being kept
        if (model.state._tag !== 'Sorted') {
          return $.evolve({ pending: false })
        }
        const keys = new Set(Arr.map(kept, (one) => one.key))
        const reasons = new Map(Arr.map(failed, (one) => [one.key, one.reason] as const))
        const rows = Arr.flatMap(model.state.rows, (row): ReadonlyArray<Row> =>
          keys.has(row.key) ? [] : [{ ...row, error: reasons.get(row.key) ?? row.error }]
        )
        const receipts = [...model.state.kept, ...Arr.map(kept, (one) => one.receipt)]
        return Arr.isReadonlyArrayNonEmpty(rows)
          ? $.evolve({ pending: false, state: { ...model.state, rows, kept: receipts } })
          : finish(receipts)
      },
      FailedWrite: ({ reason }) => $.evolve({ pending: false, error: reason }),
      ClickedUndo: () =>
        model.toast === null || model.pending
          ? model
          : $.evolve({ pending: true }).run(UndoKept.make({ receipts: model.toast.receipts })),
      SucceededUndo: () => $.evolve({ pending: false, toast: null }),
      // Its own toast: the one that asked may be gone since
      FailedUndo: ({ receipts, reason }) =>
        $.evolve({
          pending: false,
          toast: { id: model.next, receipts, error: reason },
          next: model.next + 1,
        }),
      ExpiredToast: ({ toast }) =>
        model.toast?.id === toast && model.toast.error === null ? $.evolve({ toast: null }) : model,
      // What was kept of the drafts left keeps its « Annuler »
      ClickedNewSay: () => {
        if (model.pending) {
          return model
        }
        return model.state._tag === 'Sorted' && Arr.isReadonlyArrayNonEmpty(model.state.kept)
          ? noted(model.state.kept, { state: WRITING, error: null })
          : $.evolve({ state: WRITING, error: null })
      },
    })
  },
  subscriptions: () => [
    HtmlSubscription.keySequences([
      { key: '/', message: SayBoxMessage.PressedOpen() },
      { key: 'k', mod: true, message: SayBoxMessage.PressedOpen() },
    ]),
    HtmlSubscription.onMediaQuery('(hover: hover) and (pointer: fine)', (desktop) =>
      SayBoxMessage.ChangedPointer({ desktop })
    ),
  ],
  view: (h, model) => {
    const box = boxOf(h.queries.box)
    return h.div(
      h.div
        .attrs({ id: 'say', role: 'dialog', 'aria-labelledby': 'say-title' })
        .class('say')
        .attr('data-state', model.state._tag)
        .popover('auto', model.open)
        .on('toggle', ({ open }) => SayBoxMessage.ToggledBox({ open }))
        .onMount(StandOnKeyboard().pipe(Mount.map(() => Component.noop)))
        .children(
          h.div.class('say-head').children(
            h.h2.attr('id', 'say-title').children('Dis-moi'),
            h.button
              .attrs({
                type: 'button',
                popovertarget: 'say',
                popovertargetaction: 'hide',
                'aria-label': 'Fermer',
              })
              .class('icon-button')
              .children(Icon(h, 'x', 20))
          ),
          Body(h, model, box),
          model.error !== null && h.p.class('error').attr('role', 'alert').children(model.error)
        ),
      // The live region is always there, so that what comes in is read out; the toast only while
      // it speaks, so that no empty status stands in the page
      h.div.attrs({ 'aria-live': 'polite', 'aria-atomic': 'true' }).children(
        model.toast !== null &&
          h.div
            .class('toast', model.toast.error === null && 'timed')
            .attr('role', 'status')
            // How long « Annuler » lasts, burnt down by a line at its foot (motion.css)
            .style({ '--stays': `${TOAST_MS}ms` })
            .children(
              h.span(model.toast.error ?? 'C’est noté.'),
              h.button
                .attrs({ type: 'button' })
                .disabled(model.pending)
                .on('click', SayBoxMessage.ClickedUndo())
                .children(model.toast.error === null ? 'Annuler' : 'Réessayer d’annuler')
            )
      )
    )
  },
})

export const SayBox = SayBoxNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      GetSayBox.layer,
      AskSay.layer,
      PreparePhoto.layer,
      KeepDrafts.layer,
      KeepAsIs.layer,
      UndoKept.layer,
      LogCaffeine.layer
    )
  )
)
