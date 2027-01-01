import { describe, expect, layer } from '@effect/vitest'
import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Order,
  Path,
  Schema,
  String as Str,
  pipe,
  Array as Arr,
  Option,
  Record as Rec,
} from 'effect'
import { HttpRouter } from 'effect/http'

import { anatomyCatalog, dataDir, put, testLayer } from '../../test/fixtures.ts'
import { gpxText, syntheticCourse } from '../../test/races.ts'
import { Services } from '../app.ts'
import { instantOf } from '../caffeine/intake.ts'
import { addDays, mondayOf, parisToday } from '../days.ts'
import { FEATURES } from '../features.ts'
import type { Feature } from '../features.ts'
import { GarminSession } from '../garmin/session.ts'
import { Ingest } from '../ingest.ts'
import { DONE_SHOWN } from '../memory/thing.ts'
import { baseOn, DEFAULT_PLAN, PLAN_PATH } from '../nutrition/plan.ts'
import type { Phase } from '../nutrition/plan.ts'
import { Profile } from '../profile/profile.ts'
import { Settings } from '../settings.ts'
import { DEFAULT_PROGRAM, phaseOn, PROGRAM_PATH } from '../strength/program.ts'
import { foodPath } from '../yazio/diary.ts'

import { GUIDE_TOPICS } from './guide.ts'
import * as Mcp from './mcp.ts'
import { INSTRUCTIONS, syncAnswer, tools } from './public.ts'
import * as Rest from './rest.ts'

// Every optional part of the app on, but while a test turns some off (see `withFeatures`)
let features: ReadonlyArray<Feature> = FEATURES
const settings = Layer.succeed(
  Settings,
  Settings.of({
    get: Effect.sync(() => ({ theme: 'classic', features })),
    enabled: (feature) => Effect.sync(() => features.includes(feature)),
    set: (next) =>
      Effect.sync(() => {
        features = next.features
        return next
      }),
  })
)

// The public tools over the app's services on a test database: the data tools run for real, the
// Garmin ones are not called (any HTTP request dies)
const App = Layer.merge(testLayer(Services), settings)

// The MCP and /api as the server answers them, over the app's services
class Server extends Context.Service<Server, (request: Request) => Promise<Response>>()(
  'test/api/public/Server'
) {
  static readonly layer = Layer.effect(
    Server,
    Effect.gen(function* () {
      const services = Layer.succeedContext(yield* Effect.context<Layer.Success<typeof App>>())
      const server = yield* Effect.acquireRelease(
        Effect.sync(() =>
          HttpRouter.toWebHandler(
            Layer.mergeAll(
              Mcp.layer(tools, { instructions: INSTRUCTIONS }),
              Rest.layer(tools)
            ).pipe(Layer.provide(services)),
            { disableLogger: true }
          )
        ),
        ({ dispose }) => Effect.promise(dispose)
      )
      return server.handler
    })
  )
}

const HOST = 'garmin.test'
const ORIGIN = `https://${HOST}`

// A request as the TLS proxy hands it over: the Host header names the site
const request = (
  path: string,
  {
    headers = {},
    ...init
  }: { method?: string; headers?: Record<string, string>; body?: string } = {}
) =>
  Effect.flatMap(Server, (handle) =>
    Effect.promise(() =>
      handle(new Request(`${ORIGIN}${path}`, { ...init, headers: { host: HOST, ...headers } }))
    )
  )

const Json = Schema.fromJsonString(Schema.Unknown)
const encodeJson = Schema.encodeEffect(Json)
const decodeJson = Schema.decodeEffect(Json)

// A response's JSON body
const json = (response: Response) => Effect.promise((): Promise<unknown> => response.json())

// One JSON-RPC exchange with the MCP, as a 2026-07-28 client: no session, each request says who
// asks, and its headers repeat what it calls
const mcp = Effect.fnUntraced(function* (
  method: string,
  params: { readonly name?: string; readonly arguments?: object } = {}
) {
  const response = yield* request('/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2026-07-28',
      'mcp-method': method,
      ...(params.name === undefined ? {} : { 'mcp-name': params.name }),
    },
    body: yield* encodeJson({
      jsonrpc: '2.0',
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })
  const text = yield* Effect.promise(() => response.text())
  const answer = Str.startsWith(text, '{')
    ? text
    : Str.slice(
        pipe(
          text,
          Str.split('\n'),
          Arr.findFirst((line) => Str.startsWith(line, 'data:')),
          Option.getOrUndefined
        ) ?? '',
        5
      )
  return (yield* decodeJson(answer)) as { result?: Record<string, unknown>; error?: unknown }
})

// A tool's answer: its JSON, or the message of its refusal
const call = Effect.fnUntraced(function* (name: string, args: object) {
  const { result } = (yield* mcp('tools/call', { name, arguments: args })) as {
    result: { isError?: boolean; content: Array<{ text: string }> }
  }
  const text = result.content[0]?.text ?? 'null'
  return result.isError === true
    ? { isError: true, message: text }
    : { isError: false, data: yield* decodeJson(text) }
})

