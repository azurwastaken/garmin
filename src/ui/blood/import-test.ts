import { Array as Arr, Effect, Equal, Layer, Option, Result, Schema, String as Str } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { filesChosen } from '../../assistant/attachment.ts'
import { foldedName, MAX_MARKERS, markerTyped, ReadLineJson } from '../../blood/analysis.ts'
import type { BloodMarker, TypedMarker } from '../../blood/analysis.ts'
import { MARKER_KEYS, MARKERS } from '../../blood/markers.ts'
import { isDay } from '../../days.ts'
import { shortDate, withYear } from '../../format.ts'
import { AskNote } from '../assistant/ask-note.ts'
import { attachmentOf } from '../assistant/photo.ts'
import { RevealPanel } from '../body/reveal-panel.ts'
import { AppRoute } from '../routes.ts'
import { Api, failureOf } from '../rpc.ts'

import { REFETCH_BUDGET, SaveBlood } from './writes.ts'

// A lab's report added on /bilans: Claude copies its lines, the user checks each one (its value,
// and behind « Corriger » its name, its marker, its unit and its bounds) and its day, then saves.
// One test is one day: lines read later join the list, each once, when their document is of that
// day; nothing read erases what was typed.

// A photo of a report is made this small before it leaves: its small print still reads
const PHOTO_EDGE = 2576

const Field = Schema.Literals(['name', 'value', 'unit', 'low', 'high'])
type FieldName = typeof Field.Type

const MarkerKey = Schema.Literals(MARKER_KEYS)
const Qualifier = Schema.NullOr(Schema.Literals(['<', '>']))

const TypedJson = Schema.Struct({
  name: Schema.String,
  value: Schema.String,
  unit: Schema.String,
  low: Schema.String,
  high: Schema.String,
  marker: Schema.NullOr(MarkerKey),
  qualifier: Qualifier,
})

const LineJson = Schema.Struct({ key: Schema.Finite, fields: TypedJson })
type Line = typeof LineJson.Type

const ImportMessage = UiSchema.TaggedEnum({
  ChoseFiles: { files: Schema.Array(Schema.instanceOf(File)) },
  ReadReport: {
    day: Schema.NullOr(Schema.String),
    markers: Schema.Array(ReadLineJson),
    unread: Schema.Array(Schema.String),
  },
  FailedRead: { reason: Schema.String },
  UpdatedDay: { day: Schema.String },
  UpdatedLine: { key: Schema.Finite, field: Field, value: Schema.String },
  SelectedMarker: { key: Schema.Finite, marker: Schema.NullOr(MarkerKey) },
  SelectedQualifier: { key: Schema.Finite, qualifier: Qualifier },
  ClickedRemove: { key: Schema.Finite },
  Submitted: {},
  Saved: { day: Schema.String },
  FailedSave: { reason: Schema.String },
})
type Message = typeof ImportMessage.Type

// The files made ready and read by Claude on the server: nothing is saved
class ReadReport extends Command.Service<ReadReport>()('blood/ReadReport', {
  args: { files: Schema.Array(Schema.instanceOf(File)) },
  success: ImportMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api
      return ({ files }) =>
        Effect.forEach(files, (file) => attachmentOf(file, PHOTO_EDGE)).pipe(
          Effect.flatMap((attachments) => {
            const chosen = filesChosen(attachments)
            return Result.isFailure(chosen)
              ? Effect.succeed<Message>(ImportMessage.FailedRead({ reason: chosen.failure }))
              : Effect.map(api.ReadBlood({ files: chosen.success }), (answer): Message =>
                  ImportMessage.ReadReport(answer)
                )
          }),
          Effect.catch((error) =>
            Effect.succeed(
              ImportMessage.FailedRead({
                reason: error._tag === 'PhotoError' ? error.message : failureOf(error),
              })
            )
          )
        )
    })
  )
}

const NOTHING_READ = 'Aucune analyse lue dans ce document.'
const NOTHING_NEW = 'Ces lignes sont déjà dans la liste.'

// A number as the field shows it: « 14,1 »
const written = (value: number | null) =>
  value === null ? '' : Str.replace('.', ',')(String(value))

