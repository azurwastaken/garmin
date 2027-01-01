import { Schema } from 'effect'
import { Component, UiSchema, UiStruct } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import type { GoalsView } from '../../api/views.ts'
import type { GoalView } from '../../goals/plans.ts'
import { OF_THE_BODY } from '../../goals/screen.ts'
import type { ScreenView } from '../../goals/screens.ts'
import { Icon } from '../kit/icons.ts'
import { goalId, screenHref, ScreenSaidJson } from '../routes.ts'
import type { ScreenSaid } from '../routes.ts'

import { Board } from './board.ts'
import { isUntouched } from './draft.ts'
import { GoalCard } from './goal-card.ts'
import { KnownFold, Link, Noted } from './parts.ts'
import { SAID } from './screen-words.ts'
import { byWords, shortWords } from './words.ts'

// An open goal on its page (styles/screen.css): the app's card, or the screen one arranged and the card
// folded under it. The card is the same one in both, so that nothing typed in it goes when the other window
// puts a screen over it.

const SlotMessage = UiSchema.TaggedEnum({
  Toggled: { open: Schema.Boolean },
  Started: {},
})
type H = Html.H<typeof SlotMessage.Type>

const Whole = Html.ref('Whole', 'div')

// Its date and the way to arrange it, its title, what it is for
const Head = (
  h: H,
  goal: GoalView,
  props: {
    readonly screen: ScreenView
    readonly today: string
    readonly said: ScreenSaid | null
  }
) => {
  const { screen, today, said } = props
  return h.div
    .key('head')
    .class('screen-head')
    .children(
      said !== null &&
        h.p
          .key('said')
          .class('screen-said')
          .attrs({ role: 'status', tabindex: '-1', autofocus: '' })
          .children(Icon(h, SAID[said].icon, 17), SAID[said].words),
      h.div.class('screen-line').children(
        goal.by === null
          ? h.span()
          : h.p.class('kicker').children(Icon(h, 'calendar-days', 16), byWords(goal.by, today)),
        h.a
          .class('game-link')
          .attr('href', screenHref(goal.id, 'choix'))
          .children(Icon(h, 'sliders-horizontal', 18), 'Mon écran')
      ),
      h.h2(goal.title),
      h.p
        .class('screen-lead')
        .children(
          isUntouched(goal, screen)
            ? 'Ta première séance reste à noter.'
            : 'Retrouve tes repères et ta prochaine étape.'
        )
    )
}

export const GoalSlot = Html.component({
  name: 'GoalSlot',
  props: Schema.Struct({
    goal: Json<GoalView>(),
    // None: a goal of the body that never had one, or the file of them that does not read
    screen: Json<ScreenView | null>(),
    view: Json<Pick<GoalsView, 'assistant' | 'metrics' | 'progression' | 'season' | 'today'>>(),
    // Beside the list, the one shown
    on: Schema.Boolean,
    // By the address: named by it, for its milestones, with what was just done to its screen
    named: Schema.Boolean,
    asked: Schema.Boolean,
    said: Schema.NullOr(ScreenSaidJson),
  }),
  // Whether the card is open under the screen; what was just done to it, once
  model: Schema.Struct({ open: Schema.Boolean, said: Schema.NullOr(ScreenSaidJson) }),
  message: SlotMessage,
  // Come back to, it says nothing
  restore: (model) => UiStruct.evolve(model, { said: null }),
}).make({
  init: ($) => ({ open: $.props.asked, said: $.props.said }),
  update: {
    Toggled: ($, { open }) => $.evolve({ open }),
    Started: ($) => $.evolve({ open: true }).run(HtmlCommand.focus(Whole, () => Component.noop)),
  },
  view: (h, { open, said }) => {
    const { goal, screen, view, on, named, asked } = h.props
    const { today } = view
    const own = screen?.shown === true && !goal.needs_body ? screen : null
    return h.div
      .class('goal-slot', on && 'on')
      .attrs({
        id: goalId(goal.id),
        role: 'group',
        'aria-label': goal.title,
        tabindex: '-1',
        autofocus: named && said === null ? '' : undefined,
      })
      .children(
        ...(own === null
          ? []
          : [
              Head(h, goal, { screen: own, today, said }),
              Board(h, {
                key: 'board',
                props: {
                  goal,
                  screen: own,
                  today,
                  arrange: screenHref(goal.id, 'ordre'),
                  preview: false,
                },
                onEmit: { Started: () => SlotMessage.Started() },
              }),
              KnownFold(
                h,
                {
                  icon: 'target',
                  words: `Toute la fiche · ${shortWords(goal).word}`,
                  open,
                  toggled: (to) => SlotMessage.Toggled({ open: to }),
                },
                []
              ),
            ]),
        h.div
          .key('card')
          .ref(Whole)
          .class('goal-whole')
          .attr('tabindex', '-1')
          .children(
            GoalCard(h, {
              props: {
                goal,
                today,
                metrics: view.metrics,
                assistant: view.assistant,
                season: view.season?.goals.includes(goal.id) === true ? view.season : null,
                asked,
                progression: view.progression,
              },
            })
          ),
        own !== null &&
          Link(h, {
            to: screenHref(goal.id, 'standard'),
            words: 'Revenir à l’écran standard',
            icon: 'rotate-ccw',
          }),
        own === null &&
          screen !== null &&
          (goal.needs_body
            ? Noted(h, 'info', `${OF_THE_BODY} Ton écran personnalisé est conservé.`)
            : Link(h, {
                to: screenHref(goal.id, 'choix'),
                words: 'Personnaliser cet écran',
                icon: 'layout-list',
              }))
      )
  },
})
