import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { createRouterClient, ORPCError } from '@orpc/server'
import { Effect, ManagedRuntime } from 'effect'
import { afterAll, describe, expect, it } from 'vitest'

import { anatomyCatalog, dailyFile, dataDir, put, testLayer } from '../../test/fixtures.ts'
import { gpxText, syntheticCourse } from '../../test/races.ts'
import { Services } from '../app.ts'
import { addDays, mondayOf, parisToday } from '../days.ts'
import { GarminSession } from '../garmin/session.ts'
import { Ingest } from '../ingest.ts'
import { DEFAULT_PLAN, PLAN_PATH } from '../nutrition/plan.ts'
import { DEFAULT_PROGRAM, phaseOn, PROGRAM_PATH } from '../strength/program.ts'

import { syncAnswer } from './garmin.ts'
import { GUIDE, GUIDE_TOPICS } from './guide.ts'
import { INSTRUCTIONS, makeHandlers, makeRun } from './handlers.ts'
import { router } from './router.ts'

// The API over the app's services on a test database: the data procedures run for real, the Garmin
// ones are not called (any HTTP request dies)
const runtime = ManagedRuntime.make(testLayer(Services))
afterAll(() => runtime.dispose())

const run = makeRun(runtime)
const { handleApi, handleMcp, handleRpc } = makeHandlers(run)
const ORIGIN = 'https://garmin.test'

