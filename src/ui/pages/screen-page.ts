import { Array as Arr, Option, Result, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { GoalsView } from '../../api/views.ts'
import type { Instant } from '../../caffeine/intake.ts'
import { CLOSED, GONE } from '../../goals/goal.ts'
import { OF_THE_BODY } from '../../goals/screen.ts'
import { Arranging } from '../goals/arranging.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { GetGoals } from '../queries/get-goals.ts'
import { AppRoute } from '../routes.ts'
import type { ScreenViewName } from '../routes.ts'

// The page where the screen of one goal is arranged, of an open goal that is not sport. The goals part's.

const TITLES: Readonly<Record<ScreenViewName, string>> = {
  choix: 'Mon écran',
  ordre: 'Ordre des blocs',
  ajout: 'Ajouter un bloc',
  bloc: 'Réglages du bloc',
  apercu: 'Aperçu de l’écran',
  standard: 'Revenir à l’écran standard ?',
}

// The goal and its screen, or why there is none to arrange
const foundIn = (view: GoalsView, id: Instant) => {
  const goal = Option.getOrNull(Arr.findFirst(view.goals, (one) => one.id === id))
  const { screens } = view
  if (screens.kind === 'lost') {
    return Result.fail(screens.reason)
  }
  const screen = Option.getOrNull(Arr.findFirst(screens.screens, (one) => one.goal === id))
  if (goal === null) {
    return Result.fail(GONE)
  }
  if (goal.needs_body) {
    return Result.fail(OF_THE_BODY)
  }
  return screen === null ? Result.fail(CLOSED) : Result.succeed({ goal, screen })
}

export const ScreenPage = Html.component({
  name: 'ScreenPage',
  props: Schema.Struct({ route: AppRoute.subset(['Screen']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { goals: { query: GetGoals, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: ({ props }) => [Head.title(TITLES[props.route.params.view])],
  view: (h) => {
    const { route } = h.props
    return h.main.children(
      Option.isNone(AsyncResult.value(h.queries.goals)) && TitleAlone(h, 'Mon écran'),
      lastRead(h, h.queries.goals, 'Les objectifs ne se chargent pas.', (view) =>
        Result.match(foundIn(view, route.params.goal), {
          onFailure: (why) => [
            h.a.key('back').class('back').attr('href', AppRoute.Goals.href()).children('Objectifs'),
            h.header
              .key('head')
              .class('page-head')
              .children(
                h.div(
                  h.h1.attrs({ tabindex: '-1', autofocus: '' }).children('Mon écran'),
                  h.p.class('lead').children(why)
                )
              ),
          ],
          onSuccess: (found) => [
            Arranging(h, {
              key: 'arranging',
              props: {
                route,
                ...found,
                today: view.today,
                at: view.at,
                assistant: view.assistant,
              },
            }),
          ],
        })
      )
    )
  },
})
