import { Array as Arr, Clock, Effect, pipe } from 'effect'

import { parisWall } from '../days.ts'

import { askedOf, keptOf, logsOf, namesOf, planOf, readHevy, tiesOf, unansweredOf } from './hevy.ts'
import type { HevyNames, HevyPlan, HevySession, LeftOut } from './hevy.ts'
import type { Chosen, LoggedSession } from './log.ts'
import { Logbook } from './logbook.ts'
import { Strength } from './strength.ts'

// A Hevy export in two calls that read it alike: what it holds, nothing written; then the same text with what was said
// of its names, its new days written whole or not at all. Between the two a day may be freed, an exercise may go: a name
// without an answer that holds is asked again, never kept unseen.

export interface HevyPreview {
  // When it was looked at, the day its dates are said from
  readonly today: string
  // The file's sessions: to add, on the days the logbook has, left out
  readonly read: number
  readonly add: number
  readonly aside: number
  readonly left: LeftOut
  // The logbook's own sessions of those days, newest first
  readonly noted: ReadonlyArray<{
    readonly day: string
    readonly title: string
    readonly exercises: number
  }>
  // The names to ask, the most done first
  readonly unsure: ReadonlyArray<{
    readonly name: string
    readonly guess: string | null
    readonly among: ReadonlyArray<{ readonly id: string; readonly name: string }>
  }>
}

// The sessions written, the days left aside
interface Added {
  readonly _tag: 'Added'
  readonly added: number
  readonly noted: number
}
// Nothing written: names have no answer that holds. The file looked at again, and what was said that its
// lists still have; lost: the names whose choice is no more in theirs
interface Asks {
  readonly _tag: 'Asks'
  readonly chosen: Chosen
  readonly lost: ReadonlyArray<string>
  readonly preview: HevyPreview
}
// What an import did
export type Brought = Added | Asks

const daysOf = (sessions: ReadonlyArray<{ readonly day: string }>): ReadonlySet<string> =>
  new Set(Arr.map(sessions, ({ day }) => day))

// What a name without its equipment is depends on the loads of all its sets: told by the whole file in
// both calls, or one shown as tied would be written as kept
const opened = Effect.fnUntraced(function* (text: string) {
  const sessions = yield* readHevy(text)
  const catalogue = yield* Strength.use((strength) => strength.catalogue)
  return { sessions, catalogue, names: namesOf(sessions, catalogue) }
})

const previewOf = (seen: {
  readonly today: string
  readonly sessions: ReadonlyArray<HevySession>
  readonly plan: HevyPlan
  readonly logged: ReadonlyArray<LoggedSession>
  readonly unsure: HevyNames['unsure']
}): HevyPreview => {
  const { add, aside, left } = seen.plan
  const days = daysOf(aside)
  return {
    today: seen.today,
    read: seen.sessions.length,
    add: add.length,
    aside: aside.length,
    left,
    noted: pipe(
      seen.logged,
      Arr.filter(({ day }) => days.has(day)),
      Arr.map(({ day, title, sets }) => ({
        day,
        title,
        exercises: new Set(Arr.map(sets, ({ exercise }) => exercise)).size,
      }))
    ),
    unsure: Arr.map(seen.unsure, ({ name, guess, among }) => ({
      name,
      guess: guess?.id ?? null,
      among: Arr.map(among, (known) => ({ id: known.id, name: known.name })),
    })),
  }
}

// The file as it is now, and what its lists are made of
const looked = Effect.fnUntraced(function* (text: string) {
  const { sessions, catalogue, names } = yield* opened(text)
  const logged = yield* Strength.use((strength) => strength.noted)
  const now = yield* Clock.currentTimeMillis
  const plan = planOf(sessions, { noted: daysOf(logged), now })
  const asked = askedOf(names, plan.add)
  const { day: today } = parisWall(now)
  return { asked, catalogue, preview: previewOf({ today, sessions, plan, logged, unsure: asked }) }
})

export const previewHevy = (text: string) => Effect.map(looked(text), ({ preview }) => preview)

export const bringHevy = Effect.fnUntraced(function* ({
  text,
  chosen,
}: {
  readonly text: string
  readonly chosen: Chosen
}) {
  const { sessions, catalogue, names } = yield* opened(text)
  const now = yield* Clock.currentTimeMillis
  const added = yield* Logbook.use((logbook) =>
    // Under its lock: what is asked is asked of the very sessions that would be written
    logbook.bring<Added | null>((noted) => {
      const { add, aside } = planOf(sessions, { noted, now })
      const unanswered = unansweredOf(askedOf(names, add), chosen, catalogue)
      return Arr.isReadonlyArrayNonEmpty(unanswered)
        ? { add: [], answer: null }
        : {
            add: logsOf(add, tiesOf(names, chosen, catalogue)),
            answer: { _tag: 'Added', added: add.length, noted: daysOf(aside).size },
          }
    })
  )
  if (added !== null) {
    return added
  }
  const { asked, catalogue: current, preview } = yield* looked(text)
  const asks: Asks = { _tag: 'Asks', ...keptOf(asked, chosen, current), preview }
  return asks
})
