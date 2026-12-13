import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { expect, layer } from '@effect/vitest'
import { Effect, Option } from 'effect'

import { apiSummary, dataDir, fitRun, put, testLayer } from '../../test/fixtures.ts'
import { fakeGarmin, json, type FakeRequest } from '../../test/garmin.ts'
import { Strava } from '../app.ts'
import { Database } from '../db.ts'
import { Ingest } from '../ingest.ts'

import { StravaSession } from './session.ts'
import { connectFromCallback, stravaStatus, StravaSync } from './sync.ts'

const CALLBACK = 'https://garmin.example.com/strava/callback'
const inHours = (hours: number) => Math.floor(Date.now() / 1000) + hours * 3600

// The upload each activity gets, by its file's name: processed after one poll, already on Strava,
// or a file Strava cannot read
const answers: Record<string, unknown> = {
  '101.fit': { id: 9001, status: 'Your activity is still being processed.', error: null },
  '104.fit': {
    id: 9004,
    status: 'There was an error.',
    error: '104.fit duplicate of activity 777',
  },
  '106.fit': { id: 9006, status: 'There was an error.', error: 'Improperly formatted data.' },
}
let down = false

// An upload's file
const fileOf = (request: FakeRequest | undefined) => {
  const file = request?.form?.get('file')
  return file instanceof File ? file : null
}

// A fake Strava: its token endpoint (each refresh hands the next pair), its uploads; the first
// access token is refused
const strava = (request: FakeRequest): Response => {
  const path = request.url.pathname
  if (request.url.host !== 'www.strava.com') return new Response('unexpected', { status: 500 })
  if (path === '/oauth/token') {
    const body = new URLSearchParams(request.body)
    expect(body.get('client_id')).toBe('strava-client')
    expect(body.get('client_secret')).toBe('strava-secret')
    if (body.get('grant_type') === 'authorization_code') {
      expect(body.get('code')).toBe('code-1')
      return json({
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        expires_at: inHours(6),
        athlete: { id: 4242 },
      })
    }
    const n = Number(body.get('refresh_token')?.split('-')[1] ?? 0) + 1
    return json({
      access_token: `access-${n}`,
      refresh_token: `refresh-${n}`,
      expires_at: inHours(6),
    })
  }
  if (request.headers['authorization'] === 'Bearer access-1') {
    return json({ message: 'Authorization Error' }, { status: 401 })
  }
  if (down) return json({ message: 'Service Unavailable' }, { status: 503 })
  if (path === '/api/v3/uploads' && request.method === 'POST') {
    const name = fileOf(request)?.name ?? ''
    return json(answers[name] ?? { id: 9999, error: null, activity_id: 999 }, { status: 201 })
  }
  if (path === '/api/v3/uploads/9001') {
    return json({ id: 9001, status: 'Your activity is ready.', error: null, activity_id: 555 })
  }
  return new Response('unexpected', { status: 500 })
}

const http = fakeGarmin(strava)
const uploads = () =>
  http.log.filter((request) => request.url.pathname === '/api/v3/uploads' && request.form !== null)

const sessionPath = Effect.map(Database, ({ path }) =>
  join(dirname(path), 'session', 'strava.json')
)
const sentPath = (id: number) => Effect.map(dataDir, (root) => join(root, 'strava', `${id}.json`))
const sent = (id: number) =>
  Effect.map(sentPath(id), (path): unknown => JSON.parse(readFileSync(path, 'utf8')))

const authorize = Effect.gen(function* () {
  const app = Option.getOrThrow((yield* StravaSession).app)
  return new URL(yield* app.authorize(CALLBACK)).searchParams.get('state')
})
const callback = (state: string | null, scope = 'read,activity:write') =>
  connectFromCallback({ code: 'code-1', state, scope, error: null })

const run = StravaSync.use((sync) => sync.run)

// An activity of 2026-10-31 (the 30th: before the connection), its FIT file unless manual
const activity = (
  id: number,
  hour: number,
  { day = '2026-10-31', typeKey = 'running', fit = true } = {}
) =>
  Effect.gen(function* () {
    const time = `${day}T${String(hour).padStart(2, '0')}:00:00`
    if (fit) yield* put(`fit/2026/${id}.fit`, fitRun({ start: new Date(`${time}Z`) }))
    yield* put(
      `connect/activities/2026/${id}.json`,
      apiSummary(id, {
        activityName: `Activity ${id}`,
        activityType: { typeId: 1, typeKey },
        startTimeGMT: time.replace('T', ' '),
        startTimeLocal: time.replace('T', ' '),
      })
    )
  })

