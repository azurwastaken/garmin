import { Schema } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import { fmt } from '../../format.ts'
import type { GoalView } from '../../goals/plans.ts'
import { fieldNumber, typedNumber } from '../../numbers.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { NoteValue } from './commands.ts'
import { ErrorLine, Fold, held } from './parts.ts'
import { measureFieldWords } from './words.ts'

// How far a goal's measure is, one line of its card: open, the way done and today's value to note.

type Measured = NonNullable<GoalView['measure']>

const MeasureFoldMessage = UiSchema.TaggedEnum({
  UpdatedValue: { value: Schema.String },
  SubmittedValue: {},
  SucceededNoteValue: {},
  FailedNoteValue: { reason: Schema.String },
})

// 71,5 kg; 4
const withUnit = (value: number, unit: string) =>
  unit === '' ? fmt(value, 2) : `${fmt(value, 2)} ${unit}`

const MeasureFoldNoDeps = Html.component({
  name: 'MeasureFold',
  props: Schema.Struct({
    goal: InstantSchema,
    measure: Json<Measured>(),
    today: Schema.String,
  }),
  model: Schema.Struct({
    // What was typed, null until then: the last value noted shows
    typed: Schema.NullOr(Schema.String),
    pending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
    said: Schema.String,
  }),
  message: MeasureFoldMessage,
  restore: (model) => UiStruct.evolve(model, { pending: false, said: '' }),
}).make({
  init: () => ({ typed: null, pending: false, error: null, said: '' }),
  update: {
    UpdatedValue: ($, { value }) => $.evolve({ typed: value, said: '' }),
    SubmittedValue: ($) => {
      const { goal, measure, today } = $.props
      const value = typedNumber($.model.typed ?? fieldNumber(measure.progress?.now ?? null))
      if ($.model.pending) {
        return $.model
      }
      return value === null
        ? $.evolve({ error: 'Écris un nombre : 71,5.', said: '' })
        : $.evolve({ pending: true, error: null, said: '' }).run(
            NoteValue.make({ id: goal, day: today, value }).pipe(
              Command.match({
                onSuccess: () => MeasureFoldMessage.SucceededNoteValue(),
                onFailure: (error) =>
                  MeasureFoldMessage.FailedNoteValue({ reason: failureOf(error) }),
              }),
              Command.afterRefetch(REFETCH_BUDGET)
            )
          )
    },
    SucceededNoteValue: ($) =>
      $.evolve({ typed: null, pending: false, said: 'Mesure mise à jour.' }),
    FailedNoteValue: ($, { reason }) => $.evolve({ pending: false, error: reason }),
  },
  view: (h, { typed, pending, error, said }) => {
    const { measure } = h.props
    const { label, unit, start, target, progress } = measure
    const share = Math.round((progress?.share ?? 0) * 100)
    const words = `${label} · ${fmt(progress?.now ?? start, 2)} sur ${withUnit(target, unit)}`
    return Fold(h, { icon: 'gauge', words }, [
      h.div
        .class('bar')
        .attrs({ role: 'img', 'aria-label': `${share} % du chemin` })
        .children(h.i.style({ '--share': `${share}%` })),
      start !== 0 && h.p.class('dose-text').children(`Départ ${withUnit(start, unit)}`),
      h.form
        .class('dose-pair')
        .on('submit', MeasureFoldMessage.SubmittedValue())
        .children(
          h.label.class('dose-field').children(
            measureFieldWords(measure),
            h.input
              .attrs({ type: 'text', inputmode: 'decimal', autocomplete: 'off' })
              .value(typed ?? fieldNumber(progress?.now ?? null))
              .attr('readonly', pending ? '' : undefined)
              .on('input', ({ value }) => MeasureFoldMessage.UpdatedValue({ value }))
          ),
          h.button
            .attrs({ type: 'submit', 'aria-disabled': held(pending) })
            .class('secondary')
            .children('Noter')
        ),
      ErrorLine(h, error),
      h.p
        .key('said')
        .class(said === '' ? 'sr-only' : 'dose-text')
        .attr('role', 'status')
        .children(said),
    ])
  },
})

export const MeasureFold = MeasureFoldNoDeps.pipe(Component.provide(NoteValue.layer))
