import { Array as Arr, Clock, Effect } from 'effect'

import { Anatomy, readableCatalog } from '../anatomy/anatomy.ts'
import { askClaude } from '../assistant/assistant.ts'
import type { Photo } from '../assistant/attachment.ts'
import { addDays, parisWall } from '../days.ts'
import type { Feature } from '../features.ts'
import { Goals } from '../goals/goals.ts'
import type { GoalView } from '../goals/plans.ts'
import { Memory } from '../memory/memory.ts'
import { boardOf } from '../memory/thing.ts'
import { Statuses } from '../morning/statuses.ts'
import { Nutrition, todayOf } from '../nutrition/nutrition.ts'
import { withAbout } from '../profile/about.ts'
import type { KeptFact } from '../profile/fact.ts'
import { Settings } from '../settings.ts'
import { Stats } from '../stats.ts'
import { Tools } from '../tools.ts'

import { factsOf } from './facts.ts'
import { trackedOf } from './goals.ts'
import { isQuestion, saidOf, sayQuestion } from './said.ts'

// « Dis-moi » over the app's services: the goals read for any sentence, the facts of the day for a
// question only, Claude asked, its answer sorted by said.ts. Nothing is written here.

// What cannot be read is left out rather than failing the question
const orNone = <A, E, R>(read: Effect.Effect<A, E, R>) => Effect.orElseSucceed(read, () => null)
// A part read only while its part of the app is on
const partOf = <A, E, R>(on: boolean, read: Effect.Effect<A, E, R>) =>
  on ? orNone(read) : Effect.succeed(null)

const factsNow = Effect.fnUntraced(function* (
  features: ReadonlyArray<Feature>,
  goals: ReadonlyArray<GoalView> | null,
  at: number
) {
  const now = parisWall(at)
  const has = (feature: Feature) => Arr.contains(features, feature)
  const [morning, nutrition, planned, load, board] = yield* Effect.all([
    partOf(
      has('today'),
      Stats.use((stats) => stats.morning(now.day, { strength: has('strength') }))
    ),
    partOf(
      has('nutrition'),
      Effect.map(
        Nutrition.use((service) => service.view(90, now.day)),
        todayOf
      )
    ),
    orNone(Tools.use((tools) => tools.plannedWorkouts({ from: now.day, to: addDays(now.day, 6) }))),
    orNone(Tools.use((tools) => tools.weeklyLoad({ weeks: 2 }))),
    partOf(
      has('memory'),
      Effect.map(
        Memory.use((memory) => memory.list),
        (things) => boardOf(things, at)
      )
    ),
  ])
  return factsOf({ now, morning, nutrition, planned, load, goals, board })
})

export const say = Effect.fn('say')(function* (input: {
  readonly text: string | null
  readonly photo: Photo | null
  // What goes of its owner with a question; what is only sorted goes without
  readonly told: ReadonlyArray<KeptFact>
}) {
  const text = input.text ?? ''
  const { features } = yield* Settings.use((settings) => settings.get)
  const at = yield* Clock.currentTimeMillis
  const asking = isQuestion(text)
  const goals = yield* partOf(
    Arr.contains(features, 'goals'),
    Goals.use((store) => store.views)
  )
  const tracked = trackedOf(goals ?? [])
  const facts = asking ? yield* factsNow(features, goals, at) : null
  const question = sayQuestion({ text, photo: input.photo, tracked, facts, at })
  const answer = yield* askClaude(withAbout(question, asking ? input.told : []))
  const catalog = Arr.contains(features, 'body')
    ? yield* Anatomy.use((anatomy) => readableCatalog(anatomy))
    : null
  const statuses =
    Arr.contains(features, 'today') && Arr.isReadonlyArrayNonEmpty(answer.statuses)
      ? yield* Statuses.use((store) => store.list)
      : []
  return saidOf(answer, {
    text,
    photo: input.photo !== null,
    at,
    features,
    catalog,
    asking,
    statuses,
    tracked,
  })
})