const typedOf = (line: BloodMarker): TypedMarker => ({
  name: line.name,
  value: written(line.value),
  unit: line.unit,
  low: written(line.low),
  high: written(line.high),
  marker: line.marker,
  qualifier: line.qualifier,
})

const boundsOf = (lower: string, upper: string) => {
  if (lower !== '' && upper !== '') {
    return `bornes ${lower} à ${upper}`
  }
  if (lower !== '') {
    return `borne basse ${lower}`
  }
  return upper === '' ? '' : `borne haute ${upper}`
}

// Under the line's name, the marker it was taken for when that is not its name, then its unit and
// its bounds: « CRP, mg/L, borne haute 5 », « Autre analyse, fL, bornes 80 à 100 », « g/dL, bornes
// 13 à 17 »
const detailOf = ({ name, marker, unit, low, high }: TypedMarker) => {
  const taken = marker === null ? 'Autre analyse' : MARKERS[marker].label
  return Arr.join(
    Arr.filter(
      [
        foldedName(taken) === foldedName(name) ? '' : taken,
        Str.trim(unit),
        boundsOf(Str.trim(low), Str.trim(high)),
      ],
      (part) => part !== ''
    ),
    ', '
  )
}

const QUALIFIERS = [
  { value: '', label: 'exacte' },
  { value: '<', label: 'inférieure à (<)' },
  { value: '>', label: 'supérieure à (>)' },
] as const

const markerOf = (value: string) =>
  Option.getOrNull(Arr.findFirst(MARKER_KEYS, (key) => key === value))

const qualifierOf = (value: string) => (value === '<' || value === '>' ? value : null)

const TextField = (
  h: Html.H<Message>,
  label: string,
  value: string,
  attributes: Record<string, string>,
  held: boolean,
  changed: (value: string) => Message
) =>
  h.label(
    label,
    h.input
      .attrs(attributes)
      .value(value)
      .disabled(held)
      .on('input', ({ value: typed }) => changed(typed))
  )

const CheckLine = (h: Html.H<Message>, line: Line, held: boolean) => {
  const { key, fields } = line
  const changed = (field: FieldName) => (value: string) =>
    ImportMessage.UpdatedLine({ key, field, value })
  const detail = detailOf(fields)
  return h.li.key(String(key)).children(
    h.div.class('line-main').children(fields.name, detail !== '' && h.small(detail)),
    h.div.class('line-side').children(
      fields.qualifier,
      h.input
        .attrs({ inputmode: 'decimal', 'aria-label': fields.name })
        .value(fields.value)
        .disabled(held)
        .on('input', ({ value }) => ImportMessage.UpdatedLine({ key, field: 'value', value })),
      h.button
        .attrs({ type: 'button', 'aria-label': `Retirer : ${fields.name}` })
        .class('secondary')
        .disabled(held)
        .on('click', ImportMessage.ClickedRemove({ key }))
        .children('Retirer')
    ),
    h.details.class('line-more').children(
      h.summary('Corriger'),
      h.div.class('line-edit').children(
        TextField(h, 'Nom', fields.name, { maxlength: '120' }, held, changed('name')),
        h.label(
          'C’est',
          h.select
            .value(fields.marker ?? '')
            .disabled(held)
            .on('change', ({ value }) =>
              ImportMessage.SelectedMarker({ key, marker: markerOf(value) })
            )
            .children(
              Arr.map(MARKER_KEYS, (marker) =>
                h.option.key(marker).attr('value', marker).children(MARKERS[marker].label)
              ),
              h.option.key('other').attr('value', '').children('Autre analyse')
            )
        ),
        h.label(
          'Valeur',
          h.select
            .value(fields.qualifier ?? '')
            .disabled(held)
            .on('change', ({ value }) =>
              ImportMessage.SelectedQualifier({ key, qualifier: qualifierOf(value) })
            )
            .children(
              Arr.map(QUALIFIERS, ({ value, label }) =>
                h.option.key(label).attr('value', value).children(label)
              )
            )
        ),
        TextField(h, 'Unité', fields.unit, { maxlength: '30' }, held, changed('unit')),
        TextField(h, 'Borne basse', fields.low, { inputmode: 'decimal' }, held, changed('low')),
        TextField(h, 'Borne haute', fields.high, { inputmode: 'decimal' }, held, changed('high'))
      )
    )
  )
}

