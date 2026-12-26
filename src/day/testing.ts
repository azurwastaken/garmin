import { Array as Arr, DateTime } from 'effect'

import { anatomyCatalog } from '../../test/fixtures.ts'
import { instantOf } from '../caffeine/intake.ts'
import type { CaffeineToday } from '../caffeine/kinetics.ts'
import { addDays } from '../days.ts'
import type { GoalView } from '../goals/plans.ts'
import type { NoteBody } from '../journal/note.ts'
import type { Things } from '../memory/thing.ts'
import { morningOf } from '../morning/morning.ts'
import type { MorningInputs } from '../morning/morning.ts'
import type { StatusPeriod } from '../morning/status.ts'
import { eatenOn } from '../nutrition/eaten.ts'
import type { FoodEntry } from '../nutrition/eaten.ts'
import type { ListedRace } from '../races/races.ts'
import type { Plan } from '../sleep-insights.ts'
import type { Night, SleepNight } from '../stats.ts'
import type { Reading } from '../today.ts'

import type { DayGarmin } from './day.ts'
import type { DayInput } from './view.ts'
import type { WeekActivity, WeekPlanned } from './week.ts'

// Made-up days for the day's tests: a Monday in December (Paris is UTC+1), its nights on their
// normal, a person who sleeps 7 h 21 and plans a run.

export const DAY = '2026-12-07'

// The epoch ms of a Paris clock on a day of December
export const at = (clock: string, day = DAY) =>
  DateTime.toEpochMillis(DateTime.makeUnsafe(`${day}T${clock}:00+01:00`))

// 28 nights on their normal (HRV 40, resting HR 54), then today's, unless it is null
export const readings = (today: Partial<Reading> | null = {}): Array<Reading> => [
  ...Arr.makeBy(28, (index) => ({
    day: addDays(DAY, -1 - index),
    hrv: 40,
    resting_hr: 54,
    recovery_time_h: 0,
  })),
  ...(today === null ? [] : [{ day: DAY, hrv: 40, resting_hr: 54, recovery_time_h: 0, ...today }]),
]

// A plan that puts tonight's bed at `bed` (noon axis) and the wake at 07:10
export const planned = (bed = 670, wake = 1150): Plan => ({
  kind: 'plan',
  window: {
    bed_min: bed,
    wake_min: wake,
    sleep_s: (wake - bed) * 60,
    awake_s: 1200,
    anchor: { kind: 'anchor', wake_min: wake, mornings: 20 },
    plateau: { label: '7 h 30 à 8 h', sleep_s: 27_000, nights: 12, score: 82, best_score: 82 },
    best: null,
    clamped_to: null,
    sentence: 'Couché vers 23:10.',
  },
  debt: { target_s: 27_000, nights: 7, debt_s: 1800 },
  tonight: { bed_min: bed, wake_min: wake, earlier_min: 0, reasons: [], sentence: 'Ce soir.' },
  meal_timing: {
    dinner_by: bed - 120,
    breakfast_from: bed + 600,
    light_from: wake,
    light_to: wake + 60,
    dinner_sentence: 'Dîner fini vers 21:10.',
    light_sentence: 'Dehors après le lever.',
  },
})

export const tooFew: Plan = {
  kind: 'too-few',
  missing: ['plateau'],
  mornings: 3,
  reason: 'Pas assez de nuits.',
}

export const night = (sleep_s: number | null = 26_460, day = DAY): Night => ({
  day,
  sleep_s,
  sleep_score: 80,
  hrv: 40,
  hrv_status: 'BALANCED',
  resting_hr: 54,
  readiness: 70,
  body_battery_wake: 80,
  vo2max: 52,
})

// A night as the sleep page reads it, only its length known
export const sleepNight = (day: string, sleep_s: number | null): SleepNight => ({
  day,
  sleep_start: null,
  sleep_end: null,
  bed_min: null,
  wake_min: null,
  sleep_s,
  deep_s: null,
  light_s: null,
  rem_s: null,
  awake_s: null,
  nap_s: null,
  sleep_score: null,
  hrv: null,
  hrv_weekly: null,
  hrv_status: null,
  hrv_baseline_low: null,
  hrv_baseline_high: null,
  resting_hr: null,
  respiration_avg: null,
  spo2_avg: null,
  body_battery_charged: null,
  body_battery_wake: null,
  readiness: null,
})

export const activity = (
  id: number,
  clock: string,
  extra: Partial<WeekActivity> = {}
): WeekActivity => ({
  id,
  day: DAY,
  clock,
  name: null,
  sport: 'running',
  minutes: 45,
  elapsed_minutes: 47,
  km: 8.2,
  z45_minutes: 0,
  ...extra,
})