// One JSON-RPC exchange with the MCP, as a 2025 client (stateless)
const mcp = async (method: string, params: object = {}) => {
  const response = await handleMcp(
    new Request(`${ORIGIN}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2025-06-18',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
  )
  const text = await response.text()
  const json = text.startsWith('{')
    ? text
    : (text.split('\n').find((line) => line.startsWith('data:')) ?? '').slice(5)
  return (JSON.parse(json) as { result: Record<string, unknown> }).result
}

const call = async (name: string, args: object) => {
  const result = (await mcp('tools/call', { name, arguments: args })) as {
    isError?: boolean
    structuredContent?: unknown
    content: Array<{ text: string }>
  }
  return {
    isError: result.isError === true,
    data: result.structuredContent ?? JSON.parse(result.content[0]?.text ?? 'null'),
  }
}

interface ListedTool {
  readonly name: string
  readonly description: string
  readonly inputSchema: {
    readonly properties?: Record<string, unknown>
    readonly required?: Array<string>
  }
  readonly annotations: Record<string, boolean>
}

describe('the MCP', () => {
  it('lists the tools by their names, with their inputs and what they change', async () => {
    const { tools } = (await mcp('tools/list')) as { tools: Array<ListedTool> }
    const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]))
    expect(Object.keys(byName).toSorted()).toEqual([
      'add_race',
      'body_history',
      'caffeine_today',
      'caffeine_vs_sleep',
      'compare_runs',
      'create_course',
      'create_workout',
      'daily_readiness',
      'delete_caffeine',
      'delete_course',
      'delete_meal',
      'delete_note',
      'delete_status',
      'delete_workout',
      'find_exercises',
      'get_activity',
      'get_race',
      'guide',
      'journal',
      'list_activities',
      'list_courses',
      'list_races',
      'list_workouts',
      'log_caffeine',
      'log_meal',
      'log_note',
      'morning_check',
      'move_workout',
      'nutrition_plan',
      'nutrition_today',
      'plan_race',
      'planned_workouts',
      'schedule_strength',
      'schedule_workout',
      'schema',
      'set_nutrition_plan',
      'set_status',
      'set_strength_program',
      'set_supplements',
      'sleep_insights',
      'sql',
      'status',
      'strength_history',
      'strength_program',
      'supplements',
      'sync_now',
      'sync_status',
      'unschedule_workout',
      'weekly_load',
    ])
    // The web pages' procedures are not tools
    expect(tools.some((tool) => tool.name.startsWith('web'))).toBe(false)
    expect(Object.keys(byName['create_workout']?.inputSchema.properties ?? {})).toEqual([
      'name',
      'sport',
      'description',
      'steps',
      'estimated_minutes',
      'schedule',
      'dry_run',
      'allow_duplicate_name',
      'allow_shared_days',
    ])
    expect(byName['create_workout']?.inputSchema.required).toEqual(['name', 'sport', 'steps'])
    expect(byName['unschedule_workout']?.inputSchema.required).toEqual([
      'schedule_id',
      'date',
      'name',
    ])
    expect(byName['move_workout']?.inputSchema.required).toEqual([
      'schedule_id',
      'name',
      'from',
      'to',
    ])
    expect(byName['schedule_workout']?.inputSchema.properties).toHaveProperty('allow_shared_days')
    expect(byName['delete_workout']?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: true,
    })
    // A move removes the old entry, as unschedule_workout does
    for (const name of ['move_workout', 'unschedule_workout']) {
      expect(byName[name]?.annotations).toMatchObject({
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: true,
      })
    }
    expect(byName['sql']?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false })
    expect(byName['sync_now']?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    })
    expect(Object.keys(byName['sync_now']?.inputSchema.properties ?? {})).toEqual(['timeout_s'])
    expect(byName['add_race']?.inputSchema.required).toEqual(['name', 'date'])
    expect(byName['add_race']?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: true,
    })
    expect(byName['plan_race']?.annotations).toMatchObject({
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    })
    expect(byName['plan_race']?.inputSchema.required).toEqual(['slug', 'segments'])
    // A pinned pain, as the body map writes it: plain JSON Schema the model can fill
    const body = byName['log_note']?.inputSchema.properties?.['body'] as {
      properties: Record<string, unknown>
      required: Array<string>
    }
    expect(Object.keys(body.properties)).toEqual([
      'structure',
      'side',
      'point',
      'pain',
      'kind',
      'when',
      'since',
    ])
    expect(body.required).toEqual(['structure', 'side', 'pain', 'kind', 'when'])
    expect(body.properties['side']).toMatchObject({ enum: ['left', 'right', 'midline'] })
    expect(body.properties['pain']).toMatchObject({ type: 'integer', minimum: 0, maximum: 10 })
    expect(byName['body_history']?.annotations).toMatchObject({ readOnlyHint: true })
    expect(byName['nutrition_today']?.annotations).toMatchObject({ readOnlyHint: true })
    expect(byName['set_nutrition_plan']?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    })
    expect(byName['set_nutrition_plan']?.inputSchema.required).toContain('phases')
    expect(byName['supplements']?.annotations).toMatchObject({ readOnlyHint: true })
    expect(byName['set_supplements']?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
    })
    expect(byName['set_supplements']?.inputSchema.required).toEqual(['supplements'])
    // Both spellings of µg: MCP clients NFKC-normalise the micro sign into a Greek mu
    expect(JSON.stringify(byName['set_supplements']?.inputSchema)).toContain(
      JSON.stringify({
        type: 'string',
        enum: ['g', 'mg', '\u00B5g', '\u03BCg'],
        description: 'Vitamin D in µg (1 µg = 40 IU)',
      })
    )
    expect(byName['sleep_insights']?.annotations).toMatchObject({ readOnlyHint: true })
    expect(byName['sleep_insights']?.inputSchema.properties?.['days']).toMatchObject({
      anyOf: [
        { type: 'number', enum: [30] },
        { type: 'number', enum: [90] },
        { type: 'number', enum: [365] },
        { type: 'string', enum: ['all'] },
      ],
    })
    // Plain JSON Schema numbers for the model
    expect(byName['list_activities']?.inputSchema.properties?.['limit']).toMatchObject({
      type: 'integer',
    })
  })

  it('is counted and named in the README, each write once in the data model', async () => {
    const { tools } = (await mcp('tools/list')) as { tools: Array<ListedTool> }
    const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8')
    const counts = Array.from(readme.matchAll(/(\d+) tools/gu), (match) => Number(match[1]))
    // Its summary and its list's title
    expect(counts).toEqual([tools.length, tools.length])
    expect(tools.filter((tool) => !readme.includes(`\`${tool.name}\``))).toEqual([])
    // The data model's first line (guide data_model): what each write does
    const model = (await call('guide', { topic: 'data_model' })).data as { text: string }
    const writes = model.text.split('\n')[0] ?? ''
    const written = tools.filter((tool) => tool.annotations['readOnlyHint'] === false)
    expect(written.length).toBeGreaterThan(0)
    const unwritten = written.filter(
      (tool) => writes.match(new RegExp(`\\b${tool.name}\\b`, 'gu'))?.length !== 1
    )
    expect(unwritten.map((tool) => tool.name)).toEqual([])
  })

  it('keeps every description short, the long texts in guide, once each', async () => {
    const { tools } = (await mcp('tools/list')) as { tools: Array<ListedTool> }
    const long = tools
      .filter((tool) => tool.description.length > 600)
      .map((tool) => `${tool.name} (${tool.description.length})`)
    expect(long).toEqual([])
    // Each topic answers its own text; an unknown one is refused
    for (const topic of GUIDE_TOPICS) {
      expect(await call('guide', { topic })).toEqual({
        isError: false,
        data: { topic, text: GUIDE[topic] },
      })
    }
    expect(GUIDE.data_model).toMatch(/^Data: the user's Garmin history/u)
    expect(GUIDE.data_model).toContain('SQLite tips:')
    expect(GUIDE.nutrition).toContain('The nutrition plan (data/nutrition/plan.json')
    expect(GUIDE.strength).toContain('The strength programme (data/strength/program.json')
    expect(GUIDE.races).toContain("Strava's 2017 GAP curve")
    expect(GUIDE.caffeine).toContain("EFSA 2015's mean adult half-life")
    expect(GUIDE.supplements).toContain('checked against their adult upper limit (EFSA)')
    expect(GUIDE.pains).toContain('vive = sharp')
    expect(await call('guide', { topic: 'everything' })).toMatchObject({ isError: true })
    // The models ship once, in guide, never in a description
    const shipped = tools.map((tool) => tool.description).join('\n')
    expect(shipped).not.toContain('Tables and views:')
    expect(shipped).not.toContain("Strava's 2017 GAP curve")
  })

  it('tells the client who it serves and the house rules', async () => {
    const init = await mcp('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '0' },
    })
    expect(init['instructions']).toBe(INSTRUCTIONS)
    expect(INSTRUCTIONS).toMatch(/French/u)
    expect(INSTRUCTIONS).toMatch(/Europe\/Paris/u)
  })

  it('answers a call, and an error the model can read', async () => {
    expect(await call('sql', { query: 'SELECT 1 AS one' })).toEqual({
      isError: false,
      data: { rows: [{ one: 1 }] },
    })
    expect(await call('find_exercises', { query: 'side plank', limit: 1 })).toEqual({
      isError: false,
      data: { exercises: [{ name: 'Side Plank', category: 'PLANK', exercise_name: 'SIDE_PLANK' }] },
    })
    expect(await call('log_note', { text: 'Quadri raide' })).toMatchObject({
      isError: false,
      data: { day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/u), text: 'Quadri raide' },
    })
    expect(await call('log_note', { day: '23/11', text: 'x' })).toMatchObject({
      isError: true,
      data: { code: 'BAD_REQUEST', data: { issues: [{ path: ['day'] }] } },
    })
    expect(await call('get_activity', { id: 404 })).toMatchObject({
      isError: true,
      data: { code: 'NOT_FOUND', message: 'No activity 404.' },
    })
    expect(await call('compare_runs', { ids: [] })).toMatchObject({
      isError: true,
      data: { code: 'BAD_REQUEST', message: 'Compare 1 to 10 activities.' },
    })
    expect(await call('sql', { query: 'DELETE FROM daily' })).toMatchObject({
      isError: true,
      data: { code: 'BAD_REQUEST', message: expect.stringMatching(/not authorized/u) },
    })
    // A window out of range: read at its bound, and said; a page out of range: refused
    expect(await call('daily_readiness', { days: 365 })).toMatchObject({
      isError: false,
      data: { days: [], note: 'days: 365 is out of range, 90 read instead.' },
    })
    const readiness = await call('daily_readiness', {})
    expect(readiness.data).not.toHaveProperty('note')
    // History only: today's plan is morning_check's
    expect(Object.keys(readiness.data as object)).toEqual(['day', 'days', 'baseline_28d'])
    expect(await call('weekly_load', { weeks: 0 })).toMatchObject({
      data: { note: 'weeks: 0 is out of range, 1 read instead.' },
    })
    expect(await call('list_activities', { limit: 501 })).toMatchObject({ isError: true })
    expect(await call('list_activities', { offset: -1 })).toMatchObject({ isError: true })
    expect(await call('list_activities', { limit: 'ten' })).toMatchObject({
      isError: true,
      data: { code: 'BAD_REQUEST', message: 'Input validation failed' },
    })
  })
})