layer(testLayer(Strava, http.layer), { excludeTestServices: true })('StravaSync', (it) => {
  it.effect(
    'connects, then sends each sport activity since then once, refreshing a refused token',
    () =>
      Effect.gen(function* () {
        const session = yield* StravaSession
        expect(yield* run).toMatchObject({ _tag: 'LoggedOut' })

        // Refused, the upload right unticked, or not asked here: no session
        expect(
          yield* connectFromCallback({
            code: null,
            state: null,
            scope: null,
            error: 'access_denied',
          })
        ).toBe('denied')
        expect(yield* callback(yield* authorize, 'read')).toBe('scope')
        expect(yield* callback('forged')).toBe('failed')
        expect(Option.isNone(yield* session.load)).toBe(true)

        // Asked once: its state does not connect twice
        const state = yield* authorize
        expect(yield* callback(state)).toBe('connected')
        expect(yield* callback(state)).toBe('failed')
        const path = yield* sessionPath
        expect(statSync(path).mode & 0o777).toBe(0o600)
        const connected = Option.getOrThrow(yield* session.load)
        expect(connected).toMatchObject({ athlete_id: '4242', refresh_token: 'refresh-1' })
        expect(Date.now() - Date.parse(connected.connected_at)).toBeLessThan(60_000)
        // As if connected on 2026-10-31 at midnight
        const since = '2026-10-31T00:00:00.000Z'
        writeFileSync(path, JSON.stringify({ ...connected, connected_at: since }))

        yield* activity(101, 6)
        yield* activity(102, 7, { typeKey: 'breathwork' })
        yield* activity(103, 6, { day: '2026-10-30' })
        yield* activity(104, 9)
        yield* activity(105, 10, { fit: false })
        yield* activity(106, 11)
        yield* Ingest.use((ingest) => ingest.run())

        expect(yield* run).toMatchObject({ _tag: 'Sent', sent: 1, duplicates: 1, refused: 1 })
        // The first upload refused its token: refreshed, sent again; then each due one, oldest
        // first, its own FIT file
        expect(uploads().map((request) => fileOf(request)?.name)).toEqual([
          '101.fit',
          '101.fit',
          '104.fit',
          '106.fit',
        ])
        const first = uploads()[1]
        expect(first?.form?.get('data_type')).toBe('fit')
        expect(first?.form?.get('external_id')).toBe('garmin-101')
        expect(first?.form?.get('name')).toBe('Activity 101')
        const root = yield* dataDir
        expect(fileOf(first)?.size).toBe(statSync(join(root, 'fit/2026/101.fit')).size)

        expect(yield* sent(101)).toMatchObject({ result: 'sent', strava_id: 555, sport: 'running' })
        expect(yield* sent(104)).toMatchObject({ result: 'duplicate', strava_id: 777 })
        expect(yield* sent(106)).toMatchObject({
          result: 'refused',
          strava_id: null,
          error: 'Improperly formatted data.',
        })
        // Breathing, before the connection, without a FIT file: never sent nor recorded
        for (const id of [102, 103, 105]) expect(existsSync(yield* sentPath(id))).toBe(false)
        // The rotated tokens saved, the connection's date kept
        expect(Option.getOrThrow(yield* session.load)).toMatchObject({
          access_token: 'access-2',
          refresh_token: 'refresh-2',
          athlete_id: '4242',
          connected_at: since,
        })

        // Again: nothing left to send
        expect(yield* run).toMatchObject({ _tag: 'Sent', sent: 0, duplicates: 0, refused: 0 })
        expect(uploads()).toHaveLength(4)

        // Strava down: no record, the next run sends it
        yield* activity(107, 12)
        yield* Ingest.use((ingest) => ingest.run())
        down = true
        expect(yield* run).toMatchObject({ _tag: 'Failed' })
        expect(existsSync(yield* sentPath(107))).toBe(false)
        down = false
        expect(yield* run).toMatchObject({ _tag: 'Sent', sent: 1 })
        expect(yield* sent(107)).toMatchObject({ result: 'sent', strava_id: 999 })

        const status = yield* stravaStatus
        expect(status).toMatchObject({
          configured: true,
          athlete_id: '4242',
          connected_at: since,
          kept_off: ['breathwork', 'meditation'],
          last: { _tag: 'Sent', sent: 1 },
        })
        expect(status.recent.map((record) => record.activity_id)).toEqual([107, 106, 104, 101])

        // Without a Garmin session, the watch asks nothing
        const before = http.log.length
        yield* StravaSync.use((sync) => sync.watchGarmin)
        expect(http.log).toHaveLength(before)

        // Disconnected: nothing goes any more
        yield* session.clear
        expect(yield* run).toMatchObject({ _tag: 'LoggedOut' })
      })
  )
})
