import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { expect, layer } from '@effect/vitest'
import { Effect, Option } from 'effect'

import { dataDir, rows, sql, testLayer } from '../../test/fixtures.ts'
import { fakeGarmin, json, type FakeRequest } from '../../test/garmin.ts'
import { Yazio } from '../app.ts'
import { addDays, parisToday } from '../days.ts'
import { Database } from '../db.ts'

import { foodPath } from './diary.ts'
import { YazioSession } from './session.ts'
import { loginYazio, yazioStatus, YazioSync } from './sync.ts'

const PASSWORD = 'yazio-password'

// What the fake Yazio answers, changed along the test
const state = {
  // Yazio's totals by day
  totals: new Map<string, number>(),
  // The entries of a day, by its date
  diary: new Map<string, unknown>(),
  down: false,
  // Every token refused, the refresh too
  revoked: false,
}

const entries = (day: string) => ({
  products: [
    {
      id: `${day}-oats`,
      date: `${day} 08:05:00`,
      daytime: 'breakfast',
      type: 'product',
      product_id: 'p-oats',
      amount: 80,
      serving: 'gram',
      serving_quantity: 80,
    },
  ],
  recipe_portions: [
    {
      id: `${day}-curry`,
      date: `${day} 12:40:00`,
      daytime: 'lunch',
      type: 'recipe',
      recipe_id: 'r-curry',
      portion_count: 1.5,
    },
  ],
  simple_products: [
    {
      id: `${day}-bar`,
      date: `${day} 16:00:00`,
      daytime: 'snack',
      name: 'Barre',
      nutrients: { 'energy.energy': 200, 'nutrient.carb': 25, 'nutrient.protein': 10 },
    },
  ],
})

// A fake Yazio: its token endpoint (each refresh hands the next pair), the diary, the products and
// the recipes; the first access token is refused
const yazio = (request: FakeRequest): Response => {
  const { host, pathname: path } = request.url
  if (host !== 'yzapi.yazio.com') return new Response('unexpected', { status: 500 })
  if (path === '/v15/oauth/token') {
    const body = JSON.parse(request.body) as Record<string, string>
    expect(body['client_id']).toMatch(/^1_/u)
    expect(body['client_secret']).toBeTypeOf('string')
    if (body['grant_type'] === 'password') {
      expect(body['username']).toBe('me@example.com')
      if (body['password'] !== PASSWORD) {
        return json(
          {
            error: 'invalid_grant',
            error_description: 'Invalid username and password combination',
          },
          { status: 400 }
        )
      }
      return json({
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        expires_in: 172_800,
        token_type: 'bearer',
      })
    }
    if (state.revoked) return json({ error: 'invalid_grant' }, { status: 400 })
    const n = Number(body['refresh_token']?.split('-')[1] ?? 0) + 1
    return json({
      access_token: `access-${n}`,
      refresh_token: `refresh-${n}`,
      expires_in: 172_800,
      token_type: 'bearer',
    })
  }
  const bearer = request.headers['authorization']
  if (bearer === 'Bearer access-1' || state.revoked) {
    return json({ message: 'Unauthorized' }, { status: 401 })
  }
  if (state.down) return json({ message: 'Service Unavailable' }, { status: 503 })
  const query = request.url.searchParams
  if (path === '/v15/user/consumed-items/nutrients-daily') {
    const start = query.get('start') ?? ''
    const end = query.get('end') ?? ''
    return json(
      [...state.totals]
        .filter(([day]) => start <= day && day <= end)
        .map(([day, kcal]) => ({
          date: day,
          energy: kcal,
          // An empty day: nothing at all
          carb: kcal === 0 ? 0 : 133,
          protein: kcal === 0 ? 0 : 65.4,
          fat: kcal === 0 ? 0 : 23.6,
          energy_goal: 2000,
        }))
    )
  }
  if (path === '/v15/user/consumed-items') {
    return json(state.diary.get(query.get('date') ?? '') ?? {})
  }
  if (path === '/v15/products/p-oats') {
    return json({
      name: 'Flocons d’avoine',
      base_unit: 'g',
      nutrients: {
        'energy.energy': 3.7,
        'nutrient.carb': 0.6,
        'nutrient.protein': 0.13,
        'nutrient.fat': 0.07,
      },
    })
  }
  if (path === '/v15/recipes/r-curry') {
    return json({
      name: 'Curry de poulet',
      portion_count: 4,
      nutrients: {
        'energy.energy': 400,
        'nutrient.carb': 40,
        'nutrient.protein': 30,
        'nutrient.fat': 12,
      },
    })
  }
  return json({ message: 'Not found' }, { status: 404 })
}

const http = fakeGarmin(yazio)
const apiCalls = () => http.log.filter((request) => request.url.pathname !== '/v15/oauth/token')

