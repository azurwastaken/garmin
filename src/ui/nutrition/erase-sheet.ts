import { Array as Arr, Schema } from 'effect'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { fmt, fullDate } from '../../format.ts'
import { valuesOf } from '../../nutrition/measure.ts'
import type { Entry, Erased } from '../../nutrition/measure.ts'
import { Stat } from '../game/parts.ts'
import { ErrorLine, Fold, held } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import { GoTo } from '../leave.ts'
import { AppRoute } from '../routes.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'
import { SentJson } from '../sub-page.ts'

import { EraseMeasurements } from './commands.ts'
import { eraseAsked, PART_NAMES } from './measure-words.ts'
import { dateSaid } from './words.ts'

// Whether to erase a day's sheet (styles/plate.css). What is erased is the sheet that was shown: changed
// elsewhere since, its values of now are laid out, and it is asked again. Each time it is asked,
// « Annuler » has the focus

const EraseMessage = UiSchema.TaggedEnum({
  PressedKeep: {},
  PressedErase: {},
  Answered: { answer: Json<Erased>() },
  Failed: { reason: Schema.String },
})
const EraseEvents = UiSchema.TaggedEnum({ Left: {} })

const QUESTION = 'erase-question'
const Keep = Html.ref('Keep', 'button')
const focusKeep = HtmlCommand.focus(Keep, () => Component.noop)

const Values = <M>(h: Html.H<M>, sheet: Entry) =>
  h.div.children(
    Arr.map(valuesOf(sheet), ({ part, cm }) =>
      Stat(h, { label: PART_NAMES[part], value: fmt(cm, 1), unit: 'cm' })
    )
  )

export const EraseSheet = Html.component({
  name: 'EraseSheet',
  props: Schema.Struct({
    route: AppRoute.subset(['MeasureForm']),
    was: Json<Entry>(),
    today: Schema.String,
  }),
  // was: the sheet as it was last shown
  model: Schema.Struct({ was: Json<Entry>(), isChanged: Schema.Boolean, sent: SentJson }),
  message: EraseMessage,
  events: EraseEvents,
}).make({
  init: ($) =>
    $.set({ was: $.props.was, isChanged: false, sent: SentJson.Typing() }).run(focusKeep),
  update: ($, message) => {
    const { was, sent } = $.model
    // While it is on its way, only what it answers changes anything
    if (sent._tag === 'Sending' && !Arr.contains(['Answered', 'Failed'], message._tag)) {
      return $.model
    }
    return EraseMessage.match(message, {
      PressedKeep: () => $.emit(EraseEvents.Left()),
      PressedErase: () =>
        $.evolve({ sent: SentJson.Sending() }).run(
          EraseMeasurements.make({ was }).pipe(
            Command.match({
              onSuccess: (answer) => EraseMessage.Answered({ answer }),
              onFailure: (error) => EraseMessage.Failed({ reason: failureOf(error) }),
            }),
            Command.afterRefetch(REFETCH_BUDGET)
          )
        ),
      Answered: ({ answer }) =>
        answer.kind === 'erased'
          ? $.run(
              GoTo.make({
                from: $.props.route,
                to: AppRoute.Measurements.href({
                  search: {
                    day: was.day,
                    said: valuesOf(was).length === 1 ? 'erased-one' : 'erased',
                  },
                }),
                replace: true,
              }).pipe(Command.asNoop)
            )
          : $.set({ was: answer.entry, isChanged: true, sent: SentJson.Typing() }).run(focusKeep),
      Failed: ({ reason }) => $.evolve({ sent: SentJson.Refused({ words: reason }) }),
    })
  },
  view: (h, { was, isChanged, sent }) => {
    const asked = eraseAsked(valuesOf(was).length)
    const isHeld = held(sent._tag === 'Sending')
    return h.section
      .class('card plate-ways plate-slim')
      .attrs({ role: 'group', 'aria-labelledby': QUESTION })
      .children(
        h.p.class('kicker').children(Icon(h, 'calendar-days', 16), fullDate(was.day)),
        isChanged && [
          h.p
            .class('plate-note')
            .attr('role', 'alert')
            .children(
              Icon(h, 'circle-alert', 18),
              h.span
                .class('note')
                .children('Cette fiche a changé entre-temps. Voici ses valeurs actuelles.')
            ),
          Values(h, was),
        ],
        h.h2
          .attr('id', QUESTION)
          .children(`${asked} du ${dateSaid(was.day, h.props.today)}\u00A0?`),
        h.p
          .class('dose-text')
          .children(
            'Seules les mensurations de ce jour seront effacées. Tes pesées et les autres dates resteront intactes.'
          ),
        !isChanged && Fold(h, { icon: null, words: 'Mesures concernées' }, [Values(h, was)]),
        ErrorLine(h, sent._tag === 'Refused' ? sent.words : null),
        h.div.class('plate-actions').children(
          h.button
            .ref(Keep)
            .attrs({ type: 'button', 'aria-disabled': isHeld })
            .class('secondary small')
            .on('click', EraseMessage.PressedKeep())
            .children('Annuler'),
          h.button
            .attrs({ type: 'button', 'aria-disabled': isHeld })
            .class('link plate-erase')
            .on('click', EraseMessage.PressedErase())
            .children(Icon(h, 'trash-2', 18), asked)
        )
      )
  },
})
