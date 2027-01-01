import {
  Array as Arr,
  Equal,
  Number as Num,
  Option,
  Order,
  Record as Rec,
  Result,
  Schema,
  String as Str,
  Struct,
} from 'effect'
import { Command, Component, Head, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { fullDate, quoted } from '../../format.ts'
import { fieldNumber, typedNumber } from '../../numbers.ts'
import { CM, entryOn, PARTS } from '../../nutrition/measure.ts'
import type { Change, Entry, MeasurementsView, Part } from '../../nutrition/measure.ts'
import { held } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import { GoTo, Leave } from '../leave.ts'
import { AppRoute } from '../routes.ts'
import { failureOf } from '../rpc.ts'
import { FormEnd, FormField, FormSend, PageHead } from '../sub-page.ts'

import { SaveMeasurements } from './commands.ts'
import { EraseSheet } from './erase-sheet.ts'
import { eraseWords, PART_NAMES } from './measure-words.ts'
import { dateSaid } from './words.ts'

// A day's sheet (styles/plate.css): its date, then the eight parts, with that day's own values once it has
// some. What was touched alone is sent, laid over the sheet as it is then. Under it, the way to erase the
// sheet, asked in its place

export type TypedSheet = Partial<Readonly<Record<Part, string>>>

const FieldJson = Schema.Literals(['day', ...PARTS])
type Field = typeof FieldJson.Type

// A sheet is of a day that has come
const hasCome = (date: string, today: string) => date !== '' && date <= today

// What a sheet as typed changes of its day's, or the first thing wrong with it: its date, a value from the
// top, then that nothing would be left
export const sheetTyped = (
  { day, typed }: { readonly day: string; readonly typed: TypedSheet },
  { days, today }: Pick<MeasurementsView, 'days' | 'today'>
): Result.Result<Change, { readonly field: Field; readonly words: string }> => {
  if (!hasCome(day, today)) {
    return Result.fail({
      field: 'day',
      words: `Choisis une date au plus tard le ${fullDate(today)}.`,
    })
  }
  const values = Arr.flatMap(PARTS, (part) => {
    const text = typed[part]
    return text === undefined
      ? []
      : [{ part, cm: Str.trim(text) === '' ? null : (typedNumber(text) ?? Number.NaN) }]
  })
  const wrong = Arr.findFirst(values, ({ cm }) => cm !== null && !Num.between(cm, CM))
  if (Option.isSome(wrong)) {
    return Result.fail({
      field: wrong.value.part,
      words: `Saisis une valeur entre ${CM.minimum} et ${CM.maximum} cm.`,
    })
  }
  const change: Change = Rec.fromEntries(Arr.map(values, ({ part, cm }) => [part, cm]))
  const sheet = entryOn(days, day)
  const laid = { ...sheet, ...change }
  return Arr.some(PARTS, (part) => typeof laid[part] === 'number')
    ? Result.succeed(change)
    : Result.fail({
        field: 'waist',
        words:
          sheet === null
            ? 'Indique au moins une mesure.'
            : `Utilise ${quoted(eraseWords(day, today))} pour retirer toute la fiche.`,
      })
}

const StageJson = UiSchema.TaggedEnum({
  Typing: {},
  Wrong: { field: FieldJson, words: Schema.String },
  // Sent with nothing changed of its day's sheet, while the draft is aside
  Unchanged: {},
  // On its way, until the next page shows
  Sending: {},
  Refused: { words: Schema.String },
  // By « Annuler »
  Left: {},
  // Whether to erase the sheet of the day
  Erasing: { was: Json<Entry>() },
})
type Stage = typeof StageJson.Type

const ModelJson = Schema.Struct({
  // The date as it is typed. Null, the day it opens on: today, whatever that becomes until something is pressed
  date: Schema.NullOr(Schema.String),
  // The day on screen at the last press, and whether it showed the draft: what was typed, and not saved yet
  day: Schema.String,
  draft: Json<TypedSheet>(),
  isDraftHere: Schema.Boolean,
  stage: StageJson,
})
type Model = typeof ModelJson.Type

const OPENED: Model = {
  date: null,
  day: '',
  draft: {},
  isDraftHere: false,
  stage: StageJson.Typing(),
}

const MeasureFormProps = Schema.Struct({
  route: AppRoute.subset(['MeasureForm']),
  view: Json<MeasurementsView>(),
})

// The form over the sheets as they are now, its day's own, and what was typed over it. The day is the date's
// once that one has come, until then the one on screen. The draft stays on the day it was typed for, and
// follows the date to one without a sheet
const formNow = (model: Model, { route, view: { days, today } }: typeof MeasureFormProps.Type) => {
  const date = model.date ?? Order.min(Order.String)(route.search.day ?? today, today)
  const day = hasCome(date, today) ? date : model.day
  const sheet = entryOn(days, day)
  const isDraftHere = sheet === null || (model.isDraftHere && day === model.day)
  const isBlank = (part: Part) => Str.trim(model.draft[part] ?? '') === ''
  // Left empty where the sheet has nothing, a field is as it was
  const isUntouched = (part: Part) => sheet?.[part] === undefined && isBlank(part)
  const draft: TypedSheet = Struct.omit(model.draft, Arr.filter(PARTS, isUntouched))
  return {
    form: { ...model, date, day, draft, isDraftHere },
    sheet,
    // A day that has its own sheet shows its own values
    typed: isDraftHere ? draft : {},
    // Waiting for a day without a sheet, where blanks alone would show nothing
    isDraftAside: !isDraftHere && !Arr.every(PARTS, isBlank),
  }
}

const MeasureMessage = UiSchema.TaggedEnum({
  ChoseDate: { date: Schema.String },
  Typed: { part: Schema.Literals(PARTS), value: Schema.String },
  Submitted: {},
  PressedCancel: {},
  Saved: {},
  Failed: { reason: Schema.String },
  PressedErase: {},
  KeptSheet: {},
})

const DayField = Html.ref('DayField', 'input')
const PartField = Html.ref('PartField', 'input')
const Erase = Html.ref('Erase', 'button')
const Waiting = Html.ref('Waiting', 'div')
const silent = () => Component.noop
const focusField = (field: Field) =>
  HtmlCommand.focus(field === 'day' ? DayField : PartField.at(field), silent)

// What is said under the buttons, where a phone's edge may hide it
const showWaiting = [
  HtmlCommand.focus(FormSend, silent, { preventScroll: true }),
  HtmlCommand.scrollIntoView(Waiting, silent, { block: 'nearest' }),
]
// That the sheet of a day is as it was, and the draft not saved. There from the start: a screen reader says
// what comes into it, not what it is mounted with
const DraftWaiting = (h: Html.H<typeof MeasureMessage.Type>, unchanged: string | null) =>
  h.div
    .key('waiting')
    .ref(Waiting)
    .class(unchanged === null ? 'sr-only' : 'plate-wait')
    .attr('role', 'status')
    .children(
      unchanged !== null && [
        Icon(h, 'info', 18),
        h.div.children(
          h.strong.children(`Fiche du ${unchanged} inchangée.`),
          h.p
            .class('note')
            .children(
              'Ta saisie n’est pas enregistrée. Choisis un jour sans fiche pour la retrouver.'
            )
        ),
      ]
    )

const titleOf = (stage: Stage) => (stage._tag === 'Erasing' ? 'Mensurations' : 'Noter les mesures')

export const MeasureForm = Html.component({
  name: 'MeasureForm',
  props: MeasureFormProps,
  model: ModelJson,
  message: MeasureMessage,
  // Back brings what was typed, ready to be sent again, but what « Annuler » gave up
  restore: (model) =>
    model.stage._tag === 'Left' ? OPENED : { ...model, stage: StageJson.Typing() },
}).make({
  init: () => OPENED,
  update: ($, message) => {
    const { route, view } = $.props
    const { form, sheet, typed, isDraftAside } = formNow($.model, $.props)
    // While it is on its way, only what it answers changes anything
    if (form.stage._tag === 'Sending' && !Arr.contains(['Saved', 'Failed'], message._tag)) {
      return $.model
    }
    // What is pressed or typed is so on the form as it is shown
    const at = (stage: Stage, change: Partial<Model> = {}) =>
      $.set(formNow({ ...form, ...change, stage }, $.props).form)
    const leave = Leave.make({ from: route, to: AppRoute.Measurements.href() }).pipe(Command.asNoop)
    return MeasureMessage.match(message, {
      ChoseDate: ({ date }) => at(StageJson.Typing(), { date }),
      Typed: ({ part, value }) =>
        at(StageJson.Typing(), { draft: { ...typed, [part]: value }, isDraftHere: true }),
      Submitted: () =>
        Result.match(sheetTyped({ day: form.date, typed }, view), {
          onFailure: ({ field, words }) =>
            at(StageJson.Wrong({ field, words })).run(focusField(field)),
          onSuccess: (change) => {
            if (!Equal.equals(change, {})) {
              return at(StageJson.Sending()).run(
                SaveMeasurements.make({ day: form.date, change }).pipe(
                  Command.match({
                    onSuccess: () => MeasureMessage.Saved(),
                    onFailure: (error) => MeasureMessage.Failed({ reason: failureOf(error) }),
                  })
                )
              )
            }
            // Left as it was: nothing to write
            return isDraftAside ? at(StageJson.Unchanged()).run(...showWaiting) : $.run(leave)
          },
        }),
      PressedCancel: () => at(StageJson.Left()).run(leave),
      Saved: () =>
        $.run(
          GoTo.make({ to: AppRoute.Measurements.href({ search: { said: 'saved' } }) }).pipe(
            Command.asNoop
          )
        ),
      Failed: ({ reason }) => at(StageJson.Refused({ words: reason })),
      PressedErase: () => (sheet === null ? $.model : at(StageJson.Erasing({ was: sheet }))),
      KeptSheet: () => at(StageJson.Typing()).run(HtmlCommand.focus(Erase, silent)),
    })
  },
  head: ({ model }) => [Head.title(titleOf(model.stage))],
  view: (h, model) => {
    const { today } = h.props.view
    const { form, sheet, typed, isDraftAside } = formNow(model, h.props)
    const { date, day, stage } = form
    const head = PageHead(h, titleOf(stage), 'Une seule fiche par jour')
    if (stage._tag === 'Erasing') {
      return h.div.children(
        head,
        EraseSheet(h, {
          key: 'erase',
          props: { was: stage.was, today },
          onEmit: { Left: () => MeasureMessage.KeptSheet() },
        })
      )
    }
    const isHeld = stage._tag === 'Sending'
    const isWrong = (field: Field) => stage._tag === 'Wrong' && stage.field === field
    return h.div.children(
      head,
      h.form
        .key('form')
        .class('card plate-form plate-slim')
        .attr('novalidate', '')
        .on('submit', MeasureMessage.Submitted())
        .children(
          FormField(h, {
            label: 'Jour',
            value: date,
            ref: DayField,
            attrs: { type: 'date', max: today },
            isHeld,
            isWrong: isWrong('day'),
            typed: (value) => MeasureMessage.ChoseDate({ date: value }),
          }),
          h.p.class('kicker').children('En centimètres'),
          h.p.class('note').children('Renseigne seulement les mesures que tu as prises.'),
          h.div.class('dose-fields').children(
            Arr.map(PARTS, (part) =>
              FormField(h, {
                label: PART_NAMES[part],
                value: typed[part] ?? fieldNumber(sheet?.[part] ?? null),
                ref: PartField.at(part),
                attrs: { inputmode: 'decimal' },
                isHeld,
                isWrong: isWrong(part),
                typed: (value) => MeasureMessage.Typed({ part, value }),
              })
            )
          ),
          FormEnd(h, {
            words: 'Enregistrer',
            icon: 'check',
            isHeld,
            error: stage._tag === 'Wrong' || stage._tag === 'Refused' ? stage.words : null,
            left: MeasureMessage.PressedCancel(),
          }),
          DraftWaiting(h, stage._tag === 'Unchanged' && isDraftAside ? dateSaid(day, today) : null),
          sheet !== null &&
            h.div
              .key('erase')
              .class('plate-rule')
              .children(
                h.button
                  .ref(Erase)
                  .attrs({ type: 'button', 'aria-disabled': held(isHeld) })
                  .class('link')
                  .on('click', MeasureMessage.PressedErase())
                  .children(Icon(h, 'trash-2', 18), eraseWords(day, today))
              )
        )
    )
  },
})
