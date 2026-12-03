import { type Catalog, structureOf } from '../anatomy/catalog.ts'
import { clock } from '../components/format.ts'
import { addDays } from '../days.ts'
import type { Side } from '../journal/body-terms.ts'
import { type BodyNote, bodyHistory } from '../journal/history.ts'
import { round } from '../numbers.ts'
import {
  dayType,
  type DoneSession,
  type PlannedSession,
  plannedType,
  stillPlanned,
} from '../nutrition/day-type.ts'
import type { DayType } from '../nutrition/plan.ts'
import type { Plan } from '../sleep-insights.ts'
import type { StrengthMove } from '../strength/lighter.ts'
import { loadsPainfulRegion, type PainfulRegion } from '../strength/pain.ts'
import { daysApart, DEFAULT_PROGRAM } from '../strength/program.ts'
import type { StrengthToday } from '../strength/strength.ts'
import { type Reading, verdict, type Verdict } from '../today.ts'

import {
  type AheadDay,
  type Decision,
  decide,
  LOWER_LIMB_REGIONS,
  PAIN_CAP,
  PAIN_DAYS,
  type SessionKind,
} from './decision.ts'
import { activeOn, isActiveOn, type StatusPeriod } from './status.ts'

// The morning, without I/O: one answer to "can I train today, and what exactly do I do?", the
// same on the home page's « Ce matin » card and in the MCP's morning_check (Stats.morning reads
// its inputs). It puts together what exists: the night's verdict (today.ts), the sleep plan
// (sleep-insights.ts), the pains of the body map (journal/history.ts), the status periods
// (status.ts), the planned sessions typed as the nutrition plan types a day (day-type.ts) and
// today's strength session (strength.ts), then decides (decision.ts).

// The days read ahead: the week a session can move into, and the day after it
export const AHEAD_DAYS = 8

export interface MorningSession {
  // The Garmin calendar's entry (planned_workouts.id); null for the programme's proposal
  readonly id: number | null
  readonly from: 'calendar' | 'proposal'
  readonly name: string
  readonly sport: string | null
  readonly minutes: number | null
  readonly km: number | null
  readonly steps: string | null
  readonly kind: SessionKind
  // Why that kind, in French
  readonly why: string
  // A session done that day replaced it (the same sport)
  readonly done: boolean
}

export interface MorningDay {
  readonly day: string
  // The day's type as the nutrition plan reads it (done and still planned): rest without a session
  readonly kind: DayType
  readonly why: string
  readonly sessions: ReadonlyArray<MorningSession>
}

export interface MorningSleep {
  // Last night's (the night ending this morning), null until the watch syncs it
  readonly last_h: number | null
  readonly score: number | null
  // The 7 nights' deficit against the plateau sleep; null while the nights are too few for a plan
  readonly debt_h: number | null
  // Tonight's target, asleep by (Paris)
  readonly tonight: string | null
  // Tonight's advice, or why there is none
  readonly sentence: string
}

export interface MorningPain {
  readonly structure: string
  readonly side: Side
  // "tendon rotulien, côté droit"; the id without the anatomy catalog
  readonly label: string
  // The model's region (knee, thigh…); null without the catalog
  readonly region: string | null
  // A lower limb's: running loads it. Unknown (no catalog) counts as one: the model is a lower body
  readonly lower_limb: boolean
  readonly latest: number
  readonly worst: number
  // Its trend over the days: the latest minus the first
  readonly change: number
  readonly trend: 'worse' | 'steady' | 'better'
  readonly last_day: string
}

export interface Morning {
  readonly day: string
  readonly verdict: Verdict
  readonly sleep: MorningSleep
  // The pains of PAIN_CAP/10 or more over the PAIN_DAYS days, the worst now first
  readonly pains: ReadonlyArray<MorningPain>
  // The status period active that day, the heaviest one (an illness over a trip)
  readonly status: StatusPeriod | null
  readonly today: MorningDay
  readonly tomorrow: MorningDay
  // Today's strength session as the Renfo page has it, for its player
  readonly strength: StrengthToday | null
  readonly decision: Decision
}

// A calendar entry, from day to day + AHEAD_DAYS
export interface PlannedRow extends PlannedSession {
  readonly id: number
  readonly day: string
}

export interface MorningInputs {
  readonly day: string
  // The nights from 28 days before to the day (today.ts)
  readonly readings: ReadonlyArray<Reading>
  // The day's night
  readonly night: { readonly sleep_s: number | null; readonly sleep_score: number | null } | null
  readonly sleepPlan: Plan
  // The pains pinned, in day then time order: those of the PAIN_DAYS days ending the day count
  readonly painNotes: ReadonlyArray<BodyNote>
  readonly catalog: Catalog | null
  readonly statuses: ReadonlyArray<StatusPeriod>
  readonly planned: ReadonlyArray<PlannedRow>
  // The day's activities
  readonly done: ReadonlyArray<DoneSession>
  readonly z4FloorBpm: number | null
  readonly strength: StrengthToday | null
}

const STRENGTH = 'strength_training'

const sessionOf = (
  row: PlannedSession & Pick<MorningSession, 'id' | 'from'>,
  z4FloorBpm: number | null,
  done: boolean
): MorningSession => {
  const typed = row.sport === STRENGTH ? null : plannedType([row], z4FloorBpm)
  return {
    id: row.id,
    from: row.from,
    name: row.name,
    sport: row.sport,
    minutes: row.minutes === null ? null : round(row.minutes),
    km: row.km === null ? null : round(row.km, 1),
    steps: row.steps,
    kind: typed?.type ?? 'strength',
    why: typed?.reason ?? 'séance de renfo',
    done,
  }
}

