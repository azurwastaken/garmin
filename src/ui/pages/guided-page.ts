import { Array as Arr, Clock, Effect, Option, Schema, pipe } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { GoalsView } from '../../api/views.ts'
import { doseOf } from '../../goals/goal.ts'
import { GuidedPlayer } from '../goals/guided-player.ts'
import type { Exercise } from '../goals/guided-player.ts'
import { MINUTE } from '../goals/guided.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { GetGoals } from '../queries/get-goals.ts'
import { GetSettings } from '../queries/get-settings.ts'
import { AppRoute } from '../routes.ts'

// A session of an action that is not sport, guided to its minutes; without an action, a breathing one.
// The goals part's.

const TITLE = 'Séance guidée'

interface Session {
  readonly exercise: Exercise
  // Its goal's title
  readonly about: string
}

// What to do, as the goal's own screen says it of this action
const promptOf = ({ screens }: GoalsView, goalId: string, actionId: string) =>
  pipe(
    screens.kind === 'read' ? screens.screens : [],
    Arr.findFirst(({ goal, shown }) => shown && goal === goalId),
    Option.flatMap(({ blocks }) =>
      Arr.findFirst(blocks ?? [], (block) =>
        block.kind === 'session' && block.action === actionId
          ? Option.fromNullOr(block.prompt)
          : Option.none()
      )
    ),
    Option.getOrNull
  )

// The action the address names, when its goal is open and it is ticked by hand and counted in minutes
const sessionOf = (view: GoalsView, goalId: string, actionId: string): Option.Option<Session> =>
  Option.gen(function* () {
    const goal = yield* Arr.findFirst(view.goals, ({ id }) => id === goalId)
    const rows = goal.state.kind === 'open' ? (goal.followed?.adherence.actions ?? []) : []
    const { action, since, days } = yield* Arr.findFirst(rows, (row) => row.action.id === actionId)
    const dose = doseOf(action)
    return dose?.unit === 'min'
      ? {
          exercise: {
            kind: 'focus' as const,
            name: action.text,
            goal: goal.id,
            action: action.id,
            what: promptOf(view, goalId, actionId) ?? goal.next_step ?? null,
            dose,
            since,
            days,
          },
          about: goal.title,
        }
      : yield* Option.none()
  })

const BREATHING: Session = {
  exercise: { kind: 'breathing', name: 'Respirer' },
  about: 'Séance libre',
}

const Gone = <M>(h: Html.H<M>) =>
  h.div
    .class('empty guided-gone')
    .children(
      h.h1('Séance introuvable'),
      h.p.class('dose-text').children('Cette action n’est plus disponible pour une séance guidée.'),
      h.a.class('cta small').attr('href', AppRoute.Goals.href()).children('Retour aux objectifs')
    )

const GuidedPageMessage = UiSchema.TaggedEnum({ Came: { at: Schema.Finite } })

const Come = Command.make('Come', {}, () =>
  Effect.map(Clock.currentTimeMillis, (at) => GuidedPageMessage.Came({ at }))
)

export const GuidedPage = Html.component({
  name: 'GuidedPage',
  props: Schema.Struct({ route: AppRoute.subset(['Guided']) }),
  // When the page came: a reading already a minute old then (GetGoals's staleTime) was not up to date
  model: Schema.Struct({ came: Schema.NullOr(Schema.Finite) }),
  message: GuidedPageMessage,
  restore: false,
  queries: {
    goals: { query: GetGoals, args: () => ({}) },
    settings: { query: GetSettings, args: () => ({}) },
  },
}).make({
  init: ($) => $.set({ came: null }).run(Come.make()),
  update: (_, { at }) => ({ came: at }),
  head: () => [Head.title(TITLE)],
  view: (h, { came }) => {
    const { goal, action } = h.props.route.search
    const { goals } = h.queries
    const settings = Option.getOrUndefined(AsyncResult.value(h.queries.settings))
    // Only an up to date reading says that its action is gone, and it stands while the next one is on its
    // way, or once that one is cut; one from before the page came may be older than the action
    const isSettled = AsyncResult.isSuccess(goals) && !goals.waiting
    const read = pipe(
      goals,
      AsyncResult.flatMap((view, { timestamp }) => {
        const isUpToDate = isSettled || (came !== null && timestamp >= came - MINUTE)
        const session =
          goal === undefined && action === undefined
            ? Option.some(BREATHING)
            : sessionOf(view, goal ?? '', action ?? '')
        return isUpToDate || Option.isSome(session)
          ? AsyncResult.success({ session, today: view.today })
          : AsyncResult.initial(true)
      })
    )
    return h.main.children(
      Option.isNone(AsyncResult.value(read)) && TitleAlone(h, TITLE),
      lastRead(h, read, 'La séance ne se charge pas.', ({ session, today }) =>
        Option.match(session, {
          onNone: () => [Gone(h)],
          onSome: ({ exercise, about }) => [
            h.header
              .key('head')
              .class('page-head')
              .children(h.div(h.h1(exercise.name), h.p.class('lead').children(about))),
            GuidedPlayer(h, {
              // Another action is another session
              key: exercise.kind === 'breathing' ? 'free' : exercise.action,
              props: {
                exercise,
                today,
                journal: settings?.features.includes('journal') ?? false,
              },
            }),
          ],
        })
      )
    )
  },
})
