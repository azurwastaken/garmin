import { describe, expect, test } from 'vitest'

import { dayGarminOf } from './views.ts'
import type { SyncRunView } from './views.ts'

// The connection as the home's day says it, from the Garmin page's own view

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

const garmin = (logged_in: boolean, runs: ReadonlyArray<SyncRunView>) => ({
  session: { logged_in, account: null, expires_at: null, saved_at: null, refreshable: logged_in },
  syncing: false,
  backfilling: false,
  runs,
})

const troubleOf = (logged_in: boolean, runs: ReadonlyArray<SyncRunView>) =>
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