describe('the sync tools', () => {
  const RELOGIN = /the user must log in again at \/garmin on the web app/u

  it('says to log in at /garmin without a session, waiting for nothing', async () => {
    const { isError, data } = await call('sync_now', {})
    expect(isError).toBe(false)
    expect(data).toMatchObject({
      sync: {
        result: 'logged_out',
        joined: false,
        outcome: null,
        message: expect.stringMatching(RELOGIN),
      },
      garmin_session: { logged_in: false },
      withings: { configured: true },
      last_runs: [],
    })
    expect((data as { sync: { waited_s: number } }).sync.waited_s).toBeLessThan(5)
  })

  it('wakes the loop and says when its run did not end in time', async () => {
    await runtime.runPromise(
      GarminSession.use((session) =>
        session.save(
          { di_token: 'token', di_refresh_token: 'refresh', di_client_id: 'client' },
          { display_name: 'runner-1', full_name: 'Test Runner' }
        )
      )
    )
    // The test runtime runs no loop: nothing picks the wake up
    const { isError, data } = await call('sync_now', { timeout_s: 1 })
    await runtime.runPromise(GarminSession.use((session) => session.clear))
    expect(isError).toBe(false)
    expect(data).toMatchObject({
      sync: {
        result: 'timed_out',
        joined: false,
        outcome: null,
        message: 'No Garmin sync started within 1 s. Check sync_status later.',
      },
      garmin_session: { logged_in: true, account: { full_name: 'Test Runner' } },
      last_runs: [],
    })
    expect((data as { sync: { waited_s: number } }).sync.waited_s).toBeGreaterThanOrEqual(1)
    expect(await call('sync_now', { timeout_s: 0 })).toMatchObject({
      isError: true,
      data: { code: 'BAD_REQUEST' },
    })
  })

  it('says what the run came to: done, refused, failed, or joined', () => {
    const outcome = {
      ok: true,
      logged_out: false,
      account: 'Test Runner',
      since: '2026-12-01',
      files_written: 4,
      warnings: [],
      error: null,
    }
    expect(syncAnswer({ _tag: 'Finished', joined: false, outcome }, 12.3)).toEqual({
      result: 'completed',
      joined: false,
      waited_s: 12.3,
      outcome,
      message: 'Garmin sync done: 4 file(s) written and ingested, 0 warning(s).',
    })
    const refused = { ...outcome, ok: false, logged_out: true, files_written: 0, error: 'x' }
    expect(syncAnswer({ _tag: 'Finished', joined: false, outcome: refused }, 2)).toMatchObject({
      result: 'logged_out',
      outcome: refused,
      message: expect.stringMatching(RELOGIN),
    })
    expect(syncAnswer({ _tag: 'LoggedOut', reason: 'refused' }, 0)).toMatchObject({
      result: 'logged_out',
      message: expect.stringMatching(/^Garmin refused the session/u),
    })
    expect(
      syncAnswer(
        { _tag: 'Finished', joined: true, outcome: { ...outcome, ok: false, error: 'HTTP 429' } },
        30
      )
    ).toMatchObject({
      result: 'completed',
      joined: true,
      message: expect.stringMatching(
        /^The Garmin sync failed: HTTP 429\. A sync was already running/u
      ),
    })
    expect(syncAnswer({ _tag: 'TimedOut', joined: true, running: true }, 120)).toMatchObject({
      result: 'timed_out',
      message: expect.stringMatching(/^The Garmin sync is still running after 120 s/u),
    })
  })
})

describe('the race tools', () => {
  // A 9 km course: 3 km flat, 3 km up 300 m, 3 km down
  const course = syntheticCourse([
    [3000, 0],
    [3000, 300],
    [3000, -300],
  ])

  it('adds a race, refuses its slug twice, plans it and reads it back', async () => {
    const added = await call('add_race', {
      name: 'Trail du Test',
      date: '2027-09-25',
      start_time: '06:00',
      cutoffs: [{ km: 6, time: '09:00' }],
      gpx: gpxText(course.points),
    })
    expect(added).toMatchObject({
      isError: false,
      data: { slug: 'trail-du-test-2027', km: 9, planned: false, prediction: null },
    })
    expect(
      await call('add_race', {
        name: 'Trail du Test',
        date: '2027-09-25',
        gpx: gpxText(course.points),
      })
    ).toMatchObject({
      isError: true,
      data: { code: 'BAD_REQUEST', message: expect.stringMatching(/existe déjà/u) },
    })
    expect(await call('add_race', { name: 'Sans GPX', date: '2027-01-01' })).toMatchObject({
      isError: true,
      data: { code: 'BAD_REQUEST', message: expect.stringMatching(/gpx is required/u) },
    })
    expect(
      await call('add_race', { name: 'Faux', date: '2027-01-01', gpx: '<html/>' })
    ).toMatchObject({
      isError: true,
      data: { message: "pas un fichier GPX (pas d'élément <gpx>)" },
    })

    const planned = await call('plan_race', {
      slug: 'trail-du-test-2027',
      carbs_g_per_h: 70,
      segments: [
        { segment: 2, pace: "11'00/km", hr: { low: 145, high: 158 }, fuel: '1 gel au pied' },
      ],
    })
    expect(planned).toMatchObject({
      isError: false,
      data: {
        planned: true,
        fuel: { carbs_g_per_h: 70 },
        segments: [{ plan: null }, { plan: { pace_s: 660 } }, { plan: null }],
      },
    })
    expect(
      await call('plan_race', { slug: 'trail-du-test-2027', segments: [{ segment: 7 }] })
    ).toMatchObject({
      isError: true,
      data: { message: 'segment 7 : le parcours en a 3' },
    })

    // The facts replaced, the course and the plan kept
    expect(
      await call('add_race', {
        slug: 'trail-du-test-2027',
        name: 'Trail du Test',
        date: '2027-09-25',
        aid_stations: [{ km: 4.5, name: 'Refuge', offers: 'eau' }],
      })
    ).toMatchObject({
      isError: false,
      data: { planned: true, facts: { aid_stations: [{ name: 'Refuge' }] } },
    })

    expect(await call('list_races', {})).toMatchObject({
      isError: false,
      data: {
        races: [{ _tag: 'Race', slug: 'trail-du-test-2027', planned: true, predicted_s: null }],
      },
    })
    expect(await call('get_race', { slug: 'nope-2027' })).toMatchObject({
      isError: true,
      data: { code: 'NOT_FOUND', message: 'No race nope-2027.' },
    })
    expect(await call('get_race', { slug: '../garmin' })).toMatchObject({ isError: true })
  })
})

