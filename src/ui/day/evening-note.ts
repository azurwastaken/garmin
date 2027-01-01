import { Schema, String as Str } from 'effect'
import { Command, Component, UiRpc, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { WebRpcs } from '../../api/rpcs.ts'
import { ErrorLine, held } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import { JournalTag } from '../queries/tags.ts'
import { Api, failureOf, REFETCH_BUDGET } from '../rpc.ts'

// One sentence for the journal, at the end of the evening's check-in. Nothing is written before
// « Ajouter au journal »; it is the day's the check-in speaks of.

class AddNote extends UiRpc.CommandService<AddNote>()('day/AddNote', {
  group: WebRpcs,
  client: Api,
  tag: 'LogNote',
  invalidates: () => [JournalTag],
}) {}

const StageJson = UiSchema.TaggedEnum({
  Writing: { open: Schema.Boolean, text: Schema.String, error: Schema.NullOr(Schema.String) },
  Sending: { text: Schema.String },
  Saved: { text: Schema.String },
})

const NoteMessage = UiSchema.TaggedEnum({
  ToggledLine: { open: Schema.Boolean },
  Typed: { text: Schema.String },
  ClickedPass: {},
  Submitted: {},
  SucceededNote: {},
  FailedNote: { reason: Schema.String },
})

const Line = Html.ref('Line', 'summary')
const Field = Html.ref('Field', 'input')
const Saved = Html.ref('Saved', 'div')
const silent = () => Component.noop
const inPlace = { preventScroll: true }
const focusLine = HtmlCommand.focus(Line, silent, inPlace)
const focusField = HtmlCommand.focus(Field, silent, inPlace)
const focusSaved = HtmlCommand.focus(Saved, silent, inPlace)

const EMPTY = 'Écris une phrase ou choisis «\u00A0Passer\u00A0».'
const blank = StageJson.Writing({ open: false, text: '', error: null })

const EveningNoteNoDeps = Html.component({
  name: 'EveningNote',
  props: Schema.Struct({ day: Schema.String }),
  model: Schema.Struct({ stage: StageJson }),
  message: NoteMessage,
  restore: false,
}).make({
  init: () => ({ stage: blank }),
  update: ($, message) => {
    const { stage } = $.model
    const writing = stage._tag === 'Writing' ? stage : null
    return NoteMessage.match(message, {
      ToggledLine: ({ open }) =>
        writing === null ? $.model : $.evolve({ stage: { ...writing, open } }),
      Typed: ({ text }) =>
        writing === null ? $.model : $.evolve({ stage: { ...writing, text, error: null } }),
      ClickedPass: () => (writing === null ? $.model : $.evolve({ stage: blank }).run(focusLine)),
      Submitted: () => {
        if (writing === null) {
          return $.model
        }
        const text = Str.trim(writing.text)
        return text === ''
          ? $.evolve({ stage: { ...writing, error: EMPTY } }).run(focusField)
          : $.evolve({ stage: StageJson.Sending({ text }) }).run(
              AddNote.make({ day: $.props.day, text }).pipe(
                Command.match({
                  onSuccess: () => NoteMessage.SucceededNote(),
                  onFailure: (error) => NoteMessage.FailedNote({ reason: failureOf(error) }),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            )
      },
      SucceededNote: () =>
        stage._tag === 'Sending'
          ? $.evolve({ stage: StageJson.Saved({ text: stage.text }) }).run(focusSaved)
          : $.model,
      FailedNote: ({ reason }) =>
        stage._tag === 'Sending'
          ? $.evolve({
              stage: StageJson.Writing({ open: true, text: stage.text, error: reason }),
            }).run(focusField)
          : $.model,
    })
  },
  view: (h, { stage }) => {
    if (stage._tag === 'Saved') {
      return h.div.class('card check-in-note').children(
        h.div
          .ref(Saved)
          .attrs({ role: 'status', tabindex: '-1' })
          .children(
            h.p.class('said-done').children(Icon(h, 'circle-check', 18), 'Note ajoutée au journal'),
            h.p.class('dose-text').children(stage.text)
          )
      )
    }
    const pending = stage._tag === 'Sending'
    const { open, error } = stage._tag === 'Writing' ? stage : { open: true, error: null }
    return h.div.class('card check-in-note').children(
      h.details
        .class('dose-fold')
        .open(open)
        .on('toggle', ({ open: now }) => NoteMessage.ToggledLine({ open: now }))
        .children(
          h.summary.ref(Line).children(Icon(h, 'feather', 18), 'Une phrase pour aujourd’hui'),
          h.form
            .class('dose-inside')
            .on('submit', NoteMessage.Submitted())
            .children(
              h.label.class('dose-field').children(
                'Dans ton journal (facultatif)',
                h.input
                  .ref(Field)
                  .attrs({
                    type: 'text',
                    maxlength: '2000',
                    autocomplete: 'off',
                    placeholder: 'Ce que je veux retenir…',
                    readonly: pending ? '' : undefined,
                  })
                  .value(stage.text)
                  .on('input', ({ value }) => NoteMessage.Typed({ text: value }))
              ),
              ErrorLine(h, error),
              h.div.class('coach-actions').children(
                h.button
                  .attrs({ type: 'submit', 'aria-disabled': held(pending) })
                  .class('primary')
                  .children('Ajouter au journal'),
                h.button
                  .attrs({ type: 'button', 'aria-disabled': held(pending) })
                  .class('link')
                  .on('click', NoteMessage.ClickedPass())
                  .children('Passer')
              )
            )
        )
    )
  },
})

export const EveningNote = EveningNoteNoDeps.pipe(Component.provide(AddNote.layer))