const sessionPath = Effect.map(Database, ({ path }) => join(dirname(path), 'session', 'yazio.json'))
const dayFile = (day: string) => Effect.map(dataDir, (root) => join(root, foodPath(day)))

const run = YazioSync.use((sync) => sync.run)

layer(testLayer(Yazio, http.layer), { excludeTestServices: true })('YazioSync', (it) => {
  it.effect(
    'logs in, then keeps the diary of each day that changed, refreshing a refused token',
    () =>
      Effect.gen(function* () {
        const session = yield* YazioSession
        const today = yield* parisToday
        const yesterday = addDays(today, -1)
        expect(yield* run).toMatchObject({ _tag: 'LoggedOut' })

        // A wrong password: no session
        expect(yield* loginYazio({ email: 'me@example.com', password: 'wrong' })).toBe('refused')
        expect(Option.isNone(yield* session.load)).toBe(true)

        expect(yield* loginYazio({ email: 'me@example.com', password: PASSWORD })).toBe('connected')
        const path = yield* sessionPath
        expect(statSync(path).mode & 0o777).toBe(0o600)
        // Only the tokens: neither the email nor the password
        const saved = readFileSync(path, 'utf8')
        expect(saved).not.toContain(PASSWORD)
        expect(saved).not.toContain('me@example.com')
        expect(yield* yazioStatus).toMatchObject({ logged_in: true, last: { _tag: 'LoggedOut' } })

        // Two days logged, one empty, one before the window
        state.totals.set(yesterday, 1096).set(addDays(today, -3), 0).set(addDays(today, -200), 900)
        state.totals.set(today, 1096)
        state.diary.set(yesterday, entries(yesterday)).set(today, entries(today))
        expect(yield* run).toMatchObject({ _tag: 'Synced', days_written: 2 })
        // access-1 refused, refreshed once; the product and the recipe asked once for both days
        expect(http.log.filter((r) => r.url.pathname === '/v15/products/p-oats')).toHaveLength(1)
        expect(http.log.filter((r) => r.url.pathname === '/v15/recipes/r-curry')).toHaveLength(1)
        expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ refresh_token: 'refresh-2' })
        expect(existsSync(yield* dayFile(addDays(today, -3)))).toBe(false)
        expect(JSON.parse(readFileSync(yield* dayFile(today), 'utf8'))).toMatchObject({
          day: today,
          totals: { kcal: 1096, carb_g: 133, protein_g: 65.4, fat_g: 23.6 },
          items: { length: 3 },
        })
        expect(
          yield* rows(sql`SELECT day, meal, name, amount, unit, kcal, protein_g FROM food
          WHERE day = ${today} ORDER BY time`)
        ).toEqual([
          {
            day: today,
            meal: 'breakfast',
            name: 'Flocons d’avoine',
            amount: 80,
            unit: 'g',
            kcal: 296,
            protein_g: 10.4,
          },
          {
            day: today,
            meal: 'lunch',
            name: 'Curry de poulet',
            amount: 1.5,
            unit: 'portion',
            kcal: 600,
            protein_g: 45,
          },
          {
            day: today,
            meal: 'snack',
            name: 'Barre',
            amount: null,
            unit: null,
            kcal: 200,
            protein_g: 10,
          },
        ])

        // Nothing changed: Yazio's totals only
        http.log.length = 0
        expect(yield* run).toMatchObject({ _tag: 'Synced', days_written: 0 })
        expect(apiCalls().map((r) => r.url.pathname)).toEqual([
          '/v15/user/consumed-items/nutrients-daily',
        ])

        // A dinner logged today, yesterday emptied: both fetched again
        state.totals.set(today, 1800).delete(yesterday)
        state.diary.delete(yesterday)
        expect(yield* run).toMatchObject({ _tag: 'Synced', days_written: 2 })
        expect(yield* rows(sql`SELECT count(*) AS n FROM food WHERE day = ${yesterday}`)).toEqual([
          { n: 0 },
        ])

        // Yazio down: a failure, tried again at the next run
        state.down = true
        state.totals.set(today, 2000)
        const down = yield* run
        expect(down).toMatchObject({ _tag: 'Failed' })
        expect(down._tag === 'Failed' ? down.error : '').toContain('HTTP 503')
        state.down = false
        expect(yield* run).toMatchObject({ _tag: 'Synced', days_written: 1 })

        // The session revoked: logged out, log in again
        state.revoked = true
        const out = yield* run
        expect(out).toMatchObject({ _tag: 'LoggedOut' })
        expect(out._tag === 'LoggedOut' ? out.error : '').toContain('/garmin')
        state.revoked = false

        yield* session.clear
        expect(yield* run).toMatchObject({ _tag: 'LoggedOut' })
        expect(existsSync(path)).toBe(false)
      })
  )
})