describe("the body map's pains", () => {
  it('logs a pain on a structure, then reads it back named, with its trend', async () => {
    await runtime.runPromise(put('anatomy/structures.json', anatomyCatalog))
    const body = {
      structure: 'vastus_lateralis_r',
      side: 'right',
      point: [-0.12, 0.62, 0.03],
      pain: 6,
      kind: 'vive',
      when: ['descente', 'escaliers'],
      since: '2026-11-16',
    }
    const logged = await call('log_note', { text: 'Douleur vive 6/10 après le semi', body })
    expect(logged).toMatchObject({ isError: false, data: { body } })
    expect(
      await call('log_note', { text: 'x', body: { ...body, structure: 'vastus_lateralis' } })
    ).toMatchObject({
      isError: true,
      data: {
        code: 'BAD_REQUEST',
        message: expect.stringMatching(
          /^Unknown structure "vastus_lateralis"; closest: vastus_lateralis_r/u
        ),
      },
    })
    expect(await call('log_note', { text: 'x', body: { ...body, pain: 11 } })).toMatchObject({
      isError: true,
      data: { code: 'BAD_REQUEST', data: { issues: [{ path: ['body', 'pain'] }] } },
    })

    const history = await call('body_history', { days: 7 })
    expect(history.isError).toBe(false)
    expect(history.data).toMatchObject({
      pins: [
        {
          text: 'Douleur vive 6/10 après le semi',
          body,
          names: {
            french: 'vaste latéral (quadriceps)',
            english: 'Vastus lateralis (quadriceps)',
            latin: 'Musculus vastus lateralis',
            label: 'vaste latéral (quadriceps), côté droit',
          },
          tissue: 'muscle',
          region: 'thigh',
        },
      ],
      structures: [
        { structure: 'vastus_lateralis_r', side: 'right', count: 1, latest_pain: 6, change: 0 },
      ],
    })
    expect(await call('body_history', { days: 0 })).toMatchObject({ isError: true })
  })

  it('reads the `days` days ending today, the first one included', async () => {
    const today = await runtime.runPromise(parisToday)
    const pinned = (day: string, text: string) =>
      put(`journal/${day.slice(0, 4)}/${day}T06-00-00.000Z.json`, {
        time: `${day}T06:00:00.000Z`,
        day,
        text,
        body: { structure: 'linea_alba', side: 'midline', pain: 2, kind: 'raideur', when: [] },
      })
    await runtime.runPromise(
      Effect.all([
        pinned(addDays(today, -7), 'hors période'),
        pinned(addDays(today, -6), 'premier jour'),
      ]).pipe(Effect.andThen(Ingest.use((ingest) => ingest.run())))
    )
    const { data } = (await call('body_history', { days: 7 })) as {
      data: { from: string; to: string; pins: Array<{ text: string }> }
    }
    expect([data.from, data.to]).toEqual([addDays(today, -6), today])
    const texts = data.pins.map((pin) => pin.text)
    expect(texts).toContain('premier jour')
    expect(texts).not.toContain('hors période')
  })
})

describe('the journal', () => {
  it('lists the notes by kind, deletes one by its time and reads the day back', async () => {
    const today = await runtime.runPromise(parisToday)
    const kept = (await call('log_note', { text: 'Bien dormi' })).data as { time: string }
    const body = {
      structure: 'vastus_lateralis_r',
      side: 'right',
      pain: 6,
      kind: 'vive',
      when: ['effort'],
    }
    const wrong = await call('log_note', { text: 'Douleur 6/10 notée par erreur', body })
    const { time } = wrong.data as { time: string }

    const listed = await call('journal', { days: 1 })
    const list = listed.data as { from: string; to: string; notes: Array<{ time: string }> }
    expect(listed.isError).toBe(false)
    expect([list.from, list.to]).toEqual([today, today])
    const times = list.notes.map((note) => note.time)
    expect(times).toEqual(expect.arrayContaining([kept.time, time]))
    // Newest first
    expect(times).toEqual(times.toSorted().toReversed())
    const ofKind = async (kind: string) =>
      (
        (await call('journal', { days: 1, kind })).data as {
          notes: Array<{ time: string; body: unknown }>
        }
      ).notes
    const pains = await ofKind('pain')
    expect(pains.map((note) => note.time)).toContain(time)
    expect(pains.every((note) => note.body !== null)).toBe(true)
    const texts = await ofKind('text')
    expect(texts.map((note) => note.time)).toContain(kept.time)
    expect(texts.every((note) => note.body === null)).toBe(true)

    const deleted = await call('delete_note', { time })
    const answer = deleted.data as { deleted: unknown; notes_that_day: Array<{ time: string }> }
    expect(deleted.isError).toBe(false)
    expect(answer.deleted).toEqual({
      time,
      day: today,
      text: 'Douleur 6/10 notée par erreur',
      body,
    })
    const left = answer.notes_that_day.map((note) => note.time)
    expect(left).toContain(kept.time)
    expect(left).not.toContain(time)
    expect((await ofKind('pain')).map((note) => note.time)).not.toContain(time)
    expect(await call('delete_note', { time })).toMatchObject({
      isError: true,
      data: { code: 'BAD_REQUEST', message: `No note at ${time}.` },
    })
    expect(await call('delete_note', { time: '../races' })).toMatchObject({ isError: true })
    expect(await call('journal', { days: 0 })).toMatchObject({ isError: true })
  })
})

