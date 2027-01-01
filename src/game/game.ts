import { Array as Arr, Effect } from 'effect'

import { addDays, earlierDay, mondayOf, parisToday } from '../days.ts'
import { Database } from '../db.ts'
import type { Read } from '../goals/adherence.ts'
import { awayDays, factsBetween, metricsOf, restingDays } from '../goals/facts.ts'
import type { Facts } from '../goals/facts.ts'
import { needsBody } from '../goals/goal.ts'
import { Goals } from '../goals/goals.ts'
import { timesOf } from '../goals/practice.ts'
import { Statuses } from '../morning/statuses.ts'
import { isEndurance } from '../nutrition/day-type.ts'
import { sessionsBetween } from '../nutrition/nutrition.ts'
import type { DatedSession } from '../nutrition/nutrition.ts'
import { dailyWeighIns } from '../nutrition/trend.ts'
import type { BodyRow, DailyWeighIns } from '../nutrition/trend.ts'
import { Settings } from '../settings.ts'
import { Strength } from '../strength/strength.ts'
import type { StrengthDone } from '../strength/strength.ts'

import { goalFeats, ratiosOf, strengthFeats } from './achievements.ts'
import type { Feat, StrengthRead } from './achievements.ts'
import {
  enduranceRank,
  goalRank,
  NIGHT_DAYS,
  RANK_DAYS,
  RANK_WEEKS,
  recoveryRank,
  strengthRank,
} from './ranks.ts'
import type { PillarRank } from './ranks.ts'
import { goalRecords, liftRecords } from './records.ts'
import type { GoalRecords, LiftRecord } from './records.ts'

// The /progression page: where each domain stands, the best of each goal and lift, and the feats, all
// worked out again from the days at each read. Nothing of it is ever written

// sports: every one there ever was; sessions: from the first of the 13 Mondays or of the 90 days, the
// earlier; slept: whether a night was ever measured; goals, strength: null while their part is off
export interface GameReads {
  readonly today: string
  readonly sports: ReadonlyArray<string>
  readonly sessions: ReadonlyArray<DatedSession>
  readonly vo2max: number | null
  readonly slept: boolean
  readonly facts: Facts
  readonly goals: ReadonlyArray<Read> | null
  readonly strength:
    | (StrengthDone & Pick<StrengthRead, 'off'> & { readonly weighIns: DailyWeighIns })
    | null
}

export interface GameView {
  readonly today: string
  // The goals' own, then the body's
  readonly pillars: ReadonlyArray<PillarRank>
  readonly records: {
    readonly goals: ReadonlyArray<GoalRecords>
    readonly lifts: ReadonlyArray<LiftRecord>
  }
  // None while neither the goals nor the strength are on
  readonly feats: ReadonlyArray<Feat>
}

export const gameOf = ({
  today,
  sports,
  sessions,
  vo2max,
  slept,
  facts,
  goals,
  strength,
}: GameReads): GameView => {
  const practised = Arr.map(goals ?? [], (one) => ({ one, times: timesOf(one) }))
  const open = Arr.filter(practised, ({ one }) => one.goal.state.kind === 'open')
  const lifts = strength?.progressions ?? []
  const ratios = strength === null ? [] : ratiosOf(lifts, strength.weighIns)
  return {
    today,
    pillars: [
      // Those of the body climb with its domains
      ...Arr.flatMap(open, ({ one, times }) =>
        needsBody(one.goal) ? [] : [goalRank(one.goal, times)]
      ),
      enduranceRank({
        today,
        ever: Arr.some(sports, isEndurance),
        sessions: Arr.filter(sessions, ({ sport }) => isEndurance(sport)),
        vo2max,
      }),
      ...(strength === null ? [] : [strengthRank({ today, days: strength.days, ratios })]),
      recoveryRank({ today, ever: slept, facts }),
    ],
    records: {
      goals: Arr.getSomes(Arr.map(open, ({ one, times }) => goalRecords(one, times))),
      lifts: liftRecords(lifts),
    },
    feats: [
      ...(goals === null ? [] : goalFeats(practised, today)),
      ...(strength === null ? [] : strengthFeats({ ...strength, today, ratios })),
    ],
  }
}

const strengthRead = Effect.fnUntraced(function* (today: string) {
  const { sql } = yield* Database
  const done = yield* Strength.use((service) => service.done)
  const weighIns = dailyWeighIns(
    yield* sql<BodyRow>`
      SELECT time, day, weight_kg, body_fat_pct, muscle_mass_kg, source FROM body
      WHERE weight_kg IS NOT NULL ORDER BY time`
  )
  const periods = yield* Statuses.use((service) => service.list)
  const span = { from: mondayOf(Arr.reduce(done.days, today, earlierDay)), to: today }
  const off = new Set([...restingDays(periods, span, true), ...awayDays(periods, span).keys()])
  return { ...done, weighIns, off }
})

export const game = Effect.gen(function* () {
  const { sql } = yield* Database
  const today = yield* parisToday
  const { features } = yield* Settings.use((settings) => settings.get)
  const since = addDays(today, 1 - RANK_DAYS)
  const firstWeek = addDays(mondayOf(today), -7 * (RANK_WEEKS - 1))
  const sports = yield* sql<{ sport: string }>`
    SELECT DISTINCT sport FROM activities WHERE sport IS NOT NULL`
  const nights = yield* sql`SELECT day FROM daily WHERE sleep_s > 0 LIMIT 1`
  const [latest] = yield* sql<{ vo2max: number }>`
    SELECT vo2max FROM daily
    WHERE vo2max IS NOT NULL AND day BETWEEN ${since} AND ${today} ORDER BY day DESC LIMIT 1`
  return gameOf({
    today,
    sports: Arr.map(sports, ({ sport }) => sport),
    sessions: yield* sessionsBetween(earlierDay(since, firstWeek), today),
    vo2max: latest?.vo2max ?? null,
    slept: nights.length > 0,
    facts: yield* factsBetween(
      { from: addDays(today, 1 - NIGHT_DAYS), to: today },
      metricsOf(features)
    ),
    goals: features.includes('goals') ? yield* Goals.use((service) => service.reads) : null,
    strength: features.includes('strength') ? yield* strengthRead(today) : null,
  })
})