// A day's sessions: the calendar's, then the programme's strength proposal (today only, when the
// calendar has no strength session), each marked done when a session done replaced it
const dayOf = (
  day: string,
  rows: ReadonlyArray<PlannedRow>,
  done: ReadonlyArray<DoneSession>,
  proposal: StrengthToday | null,
  z4FloorBpm: number | null
): MorningDay => {
  const planned: Array<PlannedSession & Pick<MorningSession, 'id' | 'from'>> = [
    ...rows.map((row) => ({ ...row, from: 'calendar' as const })),
    ...(proposal?.from === 'proposal'
      ? [
          {
            id: null,
            from: 'proposal' as const,
            name: proposal.title,
            description: null,
            sport: STRENGTH,
            steps: null,
            minutes: null,
            km: null,
          },
        ]
      : []),
  ]
  const pending = new Set(stillPlanned(done, planned))
  // The calendar's alone, as nutrition_today types the day: the proposal is not on the watch
  const type = dayType(done, rows, z4FloorBpm)
  return {
    day,
    kind: type.type,
    why: type.reason,
    sessions: planned.map((row) => sessionOf(row, z4FloorBpm, !pending.has(row))),
  }
}

const painsOf = (
  day: string,
  notes: ReadonlyArray<BodyNote>,
  catalog: Catalog | null
): Array<MorningPain> => {
  const from = addDays(day, 1 - PAIN_DAYS)
  const within = notes.filter((note) => note.day >= from && note.day <= day)
  return bodyHistory({ from, to: day }, within, catalog)
    .structures.filter((trend) => trend.max_pain >= PAIN_CAP)
    .map((trend) => {
      const region = structureOf(catalog, trend.structure)?.region ?? null
      return {
        structure: trend.structure,
        side: trend.side,
        label: trend.names?.label ?? trend.structure,
        region,
        lower_limb: region === null || LOWER_LIMB_REGIONS.has(region),
        latest: trend.latest_pain,
        worst: trend.max_pain,
        change: trend.change,
        trend: trend.change > 0 ? 'worse' : trend.change < 0 ? 'better' : 'steady',
        last_day: trend.last_day,
      }
    })
}

const sleepOf = (night: MorningInputs['night'], plan: Plan): MorningSleep => ({
  last_h: night === null || night.sleep_s === null ? null : round(night.sleep_s / 3600, 1),
  score: night?.sleep_score ?? null,
  debt_h: plan.kind === 'plan' ? round(plan.debt.debt_s / 3600, 1) : null,
  tonight: plan.kind === 'plan' ? clock(plan.tonight.bed_min) : null,
  sentence: plan.kind === 'plan' ? plan.tonight.sentence : plan.reason,
})

// Today's strength moves, those that load a painful region flagged too (the programme's pain rule
// flags the structures in pain only)
const sparedMoves = (
  strength: StrengthToday | null,
  pains: ReadonlyArray<MorningPain>,
  catalog: Catalog | null
) => {
  const placeOf = (id: string): PainfulRegion | null => {
    const structure = structureOf(catalog, id)
    return structure === undefined ? null : { region: structure.region, side: structure.side }
  }
  const painful = {
    structures: new Set(pains.map((pain) => pain.structure)),
    regions: pains.flatMap((pain): Array<PainfulRegion> => {
      const place = placeOf(pain.structure)
      if (place === null) return []
      // A midline structure in pain is the region's on both sides, whatever side the note says
      return [place.side === 'midline' ? place : { region: place.region, side: pain.side }]
    }),
  }
  return (strength?.moves ?? []).map((move): StrengthMove => ({
    id: move.id,
    name: move.name,
    sets: move.sets,
    tempo: move.tempo,
    regression: move.regression,
    flagged: move.flagged || loadsPainfulRegion(move, painful, placeOf),
  }))
}

// An illness or an injury keeps a day from taking a moved session
const blocked = (statuses: ReadonlyArray<StatusPeriod>, day: string) =>
  statuses.some(
    (status) => (status.kind === 'ill' || status.kind === 'injured') && isActiveOn(status, day)
  )

export const morningOf = (inputs: MorningInputs): Morning => {
  const { day, z4FloorBpm } = inputs
  const tomorrowDay = addDays(day, 1)
  const on = (date: string) => inputs.planned.filter((row) => row.day === date)
  const today = dayOf(day, on(day), inputs.done, inputs.strength, z4FloorBpm)
  const tomorrow = dayOf(tomorrowDay, on(tomorrowDay), [], null, z4FloorBpm)
  const judged = verdict(day, inputs.readings)
  const pains = painsOf(day, inputs.painNotes, inputs.catalog)
  const status = activeOn(inputs.statuses, day)
  const ahead = Array.from({ length: AHEAD_DAYS }, (_, index): AheadDay => {
    const date = addDays(day, index + 1)
    return {
      day: date,
      kinds: on(date).map((row) => sessionOf({ ...row, from: 'calendar' }, z4FloorBpm, false).kind),
      blocked: blocked(inputs.statuses, date),
    }
  })
  return {
    day,
    verdict: judged,
    sleep: sleepOf(inputs.night, inputs.sleepPlan),
    pains,
    status,
    today,
    tomorrow,
    strength: inputs.strength,
    decision: decide({
      day,
      light: judged.kind === 'judged' ? judged.light : null,
      status,
      pains,
      sessions: today.sessions.filter((session) => !session.done),
      done: inputs.done.length,
      moves: sparedMoves(inputs.strength, pains, inputs.catalog),
      ahead,
      // The default programme's while the programme cannot be read
      strengthDaysApart: inputs.strength?.min_days_apart ?? daysApart(DEFAULT_PROGRAM),
    }),
  }
}
