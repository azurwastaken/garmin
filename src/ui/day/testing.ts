import { Array as Arr } from 'effect'

import type { DashboardView } from '../../api/views.ts'
import { DAY, dayInput, night } from '../../day/testing.ts'
import { addDays } from '../../days.ts'
import { leverWindows } from '../../nutrition/levers.ts'
import { nutritionView } from '../../nutrition/nutrition.ts'
import { DEFAULT_PLAN } from '../../nutrition/plan.ts'
import { dailyWeighIns } from '../../nutrition/trend.ts'
import { todayOf } from '../caffeine/testing.ts'

// What the board reads beside the day, made up: its 28 nights, its 12 weeks, its weight

// 28 nights, the last one the day's
const NIGHTS = Arr.makeBy(28, (index) => ({
  ...night(25_200 + (index % 3) * 600, addDays(DAY, index - 27)),
  hrv: 40 + (index % 5),
}))

export const WEEKS = Arr.makeBy(12, (index) => ({
  week: addDays('2026-09-21', index * 7),
  run_h: 3,
  bike_h: 0,
  other_h: 0,
  moving_h: 3,
  training_load: 300 + index * 10,
}))

export const dashboardOf = (): DashboardView => {
  const input = dayInput({ clock: '14:00' })
  return {
    dashboard: {
      today: DAY,
      morning: input.morning,
      day: { planned: [], burn: { kind: 'no-rest' }, protein_g: 130, weighed: false, notes: [] },
      totals: { activities: 300, first_day: '2024-01-01', days: 700, distance_km: 5000 },
      last7: { activities: 4, distance_km: 40, moving_h: 5, training_load: 420 },
      previous7: { activities: 3, distance_km: 35, moving_h: 4, training_load: 380 },
      night: NIGHTS.at(-1) ?? null,
      nights: NIGHTS,
      weeks: WEEKS,
      recent: [],
    },
    garmin: {
      session: {
        logged_in: true,
        account: null,
        expires_at: null,
        saved_at: null,
        refreshable: true,
      },
      syncing: false,
      backfilling: false,
      runs: [],
    },
    caffeine: todayOf([]),
  }
}

export const WEIGHT = nutritionView({
  plan: DEFAULT_PLAN,
  today: DAY,
  span: 90,
  weighIns: dailyWeighIns(
    Arr.makeBy(15, (index) => {
      const day = addDays(DAY, -2 * (14 - index))
      return {
        time: `${day}T06:00:00.000Z`,
        day,
        weight_kg: 72 - 0.1 * index,
        body_fat_pct: null,
        muscle_mass_kg: null,
        source: null,
      }
    })
  ),
  over: false,
  done: [],
  planned: [],
  burn: { before: [], resting: [] },
  z4FloorBpm: null,
  supplements: [],
  facts: { active_days: 20, strength_sessions: 4, running_km: 240, steps: [], nights: [] },
  windows: leverWindows(DAY),
  food: [],
})