const ImportModel = Schema.Struct({
  reading: Schema.Boolean,
  pending: Schema.Boolean,
  readError: Schema.NullOr(Schema.String),
  saveError: Schema.NullOr(Schema.String),
  // The day drawn, as typed or as Claude read it into an empty field
  day: Schema.String,
  lines: Schema.Array(LineJson),
  next: Schema.Finite,
  // What the report holds that is not a number
  unread: Schema.Array(Schema.String),
  // The day of the test just saved
  saved: Schema.NullOr(Schema.String),
})
type Model = typeof ImportModel.Type

// The day and the lines read, each held while it is sent; the day also while Claude may fill it
const Check = (h: Html.H<Message>, model: Model, today: string) => [
  h.label(
    'Prélevé le',
    h.input
      .attrs({ type: 'date', max: today })
      .value(model.day)
      .disabled(model.reading || model.pending)
      .on('input', ({ value }) => ImportMessage.UpdatedDay({ day: value }))
  ),
  h.ul
    .class('lines blood-check')
    .attr('aria-label', 'Valeurs lues')
    .onMount(RevealPanel())
    .children(Arr.map(model.lines, (line) => CheckLine(h, line, model.pending))),
]

const Save = (h: Html.H<Message>, model: Model) => [
  h.button
    .attr('type', 'button')
    .class('primary')
    .disabled(model.reading || model.pending)
    .on('click', ImportMessage.Submitted())
    .children(model.pending ? 'Enregistrement…' : 'Enregistrer'),
  model.saveError !== null && h.p.class('error').attr('role', 'alert').children(model.saveError),
]