describe('the sleep insights', () => {
  it('reads 90 nights by default, and says what is missing on an empty history', async () => {
    const today = await runtime.runPromise(parisToday)
    const { isError, data } = await call('sleep_insights', {})
    expect(isError).toBe(false)
    expect(data).toMatchObject({
      from: addDays(today, -89),
      to: today,
      nights: 0,
      plan: { kind: 'too-few', missing: ['plateau', 'anchor', 'awake'], mornings: 0 },
      regularity: {
        bed_sd: { kind: 'few', nights: 0 },
        social_jetlag: { kind: 'few', weekend: 0, weekday: 0 },
      },
      tags: { nights: [], supplements: null },
    })
    expect(await call('sleep_insights', { days: 30 })).toMatchObject({
      data: { from: addDays(today, -29) },
    })
    expect(await call('sleep_insights', { days: 7 })).toMatchObject({
      isError: true,
      data: { code: 'BAD_REQUEST' },
    })
  })

  it('takes its period as text over OpenAPI', async () => {
    const all = await handleApi(new Request(`${ORIGIN}/api/sleep/insights?days=all`))
    expect(all.status).toBe(200)
    const ninety = await handleApi(new Request(`${ORIGIN}/api/sleep/insights?days=90`))
    expect(ninety.status).toBe(200)
  })
})

describe('the nutrition tools', () => {
  it('reads the default plan without writing it, then the one written, and says a broken one', async () => {
    const file = join(await runtime.runPromise(dataDir), PLAN_PATH)
    expect(await call('nutrition_plan', {})).toEqual({
      isError: false,
      data: { plan: DEFAULT_PLAN, saved: false },
    })
    expect(existsSync(file)).toBe(false)
    const plan = { ...DEFAULT_PLAN, protein_g: 135 }
    expect(await call('set_nutrition_plan', plan)).toEqual({ isError: false, data: plan })
    expect(await call('nutrition_plan', {})).toEqual({
      isError: false,
      data: { plan, saved: true },
    })
    expect(
      await call('set_nutrition_plan', { ...plan, loss_kg_per_week: { min: 0.5, max: 0.3 } })
    ).toMatchObject({ isError: true, data: { code: 'BAD_REQUEST' } })
    await runtime.runPromise(put(PLAN_PATH, '{"protein_g": "beaucoup"'))
    expect(await call('nutrition_today', {})).toMatchObject({
      isError: true,
      data: { code: 'BAD_REQUEST', message: expect.stringMatching(/^nutrition\/plan\.json : /u) },
    })
    await runtime.runPromise(put(PLAN_PATH, DEFAULT_PLAN))
  })

  it('writes the supplements whole, refuses a stop before its start, and reads them back', async () => {
    expect(await call('supplements', {})).toEqual({
      isError: false,
      data: { supplements: [], saved: false },
    })
    const list = {
      supplements: [
        {
          name: 'Magnésium test',
          brand: 'Marque A',
          unit_name: 'gélule',
          intakes: [
            { moment: 'lunch', units: 1 },
            { moment: 'dinner', units: 1 },
          ],
          serving_units: 2,
          contents: [{ nutrient: 'magnesium', amount: 300, unit: 'mg' }],
          every_days: 1,
          start: '2026-01-01',
        },
      ],
    }
    expect(await call('set_supplements', list)).toEqual({ isError: false, data: list })
    expect(await call('supplements', {})).toEqual({
      isError: false,
      data: { ...list, saved: true },
    })
    const [first] = list.supplements
    expect(
      await call('set_supplements', { supplements: [{ ...first, stop: '2025-12-31' }] })
    ).toMatchObject({ isError: true, data: { code: 'BAD_REQUEST' } })
    // Over the 250 mg of magnesium from supplements, and said so in today's answer
    const { data } = (await call('nutrition_today', {})) as {
      data: { supplements: { totals: { nutrients: Array<Record<string, unknown>> } } }
    }
    expect(data.supplements.totals.nutrients).toMatchObject([
      { nutrient: 'magnesium', per_day: 300, unit: 'mg', status: 'over' },
    ])
    // The Greek mu a client sends is saved as the file's micro sign
    const vitaminD = { nutrient: 'vitamin_d', amount: 25, unit: '\u03BCg' }
    expect(
      await call('set_supplements', { supplements: [{ ...first, contents: [vitaminD] }] })
    ).toMatchObject({
      isError: false,
      data: { supplements: [{ contents: [{ ...vitaminD, unit: '\u00B5g' }] }] },
    })
    await call('set_supplements', { supplements: [] })
  })

  it("answers today's target, the trend and its status", async () => {
    const today = await runtime.runPromise(parisToday)
    const { isError, data } = await call('nutrition_today', {})
    expect(isError).toBe(false)
    // No session in the test database: a rest day; no weigh-in: too few to say
    expect(data).toMatchObject({
      today,
      day: { type: 'rest', from: 'nothing' },
      target: { kcal: 1900, protein_g: 130, run_carbs_g_per_h: null },
      trend: { kind: 'too-few', weigh_ins: 0 },
      // The trend's status, and apart from it the status period (set_status) of the day
      status: 'too-few',
      latest: null,
      period: null,
    })
    expect(Object.keys(data as object).toSorted()).toEqual([
      'day',
      'eaten',
      'eaten_days',
      'ideas',
      'latest',
      'levers',
      'peak',
      'period',
      'phase',
      'status',
      'supplements',
      'target',
      'today',
      'trend',
    ])
    // Another day: as of that day
    expect(await call('nutrition_today', { day: addDays(today, 1) })).toMatchObject({
      isError: false,
      data: { today: addDays(today, 1), day: { type: 'rest' } },
    })
    expect(await call('nutrition_today', { day: 'demain' })).toMatchObject({ isError: true })
    // No weigh-in, no supplement file: said, not guessed; a rest day's meal ideas
    expect(data).toMatchObject({
      ideas: { kind: 'day', meals: [{ slot: 'breakfast' }, {}, {}, { slot: 'dinner' }] },
      peak: { kind: 'no-weigh-in' },
      supplements: { moments: [], items: [], totals: { nutrients: [] } },
    })
  })
})

