import { Layer, Schema, Array as Arr, Number as Num, Option, String as Str } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, UiRpc, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { StructureJson, painLevel, structureLabel } from '../../anatomy/catalog.ts'
import { BODY_PERIODS } from '../../api/periods.ts'
import { WebRpcs } from '../../api/rpcs.ts'
import {
  PAIN_KIND_LABEL,
  PAIN_KINDS,
  PAIN_WHEN,
  PAIN_WHEN_LABEL,
  painSummary,
  SIDES,
} from '../../journal/body-terms.ts'
import { JournalNoteJson, NoteBodyJson } from '../../journal/note.ts'
import { Icon } from '../kit/icons.ts'
import { GetBodyHistory } from '../queries/get-body-history.ts'
import { JournalTag } from '../queries/tags.ts'
import { Api } from '../rpc.ts'

import { BodyPointJson } from './body-scene.ts'
import { RevealPanel } from './reveal-panel.ts'
import { levelWord } from './words.ts'

// A pain placed on a structure of the body map, written to the journal as a note (the MCP's
// body_history reads it back for Claude). The page keys it by the structure and the point: another
// click starts a new form.

const Side = Schema.Literals(SIDES)
const Kind = Schema.Literals(PAIN_KINDS)
const When = Schema.Literals(PAIN_WHEN)

const PainFormMessage = UiSchema.TaggedEnum({
  SelectedSide: { side: Side },
  UpdatedPain: { pain: Schema.Finite },
  SelectedKind: { kind: Kind },
  ToggledWhen: { when: When, on: Schema.Boolean },
  UpdatedSince: { since: Schema.String },
  UpdatedText: { text: Schema.String },
  SubmittedForm: {},
  ClickedClose: {},
  SucceededLogPain: { time: Schema.String },
  FailedLogPain: { reason: Schema.String },
})

const PainFormEvents = UiSchema.TaggedEnum({
  // Written, and the period's history read again: the note's time names its pin
  Saved: { time: Schema.String },
  Closed: {},
})

// The journal's pains are read again once one more is written
class LogPain extends UiRpc.CommandService<LogPain>()('body/LogPain', {
  group: WebRpcs,
  client: Api,
  tag: 'LogNote',
  invalidates: () => [JournalTag],
}) {}

// A save holds the form until the history is read again, so the new pain's pin is there when its
// note opens; no longer than this
const REFETCH_BUDGET = '10 seconds'

const isDay = Schema.is(JournalNoteJson.fields.day)
const isText = Schema.is(JournalNoteJson.fields.text)
const isBody = Schema.is(NoteBodyJson)
const sideOf = (value: string) =>
  Option.getOrUndefined(Arr.findFirst(SIDES, (known) => known === value))

// Why a read failed, in the server's or the network's words
const failureOf = (result: AsyncResult.Failure<unknown, { readonly message: string }>) =>
  AsyncResult.matchWithError(result, {
    onInitial: () => '',
    onSuccess: () => '',
    onError: (error) => error.message,
    onDefect: (defect) => (defect instanceof Error ? defect.message : String(defect)),
  })

const STEPS = Arr.range(0, 10)

// How much, in one tap: the eleven steps from 0 to 10, each a finger wide, the word of the one
// chosen under them
const Scale = (h: Html.H<typeof PainFormMessage.Type>, pain: number | null) =>
  h.fieldset.class('body-scale').children(
    h.legend('Combien, de 0 à 10 ?'),
    h.div.class('body-steps').children(
      Arr.map(STEPS, (step) =>
        h.label
          .key(String(step))
          .class('body-step', painLevel(step))
          .children(
            h.input
              .attrs({
                type: 'radio',
                name: 'body-pain',
                'aria-label': `${step} sur 10, ${levelWord(step)}`,
              })
              .class('visually-hidden')
              .checked(pain === step)
              .on('change', PainFormMessage.UpdatedPain({ pain: step })),
            String(step)
          )
      )
    ),
    h.p
      .class('body-scale-said')
      .attr('aria-live', 'polite')
      .children(
        pain === null ? 'Touche un chiffre.' : [h.strong(`${pain} sur 10`), `, ${levelWord(pain)}`]
      )
  )

