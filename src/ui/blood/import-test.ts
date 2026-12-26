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
import { Icon } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'
import { Api, failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { SaveBlood } from './writes.ts'

// A lab's report added on /bilans, one step a screen: where it comes from (a photo or a PDF that
// Claude copies, or by hand), then the check of each line (its value, and behind « Corriger » its
// name, its marker, its unit and its bounds) and its day, then the save. One test is one day:
// lines read later join the list, each once, when their document is of that day; nothing read
// erases what was typed.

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

// manual: added by hand, its fields open to be filled
const LineJson = Schema.Struct({ key: Schema.Finite, fields: TypedJson, manual: Schema.Boolean })
type Line = typeof LineJson.Type

const ImportMessage = UiSchema.TaggedEnum({
  ClickedStart: {},
  ClickedCancel: {},
  ClickedAddLine: {},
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
  const { key, fields, manual } = line
  const name = fields.name === '' ? 'Nouvelle analyse' : fields.name
  const changed = (field: FieldName) => (value: string) =>
    ImportMessage.UpdatedLine({ key, field, value })
  const detail = detailOf(fields)
  return h.li.key(String(key)).children(
    h.div.class('line-main').children(name, detail !== '' && h.small(detail)),
    h.div.class('line-side').children(
      fields.qualifier,
      h.input
        .attrs({ inputmode: 'decimal', 'aria-label': name })
        .value(fields.value)
        .disabled(held)
        .on('input', ({ value }) => ImportMessage.UpdatedLine({ key, field: 'value', value })),
      h.button
        .attrs({ type: 'button', 'aria-label': `Retirer : ${name}` })
        .class('icon-button')
        .disabled(held)
        .on('click', ImportMessage.ClickedRemove({ key }))
        .children(Icon(h, 'trash-2', 18))
    ),
    h.details
      .class('line-more')
      .attr('open', manual ? '' : undefined)
      .children(
        h.summary(manual ? 'Nom, unité et norme' : 'Corriger'),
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
  // Past the first screen: where the report comes from is asked
  open: Schema.Boolean,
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
  model.saveError !== null && h.p.class('error').attr('role', 'alert').children(model.saveError),
  h.button
    .attr('type', 'button')
    .class('primary')
    .disabled(model.reading || model.pending)
    .on('click', ImportMessage.Submitted())
    .children(model.pending ? 'Enregistrement…' : 'Enregistrer'),
]

// A photo or a PDF for Claude to copy: the first step's way in, then more pages of the same day
const FileButton = (h: Html.H<Message>, model: Model, label: string, quiet: boolean) =>
  h.label.class('file-button', quiet && 'quiet', model.reading && 'busy').children(
    h.input
      .attrs({ type: 'file', accept: 'application/pdf,image/*', multiple: '' })
      .class('sr-only')
      .disabled(model.reading || model.pending)
      .value('')
      .on('change', ({ files }) => ImportMessage.ChoseFiles({ files })),
    Icon(h, 'camera', 18),
    model.reading ? 'Lecture…' : label
  )

const EMPTY_LINE: TypedMarker = {
  name: '',
  value: '',
  unit: '',
  low: '',
  high: '',
  marker: null,
  qualifier: null,
}

const ImportTestNoDeps = Html.component({
  name: 'ImportTest',
  props: Schema.Struct({
    today: Schema.String,
    assistant: Schema.Boolean,
    // No test yet: the flow is the page's way in, open from the start
    first: Schema.Boolean,
  }),
  model: ImportModel,
  message: ImportMessage,
  // Back never brings a question or a write in flight with it
  restore: (model) => UiStruct.evolve(model, { pending: false, reading: false }),
}).make({
  init: ($) => ({
    open: $.props.first,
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
      ClickedStart: () => $.evolve({ open: true, saved: null }),
      // Only from the first step: lines being checked are never dropped by a tap
      ClickedCancel: () =>
        $.model.lines.length > 0 || $.model.reading
          ? $.model
          : $.evolve({ open: false, readError: null }),
      ClickedAddLine: () =>
        $.model.pending
          ? $.model
          : $.evolve({
              lines: [...$.model.lines, { key: $.model.next, fields: EMPTY_LINE, manual: true }],
              next: $.model.next + 1,
            }),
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
            ...Arr.map(fresh, (fields, index) => ({
              key: $.model.next + index,
              fields,
              manual: false,
            })),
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
      Saved: ({ day }) =>
        $.evolve({
          pending: false,
          open: false,
          saved: day,
          day: '',
          lines: [],
          unread: [],
          readError: null,
        }),
      FailedSave: ({ reason }) => $.evolve({ pending: false, saveError: reason }),
    })
  },
  view: (h, model) => {
    const { assistant, first, today } = h.props
    const Ask = () =>
      AskNote(h, {
        assistant,
        leaves:
          'Le document part chez Anthropic pour être lu, avec ton nom s’il est écrit dessus. Health ne le garde pas.',
        without:
          'Pour lire une photo ici, Health a besoin de ton abonnement Claude. Tu peux saisir les valeurs à la main, ou envoyer le PDF à Claude dans son app, il l’ajoute ici.',
      })
    const ReadError = () =>
      model.readError !== null && h.p.class('error').attr('role', 'alert').children(model.readError)
    const Unread = () =>
      model.unread.length > 0 &&
      h.p.class('note').children(`Pas repris : ${Arr.join(model.unread, ', ')}`)
    const Saved = () =>
      model.saved !== null &&
      h.p
        .class('status good')
        .attr('role', 'status')
        .children(
          `Bilan du ${withYear(shortDate, model.saved, today)} enregistré. `,
          h.a
            .attr('href', AppRoute.Blood.href({ search: { day: model.saved } }))
            .children('Le voir')
        )
    // The first screen: what this does, and the way in
    const Closed = () => [
      h.p
        .class('note')
        .children(
          'Une photo, un PDF ou à la main. Tu vérifies chaque ligne avant qu’elle soit gardée.'
        ),
      h.button
        .attr('type', 'button')
        .class('secondary')
        .on('click', ImportMessage.ClickedStart())
        .children(Icon(h, 'plus', 18), 'Commencer'),
    ]
    // Step 1: where it comes from
    const Source = () => [
      h.p.class('blood-step').children('Étape 1 sur 2 · d’où vient-il ?'),
      h.div
        .class('ask')
        .children(
          assistant && FileButton(h, model, 'Photo ou PDF', false),
          Ask(),
          ReadError(),
          Unread()
        ),
      h.div.class('row').children(
        h.button
          .attr('type', 'button')
          .class('secondary')
          .disabled(model.reading)
          .on('click', ImportMessage.ClickedAddLine())
          .children(Icon(h, 'pencil', 18), 'Saisir à la main'),
        !first &&
          h.button
            .attr('type', 'button')
            .class('link')
            .disabled(model.reading)
            .on('click', ImportMessage.ClickedCancel())
            .children('Annuler')
      ),
    ]
    // Step 2: the check of each line, then the save
    const Checking = () => [
      h.p.class('blood-step').children('Étape 2 sur 2 · vérifie chaque ligne'),
      ...Check(h, model, today),
      h.div
        .class('row blood-more-lines')
        .children(
          h.button
            .attr('type', 'button')
            .class('link')
            .disabled(model.pending)
            .on('click', ImportMessage.ClickedAddLine())
            .children('Ajouter une ligne'),
          assistant && FileButton(h, model, 'Lire une autre page', true)
        ),
      // What leaves, said beside the button that sends it; without the sign-in, step 1 said how to do without
      assistant && Ask(),
      ReadError(),
      Unread(),
      ...Save(h, model),
    ]
    const step = () => {
      if (model.lines.length > 0) {
        return Checking()
      }
      return model.open || model.reading ? Source() : Closed()
    }
    return h.section
      .class('card blood-import')
      .children(h.h2('Ajouter un bilan'), Saved(), ...step())
  },
})

export const ImportTest = ImportTestNoDeps.pipe(
  Component.provide(Layer.mergeAll(ReadReport.layer, SaveBlood.layer))
)