describe('the strength tools', () => {
  // The body tests above left the fixture's few structures as the model's catalog
  const knee = {
    ...DEFAULT_PROGRAM,
    sessions: [{ id: 'A', name: 'Genou', focus: 'Vastes', exercises: ['split_squat'] }],
    exercises: [
      {
        ...DEFAULT_PROGRAM.exercises[0],
        primary: ['vastus_lateralis_l', 'vastus_lateralis_r'],
        secondary: ['patellar_ligament_r'],
      },
    ],
  }

  it('reads the default programme, refuses a muscle the live model lacks, writes one it has', async () => {
    const file = join(await runtime.runPromise(dataDir), PROGRAM_PATH)
    expect(await call('strength_program', {})).toEqual({
      isError: false,
      data: { program: DEFAULT_PROGRAM, saved: false },
    })
    expect(existsSync(file)).toBe(false)
    const refused = await call('set_strength_program', DEFAULT_PROGRAM)
    expect(refused).toMatchObject({ isError: true, data: { code: 'BAD_REQUEST' } })
    expect((refused.data as { message: string }).message).toContain(
      'split_squat : vastus_medialis_l inconnu'
    )
    expect(existsSync(file)).toBe(false)
    expect(
      await call('set_strength_program', {
        ...knee,
        exercises: [{ ...knee.exercises[0], primary: ['quadriceps_r'] }],
      })
    ).toMatchObject({ isError: true, data: { code: 'BAD_REQUEST' } })
    expect(await call('set_strength_program', knee)).toEqual({ isError: false, data: knee })
    expect(await call('strength_program', {})).toEqual({
      isError: false,
      data: { program: knee, saved: true },
    })
    await runtime.runPromise(put(PROGRAM_PATH, DEFAULT_PROGRAM))
  })

  it('says no session was done yet', async () => {
    const { isError, data } = await call('strength_history', {})
    expect(isError).toBe(false)
    expect(data).toMatchObject({ target: 2, total: 0, progressions: [], last: null })
    expect((data as { weeks: Array<{ sessions: number }> }).weeks).toHaveLength(12)
  })

  it('places no strength session on a day an illness or an injury covers', async () => {
    const today = await runtime.runPromise(parisToday)
    const week = addDays(mondayOf(today), 7)
    const ill = { from: week, to: addDays(week, 2), kind: 'ill', note: 'Grippe' }
    await call('set_status', ill)
    const { data } = (await call('schedule_strength', { week, dry_run: true })) as {
      data: { sessions: Array<{ day: string }>; rejected: Array<{ day: string; why: string }> }
    }
    await call('delete_status', { from: ill.from, kind: 'ill' })
    expect(
      data.rejected.filter((day) => day.why === 'malade ce jour-là').map((day) => day.day)
    ).toEqual([week, addDays(week, 1), addDays(week, 2)])
    expect(data.sessions.map((session) => session.day).filter((day) => day <= ill.to)).toEqual([])
  })

  it('places a week and returns its workouts in a dry run, calling nothing on Garmin', async () => {
    const today = await runtime.runPromise(parisToday)
    const week = addDays(mondayOf(today), 7)
    const { isError, data } = await call('schedule_strength', { week, dry_run: true })
    expect(isError).toBe(false)
    const answer = data as {
      dry_run: boolean
      week: string
      sessions: Array<{ day: string; session: string; workout_name: string }>
      workouts: Array<{ schedule: Array<string>; steps: Array<string>; payload: unknown }>
    }
    expect(answer).toMatchObject({ dry_run: true, week })
    expect(answer.workouts).toHaveLength(answer.sessions.length)
    // No run in the test database: an empty week, two sessions as far apart as can be (none in a
    // week no phase covers, the recovery week after the marathon, or past the programme's end)
    if (phaseOn(DEFAULT_PROGRAM.phases, week) !== null) {
      expect(answer.sessions.map((session) => session.session)).toEqual(['A', 'B'])
      expect(answer.workouts[0]?.schedule).toEqual([answer.sessions[0]?.day])
      expect(answer.workouts[0]?.payload).toMatchObject({
        sportType: { sportTypeKey: 'strength_training' },
      })
    }
  })
})

describe('the caffeine tools', () => {
  it('logs an intake, reads today, deletes it by its time over REST', async () => {
    const today = await runtime.runPromise(parisToday)
    const logged = await call('log_caffeine', { kind: 'double_espresso', time: '00:01' })
    expect(logged).toMatchObject({
      isError: false,
      data: { kind: 'double_espresso', mg: 126, time: expect.any(String) },
    })
    const { time } = logged.data as { time: string }
    const { data } = await call('caffeine_today', {})
    expect(data).toMatchObject({
      today,
      total_mg: 126,
      intakes: [{ time, day: today, clock: '00:01', mg: 126, note: null }],
      bedtime: { clock: '23:30' },
      cutoff: { clock: '13:52' },
      rule_cutoff: { clock: '14:42' },
    })
    // Yesterday's: none of today's intakes, today's left in the body now all the same
    expect(await call('caffeine_today', { day: addDays(today, -1) })).toMatchObject({
      isError: false,
      data: { today: addDays(today, -1), total_mg: 0, intakes: [] },
    })
    // Tomorrow's: today's intake decayed by its bedtime
    expect(await call('caffeine_today', { day: addDays(today, 1) })).toMatchObject({
      data: { today: addDays(today, 1), total_mg: 0, bedtime_mg: 0 },
    })
    expect(await call('log_caffeine', { kind: 'custom' })).toMatchObject({
      isError: true,
      data: { code: 'BAD_REQUEST', message: 'Un « autre » a besoin de ses mg de caféine.' },
    })

    const deleted = await handleApi(
      new Request(`${ORIGIN}/api/caffeine/${encodeURIComponent(time)}`, { method: 'DELETE' })
    )
    expect(deleted.status).toBe(200)
    expect(await deleted.json()).toEqual({ time, kind: 'double_espresso', mg: 126 })
    expect(await call('delete_caffeine', { time })).toMatchObject({
      isError: true,
      data: { code: 'BAD_REQUEST', message: `No caffeine intake at ${time}.` },
    })
    expect(await call('delete_caffeine', { time: '../journal' })).toMatchObject({ isError: true })
    expect(await call('caffeine_vs_sleep', {})).toEqual({
      isError: false,
      data: { comparison: { kind: 'too-few', high: 0, low: 0, needed: 10 }, nights: [] },
    })
  })
})