// A refusal the caller can act on (a 400 on /api), not the server failing: it has its own message
const refusal = {
  isError: true,
  message: expect.not.stringContaining('The server could not answer'),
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

const listed = Effect.map(
  mcp('tools/list'),
  (answer) => answer.result as { tools: Array<ListedTool> }
)

// The data model's first line (guide data_model): what each write does
const firstLine = Effect.map(call('guide', { topic: 'data_model' }), (answer) =>
  Arr.headNonEmpty(Str.split((answer.data as { text: string }).text, '\n'))
)

// The app with only these optional parts on, for the time of `use`
const withFeatures = <A, E, R>(on: ReadonlyArray<Feature>, use: Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.sync(() => {
      features = on
    }),
    () => use,
    () =>
      Effect.sync(() => {
        features = FEATURES
      })
  )

// The real clock: the tools' periods end today
layer(Server.layer.pipe(Layer.provideMerge(App)), { excludeTestServices: true })((test) => {
  describe('the MCP', () => {
    test.effect('lists the tools by their names, with their inputs and what they change', () =>
      Effect.gen(function* () {
        const { tools } = yield* listed
        const byName = Rec.fromEntries(Arr.map(tools, (tool) => [tool.name, tool]))
        const inputOf = (name: string): ListedTool['inputSchema'] => byName[name]?.inputSchema ?? {}
        const hintsOf = (name: string) => byName[name]?.annotations
        expect(Arr.sort(Rec.keys(byName), Order.String)).toStrictEqual([
          'adapt_action',
          'add_race',
          'blood_tests',
          'body_history',
          'caffeine_today',
          'caffeine_vs_sleep',
          'change_memory',
          'compare_runs',
          'create_course',
          'create_workout',
          'daily_readiness',
          'decide_experiment',
          'delete_blood_test',
          'delete_caffeine',
          'delete_course',
          'delete_food',
          'delete_meal',
          'delete_memory',
          'delete_note',
          'delete_profile_fact',
          'delete_status',
          'delete_workout',
          'experiments',
          'find_exercises',
          'get_activity',
          'get_race',
          'goals',
          'guide',
          'journal',
          'list_activities',
          'list_courses',
          'list_races',
          'list_workouts',
          'log_blood_test',
          'log_caffeine',
          'log_food',
          'log_goal',
          'log_meal',
          'log_measurement',
          'log_note',
          'measurements',
          'memories',
          'morning_check',
          'move_workout',
          'nutrition_plan',
          'nutrition_today',
          'plan_race',
          'planned_workouts',
          'profile',
          'progression',
          'remember',
          'save_experiment',
          'save_goal',
          'save_milestone',
          'save_profile_fact',
          'save_season',
          'schedule_strength',
          'schedule_workout',
          'schema',
          'seasons',
          'set_nutrition_plan',
          'set_status',
          'set_strength_program',
          'set_supplements',
          'sleep_insights',
          'sql',
          'start_method',
          'status',
          'strength_history',
          'strength_program',
          'supplements',
          'sync_now',
          'sync_status',
          'unschedule_workout',
          'weekly_load',
        ])
        // The web pages' calls are not tools
        expect(Arr.some(tools, (tool) => Str.startsWith(tool.name, 'web'))).toBe(false)
        expect(Rec.keys(inputOf('create_workout').properties ?? {})).toStrictEqual([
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
        expect(inputOf('create_workout').required).toStrictEqual(['name', 'sport', 'steps'])
        expect(inputOf('unschedule_workout').required).toStrictEqual([
          'schedule_id',
          'date',
          'name',
        ])
        expect(hintsOf('delete_workout')).toMatchObject({
          readOnlyHint: false,
          destructiveHint: true,
          openWorldHint: true,
        })
        // It removes the old entry once the new one is scheduled
        expect(hintsOf('move_workout')).toMatchObject({
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: true,
        })
        expect(inputOf('move_workout').required).toStrictEqual([
          'schedule_id',
          'name',
          'from',
          'to',
        ])
        expect(hintsOf('sql')).toMatchObject({ readOnlyHint: true, destructiveHint: false })
        expect(hintsOf('sync_now')).toMatchObject({
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        })
        expect(Rec.keys(inputOf('sync_now').properties ?? {})).toStrictEqual(['timeout_s'])
        expect(inputOf('add_race').required).toStrictEqual(['name', 'date'])
        expect(hintsOf('add_race')).toMatchObject({
          readOnlyHint: false,
          destructiveHint: true,
          openWorldHint: true,
        })
        expect(hintsOf('plan_race')).toMatchObject({
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        })
        expect(inputOf('plan_race').required).toStrictEqual(['slug', 'segments'])
        // A pinned pain, as the body map writes it: plain JSON Schema the model can fill
        expect(Rec.keys(inputOf('log_food').properties ?? {})).toStrictEqual([
          'day',
          'meal',
          'foods',
        ])
        const body = inputOf('log_note').properties?.['body'] as {
          properties: Record<string, unknown>
          required: Array<string>
        }
        expect(Rec.keys(body.properties)).toStrictEqual([
          'structure',
          'side',
          'point',
          'pain',
          'kind',
          'when',
          'since',
        ])
        expect(body.required).toStrictEqual(['structure', 'side', 'pain', 'kind', 'when'])
        expect(body.properties['side']).toMatchObject({ enum: ['left', 'right', 'midline'] })
        expect(body.properties['pain']).toMatchObject({ type: 'integer', minimum: 0, maximum: 10 })
        expect(hintsOf('body_history')).toMatchObject({ readOnlyHint: true })
        expect(hintsOf('nutrition_today')).toMatchObject({ readOnlyHint: true })
        expect(hintsOf('set_nutrition_plan')).toMatchObject({
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        })
        expect(inputOf('set_nutrition_plan').required).toContain('phases')
        expect(hintsOf('measurements')).toMatchObject({ readOnlyHint: true })
        // It takes a value away when told to, and the same call twice leaves the same sheet
        expect(hintsOf('log_measurement')).toMatchObject({
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        })
        expect(hintsOf('supplements')).toMatchObject({ readOnlyHint: true })
        expect(hintsOf('set_supplements')).toMatchObject({
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
        })
        expect(inputOf('set_supplements').required).toStrictEqual(['supplements'])
        // Both spellings of µg: MCP clients NFKC-normalise the micro sign into a Greek mu
        expect(yield* encodeJson(inputOf('set_supplements'))).toContain(
          yield* encodeJson({
            type: 'string',
            enum: ['g', 'mg', 'µg', 'μg'],
            description: 'Vitamin D in µg (1 µg = 40 IU)',
          })
        )
        expect(hintsOf('sleep_insights')).toMatchObject({ readOnlyHint: true })
        expect(inputOf('sleep_insights').properties?.['days']).toMatchObject({
          anyOf: [
            { type: 'number', enum: [30] },
            { type: 'number', enum: [90] },
            { type: 'number', enum: [365] },
            { type: 'string', enum: ['all'] },
          ],
        })
        expect(hintsOf('morning_check')).toMatchObject({ readOnlyHint: true })
        expect(hintsOf('status')).toMatchObject({ readOnlyHint: true })
        expect(hintsOf('set_status')).toMatchObject({
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        })
        expect(inputOf('set_status').required).toStrictEqual(['from', 'kind', 'note'])
        expect(inputOf('set_status').properties?.['kind']).toMatchObject({
          enum: ['ill', 'injured', 'travel', 'holiday'],
        })
        expect(hintsOf('delete_status')).toMatchObject({
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
        })
        expect(inputOf('delete_status').required).toStrictEqual(['from', 'kind'])
        // Plain JSON Schema numbers for the model
        expect(inputOf('list_activities').properties?.['limit']).toMatchObject({
          type: 'integer',
        })
      })
    )

    test.effect('is counted and named in the README, each write once in the data model', () =>
      Effect.gen(function* () {
        const { tools: listedTools } = yield* listed
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const readme = yield* fs.readFileString(
          yield* path.fromFileUrl(new URL('../../README.md', import.meta.url))
        )
        const counts = Array.from(Str.matchAll(readme, /(\d+) tools/gu), (match) =>
          Number(match[1])
        )
        // Its summary, a fresh install's (no optional part on), with every part on, its list's title
        const core = Arr.filter(tools, (tool) => tool.spec.feature === undefined).length
        const all = listedTools.length
        expect(counts).toStrictEqual([all, core, all, all])
        expect(
          Arr.filter(listedTools, (tool) => !Str.includes(readme, `\`${tool.name}\``))
        ).toStrictEqual([])
        // The data model's first line (guide data_model): what each write does
        const writes = yield* firstLine
        const written = Arr.filter(
          listedTools,
          (tool) => tool.annotations['readOnlyHint'] === false
        )
        expect(written.length).toBeGreaterThan(0)
        const unwritten = Arr.filter(
          written,
          (tool) =>
            !Option.exists(
              Str.match(writes, new RegExp(`\\b${tool.name}\\b`, 'gu')),
              (found) => found.length === 1
            )
        )
        expect(Arr.map(unwritten, (tool) => tool.name)).toStrictEqual([])
      })
    )

    test.effect('keeps every description short, the long texts in guide, once each', () =>
      Effect.gen(function* () {
        const { tools: listedTools } = yield* listed
        const long = Arr.flatMap(listedTools, (tool) =>
          tool.description.length > 600 ? [`${tool.name} (${tool.description.length})`] : []
        )
        expect(long).toStrictEqual([])
        // Every topic answers its own text; an unknown one is refused
        const texts: Record<string, string> = {}
        for (const topic of GUIDE_TOPICS) {
          const answer = yield* call('guide', { topic })
          expect(answer).toMatchObject({ isError: false, data: { topic } })
          texts[topic] = (answer.data as { text: string }).text
        }
        expect(texts['data_model']).toMatch(/^Data: the user's Garmin history/u)
        expect(texts['data_model']).toContain('SQLite tips:')
        expect(texts['nutrition']).toContain('The nutrition plan (data/nutrition/plan.json')
        expect(texts['nutrition']).toContain('the middle of gain_kg_per_week × 7700 / 7')
        expect(texts['nutrition']).toContain('7 such days')
        expect(texts['strength']).toContain('The strength programme (data/strength/program.json')
        expect(texts['races']).toContain("Strava's 2017 GAP curve")
        expect(texts['caffeine']).toContain("EFSA 2015's mean adult half-life")
        expect(texts['supplements']).toContain('checked against their adult upper limit (EFSA)')
        expect(texts['pains']).toContain('vive = sharp')
        expect(texts['sync']).toContain('the next hourly run')
        // A day the morning names is advice: read there, no session has moved
        expect(texts['morning']).toContain(
          'the session stays on its day until move_workout moves it'
        )
        expect(texts['morning']).not.toContain('rest, moved')
        // The thresholds of the code itself
        for (const steps of [
          '5, 10, 18, 26, 36, 50, 66, 84, 100',
          '4, 8, 13, 19, 26, 31, 36, 40, 45',
          '4, 8, 12, 15, 18, 20, 22, 24, 26',
          '5, 15, 22, 30, 45, 70, 100, 150, 200',
          '5, 15, 30, 45, 70, 100, 140, 190, 250',
          '0, 1, 2, 3, 3, 4, 4, 5, 5',
        ]) {
          expect(texts['progression']).toContain(steps)
        }
        expect(texts['progression']).toContain('(28 to 112 days, both included, none of another')
        expect(texts['experiments']).toContain('10 before and 7 during for the others')
        expect(yield* call('guide', { topic: 'everything' })).toMatchObject(refusal)
        // The models ship once, in guide, never in a description
        const shipped = Arr.join(
          Arr.map(listedTools, (tool) => tool.description),
          '\n'
        )
        expect(shipped).not.toContain('Tables and views:')
        expect(shipped).not.toContain("Strava's 2017 GAP curve")
        expect(shipped).not.toContain('every 3 hours')
      })
    )

    test.effect('tells every client who it serves and the house rules', () =>
      Effect.gen(function* () {
        const { result } = yield* mcp('server/discover')
        expect(result?.['instructions']).toBe(INSTRUCTIONS)
        expect(INSTRUCTIONS).toMatch(/French/u)
        expect(INSTRUCTIONS).toMatch(/Europe\/Paris/u)
        // It names tools that exist
        const names = new Set(Arr.map(tools, (tool) => tool.spec.name))
        const named = Arr.filter(
          Array.from(Str.matchAll(INSTRUCTIONS, /\b[a-z]+(?:_[a-z]+)+\b/gu), (match) => match[0]),
          (word) => word !== 'dry_run'
        )
        expect(named.length).toBeGreaterThan(0)
        expect(Arr.filter(named, (word) => !names.has(word))).toStrictEqual([])
      })
    )

    test.effect('ties dry_run to the writes that take it, Garmin’s workouts and courses', () =>
      Effect.gen(function* () {
        expect(Arr.fromIterable(Str.matchAll(INSTRUCTIONS, /dry_run/gu))).toHaveLength(1)
        expect(INSTRUCTIONS).toContain('write to Garmin (workouts, courses: use dry_run')
        const listedTools = (yield* listed).tools
        const takers = Arr.filter(listedTools, (tool) =>
          Rec.has(tool.inputSchema.properties ?? {}, 'dry_run')
        )
        const garminWrites = Arr.filter(
          tools,
          ({ spec }) =>
            !spec.readOnly && Arr.some(spec.tags, (tag) => tag === 'workouts' || tag === 'courses')
        )
        expect(Arr.map(takers, (tool) => tool.name)).toStrictEqual(
          Arr.map(garminWrites, (tool) => tool.spec.name)
        )
      })
    )

    test.effect('answers a call, and an error the model can read', () =>
      Effect.gen(function* () {
        expect(yield* call('sql', { query: 'SELECT 1 AS one' })).toStrictEqual({
          isError: false,
          data: { rows: [{ one: 1 }] },
        })
        expect(yield* call('find_exercises', { query: 'side plank', limit: 1 })).toStrictEqual({
          isError: false,
          data: {
            exercises: [{ name: 'Side Plank', category: 'PLANK', exercise_name: 'SIDE_PLANK' }],
          },
        })
        expect(yield* call('log_note', { text: 'Quadri raide' })).toMatchObject({
          isError: false,
          data: { day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/u), text: 'Quadri raide' },
        })
        // A refused input names the key at fault
        expect(yield* call('log_note', { day: '23/11', text: 'x' })).toMatchObject({
          isError: true,
          message: expect.stringMatching(/\["day"\]/u),
        })
        expect(yield* call('get_activity', { id: 404 })).toMatchObject({
          isError: true,
          message: 'No activity 404.',
        })
        expect(yield* call('compare_runs', { ids: [] })).toMatchObject({
          isError: true,
          message: 'Compare 1 to 10 activities.',
        })
        expect(yield* call('sql', { query: 'DELETE FROM daily' })).toMatchObject({
          isError: true,
          message: expect.stringMatching(/not authorized/u),
        })
        expect(yield* call('list_activities', { limit: 'ten' })).toMatchObject({
          isError: true,
          message: expect.stringMatching(/\["limit"\]/u),
        })
        // A window out of range: read at its bound, and said; a page out of range: refused
        expect(yield* call('daily_readiness', { days: 365 })).toMatchObject({
          isError: false,
          data: { days: [], note: 'days: 365 is out of range, 90 read instead.' },
        })
        expect((yield* call('daily_readiness', {})).data).not.toHaveProperty('note')
        expect(yield* call('weekly_load', { weeks: 0 })).toMatchObject({
          data: { note: 'weeks: 0 is out of range, 1 read instead.' },
        })
        expect(yield* call('list_activities', { limit: 501 })).toMatchObject(refusal)
        expect(yield* call('list_activities', { offset: -1 })).toMatchObject(refusal)
        expect(yield* call('find_exercises', { query: 'plank', limit: 0 })).toMatchObject(refusal)
        // Strava's application is set, no account connected yet
        expect(yield* call('sync_status', {})).toMatchObject({
          isError: false,
          data: {
            strava: {
              configured: true,
              athlete_id: null,
              connected_at: null,
              kept_off: ['breathwork', 'meditation'],
              last: null,
              recent: [],
            },
          },
        })
      })
    )
  })

  describe('the sync tools', () => {
    const RELOGIN = /the user must log in again at \/garmin on the web app/u

    test.effect('says to log in at /garmin without a session, waiting for nothing', () =>
      Effect.gen(function* () {
        const { isError, data } = yield* call('sync_now', {})
        expect(isError).toBe(false)
        expect(data).toMatchObject({
          sync: {
            result: 'logged_out',
            joined: false,
            outcome: null,
            message: expect.stringMatching(RELOGIN),
          },
          garmin_session: { logged_in: false },
          last_runs: [],
        })
        expect((data as { sync: { waited_s: number } }).sync.waited_s).toBeLessThan(5)
      })
    )

    test.effect('wakes the loop and says when its run did not end in time', () =>
      Effect.gen(function* () {
        const session = yield* GarminSession
        yield* session.save(
          { di_token: 'token', di_refresh_token: 'refresh', di_client_id: 'client' },
          { display_name: 'runner-1', full_name: 'Test Runner' }
        )
        // The test's services run no loop: nothing picks the wake up
        const { isError, data } = yield* call('sync_now', { timeout_s: 1 })
        yield* session.clear
        expect(isError).toBe(false)
        expect(data).toMatchObject({
          sync: {
            result: 'timed_out',
            joined: false,
            outcome: null,
            message: expect.stringMatching(
              /^No Garmin sync started within [\d.]+ s\. Check sync_status later\.$/u
            ),
          },
          garmin_session: { logged_in: true, account: { full_name: 'Test Runner' } },
          last_runs: [],
        })
        expect((data as { sync: { waited_s: number } }).sync.waited_s).toBeGreaterThanOrEqual(1)
        expect(yield* call('sync_now', { timeout_s: 0 })).toMatchObject(refusal)
      })
    )

    test('says what the run came to: done, refused, failed, or joined', () => {
      const outcome = {
        ok: true,
        logged_out: false,
        account: 'Test Runner',
        since: '2026-12-01',
        files_written: 4,
        warnings: [],
        error: null,
      }
      expect(syncAnswer({ _tag: 'Finished', joined: false, outcome }, 12.3)).toStrictEqual({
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

    test.effect('adds a race, refuses its slug twice, plans it and reads it back', () =>
      Effect.gen(function* () {
        const added = yield* call('add_race', {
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
          yield* call('add_race', {
            name: 'Trail du Test',
            date: '2027-09-25',
            gpx: gpxText(course.points),
          })
        ).toMatchObject({ isError: true, message: expect.stringMatching(/existe déjà/u) })
        expect(yield* call('add_race', { name: 'Sans GPX', date: '2027-01-01' })).toMatchObject({
          isError: true,
          message: expect.stringMatching(/gpx is required/u),
        })
        expect(
          yield* call('add_race', { name: 'Faux', date: '2027-01-01', gpx: '<html/>' })
        ).toMatchObject({ isError: true, message: 'pas un fichier GPX (pas d’élément <gpx>)' })

        const planned = yield* call('plan_race', {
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
          yield* call('plan_race', { slug: 'trail-du-test-2027', segments: [{ segment: 7 }] })
        ).toMatchObject({ isError: true, message: 'segment 7 : le parcours en a 3' })

        // The facts replaced, the course and the plan kept
        expect(
          yield* call('add_race', {
            slug: 'trail-du-test-2027',
            name: 'Trail du Test',
            date: '2027-09-25',
            aid_stations: [{ km: 4.5, name: 'Refuge', offers: 'eau' }],
          })
        ).toMatchObject({
          isError: false,
          data: { planned: true, facts: { aid_stations: [{ name: 'Refuge' }] } },
        })

        expect(yield* call('list_races', {})).toMatchObject({
          isError: false,
          data: {
            races: [{ _tag: 'Race', slug: 'trail-du-test-2027', planned: true, predicted_s: null }],
          },
        })
        expect(yield* call('get_race', { slug: 'nope-2027' })).toMatchObject({
          isError: true,
          message: 'No race nope-2027.',
        })
        expect(yield* call('get_race', { slug: '../garmin' })).toMatchObject({ isError: true })
      })
    )

    test.effect('answers 404 over /api for a race it does not have', () =>
      Effect.gen(function* () {
        const missing = yield* request('/api/races/nope-2027')
        expect(missing.status).toBe(404)
        expect(yield* json(missing)).toStrictEqual({
          code: 'NOT_FOUND',
          status: 404,
          message: 'No race nope-2027.',
        })
      })
    )
  })

  describe('the goal tools', () => {
    const CLOSED = 'Cet objectif est terminé. Rouvre-le d’abord.'
    const READING = { text: 'Lire au lit', cue: 'après le dîner', per_week: 5, check: null }
    const BEDTIME = {
      text: 'Écran éteint',
      cue: 'après la vaisselle',
      per_week: 7,
      check: { metric: 'bedtime', before: '23:00' },
    }

    test.effect('create a goal, follow a method, tick it, close it and reopen it', () =>
      Effect.gen(function* () {
        const today = yield* parisToday
        expect(yield* call('save_goal', { why: 'mieux récupérer' })).toMatchObject(refusal)
        const created = yield* call('save_goal', {
          title: 'Dormir plus tôt',
          why: 'mieux récupérer',
          needs_body: false,
          measure: { label: 'Énergie au réveil', unit: '/10', start: 4, target: 7 },
        })
        expect(created).toMatchObject({
          isError: false,
          data: {
            why: 'mieux récupérer',
            needs_body: false,
            by: null,
            state: { kind: 'open' },
            method: null,
          },
        })
        const { id } = created.data as { id: string }
        expect(yield* call('save_goal', { id, needs_body: true })).toMatchObject({
          isError: false,
          data: { title: 'Dormir plus tôt', needs_body: true },
        })
        expect(yield* call('save_goal', { state: 'open', title: 'Autre' })).toMatchObject(refusal)

        const started = yield* call('start_method', {
          id,
          name: 'Le soir',
          why: null,
          actions: [READING, BEDTIME],
        })
        const [reading = '', bedtime = ''] = Arr.map(
          (started.data as { method: { actions: Array<{ id: string }> } }).method.actions,
          (action) => action.id
        )
        expect(yield* call('log_goal', { id, action: reading })).toMatchObject({
          data: { ticks: [{ action: reading, day: today }] },
        })
        expect(yield* call('log_goal', { id, action: bedtime })).toMatchObject({
          isError: true,
          message: 'Cette action se lit dans tes données : elle ne se coche pas.',
        })
        expect(yield* call('log_goal', { id, value: 5, day: today })).toMatchObject({
          data: { measure: { values: [{ day: today, value: 5 }] } },
        })
        for (const wrong of [
          { action: reading, value: 5 },
          { value: 5, amount: 10 },
          { value: 5, done: false },
          {},
        ]) {
          expect(yield* call('log_goal', { id, ...wrong })).toMatchObject(refusal)
        }
        // In place: the same id, counted from today, the tick kept
        expect(
          yield* call('adapt_action', { id, action: reading, ...READING, per_week: 3, dose: null })
        ).toMatchObject({
          data: {
            method: { actions: [{ id: reading, per_week: 3, from: today }, { id: bedtime }] },
            ticks: [{ action: reading, day: today }],
          },
        })
        // No meal metric while nutrition is off
        const MEALS = { ...READING, check: { metric: 'meals_logged', at_least: 3 } }
        const off = {
          isError: true,
          message: 'Cette action se lit dans tes repas, et la partie Nutrition est éteinte.',
        }
        features = ['goals']
        expect(
          yield* call('start_method', { id, name: 'Noter', why: null, actions: [MEALS] })
        ).toMatchObject(off)
        expect(
          yield* call('adapt_action', { id, action: reading, ...MEALS, dose: null })
        ).toMatchObject(off)
        features = FEATURES
        const read = (yield* call('goals', {})).data as {
          today: string
          metrics: Array<string>
          goals: Array<{ id: string }>
        }
        expect(read).toMatchObject({ today, metrics: expect.arrayContaining(['bedtime']) })
        // And no more: a goal's own screen is not for Claude to read
        expect(Rec.keys(read)).toStrictEqual(['today', 'metrics', 'goals'])
        expect(Arr.findFirst(read.goals, (goal) => goal.id === id)).toMatchObject(
          Option.some({ followed: { name: 'Le soir', verdict: { kind: 'early' } } })
        )

        expect(yield* call('save_goal', { id, state: 'reached', title: 'Autre' })).toMatchObject(
          refusal
        )
        expect(
          yield* call('save_goal', { id, measure: { label: 'x', unit: '', start: 1, target: 2 } })
        ).toMatchObject(refusal)
        expect(yield* call('save_goal', { id })).toMatchObject(refusal)
        expect(yield* call('save_goal', { id, state: 'dropped' })).toMatchObject({
          data: { state: { kind: 'dropped', on: today } },
        })
        expect(yield* call('save_goal', { id, title: 'Dormir' })).toMatchObject({
          isError: true,
          message: CLOSED,
        })
        expect(yield* call('log_goal', { id, value: 6 })).toMatchObject({
          isError: true,
          message: CLOSED,
        })
        // Opened again the same day: nothing lost
        expect(yield* call('save_goal', { id, state: 'open' })).toMatchObject({
          data: { state: { kind: 'open' }, past: [], ticks: [{ action: reading, day: today }] },
        })
        // Only what is given changes
        expect(yield* call('save_goal', { id, title: 'Dormir' })).toMatchObject({
          data: {
            title: 'Dormir',
            why: 'mieux récupérer',
            measure: { label: 'Énergie au réveil' },
          },
        })
      })
    )

    test.effect('give an action a dose, and note how much of it was done', () =>
      Effect.gen(function* () {
        const today = yield* parisToday
        const created = yield* call('save_goal', {
          title: 'Apprendre l’espagnol',
          priority: 'focus',
          result_after_days: 90,
        })
        const { id } = created.data as { id: string }
        expect(yield* call('save_goal', { id, priority: 'maintain' })).toMatchObject({
          isError: false,
          data: { priority: 'maintain', result_after_days: 90 },
        })
        // A state goes alone: beside it, the priority would be lost without a word
        expect(yield* call('save_goal', { id, state: 'reached', priority: 'focus' })).toMatchObject(
          refusal
        )

        const DOSE = { unit: 'min', target: 45, short: 10, step: 5 }
        const started = yield* call('start_method', {
          id,
          name: 'Un peu chaque jour',
          why: null,
          actions: [{ ...READING, dose: { ...DOSE, unit: 'minutes' } }],
        })
        expect(started).toMatchObject({ data: { method: { actions: [{ dose: DOSE }] } } })
        const [reading = ''] = Arr.map(
          (started.data as { method: { actions: Array<{ id: string }> } }).method.actions,
          (action) => action.id
        )
        expect(yield* call('log_goal', { id, action: reading, amount: 10 })).toMatchObject({
          data: { ticks: [{ action: reading, day: today, amount: 10 }] },
        })
        // How much is said of an action, done
        for (const wrong of [
          { amount: 10 },
          { action: reading, amount: 10, done: false },
          { action: reading, amount: 0 },
        ]) {
          expect(yield* call('log_goal', { id, ...wrong })).toMatchObject(refusal)
        }

        // The dose goes with the rest, null for none: left out, it would be lost without a word
        const change = { id, action: reading, ...READING }
        expect(yield* call('adapt_action', change)).toMatchObject(refusal)
        const raised = { ...DOSE, target: 50 }
        expect(yield* call('adapt_action', { ...change, dose: raised })).toMatchObject({
          data: { method: { actions: [{ dose: raised }] }, ticks: [{ amount: 10 }] },
        })
        expect(
          yield* call('adapt_action', { ...change, check: BEDTIME.check, dose: raised })
        ).toMatchObject({
          isError: true,
          message: 'La mesure valide cette action : elle n’a pas de durée à noter.',
        })

        const read = (yield* call('goals', {})).data as { goals: Array<{ id: string }> }
        expect(Arr.findFirst(read.goals, (goal) => goal.id === id)).toMatchObject(
          Option.some({
            priority: 'maintain',
            result_after_days: 90,
            followed: {
              nudge: null,
              adherence: { actions: [{ week_volume: { done: 10, unit: 'min' } }] },
            },
          })
        )
      })
    )

    test.effect('say why a day was skipped, and the results on the way to a goal', () =>
      Effect.gen(function* () {
        const today = yield* parisToday
        const created = yield* call('save_goal', {
          title: 'Apprendre le piano',
          next_step: 'Lire la première page.',
          measure: { label: 'Morceaux sus', unit: '', start: 0, target: 5 },
        })
        expect(created).toMatchObject({ data: { next_step: 'Lire la première page.' } })
        const { id } = created.data as { id: string }
        expect(yield* call('save_goal', { id, next_step: null })).toMatchObject({
          data: { title: 'Apprendre le piano', next_step: null },
        })
        const started = yield* call('start_method', {
          id,
          name: 'Un peu chaque jour',
          why: null,
          actions: [{ ...READING, dose: { unit: 'min', target: 45, short: 10, step: 5 } }],
        })
        const [action = ''] = Arr.map(
          (started.data as { method: { actions: Array<{ id: string }> } }).method.actions,
          (one) => one.id
        )
        yield* call('log_goal', { id, action, amount: 20 })
        const skipped = { data: { ticks: [], skips: [{ action, day: today, why: 'no_time' }] } }
        expect(yield* call('log_goal', { id, action, skip_reason: 'no_time' })).toMatchObject(
          skipped
        )
        expect(
          yield* call('log_goal', { id, action, done: false, skip_reason: 'no_time' })
        ).toMatchObject(skipped)
        // Skipped, a day has no amount, and is a day of an action
        for (const wrong of [
          { action, skip_reason: 'no_time', amount: 10 },
          { action, skip_reason: 'no_time', done: true },
          { action, skip_reason: 'lazy' },
          { value: 2, skip_reason: 'no_time' },
          { skip_reason: 'no_time' },
        ]) {
          expect(yield* call('log_goal', { id, ...wrong })).toMatchObject(refusal)
        }

        const page = { text: 'La première page', by: null, done: null }
        const added = yield* call('save_milestone', { id, to: page })
        expect(added).toMatchObject({ data: { milestones: [page] } })
        const [milestone = ''] = Arr.map(
          (added.data as { milestones: Array<{ id: string }> }).milestones,
          (one) => one.id
        )
        expect(yield* call('save_milestone', { id, milestone, to: { done: today } })).toMatchObject(
          { data: { milestones: [{ ...page, id: milestone, done: today }] } }
        )
        const read = (yield* call('goals', {})).data as { goals: Array<{ id: string }> }
        expect(Arr.findFirst(read.goals, (goal) => goal.id === id)).toMatchObject(
          Option.some({ milestones: [{ id: milestone }], next_step: null, pace: null })
        )
        expect(yield* call('save_milestone', { id, milestone, to: null })).toMatchObject({
          data: { milestones: [] },
        })
        expect(yield* call('save_milestone', { id, milestone, to: null })).toMatchObject({
          isError: true,
          message: 'Ce jalon n’existe plus.',
        })
        for (const wrong of [{ to: null }, { to: { done: today } }]) {
          expect(yield* call('save_milestone', { id, ...wrong })).toMatchObject(refusal)
        }
        // Its text is enough for a new one
        expect(yield* call('save_milestone', { id, to: { text: page.text } })).toMatchObject({
          data: { milestones: [page] },
        })
        // Its date and the day it was reached go with it when they are given
        const reached = { ...page, by: today, done: today }
        expect(yield* call('save_milestone', { id, to: reached })).toMatchObject({
          data: { milestones: [reached, page] },
        })
      })
    )

    test.effect('tick over REST, the goal in the path', () =>
      Effect.gen(function* () {
        const today = yield* parisToday
        const { id } = (yield* call('save_goal', { title: 'Lire' })).data as { id: string }
        const started = yield* call('start_method', {
          id,
          name: 'Un chapitre',
          why: null,
          actions: [READING],
        })
        const [reading = ''] = Arr.map(
          (started.data as { method: { actions: Array<{ id: string }> } }).method.actions,
          (action) => action.id
        )
        const ticked = yield* request(`/api/goals/${encodeURIComponent(id)}/log`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: yield* encodeJson({ action: reading, day: addDays(today, 1) }),
        })
        expect(ticked.status).toBe(400)
        expect(yield* json(ticked)).toMatchObject({ message: 'Un jour à venir ne se coche pas.' })
      })
    )
  })

  describe('the experiment tools', () => {
    const trial = {
      title: 'Lire avant de dormir',
      intervention: 'Je lis dix minutes avant de dormir.',
      hypothesis: 'Est-ce que je dormirai mieux ?',
      measure: { metric: 'sleep_score' },
      days: 14,
      baseline_days: 28,
    }

    test.effect('give counts alone before the last day is over, and write a decision once', () =>
      Effect.gen(function* () {
        const today = yield* parisToday
        const input = { ...trial, from: today }
        // Nine nights cannot tell of a score
        expect(yield* call('save_experiment', { ...input, days: 9 })).toMatchObject(refusal)
        const saved = yield* call('save_experiment', input)
        const { id } = saved.data as { id: string }
        const nobody = { metric: 'goal_volume', goal: id }
        expect(yield* call('save_experiment', { ...input, measure: nobody })).toMatchObject({
          isError: true,
          message: 'Choisis un objectif ouvert, avec une méthode en cours.',
        })
        expect(saved.data).toStrictEqual({ id, ...input, decision: null })
        const none = { before: 0, during: 0 }
        expect((yield* call('experiments', {})).data).toStrictEqual({
          today,
          next_day: addDays(today, 14),
          experiments: [
            {
              id,
              ...input,
              to: addDays(today, 13),
              state: { kind: 'running', day: 1, measured: none, missing: null },
              goal_title: null,
              move: null,
            },
          ],
        })
        expect(yield* call('decide_experiment', { id, to: 'kept' })).toMatchObject({
          isError: true,
          message: expect.stringMatching(/^Tu pourras décider à partir du /u),
        })
        // Over REST, the trial in the path. The day it was saved: nothing is left of it
        const dropped = yield* request(`/api/experiments/${id}/decision`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: yield* encodeJson({ to: 'dropped' }),
        })
        expect(yield* json(dropped)).toMatchObject({
          decision: { to: 'dropped', on: today, note: null },
        })
        expect(yield* json(yield* request('/api/experiments'))).toMatchObject({ experiments: [] })

        yield* put('experiments.json', [
          { id, ...trial, from: addDays(today, -14), decision: null },
        ])
        const result = { kind: 'too_few', measured: none, ill: none }
        expect((yield* call('experiments', {})).data).toMatchObject({
          experiments: [{ to: addDays(today, -1), state: { kind: 'over', result } }],
        })
        const kept = { to: 'kept', note: 'Je continue.' }
        expect((yield* call('decide_experiment', { id, ...kept })).data).toMatchObject({
          decision: { ...kept, on: today },
        })
        expect(yield* call('decide_experiment', { id, ...kept })).toMatchObject({
          isError: true,
          message: 'Une décision a déjà été prise pour cet essai.',
        })
      })
    )
  })

  describe("the body map's pains", () => {
    test.effect('logs a pain on a structure, then reads it back named, with its trend', () =>
      Effect.gen(function* () {
        yield* put('anatomy/structures.json', anatomyCatalog)
        const body = {
          structure: 'vastus_lateralis_r',
          side: 'right',
          point: [-0.12, 0.62, 0.03],
          pain: 6,
          kind: 'vive',
          when: ['descente', 'escaliers'],
          since: '2026-11-16',
        }
        const logged = yield* call('log_note', { text: 'Douleur vive 6/10 après le semi', body })
        expect(logged).toMatchObject({ isError: false, data: { body } })
        expect(
          yield* call('log_note', { text: 'x', body: { ...body, structure: 'vastus_lateralis' } })
        ).toMatchObject({
          isError: true,
          message: expect.stringMatching(
            /^Unknown structure "vastus_lateralis"; closest: vastus_lateralis_r/u
          ),
        })
        expect(yield* call('log_note', { text: 'x', body: { ...body, pain: 11 } })).toMatchObject({
          isError: true,
          message: expect.stringMatching(/\["body"\]\["pain"\]/u),
        })

        const history = yield* call('body_history', { days: 7 })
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
        expect(yield* call('body_history', { days: 0 })).toMatchObject({ isError: true })
      })
    )

    test.effect('reads the `days` days ending today, the first one included', () =>
      Effect.gen(function* () {
        const today = yield* parisToday
        const pinned = (day: string, text: string) =>
          put(`journal/${Str.slice(day, 0, 4)}/${day}T06-00-00.000Z.json`, {
            time: `${day}T06:00:00.000Z`,
            day,
            text,
            body: { structure: 'linea_alba', side: 'midline', pain: 2, kind: 'raideur', when: [] },
          })
        yield* Effect.all([
          pinned(addDays(today, -7), 'hors période'),
          pinned(addDays(today, -6), 'premier jour'),
        ]).pipe(Effect.andThen(Ingest.use((ingest) => ingest.run())))
        const { data } = (yield* call('body_history', { days: 7 })) as {
          data: { from: string; to: string; pins: Array<{ text: string }> }
        }
        expect([data.from, data.to]).toStrictEqual([addDays(today, -6), today])
        const texts = Arr.map(data.pins, (pin) => pin.text)
        expect(texts).toContain('premier jour')
        expect(texts).not.toContain('hors période')
      })
    )
  })

  describe('the blood tests', () => {
    test.effect(
      'saves a test, reads it by the rules, merges a second report of its day, deletes it over REST',
      () =>
        Effect.gen(function* () {
          const today = yield* parisToday
          const day = addDays(today, -3)
          const potassium = (value: number) => ({
            name: 'Potassium',
            marker: 'potassium',
            value,
            qualifier: null,
            unit: 'mmol/L',
            low: 3.5,
            high: 5.1,
          })
          const crp = {
            name: 'CRP',
            marker: 'crp',
            value: 4,
            qualifier: '<',
            unit: 'mg/L',
            low: null,
            high: 5,
          }
          expect(
            yield* call('log_blood_test', { day, markers: [potassium(6.8), crp] })
          ).toMatchObject({ isError: false, data: { day, reading: null } })
          expect(yield* call('blood_tests', {})).toMatchObject({
            data: {
              test: {
                day,
                days: [day],
                rows: [
                  {
                    label: 'Potassium',
                    level: { range: 'high', urgent: { kind: 'high' } },
                    place: 'look',
                  },
                  {
                    label: 'CRP',
                    level: { range: 'normal', urgent: { kind: 'no' } },
                    place: 'fine',
                  },
                ],
              },
            },
          })
          // A second report of the day: its line replaces the first's, the other is kept
          yield* call('log_blood_test', { day, markers: [potassium(4.2)] })
          const { data } = (yield* call('blood_tests', { day })) as {
            data: { test: { rows: ReadonlyArray<{ marker: { value: number } }> } }
          }
          expect(Arr.map(data.test.rows, (row) => row.marker.value)).toStrictEqual([4.2, 4])

          expect(
            yield* call('log_blood_test', { day: addDays(today, 1), markers: [crp] })
          ).toMatchObject({ isError: true, message: 'Un jour à venir ne se note pas.' })
          expect(yield* call('log_blood_test', { day, markers: [] })).toMatchObject(refusal)
          expect(
            yield* call('log_blood_test', { day, markers: [{ ...crp, low: 6 }] })
          ).toMatchObject(refusal)

          const deleted = yield* request(`/api/blood/${day}`, { method: 'DELETE' })
          expect(deleted.status).toBe(200)
          expect(yield* json(deleted)).toMatchObject({ day })
          expect(yield* call('delete_blood_test', { day })).toMatchObject({
            isError: true,
            message: 'Pas de bilan ce jour-là.',
          })
          expect(yield* call('blood_tests', {})).toStrictEqual({
            isError: false,
            data: { test: null },
          })
        })
    )
  })

  describe('the journal', () => {
    test.effect('lists the notes by kind, deletes one by its time and reads the day back', () =>
      Effect.gen(function* () {
        yield* put('anatomy/structures.json', anatomyCatalog)
        const today = yield* parisToday
        const kept = (yield* call('log_note', { text: 'Bien dormi' })).data as { time: string }
        const body = {
          structure: 'vastus_lateralis_r',
          side: 'right',
          pain: 6,
          kind: 'vive',
          when: ['effort'],
        }
        const wrong = yield* call('log_note', { text: 'Douleur 6/10 notée par erreur', body })
        const { time } = wrong.data as { time: string }

        const listed = yield* call('journal', { days: 1 })
        const list = listed.data as { from: string; to: string; notes: Array<{ time: string }> }
        expect(listed.isError).toBe(false)
        expect([list.from, list.to]).toStrictEqual([today, today])
        const times = Arr.map(list.notes, (note) => note.time)
        expect(times).toStrictEqual(expect.arrayContaining([kept.time, time]))
        // Newest first
        expect(times).toStrictEqual(Arr.reverse(Arr.sort(times, Order.String)))
        const ofKind = (kind: string) =>
          Effect.map(
            call('journal', { days: 1, kind }),
            (answer) => (answer.data as { notes: Array<{ time: string; body: unknown }> }).notes
          )
        const pains = yield* ofKind('pain')
        expect(Arr.map(pains, (note) => note.time)).toContain(time)
        expect(Arr.every(pains, (note) => note.body !== null)).toBe(true)
        const texts = yield* ofKind('text')
        expect(Arr.map(texts, (note) => note.time)).toContain(kept.time)
        expect(Arr.every(texts, (note) => note.body === null)).toBe(true)

        const deleted = yield* call('delete_note', { time })
        const answer = deleted.data as {
          deleted: unknown
          notes_that_day: Array<{ time: string }>
        }
        expect(deleted.isError).toBe(false)
        expect(answer.deleted).toStrictEqual({
          time,
          day: today,
          text: 'Douleur 6/10 notée par erreur',
          body,
        })
        const left = Arr.map(answer.notes_that_day, (note) => note.time)
        expect(left).toContain(kept.time)
        expect(left).not.toContain(time)
        expect(Arr.map(yield* ofKind('pain'), (note) => note.time)).not.toContain(time)
        expect(yield* call('delete_note', { time })).toStrictEqual({
          isError: true,
          message: `No note at ${time}.`,
        })
        expect(yield* call('delete_note', { time: '../races' })).toMatchObject(refusal)
        expect(yield* call('journal', { days: 0 })).toMatchObject(refusal)
      })
    )
  })

  describe('the profile tools', () => {
    test.effect('propose a fact, read it once it is kept, and erase it over REST', () =>
      Effect.gen(function* () {
        const mat = { category: 'equipment', text: 'J’ai un tapis chez moi.' }
        const said = yield* call('save_profile_fact', mat)
        expect(said).toMatchObject({
          isError: false,
          data: { proposal: { ...mat, source: 'claude', confirmed: false } },
        })
        expect(yield* call('profile', {})).toMatchObject({ data: { facts: [] } })
        expect(yield* call('save_profile_fact', mat)).toMatchObject({
          isError: true,
          message: 'Cette information attend déjà d’être relue.',
        })
        // Its length is the core's to say, once trimmed
        const long = (length: number) => ({ ...mat, text: ` ${Str.repeat('a', length)} ` })
        expect(yield* call('save_profile_fact', long(301))).toMatchObject({
          isError: true,
          message: '300 caractères au plus.',
        })
        expect(yield* call('save_profile_fact', long(300))).toMatchObject({ isError: false })
        const [proposal] = yield* Profile.use((profile) => profile.all)
        if (proposal === undefined) {
          return expect.fail('nothing waits')
        }
        yield* Profile.use((profile) => profile.accept(proposal.id))
        expect(yield* call('profile', {})).toMatchObject({
          data: { facts: [{ id: proposal.id, ...mat, source: 'claude', confirmed: true }] },
        })
        const erase = request(`/api/profile/${encodeURIComponent(proposal.id)}`, {
          method: 'DELETE',
        })
        expect((yield* erase).status).toBe(200)
        expect((yield* erase).status).toBe(400)
        expect(yield* call('profile', {})).toMatchObject({ data: { facts: [] } })
      })
    )
  })

  describe('the memory tools', () => {
    test.effect('keep a line a thing dated by what it says, read, change and forget them', () =>
      Effect.gen(function* () {
        const today = yield* parisToday
        const kept = yield* call('remember', {
          text: 'Dentiste le 3 février 2099 14h\n\nCode du portail 4512\nRappeler la banque le 01/02/2098',
        })
        expect(kept).toMatchObject({
          isError: false,
          data: {
            kept: [
              {
                text: 'Dentiste le 3 février 2099 14h',
                due: { day: '2099-02-03', clock: '14:00' },
                done: null,
              },
              { text: 'Code du portail 4512', due: null },
              { text: 'Rappeler la banque le 01/02/2098', due: { day: '2098-02-01', clock: null } },
            ],
          },
        })
        const [dentist, code, bank] = (kept.data as { kept: Array<{ id: string }> }).kept
        expect(
          yield* call('change_memory', { id: bank?.id, due: { day: '2000-01-01', clock: '00:30' } })
        ).toMatchObject({ data: { due: { day: '2000-01-01', clock: '00:30' } } })
        expect(yield* call('change_memory', { id: code?.id, done: true })).toMatchObject({
          data: { done: expect.any(String) },
        })
        expect(yield* call('memories', {})).toMatchObject({
          data: {
            now: { day: today, clock: expect.any(String) },
            late: [{ id: bank?.id }],
            today: [],
            later: [{ id: dentist?.id }],
            undated: [],
            done: [{ id: code?.id }],
          },
        })
        expect(yield* call('memories', { query: 'PORTAIL' })).toMatchObject({
          data: { late: [], later: [], done: [{ id: code?.id }] },
        })
        // A refusal keeps nothing
        expect(yield* call('remember', { text: `une\n${Str.repeat('a', 2001)}` })).toMatchObject({
          isError: true,
          message: 'La ligne 2 dépasse 2\u202F000 caractères : rien n’est gardé. Coupe-la en deux.',
        })
        expect(yield* call('remember', { text: ' \n ' })).toMatchObject(refusal)
        for (const thing of [dentist, code, bank]) {
          expect(yield* call('delete_memory', { id: thing?.id })).toMatchObject({
            data: { deleted: { id: thing?.id } },
          })
        }
        expect(yield* call('delete_memory', { id: dentist?.id })).toMatchObject({
          isError: true,
          message: 'Cette chose n’est plus dans ta mémoire.',
        })
        expect(yield* call('memories', {})).toMatchObject({
          data: { late: [], today: [], later: [], undated: [], done: [] },
        })
      })
    )

    test.effect('give the last 50 done things, and every done one a query finds', () =>
      Effect.gen(function* () {
        // 60 done things, a minute apart; the oldest is the passport
        const done = Arr.makeBy(60, (n) => ({
          id: instantOf(Date.UTC(2026, 0, 1, 8, n)),
          text: n === 0 ? 'Renouveler le passeport' : `Facture ${n}`,
          due: null,
          done: instantOf(Date.UTC(2026, 0, 2, 8, n)),
        }))
        yield* put('memory.json', done)
        const all = yield* call('memories', {})
        const shown = (all.data as { done: Array<{ text: string }> }).done
        expect(shown).toHaveLength(DONE_SHOWN)
        expect(shown[0]?.text).toBe('Facture 59')
        expect(Arr.map(shown, ({ text }) => text)).not.toContain('Renouveler le passeport')
        expect(yield* call('memories', { query: 'passeport' })).toMatchObject({
          data: { done: [{ text: 'Renouveler le passeport' }] },
        })
        const found = yield* call('memories', { query: 'facture' })
        expect((found.data as { done: Array<unknown> }).done).toHaveLength(59)
        yield* put('memory.json', [])
      })
    )
  })

  describe('the sleep insights', () => {
    test.effect('reads 90 nights by default, and says what is missing on an empty history', () =>
      Effect.gen(function* () {
        const today = yield* parisToday
        const { isError, data } = yield* call('sleep_insights', {})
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
        expect(yield* call('sleep_insights', { days: 30 })).toMatchObject({
          data: { from: addDays(today, -29) },
        })
        expect(yield* call('sleep_insights', { days: 7 })).toMatchObject({
          isError: true,
          message: expect.stringMatching(/\["days"\]/u),
        })
      })
    )

    test.effect('takes its period as text over OpenAPI', () =>
      Effect.gen(function* () {
        const all = yield* request('/api/sleep/insights?days=all')
        expect(all.status).toBe(200)
        const ninety = yield* request('/api/sleep/insights?days=90')
        expect(ninety.status).toBe(200)
      })
    )
  })

  describe('the nutrition tools', () => {
    test.effect(
      'reads the default plan without writing it, then the one written, and says a broken one',
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          const file = path.join(yield* dataDir, PLAN_PATH)
          expect(yield* call('nutrition_plan', {})).toStrictEqual({
            isError: false,
            data: { plan: DEFAULT_PLAN, saved: false },
          })
          expect(yield* fs.exists(file)).toBe(false)
          const plan = { ...DEFAULT_PLAN, protein_g: 135 }
          expect(yield* call('set_nutrition_plan', plan)).toStrictEqual({
            isError: false,
            data: plan,
          })
          expect(yield* call('nutrition_plan', {})).toStrictEqual({
            isError: false,
            data: { plan, saved: true },
          })
          expect(
            yield* call('set_nutrition_plan', { ...plan, loss_kg_per_week: { min: 0.5, max: 0.3 } })
          ).toMatchObject(refusal)
          yield* put(PLAN_PATH, '{"protein_g": "beaucoup"')
          expect(yield* call('nutrition_today', {})).toMatchObject({
            isError: true,
            message: expect.stringMatching(/^nutrition\/plan\.json : /u),
          })
          yield* put(PLAN_PATH, DEFAULT_PLAN)
        })
    )

    test.effect(
      'writes the supplements whole, refuses a stop before its start, and reads them back',
      () =>
        Effect.gen(function* () {
          expect(yield* call('supplements', {})).toStrictEqual({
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
          expect(yield* call('set_supplements', list)).toStrictEqual({
            isError: false,
            data: list,
          })
          expect(yield* call('supplements', {})).toStrictEqual({
            isError: false,
            data: { ...list, saved: true },
          })
          const [first] = list.supplements
          expect(
            yield* call('set_supplements', { supplements: [{ ...first, stop: '2025-12-31' }] })
          ).toMatchObject(refusal)
          // Over the 250 mg of magnesium from supplements, and said so in today's answer
          const { data } = (yield* call('nutrition_today', {})) as {
            data: { supplements: { totals: { nutrients: Array<Record<string, unknown>> } } }
          }
          expect(data.supplements.totals.nutrients).toMatchObject([
            { nutrient: 'magnesium', per_day: 300, unit: 'mg', status: 'over' },
          ])
          // The Greek mu a client sends is saved as the file's micro sign
          const vitaminD = { nutrient: 'vitamin_d', amount: 25, unit: 'μg' }
          expect(
            yield* call('set_supplements', { supplements: [{ ...first, contents: [vitaminD] }] })
          ).toMatchObject({
            isError: false,
            data: { supplements: [{ contents: [{ ...vitaminD, unit: 'µg' }] }] },
          })
          yield* call('set_supplements', { supplements: [] })
        })
    )

    test.effect("answers today's target, the trend and its status", () =>
      Effect.gen(function* () {
        const today = yield* parisToday
        const { isError, data } = yield* call('nutrition_today', {})
        expect(isError).toBe(false)
        // No session in the test database: a rest day, at its phase's base; no weigh-in: too few to
        // say
        const base_kcal = baseOn(DEFAULT_PLAN, (data as { phase: Phase | null }).phase)
        expect(data).toMatchObject({
          today,
          day: { type: 'rest', from: 'nothing' },
          target: {
            kcal: base_kcal,
            base_kcal,
            sessions: [],
            protein_g: 130,
            run_carbs_g_per_h: null,
          },
          trend: { kind: 'too-few', weigh_ins: 0 },
          latest: null,
        })
        expect(Arr.sort(Rec.keys(data as object), Order.String)).toStrictEqual([
          'day',
          'eaten',
          'eaten_days',
          'ideas',
          'latest',
          'levers',
          'peak',
          'period',
          'phase',
          'protein',
          'status',
          'supplements',
          'target',
          'today',
          'trend',
        ])
        // Another day: as of that day
        expect(yield* call('nutrition_today', { day: addDays(today, 1) })).toMatchObject({
          isError: false,
          data: { today: addDays(today, 1), day: { type: 'rest' } },
        })
        expect(yield* call('nutrition_today', { day: 'demain' })).toMatchObject(refusal)
        // No weigh-in, no supplement file, no diary: said, not guessed; a rest day's meal ideas
        expect(data).toMatchObject({
          eaten: { day: today, logged: false, meals: [] },
          eaten_days: { length: 7 },
          protein: { from: addDays(today, -28), to: addDays(today, -1), noted: 0, mean_g: null },
          ideas: { kind: 'day', meals: [{ slot: 'breakfast' }, {}, {}, { slot: 'dinner' }] },
          peak: { kind: 'no-weigh-in' },
          supplements: { moments: [], items: [], totals: { nutrients: [] } },
        })
      })
    )
  })

  describe('the measurements', () => {
    test.effect('are noted by day, each part told against its own last time', () =>
      Effect.gen(function* () {
        const today = yield* parisToday
        const before = addDays(today, -14)
        yield* call('log_measurement', { day: before, waist: 78.44, hips: 95 })
        expect(yield* call('log_measurement', { waist: 77, hips: null })).toMatchObject({
          isError: false,
          data: { day: today, waist: 77 },
        })
        const read = yield* call('measurements', {})
        expect(read.data).toStrictEqual({
          today,
          days: [
            { day: today, waist: 77 },
            { day: before, waist: 78.4, hips: 95 },
          ],
          parts: [
            {
              part: 'waist',
              latest: { day: today, cm: 77 },
              before: { day: before, cm: 78.4, change_cm: -1.4 },
            },
            { part: 'hips', latest: { day: before, cm: 95 }, before: null },
          ],
        })
        expect(yield* json(yield* request('/api/measurements'))).toStrictEqual(read.data)

        expect(yield* call('log_measurement', { waist: 775 })).toMatchObject(refusal)
        expect(yield* call('log_measurement', { day: addDays(today, 1), waist: 77 })).toMatchObject(
          { isError: true, message: 'Un jour à venir ne se note pas encore.' }
        )
        // A day left with none goes
        expect((yield* call('log_measurement', { waist: null })).data).toBeNull()
        expect((yield* call('measurements', {})).data).toMatchObject({ days: [{ day: before }] })
      })
    )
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

    test.effect(
      'reads the default programme, refuses a muscle the live model lacks, writes one it has',
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          const file = path.join(yield* dataDir, PROGRAM_PATH)
          expect(yield* call('strength_program', {})).toStrictEqual({
            isError: false,
            data: { program: DEFAULT_PROGRAM, saved: false },
          })
          expect(yield* fs.exists(file)).toBe(false)
          const refused = yield* call('set_strength_program', DEFAULT_PROGRAM)
          expect(refused.isError).toBe(true)
          expect(refused.message).toContain('split_squat : vastus_medialis_l inconnu')
          expect(yield* fs.exists(file)).toBe(false)
          expect(
            yield* call('set_strength_program', {
              ...knee,
              exercises: [{ ...knee.exercises[0], primary: ['quadriceps_r'] }],
            })
          ).toMatchObject(refusal)
          expect(yield* call('set_strength_program', knee)).toStrictEqual({
            isError: false,
            data: knee,
          })
          expect(yield* call('strength_program', {})).toStrictEqual({
            isError: false,
            data: { program: knee, saved: true },
          })
          yield* put(PROGRAM_PATH, DEFAULT_PROGRAM)
        })
    )

    test.effect('says no session was done yet', () =>
      Effect.gen(function* () {
        const { isError, data } = yield* call('strength_history', {})
        expect(isError).toBe(false)
        expect(data).toMatchObject({ target: 2, total: 0, progressions: [], last: null })
        expect((data as { weeks: Array<{ sessions: number }> }).weeks).toHaveLength(12)
      })
    )

    test.effect(
      'places a week and returns its workouts in a dry run, calling nothing on Garmin',
      () =>
        Effect.gen(function* () {
          const today = yield* parisToday
          const week = addDays(mondayOf(today), 7)
          const { isError, data } = yield* call('schedule_strength', { week, dry_run: true })
          expect(isError).toBe(false)
          const answer = data as {
            dry_run: boolean
            week: string
            sessions: Array<{ day: string; session: string; workout_name: string }>
            workouts: Array<{ schedule: Array<string>; steps: Array<string>; payload: unknown }>
          }
          expect(answer).toMatchObject({ dry_run: true, week })
          expect(answer.workouts).toHaveLength(answer.sessions.length)
          // No run in the test database: an empty week, two sessions as far apart as can be (none
          // in a week no phase covers, the recovery week after the marathon, or past the
          // programme's end)
          if (phaseOn(DEFAULT_PROGRAM.phases, week) !== null) {
            expect(Arr.map(answer.sessions, (session) => session.session)).toStrictEqual(['A', 'B'])
            expect(answer.workouts[0]?.schedule).toStrictEqual([answer.sessions[0]?.day])
            expect(answer.workouts[0]?.payload).toMatchObject({
              sportType: { sportTypeKey: 'strength_training' },
            })
          }
        })
    )
  })

  describe('the status periods', () => {
    test.effect('records a period, refuses its overlap, ends and deletes it', () =>
      Effect.gen(function* () {
        const today = yield* parisToday
        const ill = { from: addDays(today, -2), kind: 'ill', note: 'Grippe' }
        expect(yield* call('status', {})).toStrictEqual({
          isError: false,
          data: { today, active: [], statuses: [] },
        })
        expect(yield* call('set_status', ill)).toStrictEqual({
          isError: false,
          data: { saved: ill, today, active: [ill], statuses: [ill] },
        })
        expect(yield* call('set_status', { ...ill, from: '2026-02-30' })).toMatchObject(refusal)
        expect(yield* call('set_status', { ...ill, to: addDays(today, -3) })).toMatchObject(refusal)
        // One period of a kind at a time: the second is refused, naming the first
        const overlap = yield* call('set_status', { ...ill, from: today })
        expect(overlap).toMatchObject(refusal)
        expect(overlap.message).toContain(`the ill period from ${ill.from} until further notice`)
        // Another kind may overlap it
        const trip = { from: today, to: addDays(today, 3), kind: 'travel', note: 'Lyon' }
        expect((yield* call('set_status', trip)).isError).toBe(false)
        // The same key again rewrites it: ended yesterday, it is no longer active
        const ended = { ...ill, to: addDays(today, -1) }
        expect(yield* call('set_status', ended)).toMatchObject({
          isError: false,
          data: { saved: ended, active: [trip], statuses: [trip, ended] },
        })
        expect(yield* call('delete_status', { from: ill.from, kind: 'ill' })).toMatchObject({
          isError: false,
          data: { deleted: ended, statuses: [trip] },
        })
        // Gone: a 404 on /api
        const missing = yield* request(`/api/status/${ill.from}/ill`, { method: 'DELETE' })
        expect(missing.status).toBe(404)
        expect(
          (yield* request(`/api/status/${trip.from}/travel`, { method: 'DELETE' })).status
        ).toBe(200)
        expect((yield* call('status', {})).data).toMatchObject({ statuses: [] })
      })
    )

    test.effect('rests the morning, types the day and keeps strength off while ill', () =>
      Effect.gen(function* () {
        const today = yield* parisToday
        const week = addDays(mondayOf(today), 7)
        const ill = { from: today, to: addDays(week, 6), kind: 'ill', note: 'Angine' }
        expect((yield* call('set_status', ill)).isError).toBe(false)
        const morning = yield* call('morning_check', {})
        expect(morning).toMatchObject({
          isError: false,
          data: { day: today, status: ill, decision: { action: 'rest' } },
        })
        const { decision } = morning.data as { decision: { why: Array<string> } }
        expect(decision.why[0]).toMatch(/^malade depuis le .+, pas d’entraînement$/u)
        expect(yield* call('nutrition_today', {})).toMatchObject({
          isError: false,
          data: { period: ill },
        })
        expect(yield* call('nutrition_today', { day: addDays(week, 7) })).toMatchObject({
          isError: false,
          data: { period: null },
        })
        // No strength session on a day the illness covers
        const scheduled = yield* call('schedule_strength', { week, dry_run: true })
        expect(scheduled.isError).toBe(false)
        const { sessions, rejected } = scheduled.data as {
          sessions: Array<unknown>
          rejected: Array<{ day: string; why: string }>
        }
        expect(sessions).toStrictEqual([])
        if (phaseOn(DEFAULT_PROGRAM.phases, week) !== null) {
          expect(rejected).toContainEqual({ day: week, why: 'malade ce jour-là' })
        }
        yield* call('delete_status', { from: ill.from, kind: 'ill' })
      })
    )
  })

  describe('the caffeine tools', () => {
    test.effect('logs an intake, reads today, deletes it by its time over REST', () =>
      Effect.gen(function* () {
        const today = yield* parisToday
        const logged = yield* call('log_caffeine', { kind: 'double_espresso', time: '00:01' })
        expect(logged).toMatchObject({
          isError: false,
          data: { kind: 'double_espresso', mg: 126, time: expect.any(String) },
        })
        const { time } = logged.data as { time: string }
        const { data } = yield* call('caffeine_today', {})
        expect(data).toMatchObject({
          today,
          total_mg: 126,
          intakes: [{ time, day: today, clock: '00:01', mg: 126, note: null }],
          bedtime: { clock: '23:30' },
          cutoff: { clock: '13:52' },
          rule_cutoff: { clock: '14:42' },
        })
        expect(data).toHaveProperty('one_more')
        // Yesterday's: none of today's intakes
        expect(yield* call('caffeine_today', { day: addDays(today, -1) })).toMatchObject({
          isError: false,
          data: { today: addDays(today, -1), total_mg: 0, intakes: [] },
        })
        // Tomorrow's: today's intake decayed by its bedtime
        expect(yield* call('caffeine_today', { day: addDays(today, 1) })).toMatchObject({
          data: { today: addDays(today, 1), total_mg: 0, bedtime_mg: 0 },
        })
        expect(yield* call('log_caffeine', { kind: 'custom' })).toMatchObject({
          isError: true,
          message: 'Un « autre » a besoin de ses mg de caféine.',
        })

        const deleted = yield* request(`/api/caffeine/${encodeURIComponent(time)}`, {
          method: 'DELETE',
        })
        expect(deleted.status).toBe(200)
        expect(yield* json(deleted)).toStrictEqual({ time, kind: 'double_espresso', mg: 126 })
        expect(yield* call('delete_caffeine', { time })).toMatchObject({
          isError: true,
          message: `No caffeine intake at ${time}.`,
        })
        // Refused over /api too, as a bad request with its message
        const again = yield* request(`/api/caffeine/${encodeURIComponent(time)}`, {
          method: 'DELETE',
        })
        expect(again.status).toBe(400)
        expect(yield* json(again)).toStrictEqual({
          code: 'BAD_REQUEST',
          status: 400,
          message: `No caffeine intake at ${time}.`,
        })
        expect(yield* call('delete_caffeine', { time: '../journal' })).toMatchObject({
          isError: true,
        })
        expect(yield* call('caffeine_vs_sleep', {})).toStrictEqual({
          isError: false,
          data: { comparison: { kind: 'too-few', high: 0, low: 0, needed: 10 }, nights: [] },
        })
      })
    )
  })

  describe('the meal tools', () => {
    test.effect('logs a meal, refuses what it cannot place, deletes it by its time over REST', () =>
      Effect.gen(function* () {
        const today = yield* parisToday
        const logged = yield* call('log_meal', { kind: 'breakfast', time: '00:01', note: 'café' })
        expect(logged).toMatchObject({
          isError: false,
          data: { kind: 'breakfast', note: 'café', time: expect.any(String) },
        })
        const { time } = logged.data as { time: string }
        const { data } = yield* call('sql', { query: 'SELECT day, kind, note FROM meals' })
        expect(data).toStrictEqual({ rows: [{ day: today, kind: 'breakfast', note: 'café' }] })
        expect(yield* call('log_meal', { kind: 'dinner', day: today })).toMatchObject({
          isError: true,
          message: `Le ${today} sans heure : donne aussi l’heure (HH:MM).`,
        })
        expect(
          yield* call('log_meal', { kind: 'dinner', day: addDays(today, 1), time: '20:00' })
        ).toMatchObject({
          isError: true,
          message: `Le ${addDays(today, 1)} à 20:00 est dans le futur.`,
        })
        expect(yield* call('log_meal', { kind: 'brunch' })).toMatchObject({ isError: true })

        const deleted = yield* request(`/api/meals/${encodeURIComponent(time)}`, {
          method: 'DELETE',
        })
        expect(deleted.status).toBe(200)
        expect(yield* json(deleted)).toStrictEqual({ time, kind: 'breakfast', note: 'café' })
        expect(yield* call('delete_meal', { time })).toMatchObject({
          isError: true,
          message: `No meal at ${time}.`,
        })
        expect(yield* call('delete_meal', { time: '../journal' })).toMatchObject({
          isError: true,
        })
        // The sleep analysis reads the meals: none left, no dinner night
        expect(yield* call('sleep_insights', {})).toMatchObject({
          data: { dinner: { nights: [], gap: [{ nights: 0 }, { nights: 0 }, { nights: 0 }] } },
        })
      })
    )
  })

  describe('the food tools', () => {
    test.effect(
      "logs foods into the diary, sums them with Yazio's in nutrition_today, deletes only its own",
      () =>
        Effect.gen(function* () {
          const today = yield* parisToday
          // A day of Yazio's: its protein not given
          const yazio = 'a1b2c3d4-0000-4000-8000-0000000000aa'
          yield* put(foodPath(today), {
            day: today,
            totals: { kcal: 200, carb_g: 25, protein_g: 0, fat_g: 5 },
            items: [
              {
                id: yazio,
                time: `${today} 00:00:00`,
                meal: 'snack',
                name: 'Barre',
                amount: null,
                unit: null,
                nutrients: { kcal: 200, carb_g: 25, protein_g: null, fat_g: 5 },
              },
            ],
            fetched_at: `${today}T00:00:00.000Z`,
          })
          yield* Ingest.use((ingest) => ingest.run())
          const skyr = {
            name: 'Skyr',
            grams: 150,
            per_100g: { kcal: 63, protein: 10, carb: 4, fat: 0.2 },
          }
          const logged = yield* call('log_food', { meal: 'lunch', foods: [skyr] })
          expect(logged).toMatchObject({
            isError: false,
            data: {
              day: today,
              foods: [
                {
                  name: 'Skyr',
                  meal: 'lunch',
                  amount: 150,
                  unit: 'g',
                  nutrients: { kcal: 94.5, carb_g: 6, protein_g: 15, fat_g: 0.3 },
                },
              ],
            },
          })
          const { foods } = logged.data as { foods: ReadonlyArray<{ id: string }> }
          const id = foods[0]?.id ?? ''
          const eaten = Effect.map(
            call('nutrition_today', {}),
            ({ data }) =>
              data as {
                eaten: {
                  kcal: number
                  protein_g: number
                  partial: ReadonlyArray<string>
                  meals: ReadonlyArray<{ entries: ReadonlyArray<{ id: string }> }>
                }
                eaten_days: ReadonlyArray<{ kcal: number; partial: ReadonlyArray<string> }>
              }
          )
          const day = yield* eaten
          expect(day.eaten).toMatchObject({ kcal: 295, protein_g: 15, partial: ['protein_g'] })
          expect(
            Arr.flatMap(day.eaten.meals, (meal) => Arr.map(meal.entries, (entry) => entry.id))
          ).toStrictEqual([id, yazio])
          expect(day.eaten_days.at(-1)).toMatchObject({ kcal: 295, partial: ['protein_g'] })

          const refused = (foods: ReadonlyArray<object>, when: object = {}) =>
            Effect.map(call('log_food', { ...when, foods }), (answer) => answer.isError)
          expect(yield* refused([{ ...skyr, per_100g: { ...skyr.per_100g, kcal: 901 } }])).toBe(
            true
          )
          expect(
            yield* refused([{ ...skyr, per_100g: { kcal: 400, carb: 50, protein: 30, fat: 22.5 } }])
          ).toBe(true)
          expect(yield* refused([{ ...skyr, grams: 0 }])).toBe(true)
          expect(yield* refused([{ ...skyr, grams: 5001 }])).toBe(true)
          expect(yield* refused([])).toBe(true)
          expect(yield* call('log_food', { day: addDays(today, 1), foods: [skyr] })).toMatchObject({
            isError: true,
            message: 'Un jour à venir ne se note pas encore.',
          })
          expect(yield* call('log_food', { day: addDays(today, -1), foods: [skyr] })).toMatchObject(
            {
              isError: true,
              message: 'Pour un autre jour qu’aujourd’hui, dis le repas.',
            }
          )

          // Yazio's food is Yazio's: not an id of the diary
          expect(yield* call('delete_food', { day: today, id: yazio })).toMatchObject({
            isError: true,
          })
          const deleted = yield* request(`/api/food/${today}/${encodeURIComponent(id)}`, {
            method: 'DELETE',
          })
          expect(deleted.status).toBe(200)
          expect(yield* json(deleted)).toMatchObject({ id, name: 'Skyr' })
          expect(yield* call('delete_food', { day: today, id })).toMatchObject({
            isError: true,
            message: 'Cet aliment n’est plus dans le journal de ce jour.',
          })
          expect((yield* eaten).eaten).toMatchObject({ kcal: 200, partial: ['protein_g'] })
        })
    )

    // Only the form of a product sends its food again
    test.effect('logs what it is told twice as two foods, and answers its day and its foods', () =>
      Effect.gen(function* () {
        const skyr = {
          name: 'Skyr',
          grams: 150,
          per_100g: { kcal: 63, protein: 10, carb: 4, fat: 0.2 },
        }
        const today = yield* parisToday
        const log = Effect.map(
          call('log_food', { meal: 'lunch', foods: [skyr] }),
          ({ data }) => data as { day: string; foods: ReadonlyArray<{ id: string }> }
        )
        const answers = yield* Effect.all([log, log])
        expect(Arr.map(answers, Rec.keys)).toStrictEqual([
          ['day', 'foods'],
          ['day', 'foods'],
        ])
        const ids = Arr.flatMap(answers, ({ foods }) => Arr.map(foods, ({ id }) => id))
        expect(new Set(ids).size).toBe(2)
        for (const id of ids) {
          expect(yield* call('delete_food', { day: today, id })).toMatchObject({ isError: false })
        }
      })
    )
  })

  describe('the OpenAPI face', () => {
    test.effect('documents the public tools, not the web pages', () =>
      Effect.gen(function* () {
        const response = yield* request('/api/openapi.json')
        const document = (yield* json(response)) as {
          servers: Array<{ url: string }>
          paths: Record<string, Record<string, { operationId: string }>>
        }
        expect(document.servers).toStrictEqual([{ url: `${ORIGIN}/api` }])
        expect(document.paths['/workouts/{workout_id}']?.['delete']?.operationId).toBe(
          'delete_workout'
        )
        expect(document.paths['/activities']?.['get']?.operationId).toBe('list_activities')
        expect(Arr.some(Rec.keys(document.paths), (path) => Str.includes(path, 'web'))).toBe(false)
        // Every tool is an operation
        const operations = Arr.flatMap(Rec.values(document.paths), (path) =>
          Arr.map(Rec.values(path), (operation) => operation.operationId)
        )
        const names = Arr.map(tools, (tool) => tool.spec.name)
        expect(Arr.sort(operations, Order.String)).toStrictEqual(Arr.sort(names, Order.String))
      })
    )

    test.effect('takes query and path parameters as text', () =>
      Effect.gen(function* () {
        const list = yield* request('/api/activities?limit=5&sport=running')
        expect(list.status).toBe(200)
        expect(yield* json(list)).toStrictEqual([])
        const missing = yield* request('/api/activities/404')
        expect(missing.status).toBe(404)
        expect(yield* json(missing)).toStrictEqual({
          code: 'NOT_FOUND',
          status: 404,
          message: 'No activity 404.',
        })
        // What its schema refuses is a bad request
        const refused = yield* request('/api/activities?limit=ten')
        expect(refused.status).toBe(400)
        expect(yield* json(refused)).toMatchObject({
          code: 'BAD_REQUEST',
          status: 400,
          message: expect.stringMatching(/\["limit"\]/u),
        })
      })
    )
  })

  describe('an optional part of the app that is off', () => {
    // The tools that belong to no optional part
    const CORE = [
      'compare_runs',
      'create_workout',
      'daily_readiness',
      'delete_workout',
      'find_exercises',
      'get_activity',
      'guide',
      'list_activities',
      'list_workouts',
      'move_workout',
      'planned_workouts',
      'schedule_workout',
      'schema',
      'sql',
      'sync_now',
      'sync_status',
      'unschedule_workout',
      'weekly_load',
    ]
    const CAFFEINE = ['caffeine_today', 'caffeine_vs_sleep', 'delete_caffeine', 'log_caffeine']
    const names = Effect.map(listed, (answer) => {
      const all = Arr.map(answer.tools, (tool) => tool.name)
      return Arr.sort(all, Order.String)
    })

    test.effect('neither lists nor calls its tools on the MCP', () =>
      Effect.gen(function* () {
        yield* withFeatures(
          Arr.filter(FEATURES, (feature) => feature !== 'caffeine'),
          Effect.gen(function* () {
            const listedNames = yield* names
            expect(listedNames).toHaveLength(tools.length - CAFFEINE.length)
            expect(Arr.filter(listedNames, (name) => CAFFEINE.includes(name))).toStrictEqual([])
            const off = yield* mcp('tools/call', { name: 'caffeine_today', arguments: {} })
            expect(off.error ?? off.result?.['isError']).toBeTruthy()
            expect(yield* encodeJson(off)).not.toContain('total_mg')
            // The other parts answer as before
            expect((yield* call('nutrition_plan', {})).isError).toBe(false)
          })
        )
        // With every part off, the core alone
        yield* withFeatures(
          [],
          Effect.gen(function* () {
            expect(yield* names).toStrictEqual(CORE)
            expect((yield* call('sql', { query: 'SELECT 1 AS one' })).isError).toBe(false)
          })
        )
        // Back on: listed and called again
        expect(yield* names).toHaveLength(tools.length)
        expect((yield* call('caffeine_today', {})).isError).toBe(false)
      })
    )

    test.effect('gives the progression what is on alone', () =>
      Effect.gen(function* () {
        const read = Effect.map(
          call('progression', {}),
          ({ data }) => data as { pillars: Array<{ kind: string }>; feats: Array<{ id: string }> }
        )
        const kinds = Effect.map(read, ({ pillars }) =>
          Arr.filter(
            Arr.map(pillars, ({ kind }) => kind),
            (kind) => kind !== 'goal'
          )
        )
        expect(yield* kinds).toStrictEqual(['endurance', 'strength', 'recovery'])
        expect((yield* read).feats).toHaveLength(6)
        yield* withFeatures(
          ['game'],
          Effect.gen(function* () {
            expect(yield* kinds).toStrictEqual(['endurance', 'recovery'])
            expect((yield* read).feats).toStrictEqual([])
          })
        )
      })
    )

    test.effect('writes a season, changes what is given of it, and tells it once it is over', () =>
      Effect.gen(function* () {
        const today = yield* parisToday
        const dates = { from: addDays(today, -13), to: addDays(today, 70) }
        expect(yield* call('save_season', dates)).toMatchObject({
          isError: true,
          message: 'Donne un nom à ta saison.',
        })
        const created = yield* call('save_season', { name: 'Hiver', ...dates })
        const blank = { focus_goals: [], bosses: [], note: null, review: null }
        expect(created).toMatchObject({ data: { name: 'Hiver', ...dates, ...blank } })
        const { id } = created.data as { id: string }
        const noted = yield* call('save_season', { id, note: 'Courir léger' })
        const season = { name: 'Hiver', ...dates, ...blank, note: 'Courir léger', id }
        expect(noted.data).toStrictEqual(season)
        expect(yield* call('seasons', {})).toMatchObject({
          data: {
            today,
            head: { season, time: { state: 'active', week: 2 } },
            ahead: [],
            past: [],
          },
        })
        const kept = { id, review: 'Une bonne saison.' }
        expect(yield* call('save_season', kept)).toMatchObject({
          isError: true,
          message: 'Le bilan s’écrit une fois la saison terminée.',
        })
        expect((yield* call('seasons', { id })).data).toBeNull()
        const over = { from: addDays(today, -84), to: addDays(today, -1) }
        yield* call('save_season', { ...kept, ...over })
        expect(yield* call('seasons', { id })).toMatchObject({
          data: { season: { ...over, review: { written_on: today, summary: kept.review } } },
        })
        // The parts of a season are counted, and each list is sent whole
        const goals = Arr.map([1, 2, 3], (day) => `2026-10-0${day}T08:00:00.000Z`)
        expect(yield* call('save_season', { id, focus_goals: goals })).toMatchObject(refusal)
        // « Progression » off, whatever else is on: no tool of it, no word of the guide
        yield* withFeatures(
          Arr.filter(FEATURES, (feature) => feature !== 'game'),
          Effect.gen(function* () {
            const ofSeasons = Arr.filter(yield* names, (name) => Str.includes(name, 'season'))
            expect(ofSeasons).toStrictEqual([])
            const model = (yield* call('guide', { topic: 'data_model' })).data as { text: string }
            expect(model.text).not.toContain('season')
            expect(yield* call('guide', { topic: 'progression' })).toMatchObject(refusal)
          })
        )
      })
    )

    test.effect("lists and answers the guide's topics of the parts on, and only theirs", () =>
      Effect.gen(function* () {
        const guideDescription = Effect.map(listed, (answer) =>
          Arr.findFirst(answer.tools, (tool) => tool.name === 'guide')
        )
        yield* withFeatures(
          ['caffeine'],
          Effect.gen(function* () {
            const description = Option.getOrThrow(yield* guideDescription).description
            expect(description).toContain('caffeine')
            expect(description).not.toContain('sleep')
            expect((yield* call('guide', { topic: 'caffeine' })).isError).toBe(false)
            expect(yield* call('guide', { topic: 'sleep' })).toMatchObject(refusal)
            expect(yield* call('guide', { topic: 'pains' })).toMatchObject(refusal)
            expect(yield* call('guide', { topic: 'experiments' })).toMatchObject(refusal)
            // The data model names the writes that are on, and none that is off
            const writes = yield* firstLine
            expect(writes).toContain('log_caffeine')
            expect(writes).toContain('move_workout')
            expect(writes).not.toContain('log_note')
            expect(writes).not.toContain('schedule_strength')
            const { text } = (yield* call('guide', { topic: 'data_model' })).data as {
              text: string
            }
            expect(text).toContain('- caffeine:')
            expect(text).not.toContain('- journal:')
            expect(text).not.toContain('strength_history')
            // On /api too
            expect((yield* request('/api/guide/caffeine')).status).toBe(200)
            expect((yield* request('/api/guide/sleep')).status).toBe(400)
          })
        )
        // The body map without the journal: the pains' codes and body_history, no journal tool
        yield* withFeatures(
          ['body'],
          Effect.gen(function* () {
            const { text } = (yield* call('guide', { topic: 'pains' })).data as { text: string }
            expect(text).toContain('vive = sharp')
            expect(text).toContain('body_history:')
            expect(text).not.toContain('log_note')
            const model = (yield* call('guide', { topic: 'data_model' })).data as { text: string }
            expect(model.text).toContain("- journal: the user's notes: time")
          })
        )
        // Every part off: the core's topics alone
        yield* withFeatures(
          [],
          Effect.gen(function* () {
            const description = Option.getOrThrow(yield* guideDescription).description
            expect(description).toContain('data_model')
            expect(description).toContain('workouts, sync')
            expect(description).not.toContain('caffeine')
            expect(yield* call('guide', { topic: 'caffeine' })).toMatchObject(refusal)
          })
        )
        expect((yield* call('caffeine_today', {})).isError).toBe(false)
      })
    )

    test.effect('answers 404 on its /api routes, and leaves them out of the document', () =>
      Effect.gen(function* () {
        yield* withFeatures(
          Arr.filter(FEATURES, (feature) => feature !== 'caffeine'),
          Effect.gen(function* () {
            const off = yield* request('/api/caffeine/today')
            expect(off.status).toBe(404)
            expect(yield* json(off)).toMatchObject({ code: 'NOT_FOUND', status: 404 })
            expect((yield* request('/api/caffeine', { method: 'POST', body: '{}' })).status).toBe(
              404
            )
            const document = (yield* json(yield* request('/api/openapi.json'))) as {
              paths: Record<string, unknown>
            }
            expect(
              Arr.filter(Rec.keys(document.paths), (path) => Str.startsWith(path, '/caffeine'))
            ).toStrictEqual([])
            expect(document.paths['/nutrition/plan']).toBeDefined()
            expect((yield* request('/api/nutrition/plan')).status).toBe(200)
          })
        )
        expect((yield* request('/api/caffeine/today')).status).toBe(200)
      })
    )

    test.effect("leaves Yazio out of the sync's status without the nutrition part", () =>
      Effect.gen(function* () {
        expect(yield* call('sync_status', {})).toMatchObject({
          isError: false,
          data: { yazio: { logged_in: false, refused: false, last: null } },
        })
        yield* withFeatures(
          Arr.filter(FEATURES, (feature) => feature !== 'nutrition'),
          Effect.gen(function* () {
            expect(yield* call('sync_status', {})).toMatchObject({
              isError: false,
              data: { yazio: null },
            })
          })
        )
      })
    )
  })
})