const ImportTestNoDeps = Html.component({
  name: 'ImportTest',
  props: Schema.Struct({ today: Schema.String, assistant: Schema.Boolean }),
  model: ImportModel,
  message: ImportMessage,
  // Back never brings a question or a write in flight with it
  restore: (model) => UiStruct.evolve(model, { pending: false, reading: false }),
}).make({
  init: () => ({
    reading: false,
    pending: false,
    readError: null,
    saveError: null,
    day: '',
    lines: [],
    next: 0,
    unread: [],
    saved: null,
  }),
  update: ($, message) => {
    const editLine = (key: number, edit: (fields: TypedMarker) => TypedMarker) =>
      $.model.pending
        ? $.model
        : $.evolve({
            lines: Arr.map($.model.lines, (line) =>
              line.key === key ? { ...line, fields: edit(line.fields) } : line
            ),
          })
    return ImportMessage.match(message, {
      // One question at a time, never while a test is being saved
      ChoseFiles: ({ files }) =>
        files.length === 0 || $.model.reading || $.model.pending
          ? $.model
          : $.evolve({ reading: true, readError: null, saved: null }).run(
              ReadReport.make({ files })
            ),
      // One test is one day: with no line there, the day is the document's (or none); with lines,
      // a document of another day waits, and the lines read join the list, each once
      ReadReport: ({ day, markers, unread }) => {
        const known = Arr.dedupe([...$.model.unread, ...unread])
        if (markers.length === 0) {
          return $.evolve({ reading: false, readError: NOTHING_READ, unread: known })
        }
        const dated = $.model.lines.length > 0 && $.model.day !== ''
        if (dated && day !== null && day !== $.model.day) {
          const said = (other: string) => withYear(shortDate, other, $.props.today)
          return $.evolve({
            reading: false,
            readError: `Ce document est du ${said(day)}. Enregistre d’abord les lignes du ${said($.model.day)}.`,
          })
        }
        const fresh = Arr.filter(
          Arr.dedupe(Arr.map(markers, typedOf)),
          (fields) => !Arr.some($.model.lines, (line) => Equal.equals(line.fields, fields))
        )
        if (fresh.length === 0) {
          return $.evolve({ reading: false, readError: NOTHING_NEW, unread: known })
        }
        return $.evolve({
          reading: false,
          day: dated ? $.model.day : (day ?? ''),
          lines: [
            ...$.model.lines,
            ...Arr.map(fresh, (fields, index) => ({ key: $.model.next + index, fields })),
          ],
          next: $.model.next + fresh.length,
          unread: known,
        })
      },
      FailedRead: ({ reason }) => $.evolve({ reading: false, readError: reason }),
      UpdatedDay: ({ day }) => $.evolve({ day }),
      UpdatedLine: ({ key, field, value }) =>
        editLine(key, (fields) => ({ ...fields, [field]: value })),
      SelectedMarker: ({ key, marker }) => editLine(key, (fields) => ({ ...fields, marker })),
      SelectedQualifier: ({ key, qualifier }) =>
        editLine(key, (fields) => ({ ...fields, qualifier })),
      ClickedRemove: ({ key }) =>
        $.model.pending
          ? $.model
          : $.evolve({ lines: Arr.filter($.model.lines, (line) => line.key !== key) }),
      // One write at a time, never while Claude is still reading
      Submitted: () => {
        if ($.model.pending || $.model.reading) {
          return $.model
        }
        if (!isDay($.model.day)) {
          return $.evolve({ saveError: 'Écris le jour de la prise de sang.' })
        }
        // Said here, the list kept: the call's own schema would throw on it in the browser
        if ($.model.lines.length > MAX_MARKERS) {
          return $.evolve({ saveError: `${MAX_MARKERS} analyses au plus.` })
        }
        const read = Result.all(Arr.map($.model.lines, (line) => markerTyped(line.fields)))
        if (Result.isFailure(read)) {
          return $.evolve({ saveError: read.failure })
        }
        return $.evolve({ pending: true, saveError: null, saved: null }).run(
          SaveBlood.make({ day: $.model.day, markers: read.success }).pipe(
            Command.match({
              onSuccess: (test) => ImportMessage.Saved({ day: test.day }),
              onFailure: (error) => ImportMessage.FailedSave({ reason: failureOf(error) }),
            }),
            Command.afterRefetch(REFETCH_BUDGET)
          )
        )
      },
      // Everything was held while it was sent: what is cleared is what was saved
      Saved: ({ day }) => $.evolve({ pending: false, saved: day, day: '', lines: [], unread: [] }),
      FailedSave: ({ reason }) => $.evolve({ pending: false, saveError: reason }),
    })
  },
  view: (h, model) =>
    h.section.class('card').children(
      h.h2('Ajouter un bilan'),
      h.div.class('ask').children(
        h.props.assistant &&
          h.label.class('file-button', model.reading && 'busy').children(
            h.input
              .attrs({ type: 'file', accept: 'application/pdf,image/*', multiple: '' })
              .class('visually-hidden')
              .disabled(model.reading || model.pending)
              .value('')
              .on('change', ({ files }) => ImportMessage.ChoseFiles({ files })),
            model.reading ? 'Lecture…' : 'Choisir le PDF ou les photos'
          ),
        AskNote(h, {
          assistant: h.props.assistant,
          leaves:
            'Le document part chez Anthropic pour être lu, avec ton nom s’il est écrit dessus. Health ne le garde pas.',
          without:
            'Pour lire ici, Health a besoin de ton abonnement Claude. En attendant, envoie le PDF à Claude dans son app, il l’ajoute ici.',
        }),
        model.readError !== null &&
          h.p.class('error').attr('role', 'alert').children(model.readError)
      ),
      model.saved !== null &&
        h.p
          .class('status good')
          .attr('role', 'status')
          .children(
            `Bilan du ${withYear(shortDate, model.saved, h.props.today)} enregistré. `,
            h.a
              .attr('href', AppRoute.Blood.href({ search: { day: model.saved } }))
              .children('Le voir')
          ),
      model.lines.length > 0 && Check(h, model, h.props.today),
      model.unread.length > 0 &&
        h.p.class('note').children(`Pas repris : ${Arr.join(model.unread, ', ')}`),
      model.lines.length > 0 && Save(h, model)
    ),
})

export const ImportTest = ImportTestNoDeps.pipe(
  Component.provide(Layer.mergeAll(ReadReport.layer, SaveBlood.layer))
)