describe('the meal tools', () => {
  it('logs a meal, refuses what it cannot place, deletes it by its time over REST', async () => {
    const today = await runtime.runPromise(parisToday)
    const logged = await call('log_meal', { kind: 'breakfast', time: '00:01', note: 'café' })
    expect(logged).toMatchObject({
      isError: false,
      data: { kind: 'breakfast', note: 'café', time: expect.any(String) },
    })
    const { time } = logged.data as { time: string }
    const { data } = await call('sql', { query: 'SELECT day, kind, note FROM meals' })
    expect(data).toEqual({ rows: [{ day: today, kind: 'breakfast', note: 'café' }] })
    expect(await call('log_meal', { kind: 'dinner', day: today })).toMatchObject({
      isError: true,
      data: {
        code: 'BAD_REQUEST',
        message: `Le ${today} sans heure : donne aussi l’heure (HH:MM).`,
      },
    })
    expect(
      await call('log_meal', { kind: 'dinner', day: addDays(today, 1), time: '20:00' })
    ).toMatchObject({
      isError: true,
      data: { code: 'BAD_REQUEST', message: `Le ${addDays(today, 1)} à 20:00 est dans le futur.` },
    })
    expect(await call('log_meal', { kind: 'brunch' })).toMatchObject({ isError: true })

    const deleted = await handleApi(
      new Request(`${ORIGIN}/api/meals/${encodeURIComponent(time)}`, { method: 'DELETE' })
    )
    expect(deleted.status).toBe(200)
    expect(await deleted.json()).toEqual({ time, kind: 'breakfast', note: 'café' })
    expect(await call('delete_meal', { time })).toMatchObject({
      isError: true,
      data: { code: 'BAD_REQUEST', message: `No meal at ${time}.` },
    })
    expect(await call('delete_meal', { time: '../journal' })).toMatchObject({ isError: true })
    // The sleep analysis reads the meals: none left, no dinner night
    expect(await call('sleep_insights', {})).toMatchObject({
      data: { dinner: { nights: [], gap: [{ nights: 0 }, { nights: 0 }, { nights: 0 }] } },
    })
  })
})

