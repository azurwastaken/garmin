import { Array as Arr, Equal, Option, Result, Schema } from 'effect'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { fieldNumber, typedNumber } from '../../numbers.ts'
import { GainJson } from '../../nutrition/plan.ts'
import type { Gain } from '../../nutrition/plan.ts'
import { GoTo, Leave } from '../leave.ts'
import { AppRoute } from '../routes.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'
import { FormEnd, FormField } from '../sub-page.ts'

import { SetGain } from './commands.ts'

// The two bounds of the gain under way, in kg a week (styles/plate.css). The rest of it is agreed with the
// coach. Done, it gives its place in the history to the weight, which follows them from then on

const BoundJson = Schema.Literals(['min', 'max'])
type Bound = typeof BoundJson.Type

const gainOf = Schema.decodeUnknownOption(GainJson)

// The bounds as typed, or the one to look at: the least when it is none by itself, else the most
export const gainTyped = (
  typed: Readonly<Record<Bound, string>>
): Result.Result<Gain, { readonly field: Bound; readonly words: string }> => {
  const min = typedNumber(typed.min)
  return Option.match(gainOf({ min, max: typedNumber(typed.max) }), {
    onNone: () =>
      Result.fail({
        field: Option.isNone(gainOf({ min, max: min })) ? 'min' : 'max',
        words: 'Vérifie les deux bornes de la phase.',
      }),
    onSome: Result.succeed,
  })
}

const StageJson = UiSchema.TaggedEnum({
  Typing: {},
  Wrong: { field: BoundJson, words: Schema.String },
  // On its way, until the next page shows
  Sending: {},
  Refused: { words: Schema.String },
})

const PhaseMessage = UiSchema.TaggedEnum({
  Typed: { bound: BoundJson, value: Schema.String },
  Submitted: {},
  PressedCancel: {},
  Saved: {},
  Failed: { reason: Schema.String },
})

const BoundField = Html.ref('BoundField', 'input')

export const PhaseForm = Html.component({
  name: 'PhaseForm',
  props: Schema.Struct({ route: AppRoute.subset(['Phase']), gain: GainJson }),
  model: Schema.Struct({ min: Schema.String, max: Schema.String, stage: StageJson }),
  message: PhaseMessage,
  // Back brings what was typed, ready to be sent again
  restore: (model) => ({ ...model, stage: StageJson.Typing() }),
}).make({
  init: ($) => ({
    min: fieldNumber($.props.gain.min),
    max: fieldNumber($.props.gain.max),
    stage: StageJson.Typing(),
  }),
  update: ($, message) => {
    const { route, gain } = $.props
    const { min, max, stage } = $.model
    // While it is on its way, only what it answers changes anything
    if (stage._tag === 'Sending' && !Arr.contains(['Saved', 'Failed'], message._tag)) {
      return $.model
    }
    const to = AppRoute.Nutrition.href()
    const leave = Leave.make({ from: route, to }).pipe(Command.asNoop)
    return PhaseMessage.match(message, {
      Typed: ({ bound, value }) => $.evolve({ [bound]: value, stage: StageJson.Typing() }),
      Submitted: () =>
        Result.match(gainTyped({ min, max }), {
          onFailure: ({ field, words }) =>
            $.evolve({ stage: StageJson.Wrong({ field, words }) }).run(
              HtmlCommand.focus(BoundField.at(field), () => Component.noop)
            ),
          onSuccess: (asked) =>
            // Left as they were: nothing to write
            Equal.equals(asked, gain)
              ? $.run(leave)
              : $.evolve({ stage: StageJson.Sending() }).run(
                  SetGain.make({ gain: asked }).pipe(
                    Command.match({
                      onSuccess: () => PhaseMessage.Saved(),
                      onFailure: (error) => PhaseMessage.Failed({ reason: failureOf(error) }),
                    }),
                    Command.afterRefetch(REFETCH_BUDGET)
                  )
                ),
        }),
      PressedCancel: () => $.run(leave),
      Saved: () => $.run(GoTo.make({ from: route, to, replace: true }).pipe(Command.asNoop)),
      Failed: ({ reason }) => $.evolve({ stage: StageJson.Refused({ words: reason }) }),
    })
  },
  view: (h, { min, max, stage }) => {
    const isHeld = stage._tag === 'Sending'
    const field = (bound: Bound, label: string, value: string) =>
      FormField(h, {
        label,
        value,
        ref: BoundField.at(bound),
        attrs: { inputmode: 'decimal', autocomplete: 'off' },
        isHeld,
        isWrong: stage._tag === 'Wrong' && stage.field === bound,
        typed: (typed) => PhaseMessage.Typed({ bound, value: typed }),
      })
    return h.form
      .class('card plate-form plate-slim')
      .attr('novalidate', '')
      .on('submit', PhaseMessage.Submitted())
      .children(
        h.h2('Prise de poids'),
        h.p.class('kicker').children('Variation prévue en kg par semaine'),
        h.div
          .class('plate-fields')
          .children(field('min', 'Minimum', min), field('max', 'Maximum', max)),
        h.p.class('note').children('La tendance sera comparée à cet intervalle.'),
        FormEnd(h, {
          words: 'Enregistrer',
          icon: 'check',
          isHeld,
          error: stage._tag === 'Wrong' || stage._tag === 'Refused' ? stage.words : null,
          left: PhaseMessage.PressedCancel(),
        })
      )
  },
})