export const session = (name: string, extra: Partial<WeekPlanned> = {}): WeekPlanned => ({
  day: DAY,
  name,
  description: null,
  sport: 'running',
  steps: null,
  minutes: 45,
  km: null,
  kind: 'easy',
  ...extra,
})

export const pain = (value: number, structure = 'patellar_ligament_r', day = DAY) => ({
  time: `${day}T07:00:00.000Z`,
  day,
  text: `${value}/10`,
  body: {
    structure,
    side: 'right',
    pain: value,
    kind: 'vive',
    when: ['effort'],
  } satisfies NoteBody,
})

export const food = (entries: ReadonlyArray<Partial<FoodEntry>>, kcal = 2400, protein = 130) => ({
  target: { kcal, protein_g: protein, run_carbs_g_per_h: null },
  eaten: eatenOn(
    Arr.map(entries, (entry, index) => ({
      day: DAY,
      id: `food-${index}`,
      time: `${DAY} 08:10:00`,
      meal: 'breakfast' as const,
      name: 'Flocons d’avoine',
      amount: null,
      unit: null,
      kcal: 320,
      carb_g: 50,
      protein_g: 17,
      fat_g: 6,
      ...entry,
    })),
    DAY
  ),
})

export const caffeine = (extra: Partial<CaffeineToday> = {}): CaffeineToday => ({
  today: DAY,
  intakes: [],
  total_mg: 0,
  over_day_limit: false,
  strong: [],
  now_mg: 0,
  bedtime: { at: instantOf(at('23:10')), clock: '23:10' },
  bedtime_source: { kind: 'tonight' },
  bedtime_mg: 0,
  cutoff: { at: instantOf(at('14:10')), clock: '14:10' },
  cutoff_passed: false,
  rule_cutoff: { at: instantOf(at('16:10')), clock: '16:10' },
  short_night: { kind: 'unknown' },
  ...extra,
})

export const connected: DayGarmin = {
  connected: true,
  trouble: null,
  syncing: false,
  last_ok: `${DAY}T06:00:00.000Z`,
}

export interface Situation {
  readonly clock: string
  readonly today_on?: boolean
  readonly readings?: ReadonlyArray<Reading>
  readonly plan?: Plan
  readonly night?: Night | null
  readonly sleep_nights?: ReadonlyArray<SleepNight>
  readonly activities?: ReadonlyArray<WeekActivity>
  readonly planned?: ReadonlyArray<WeekPlanned>
  readonly pains?: ReadonlyArray<ReturnType<typeof pain>>
  readonly statuses?: ReadonlyArray<StatusPeriod>
  readonly food?: DayInput['food']
  readonly caffeine?: CaffeineToday | null
  readonly things?: Things | null
  readonly goals?: ReadonlyArray<GoalView> | null
  readonly races?: ReadonlyArray<ListedRace> | null
  readonly garmin?: DayGarmin
  readonly scale?: boolean
  readonly weighed?: boolean
  readonly morning?: Partial<MorningInputs>
}

// The whole day's input of a situation: the morning decided by the real morningOf over it
export const dayInput = (situation: Situation): DayInput => {
  const plan = situation.plan ?? planned()
  const lastNight = situation.night === undefined ? night() : situation.night
  const activities = situation.activities ?? []
  const today = Arr.filter(situation.planned ?? [], (row) => row.day === DAY)
  const morning = morningOf({
    day: DAY,
    readings: situation.readings ?? readings(),
    night: lastNight?.day === DAY ? lastNight : null,
    sleepPlan: plan,
    painNotes: situation.pains ?? [],
    catalog: Arr.isReadonlyArrayEmpty(situation.pains ?? []) ? null : anatomyCatalog,
    statuses: situation.statuses ?? [],
    planned: Arr.map(today, (row, index) => ({ ...row, id: index + 1 })),
    done: Arr.filter(activities, (done) => done.day === DAY),
    z4FloorBpm: 160,
    strength: null,
    ...situation.morning,
  })
  return {
    at: at(situation.clock),
    today_on: situation.today_on ?? true,
    morning,
    sleep_plan: plan,
    night: lastNight,
    sleep_nights: situation.sleep_nights ?? [],
    facts: {
      sleep:
        lastNight === null
          ? null
          : {
              day: lastNight.day,
              start: `${addDays(DAY, -1)}T22:30:00.000Z`,
              end: `${DAY}T05:51:00.000Z`,
            },
      activities,
      planned: situation.planned ?? [],
    },
    load: { last7: 420, before7: 380 },
    notes: [],
    garmin: situation.garmin ?? connected,
    scale: situation.scale ?? false,
    weighed: situation.weighed ?? false,
    food: situation.food ?? null,
    caffeine: situation.caffeine ?? null,
    things: situation.things ?? null,
    goals: situation.goals ?? null,
    races: situation.races ?? null,
  }
}
