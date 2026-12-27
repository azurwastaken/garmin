import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { goalView } from '../goals/plans.ts'
import type { GoalView } from '../goals/plans.ts'

import { dayGarminOf, goalsOver } from './views.ts'
import type { SyncRunView } from './views.ts'

// The connection as the home's day says it, from the Garmin page's own view, and what the week's
// page says of the goals

const run = (extra: Partial<SyncRunView>): SyncRunView => ({
  started_at: '2026-12-07T05:00:00.000Z',
  finished_at: '2026-12-07T05:01:00.000Z',
  ok: true,
  logged_out: false,
  account: null,
  files_written: 3,
  warnings: [],
  error: null,
  ...extra,
})

const garmin = (logged_in: boolean, runs: Array<SyncRunView>) => ({
  session: { logged_in, account: null, expires_at: null, saved_at: null, refreshable: logged_in },
  syncing: false,
  backfilling: false,
  runs,
})

const troubleOf = (logged_in: boolean, runs: Array<SyncRunView>) =>
  dayGarminOf(garmin(logged_in, runs), null).trouble

describe('the day’s Garmin', () => {
  test('needs the owner without a session, or with one Garmin refused', () => {
    expect(troubleOf(false, [])).toBe('Garmin non connecté')
    expect(troubleOf(true, [run({ ok: false, logged_out: true, error: 'refusé' })])).toBe(
      'Session Garmin refusée'
    )
  })

  test('needs nobody for a failed run among good ones: the next run retries it', () => {
    expect(troubleOf(true, [run({ ok: false, error: 'délai dépassé' }), run({})])).toBeNull()
    expect(troubleOf(true, [run({})])).toBeNull()
  })
})

describe('the goals over a week', () => {
  const ID = instantOf(Date.parse('2026-12-01T08:00:00.000Z'))
  // An open goal of one action ticked by hand since the 1st, as of `today`
  const ticked = (perWeek: number, today: string, days: ReadonlyArray<string>) =>
    goalView(
      {
        id: ID,
        title: 'Lire plus',
        why: null,
        by: null,
        state: { kind: 'open' },
        measure: null,
        method: {
          name: 'Dix pages',
          why: null,
          from: '2026-12-01',
          actions: [
            {
              id: ID,
              from: '2026-12-01',
              text: 'Lire dix pages',
              cue: 'après le café',
              per_week: perWeek,
              check: null,
            },
          ],
          former: [],
        },
        past: [],
        ticks: Arr.map(days, (day) => ({ action: ID, day: `2026-12-${day}` })),
      },
      { today, facts: new Map(), resting: new Set() }
    )
  const SUNDAY = '2026-12-27'
  const WEEK = '2026-12-21'

  test('count what each action asks a week, not every day it was left', () => {
    // Three a week, kept three: the four other days were never asked
    const thrice = ticked(3, SUNDAY, ['21', '23', '25'])
    expect(goalsOver([thrice], WEEK)).toStrictEqual({ done: 3, due: 3 })
    // Every day asked, kept twice, this Sunday still open
    const daily = ticked(7, SUNDAY, ['22', '24'])
    expect(goalsOver([thrice, daily], WEEK)).toStrictEqual({ done: 5, due: 10 })
    // A goal closed asks nothing more
    const closed: GoalView = { ...daily, state: { kind: 'dropped', on: SUNDAY } }
    expect(goalsOver([thrice, closed], WEEK)).toStrictEqual({ done: 3, due: 3 })
  })

  test('ask the whole week from its Monday, the days to come still open', () => {
    // Three kept the week before are not this one's
    const thrice = ticked(3, '2026-12-23', ['18', '19', '20', '21'])
    expect(goalsOver([thrice], WEEK)).toStrictEqual({ done: 1, due: 3 })
  })

  test('say nothing of a week the days shown hold in part', () => {
    // As of Wednesday the 23rd the days go back to the 10th
    const thrice = ticked(3, '2026-12-23', ['07', '09', '11', '14', '16', '20', '21'])
    expect(goalsOver([thrice], '2026-12-14')).toStrictEqual({ done: 3, due: 3 })
    expect(goalsOver([thrice], '2026-12-07')).toStrictEqual({ done: 0, due: 0 })
  })
})
