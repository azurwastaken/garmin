import { Array as Arr, Clock, Context, Effect, Layer, Option } from 'effect'
import type { SqlError } from 'effect/sql'

import { askClaude, Assistant } from '../assistant/assistant.ts'
import type { AssistantError } from '../assistant/claude-code.ts'
import type { Instant } from '../caffeine/intake.ts'
import { earlierDay, parisWall } from '../days.ts'
import { Database } from '../db.ts'
import { Goals } from '../goals/goals.ts'
import { ChangeRefused, jsonFiles } from '../json-files.ts'
import type { Unreadable } from '../json-files.ts'
import { isRun } from '../nutrition/day-type.ts'
import { Races } from '../races/races.ts'
import { Settings } from '../settings.ts'
import { Strength } from '../strength/strength.ts'
import type { StrengthError } from '../strength/strength.ts'

import { bossesOf, choicesOf } from './bosses.ts'
import type { BossReads, BossSeen } from './bosses.ts'
import { draftQuestion, reportOf } from './season-report.ts'
import type { SeasonReport } from './season-report.ts'
import { savedSeason, SeasonsJson, seasonsOn, timeOf, withoutSeason } from './season.ts'
import type { Choices, Season, SeasonEdit, SeasonList, SeasonTime } from './season.ts'

// The seasons' store (data/seasons.json, the source of truth, never in SQLite): each change a pure function
// of the list under the file's lock, each view what the watch, the calendar, the goals and the logbook say
// of it now. A part of the app that is off hides what a season has of it, and takes nothing away

const FILE = 'seasons.json'

type Refusal = ChangeRefused | Unreadable
// A review reads the logbook too
type ReviewFailure = SqlError.SqlError | StrengthError | Unreadable

// A season with where it stands: the titles of its goals in front, its tests
export interface SeasonSeen {
  readonly season: Season
  readonly time: SeasonTime
  readonly focus: ReadonlyArray<string>
  readonly bosses: ReadonlyArray<BossSeen>
}

export interface SeasonsView {
  readonly today: string
  readonly head: SeasonSeen | null
  readonly ahead: SeasonList
  readonly past: SeasonList
  readonly choices: Choices
}

// The season under way, as said on the card of a goal it has in front
export interface SeasonTag {
  readonly name: string
  readonly week: number
  readonly weeks: number
  readonly goals: ReadonlyArray<Instant>
}

export class Seasons extends Context.Service<
  Seasons,
  {
    readonly view: Effect.Effect<SeasonsView, SqlError.SqlError | Unreadable>
    // Null with none under way, and when the part is off or the file does not read: a goal's card stands
    // without it
    readonly tag: Effect.Effect<SeasonTag | null>
    // Null: no such season, or one not over yet
    readonly report: (id: Instant) => Effect.Effect<SeasonReport | null, ReviewFailure>
    // A new one for no id; what is not said stays
    readonly save: (
      id: Instant | null,
      edit: SeasonEdit
    ) => Effect.Effect<Season, Refusal | SqlError.SqlError>
    readonly remove: (id: Instant) => Effect.Effect<Season, Refusal>
    // The text of a review, nothing saved
    readonly draft: (
      id: Instant
    ) => Effect.Effect<string, AssistantError | ChangeRefused | ReviewFailure>
  }
>()('health/Seasons') {
  static readonly layer = Layer.effect(
    Seasons,
    Effect.gen(function* () {
      const files = yield* jsonFiles(SeasonsJson)
      const { sql } = yield* Database
      const races = yield* Races
      const goals = yield* Goals
      const strength = yield* Strength
      const settings = yield* Settings
      const assistant = yield* Assistant

      const onFile = Effect.map(files.read(FILE), (seasons) => seasons ?? [])

      // The seasons on file, and the parts that are on
      const seen = Effect.gen(function* () {
        const seasons = yield* onFile
        const at = yield* Clock.currentTimeMillis
        const { features } = yield* settings.get
        return {
          at,
          today: parisWall(at).day,
          seasons,
          features,
          races: features.includes('races') ? yield* races.list : null,
          goals: features.includes('goals') ? yield* goals.reads : null,
        }
      })
      type Seen = Effect.Success<typeof seen>

      // With the runs done and planned that its tests read
      const readsFor = Effect.fnUntraced(function* (
        { from, to, bosses }: Season,
        { today, races: listed, goals: read }: Seen
      ) {
        const raced = Arr.flatMap(listed ?? [], (race) =>
          race._tag === 'Race' &&
          Arr.some(bosses, (ref) => ref.kind === 'race' && ref.slug === race.slug)
            ? [race.date]
            : []
        )
        const done = yield* sql<{
          day: string
          sport: string | null
          km: number | null
          elapsed_s: number | null
        }>`
          SELECT day, sport, distance_m / 1000 AS km, elapsed_s FROM activities
          WHERE day BETWEEN ${Arr.reduce(raced, from, earlierDay)} AND ${to}`
        const planned = yield* sql<{ day: string; sport: string | null }>`
          SELECT day, sport FROM planned_workouts WHERE day BETWEEN ${today} AND ${to}`
        const reads: BossReads = {
          today,
          races: listed,
          goals: read,
          runs: Arr.filter(done, ({ sport }) => isRun(sport)),
          planned: Arr.map(
            Arr.filter(planned, ({ sport }) => isRun(sport)),
            ({ day }) => day
          ),
        }
        return reads
      })

      const report = Effect.fnUntraced(function* (id: Instant) {
        const now = yield* seen
        const found = Arr.findFirst(now.seasons, (one) => one.id === id && one.to < now.today)
        if (Option.isNone(found)) {
          return null
        }
        const reads = yield* readsFor(found.value, now)
        const lifts = now.features.includes('strength') ? (yield* strength.done).progressions : []
        return reportOf(found.value, { ...reads, lifts })
      })

      return {
        view: Effect.gen(function* () {
          const now = yield* seen
          const { head, ahead, past } = seasonsOn(now.seasons, now.today)
          return {
            today: now.today,
            head: head && {
              season: head,
              time: timeOf(head, now.today),
              focus: Arr.flatMap(now.goals ?? [], ({ goal }) =>
                head.focus_goals.includes(goal.id) ? [goal.title] : []
              ),
              bosses: bossesOf(head, yield* readsFor(head, now)),
            },
            ahead,
            past,
            choices: choicesOf(now),
          }
        }),
        tag: Effect.gen(function* () {
          if (!(yield* settings.enabled('game'))) {
            return null
          }
          const { day: today } = parisWall(yield* Clock.currentTimeMillis)
          const { head } = seasonsOn(yield* onFile, today)
          const time = head && timeOf(head, today)
          return head !== null && time?.state === 'active'
            ? { name: head.name, week: time.week, weeks: time.weeks, goals: head.focus_goals }
            : null
        }).pipe(Effect.orElseSucceed(() => null)),
        report,
        save: (id, edit) =>
          Effect.flatMap(seen, (now) =>
            files.update(FILE, (current) => savedSeason(current, id, edit, choicesOf(now), now.at))
          ),
        remove: (id) => files.update(FILE, (current) => withoutSeason(current, id)),
        draft: (id) =>
          Effect.gen(function* () {
            const told = yield* report(id)
            if (told === null) {
              return yield* new ChangeRefused({
                message: 'Pas de saison terminée à cette adresse.',
              })
            }
            const { summary } = yield* askClaude(draftQuestion(told)).pipe(
              Effect.provideService(Assistant, assistant)
            )
            return summary
          }),
      }
    })
  )
}
