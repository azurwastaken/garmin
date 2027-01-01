import { Array as Arr, Effect, Layer, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Html } from 'effect/ui/html'
import { HtmlLocator } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { Refused } from '../../api/rpcs.ts'
import type { GoalsView } from '../../api/views.ts'
import type { Goal } from '../../goals/goal.ts'
import { GetGoals } from '../queries/get-goals.ts'
import { deviceOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import { GoalCard } from './goal-card.ts'
import { goalsTrackerOf, TODAY } from './testing.ts'

// An open goal's card as its page draws it, over a goal kept by the core's own functions, for its tests
// and those of its parts

export const NOON = Date.parse(`${TODAY}T11:00:00.000Z`)

// A page of one card, its goal read again after each write
export const CardPage = Html.component({
  name: 'CardPage',
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { goals: { query: GetGoals, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const view = Option.getOrUndefined(AsyncResult.value(h.queries.goals))
    const goal = view?.goals[0]
    return h.div.children(
      view !== undefined &&
        goal !== undefined &&
        GoalCard(h, {
          props: {
            goal,
            at: view.at,
            today: view.today,
            metrics: view.metrics,
            assistant: view.assistant,
            about: view.about,
            season: view.season,
            asked: false,
            progression: view.progression,
          },
        })
    )
  },
})

type Calls = NonNullable<Parameters<typeof apiOf>[0]>

export const cardOf = (
  goal: Goal,
  options: { readonly view?: Partial<GoalsView>; readonly calls?: Calls } = {}
) => {
  const tracker = goalsTrackerOf([goal], options.view)
  return {
    tracker,
    layer: Layer.mergeAll(
      apiOf({ ...tracker.calls, ...options.calls }).pipe(Layer.provideMerge(TestHost.layer())),
      deviceOf({ store: {} }).layer
    ),
  }
}

export const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
export const heading = (name: string, level: number) => HtmlLocator.role('heading', { name, level })
export const text = (part: string) => Locator.text(part, { exact: false })
export const alert = HtmlLocator.role('alert')
// One line of the card, by its own words (another may hold it), and a control in it: the browser opens
// it, not the test host
export const fold = (words: string) =>
  Locator.make(`the fold « ${words} »`, (root) =>
    Arr.filter(Locator.all(root, Locator.className('dose-fold')), (node) =>
      Option.exists(
        Arr.head(Locator.all(node, Locator.tag('summary'))),
        (summary) => Locator.text(words, { exact: true }).all(summary).length > 0
      )
    )
  )
export const folded = (role: 'alert' | 'button' | 'textbox', name?: string) =>
  HtmlLocator.role(role, name === undefined ? { hidden: true } : { name, hidden: true })

// An answer the server holds back a second, and one it refuses
export const later = <A, E>(answer: Effect.Effect<A, E>) => Effect.delay(answer, '1 second')
export const refused = (message: string) => () => Effect.fail(new Refused({ status: 400, message }))