describe('the morning', () => {
  const client = createRouterClient(router, { context: { run, origin: ORIGIN } })

  it('answers morning_check as the home page shows it, the same fixture day', async () => {
    const today = await runtime.runPromise(parisToday)
    // A week of nights on their normal and today's, a threshold session planned today and a long
    // run tomorrow
    for (let back = 0; back <= 7; back += 1) {
      const day = addDays(today, -back)
      await runtime.runPromise(put(`connect/daily/${day.slice(0, 4)}/${day}.json`, dailyFile(day)))
    }
    const tomorrow = addDays(today, 1)
    const months = [...new Set([today.slice(0, 7), tomorrow.slice(0, 7)])]
    for (const month of months) {
      await runtime.runPromise(
        put(`connect/calendar/${month}.json`, {
          calendarItems: [
            { id: 71, itemType: 'workout', title: 'Seuil 3×10', date: today, workoutId: 81 },
            { id: 72, itemType: 'workout', title: 'Sortie longue', date: tomorrow, workoutId: 82 },
          ].filter((item) => item.date.startsWith(month)),
        })
      )
    }
    for (const [id, name, seconds] of [
      [81, 'Seuil 3×10', 3600],
      [82, 'Sortie longue', 6600],
    ] as const) {
      await runtime.runPromise(
        put(`connect/workouts/${id}.json`, {
          workoutId: id,
          workoutName: name,
          sportType: { sportTypeKey: 'running' },
          estimatedDurationInSecs: seconds,
          workoutSegments: [],
        })
      )
    }
    await runtime.runPromise(Ingest.use((ingest) => ingest.run()))

    const checked = await call('morning_check', {})
    expect(checked.isError).toBe(false)
    const { dashboard } = await client.web.dashboard()
    expect(checked.data).toEqual(dashboard.morning)
    expect(checked.data).toMatchObject({
      day: today,
      verdict: { kind: 'judged', light: 'green' },
      today: { kind: 'quality', sessions: [{ id: 71, name: 'Seuil 3×10', kind: 'quality' }] },
      tomorrow: { kind: 'long', sessions: [{ id: 72, kind: 'long' }] },
    })
    // Another day, asked by its date: yesterday had nothing planned
    expect(await call('morning_check', { day: addDays(today, -1) })).toMatchObject({
      isError: false,
      data: { day: addDays(today, -1), today: { kind: 'rest', sessions: [] } },
    })
    expect(await call('morning_check', { day: 'hier' })).toMatchObject({ isError: true })
  })

  it('sets a status period once, reads it, rests the morning on it and deletes it', async () => {
    const today = await runtime.runPromise(parisToday)
    const directory = join(await runtime.runPromise(dataDir), 'status')
    const ill = { from: addDays(today, -1), to: today, kind: 'ill', note: 'Fièvre, 38,5' }
    const first = await call('set_status', ill)
    expect(first).toMatchObject({ isError: false, data: { saved: ill, today, active: [ill] } })
    // The same key twice: one file, rewritten
    expect(await call('set_status', ill)).toEqual(first)
    expect(readdirSync(directory)).toEqual([`${ill.from}.ill.json`])
    const trip = { from: addDays(today, 3), kind: 'travel', note: 'Lyon' }
    await call('set_status', trip)
    expect(await call('status', {})).toEqual({
      isError: false,
      data: { today, active: [ill], statuses: [trip, ill] },
    })

    const morning = (await call('morning_check', {})).data as {
      status: unknown
      decision: { action: string; sessions: Array<{ rule: string }> }
    }
    expect(morning.status).toEqual(ill)
    // Ending today: still ill today, the session moved to tomorrow or later
    expect(morning.decision).toMatchObject({ action: 'rest', sessions: [{ rule: 'ill' }] })

    expect(await call('set_status', { ...ill, to: addDays(today, -2) })).toMatchObject({
      isError: true,
      data: { code: 'BAD_REQUEST' },
    })
    expect(await call('set_status', { ...ill, kind: 'bored' })).toMatchObject({ isError: true })

    const deleted = await call('delete_status', { from: ill.from, kind: 'ill' })
    expect(deleted).toEqual({
      isError: false,
      data: { deleted: ill, today, active: [], statuses: [trip] },
    })
    expect(await call('delete_status', { from: ill.from, kind: 'ill' })).toMatchObject({
      isError: true,
      data: { code: 'BAD_REQUEST', message: `No ill status from ${ill.from}.` },
    })
    expect(await call('delete_status', { from: '../races', kind: 'ill' })).toMatchObject({
      isError: true,
    })
    await call('delete_status', { from: trip.from, kind: 'travel' })
    expect(readdirSync(directory)).toEqual([])
  })

  it('refuses a period overlapping one of its kind, and a day that does not exist', async () => {
    const today = await runtime.runPromise(parisToday)
    const cold = { from: addDays(today, -3), kind: 'ill', note: 'Rhume' }
    await call('set_status', cold)
    const fever = { from: addDays(today, -1), to: today, kind: 'ill', note: 'Fièvre' }
    expect(await call('set_status', fever)).toMatchObject({
      isError: true,
      data: {
        code: 'BAD_REQUEST',
        message: `Nothing saved: the ill period from ${cold.from} until further notice overlaps it, and a kind has one period at a time. End that one first: set_status with its from (${cold.from}), its kind and to: ${addDays(today, -2)} at the latest.`,
      },
    })
    // Another kind overlaps freely; the same key rewrites the period, here to end it
    const trip = { from: addDays(today, -1), kind: 'travel', note: 'Lyon' }
    expect(await call('set_status', trip)).toMatchObject({ isError: false })
    expect(await call('set_status', { ...cold, to: addDays(today, -2) })).toMatchObject({
      isError: false,
    })
    expect(await call('set_status', fever)).toMatchObject({ isError: false })
    for (const day of ['2026-02-30', '2026-13-01']) {
      expect(
        await call('set_status', { from: day, kind: 'injured', note: 'Cheville' })
      ).toMatchObject({ isError: true, data: { code: 'BAD_REQUEST' } })
      expect(await call('set_status', { ...trip, to: day })).toMatchObject({ isError: true })
    }
    for (const period of [cold, fever, trip]) {
      await call('delete_status', { from: period.from, kind: period.kind })
    }
  })

  it('ends a period today from the home page, and shows it to nutrition_today', async () => {
    const today = await runtime.runPromise(parisToday)
    const injured = { from: addDays(today, -2), kind: 'injured', note: 'Cheville' } as const
    await call('set_status', injured)
    expect(await call('nutrition_today', {})).toMatchObject({
      isError: false,
      data: { period: injured },
    })
    expect(await client.web.statusEnd({ from: injured.from, kind: 'injured' })).toEqual({
      ...injured,
      to: today,
    })
    // Ended today: still today's, not tomorrow's
    expect(await call('nutrition_today', {})).toMatchObject({
      data: { period: { ...injured, to: today } },
    })
    expect(await call('nutrition_today', { day: addDays(today, 1) })).toMatchObject({
      data: { period: null },
    })
    // A period that has not begun is deleted, not ended
    const later = { from: addDays(today, 2), kind: 'travel', note: 'Lyon' } as const
    await call('set_status', later)
    await expect(client.web.statusEnd({ from: later.from, kind: 'travel' })).rejects.toThrow(
      `The travel status from ${later.from} has not begun: delete it instead.`
    )
    await call('delete_status', { from: later.from, kind: 'travel' })
    await call('delete_status', { from: injured.from, kind: 'injured' })
  })
})

describe('the OpenAPI and RPC faces', () => {
  it('documents the public procedures, not the web pages', async () => {
    const response = await handleApi(new Request(`${ORIGIN}/api/openapi.json`))
    const document = (await response.json()) as {
      servers: Array<{ url: string }>
      paths: Record<string, Record<string, { operationId: string }>>
    }
    expect(document.servers).toEqual([{ url: `${ORIGIN}/api` }])
    expect(document.paths['/workouts/{workout_id}']?.['delete']?.operationId).toBe('delete_workout')
    expect(document.paths['/activities']?.['get']?.operationId).toBe('list_activities')
    expect(Object.keys(document.paths).some((path) => path.includes('web'))).toBe(false)
  })

  it('takes query and path parameters as text', async () => {
    const list = await handleApi(new Request(`${ORIGIN}/api/activities?limit=5&sport=running`))
    expect(list.status).toBe(200)
    expect(await list.json()).toEqual([])
    const missing = await handleApi(new Request(`${ORIGIN}/api/activities/404`))
    expect(missing.status).toBe(404)
    expect(await missing.json()).toMatchObject({ message: 'No activity 404.' })
  })

  it('serves every procedure over RPC, the typed client in place too', async () => {
    const response = await handleRpc(
      new Request(`${ORIGIN}/rpc/exercises/find`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ json: { query: 'cat camel' } }),
      })
    )
    expect(response.status).toBe(200)
    const client = createRouterClient(router, { context: { run, origin: ORIGIN } })
    expect((await client.sql({ query: 'SELECT 2 AS two' })).rows).toEqual([{ two: 2 }])
    await expect(client.activities.get({ id: 404 })).rejects.toBeInstanceOf(ORPCError)
  })
})