const PainFormNoDeps = Html.component({
  name: 'PainForm',
  props: Schema.Struct({
    id: Schema.String,
    structure: StructureJson,
    // The side it starts on: the area's noted again, else the structure's own
    side: Side,
    // Where the model was clicked; null when the structure was named from the list
    point: Schema.NullOr(BodyPointJson),
    // The period on the page, whose history a save reads again
    days: Schema.Literals(BODY_PERIODS),
    // The last day a pain can have started (YYYY-MM-DD)
    today: Schema.String,
  }),
  model: Schema.Struct({
    side: Side,
    // None until a step is touched: a level is chosen, never assumed
    pain: Schema.NullOr(Schema.Finite),
    kind: Kind,
    when: Schema.Array(When),
    since: Schema.String,
    text: Schema.String,
    pending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: PainFormMessage,
  events: PainFormEvents,
  queries: { history: { query: GetBodyHistory, args: ({ props }) => ({ days: props.days }) } },
  // Back never brings a write in flight with it
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: ($) => ({
    side: $.props.side,
    pain: null,
    kind: 'sourde',
    when: [],
    since: '',
    text: '',
    pending: false,
    error: null,
  }),
  update: {
    SelectedSide: ($, { side }) => $.evolve({ side }),
    UpdatedPain: ($, { pain }) =>
      $.evolve({
        pain: Number.isFinite(pain)
          ? Math.round(Num.clamp(pain, { minimum: 0, maximum: 10 }))
          : null,
      }),
    SelectedKind: ($, { kind }) => $.evolve({ kind }),
    ToggledWhen: ($, { when, on }) =>
      $.evolve({
        when: (moments) => Arr.filter(PAIN_WHEN, (m) => (m === when ? on : moments.includes(m))),
      }),
    UpdatedSince: ($, { since }) => $.evolve({ since }),
    UpdatedText: ($, { text }) => $.evolve({ text }),
    // What the browser's own checks let through stops here: a call that does not encode would
    // fail the form, not the write
    SubmittedForm: ($) => {
      const { model, props } = $
      if (model.pending) {
        return model
      }
      if (model.pain === null) {
        return $.evolve({ error: 'Choisis un chiffre, de 0 à 10.' })
      }
      if (model.since !== '' && !isDay(model.since)) {
        return $.evolve({ error: 'La date s’écrit AAAA-MM-JJ.' })
      }
      const body = {
        structure: props.id,
        side: model.side,
        pain: model.pain,
        kind: model.kind,
        when: model.when,
        ...(props.point === null ? {} : { point: props.point }),
        ...(model.since === '' ? {} : { since: model.since }),
      }
      const written = Str.trim(model.text)
      const text =
        written === ''
          ? painSummary(body, structureLabel(props.structure.french, model.side))
          : written
      if (!isText(text)) {
        return $.evolve({ error: 'La note fait 2000 caractères au plus.' })
      }
      // What the write's own schema would refuse (an id or a point of a model that is not the
      // journal's) is said here: refused in the command, it would take the form down
      if (!isBody(body)) {
        return $.evolve({ error: 'Le journal refuse cette douleur.' })
      }
      return $.evolve({ pending: true, error: null }).run(
        LogPain.make({ text, body }).pipe(
          Command.match({
            onSuccess: (note) => PainFormMessage.SucceededLogPain({ time: note.time }),
            onFailure: (error) => PainFormMessage.FailedLogPain({ reason: error.message }),
          }),
          Command.afterRefetch(REFETCH_BUDGET)
        )
      )
    },
    ClickedClose: ($) => $.emit(PainFormEvents.Closed()),
    // Saved: a failed reload says so, never that the pain was not written
    SucceededLogPain: ($, { time }) =>
      AsyncResult.isFailure($.queries.history)
        ? $.evolve({
            pending: false,
            error: `Enregistré, mais la page ne s’est pas rechargée : ${failureOf($.queries.history)}`,
          })
        : $.evolve({ pending: false }).emit(PainFormEvents.Saved({ time })),
    FailedLogPain: ($, { reason }) => $.evolve({ pending: false, error: reason }),
  },
  view: (h, model) => {
    const { point, structure, today } = h.props
    const where = structureLabel(structure.french, model.side)
    return h.section
      .class('card body-form')
      .onMount(RevealPanel())
      .children(
        h.div
          .class('body-panel-head')
          .children(
            h.div(
              h.h2(Str.capitalize(where)),
              h.p
                .class('note')
                .children(
                  `${structure.english} · `,
                  h.i(structure.latin),
                  point === null && ' · sans point sur le modèle'
                )
            ),
            h.button
              .attrs({ type: 'button', 'aria-label': 'Fermer' })
              .class('icon-button')
              .on('click', PainFormMessage.ClickedClose())
              .children(Icon(h, 'x'))
          ),
        h.form
          .class('stack body-form-fields')
          .on('submit', PainFormMessage.SubmittedForm())
          .children(
            structure.side === 'midline' &&
              h.label(
                'Côté',
                h.select
                  .value(model.side)
                  .on('change', ({ value }) => {
                    const side = sideOf(value)
                    return side === undefined ? undefined : PainFormMessage.SelectedSide({ side })
                  })
                  .children(
                    h.option.attr('value', 'midline').children('Au milieu'),
                    h.option.attr('value', 'right').children('Droit'),
                    h.option.attr('value', 'left').children('Gauche')
                  )
              ),
            Scale(h, model.pain),
            h.details.class('body-more').children(
              h.summary('Préciser le type, le moment, une note'),
              h.fieldset.class('body-chips').children(
                h.legend('Type'),
                Arr.map(PAIN_KINDS, (kind) =>
                  h.label
                    .key(kind)
                    .class('body-chip')
                    .children(
                      h.input
                        .attrs({ type: 'radio', name: 'body-kind' })
                        .class('visually-hidden')
                        .checked(model.kind === kind)
                        .on('change', PainFormMessage.SelectedKind({ kind })),
                      PAIN_KIND_LABEL[kind]
                    )
                )
              ),
              h.fieldset.class('body-chips').children(
                h.legend('Quand'),
                Arr.map(PAIN_WHEN, (when) =>
                  h.label
                    .key(when)
                    .class('body-chip')
                    .children(
                      h.input
                        .attr('type', 'checkbox')
                        .class('visually-hidden')
                        .checked(model.when.includes(when))
                        .on('change', ({ checked }) =>
                          PainFormMessage.ToggledWhen({ when, on: checked })
                        ),
                      PAIN_WHEN_LABEL[when]
                    )
                )
              ),
              h.label(
                'Depuis le',
                h.input
                  .attrs({ type: 'date', max: today })
                  .value(model.since)
                  .on('input', ({ value }) => PainFormMessage.UpdatedSince({ since: value }))
              ),
              h.label(
                'Note',
                h.textarea
                  .attrs({
                    rows: '3',
                    maxlength: '2000',
                    placeholder: 'Ce que tu ressens, ce qui l’a déclenché…',
                  })
                  .value(model.text)
                  .on('input', ({ value }) => PainFormMessage.UpdatedText({ text: value }))
              )
            ),
            model.error !== null &&
              h.div.class('error').attr('role', 'alert').children(model.error),
            h.button
              .class('primary')
              .attr('type', 'submit')
              .disabled(model.pending)
              .children(model.pending ? 'Enregistrement…' : 'Noter')
          )
      )
  },
})

export const PainForm = PainFormNoDeps.pipe(
  Component.provide(Layer.mergeAll(LogPain.layer, GetBodyHistory.layer))
)
