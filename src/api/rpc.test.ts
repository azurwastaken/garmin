import { describe, expect, layer, test } from '@effect/vitest'
import {
  Clock,
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Result,
  Schema,
  Array as Arr,
  String as Str,
} from 'effect'
import { FetchHttpClient, HttpRouter } from 'effect/http'
import { RpcClient, RpcSerialization, RpcTest } from 'effect/rpc'

import { dataDir, put, rows, sql, testLayer } from '../../test/fixtures.ts'
import { fakeGarmin, json } from '../../test/garmin.ts'
import { over } from '../../test/over.ts'
import { Services } from '../app.ts'
import { instantOf, InstantSchema } from '../caffeine/intake.ts'
import { addDays, parisToday } from '../days.ts'
import { FEATURES } from '../features.ts'
import type { Feature } from '../features.ts'
import { codeTyped } from '../food/code.ts'
import type { Blocks } from '../goals/screen.ts'
import type { Change, Entry } from '../nutrition/measure.ts'
import { DEFAULT_PLAN, PLAN_PATH } from '../nutrition/plan.ts'
import { GAIN } from '../nutrition/testing.ts'
import { DEFAULT_PREFS } from '../proactive/prefs.ts'
import type { CoachPrefs } from '../proactive/prefs.ts'
import { Profile } from '../profile/profile.ts'
import { SlugSchema } from '../races/slug.ts'
import { Settings } from '../settings.ts'

import * as Rpc from './rpc.ts'
import { WebRpcs } from './rpcs.ts'

// The pages' calls over the app's services on an empty test database, by both of their ways: in
// process, as the server's own render calls them, and over /rpc, as the browser does.
const App = testLayer(
  Layer.merge(Services, Settings.layer),
  // Nothing is asked of the outside but Yazio's tokens, against one password, and a product by its code
  fakeGarmin(({ url, body }) => {
    if (url.hostname === 'world.openfoodfacts.org') {
      return url.pathname === '/api/v3.6/product/2012345678903'
        ? json({ product: { product_name: 'Yaourt nature' } })
        : json({ status: 'failure' }, { status: 404 })
    }
    expect(url.href).toBe('https://yzapi.yazio.com/v15/oauth/token')
    return Str.includes('"yazio-password"')(body)
      ? json({ access_token: 'access', refresh_token: 'refresh', expires_in: 172_800 })
      : json({ error: 'invalid_grant' }, { status: 400 })
  }).layer
)

// The plan's file, for the time of a test
const planned = (content: string | object) =>
  Effect.acquireRelease(put(PLAN_PATH, content), () =>
    Effect.andThen(dataDir, (dir) =>
      Effect.flatMap(Effect.all([FileSystem.FileSystem, Path.Path]), ([fs, path]) =>
        Effect.orDie(fs.remove(path.join(dir, PLAN_PATH)))
      )
    )
  )

// /rpc as the server answers it, over the app's services
class Server extends Context.Service<Server, (request: Request) => Promise<Response>>()(
  'test/api/rpc/Server'
) {
  static readonly layer = Layer.effect(
    Server,
    Effect.gen(function* () {
      const services = Layer.succeedContext(yield* Effect.context<Layer.Success<typeof App>>())
      const server = yield* Effect.acquireRelease(
        Effect.sync(() =>
          HttpRouter.toWebHandler(
            Rpc.layer.pipe(Layer.provide(Rpc.Handlers), Layer.provide(services)),
            { disableLogger: true }
          )
        ),
        ({ dispose }) => Effect.promise(dispose)
      )
      return server.handler
    })
  )
}

const HOST = 'health.test'

const decodeInstant = Schema.decodeUnknownEffect(InstantSchema)

// Made-up codes: a product Open Food Facts has, and one it does not
const YOGHURT = Result.getOrThrow(codeTyped('2012345678903'))
const NO_PRODUCT = Result.getOrThrow(codeTyped('20123451'))

// The browser's client, its fetch answered by the server's handler
const overHttp = RpcClient.make(WebRpcs).pipe(
  over(
    RpcClient.layerProtocolHttp({ url: `https://${HOST}/rpc` }).pipe(
      Layer.provide(RpcSerialization.layerNdjson),
      Layer.provide(FetchHttpClient.layer),
      Layer.provide(
        Layer.effect(
          FetchHttpClient.Fetch,
          Effect.map(Server, (handler): typeof globalThis.fetch => (input, init) => {
            const headers = new Headers(init?.headers)
            headers.set('host', HOST)
            return handler(new Request(input, { ...init, headers }))
          })
        )
      )
    )
  )
)

const inProcess = RpcTest.makeClient(WebRpcs).pipe(over(Rpc.Handlers))

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

// A call as anything may write one to /rpc, whatever the pages can say: whether it is answered
const isAnswered = Effect.fnUntraced(function* (tag: string, payload: object) {
  const handler = yield* Server
  const body = yield* encodeJson({ _tag: 'Request', id: '1', tag, payload, headers: [] })
  const response = yield* Effect.promise(() =>
    handler(
      new Request(`https://${HOST}/rpc`, {
        method: 'POST',
        headers: { host: HOST, 'content-type': 'application/ndjson' },
        body: `${body}\n`,
      })
    )
  )
  return Str.includes('"exit":{"_tag":"Success"')(yield* Effect.promise(() => response.text()))
})

type Client = Effect.Success<typeof overHttp>
type EitherClient = Effect.Effect<
  Client,
  never,
  Effect.Services<typeof overHttp | typeof inProcess>
>
const run = <A, E, R>(client: EitherClient, use: (client: Client) => Effect.Effect<A, E, R>) =>
  Effect.scoped(Effect.flatMap(client, use))

// Only these optional parts on
const parts = (client: EitherClient, features: ReadonlyArray<Feature>) =>
  run(client, (api) => api.SaveSettings({ theme: 'classic', features }))

// A file of data/ that does not read, gone with the scope
const brokenFile = (file: string) =>
  Effect.acquireRelease(put(file, '{ not json'), () =>
    Effect.andThen(dataDir, (dir) =>
      Effect.flatMap(Effect.all([FileSystem.FileSystem, Path.Path]), ([fs, path]) =>
        Effect.orDie(fs.remove(path.join(dir, file)))
      )
    )
  )

const TRIAL = {
  title: 'Lire avant de dormir',
  intervention: 'Je lis dix minutes avant de dormir.',
  hypothesis: 'Est-ce que je dormirai mieux ?',
  measure: { metric: 'sleep_score' },
  from: '2026-11-16',
  days: 14,
  baseline_days: 28,
} as const

// Read by its call's own schema before anything is done: what cannot be reaches no file
describe('what the calls of the meals and of the body take', () => {
  const day = '2026-05-03'
  const portion = {
    nutrients: { kcal: 380, carb_g: 65, protein_g: 12, fat_g: 8 },
    quantity: { amount: 50, per: 100, unit: 'g' },
  }
  const edit = {
    day,
    id: `${day}T08:00:00.000Z`,
    was: { amount: 50, unit: 'g', nutrients: null },
    portion,
  }
  const oats = { name: 'Flocons d’avoine', ...portion }
  test.for<[string, object, object]>([
    // One food's id, and the diary's
    ['LogFood', { foods: [oats, oats] }, { id: edit.id, foods: [oats] }],
    ['LogFood', { id: 'a-food-of-yazio' }, { id: edit.id, foods: [oats] }],
    // The id of a food of Yazio's, which is in no file of the diary
    ['EditFood', { id: 'a-food-of-yazio' }, edit],
    [
      'EditFood',
      { portion: { ...portion, quantity: { ...portion.quantity, amount: 5001 } } },
      edit,
    ],
    ['RepeatMeal', { meal: 'brunch' }, { day, meal: 'lunch' }],
    ['FindProduct', { code: '2012345678904' }, { code: '2012345678903' }],
    ['SetGain', { gain: { min: 0.25, max: 0.15 } }, { gain: { min: 0.15, max: 0.25 } }],
    ['SaveMeasurements', { change: { waist: 770 } }, { day, change: { waist: 77 } }],
    ['EraseMeasurements', { was: { day } }, { was: { day, waist: 77 } }],
  ])('%s refuses %o', ([call, wrong, payload]) => {
    const takes = Schema.is(WebRpcs.requests.get(call)?.payloadSchema ?? Schema.Never)
    expect([takes(payload), takes({ ...payload, ...wrong })]).toStrictEqual([true, false])
  })
})

// The real clock: what is logged is logged now, and shown today
layer(Server.layer.pipe(Layer.provideMerge(App)), { excludeTestServices: true })((test) => {
  describe.for([
    ['in process', inProcess],
    ['over /rpc', overHttp],
  ] as const)('the web calls, %s', ([, client]) => {
    test.effect('reads the pages of an empty history', () =>
      Effect.gen(function* () {
        const [dashboard, runs, activities, sleep, races, day] = yield* run(client, (api) =>
          Effect.all([
            api.Dashboard(),
            api.Runs({ span: 26 }),
            api.Activities({ sport: null }),
            api.Sleep({ days: 30 }),
            api.Races(),
            api.Day(),
          ])
        )
        expect(dashboard.garmin.session.logged_in).toBe(false)
        expect(day.garmin).toStrictEqual({
          connected: false,
          trouble: 'Garmin non connecté',
          syncing: false,
          last_ok: null,
        })
        expect(day.light).toBeNull()
        expect(dashboard.garmin.runs).toStrictEqual([])
        expect(dashboard.caffeine.intakes).toStrictEqual([])
        expect(runs).toBeTypeOf('object')
        expect(activities).toBeTypeOf('object')
        expect(sleep).toBeTypeOf('object')
        expect(races).toStrictEqual({ races: [], next: null })
      })
    )

    test.effect('searches the exercise library by muscle, equipment and words', () =>
      Effect.gen(function* () {
        const [all, one] = yield* run(client, (api) =>
          Effect.all([
            api.StrengthMoves({ muscle: null, equipment: null, text: null }),
            api.StrengthMoves({ muscle: 'calves', equipment: 'maison', text: 'pogo' }),
          ])
        )
        expect(all.total).toBe(697)
        expect(all.found).toBeNull()
        expect(one.found?.count).toBe(1)
        expect(one.found?.moves[0]).toMatchObject({
          slug: 'pogo-hops',
          demo: { key: null, move: 'pogo_hops' },
        })
      })
    )

    test.effect('answers null for what does not exist, and no area before a download', () =>
      Effect.gen(function* () {
        const slug = SlugSchema.make('no-such-race-2030')
        const [activity, race, area, built] = yield* run(client, (api) =>
          Effect.all([
            api.Activity({ id: 404 }),
            api.Race({ slug }),
            api.Area({ target: { activity: 404 } }),
            api.BuildArea({ target: { race: slug } }),
          ])
        )
        expect([activity, race, area, built]).toStrictEqual([null, null, null, null])
      })
    )

    test.effect('reads an empty week, and refuses a move in French before Garmin hears of it', () =>
      Effect.gen(function* () {
        const [week, past, far] = yield* run(client, (api) =>
          Effect.all([
            api.Week({}),
            Effect.flip(
              api.MoveWorkout({
                schedule_id: 1,
                name: 'Footing',
                from: '2020-01-07',
                to: '2020-01-08',
              })
            ),
            Effect.flip(
              api.MoveWorkout({
                schedule_id: 1,
                name: 'Footing',
                from: '2099-01-06',
                to: '2099-02-06',
              })
            ),
          ])
        )
        expect(week.days.length).toBe(7)
        expect(week.says).toStrictEqual(['Aucune séance ni nuit enregistrée pour cette semaine.'])
        expect(week.volume.length).toBe(12)
        expect(past).toMatchObject({
          _tag: 'Refused',
          status: 400,
          message: 'Cette séance est passée, elle ne se déplace plus.',
        })
        expect(far.message).toBe('Choisis un jour de cette semaine ou de la suivante.')

        // Every part on: each is read, and an empty history still says the same
        yield* parts(client, FEATURES)
        const full = yield* run(client, (api) => api.Week({}))
        yield* parts(client, [])
        expect(full.says).toStrictEqual(week.says)
        expect([week.change, full.change]).toStrictEqual([null, null])
      })
    )

    test.effect('reads an illness and the decision in the week only with « Aujourd’hui » on', () =>
      Effect.gen(function* () {
        const read = run(client, (api) => api.Week({}))
        yield* parts(client, ['today'])
        const today = Option.getOrThrow(Arr.findFirst((yield* read).days, (one) => one.today)).day
        // A session of long ago: a week with nothing before it only says that it is empty
        yield* rows(
          sql`INSERT INTO activities (id, sport, start_time, start_local, day)
            VALUES (1, 'running', '2026-01-05T07:00:00Z', '2026-01-05T08:00:00', '2026-01-05')`
        )
        yield* run(client, (api) => api.SetStatus({ from: today, kind: 'ill', note: 'Rhume' }))
        const on = yield* read
        yield* parts(client, [])
        const off = yield* read
        yield* run(client, (api) => api.DeleteStatus({ from: today, kind: 'ill' }))
        const shown = (week: typeof on) => ({
          ill: Arr.some(week.says, Str.includes('malade')),
          decided: Arr.some(week.days, (one) => one.decision !== null),
        })
        expect([shown(on), shown(off)]).toStrictEqual([
          { ill: true, decided: true },
          { ill: false, decided: false },
        ])
      }).pipe(Effect.ensuring(Effect.orDie(rows(sql`DELETE FROM activities WHERE id = 1`))))
    )

    test.effect('logs a meal and deletes it, and refuses one it cannot place with its reason', () =>
      Effect.gen(function* () {
        const meal = yield* run(client, (api) => api.LogMeal({ kind: 'dinner', note: 'pâtes' }))
        expect(meal).toMatchObject({ kind: 'dinner', note: 'pâtes' })
        const deleted = yield* run(client, (api) => api.DeleteMeal({ time: meal.time }))
        expect(deleted.time).toBe(meal.time)

        const refused = yield* run(client, (api) =>
          Effect.flip(api.LogMeal({ kind: 'dinner', day: '2020-01-01' }))
        )
        expect(refused).toMatchObject({ _tag: 'Refused', status: 400 })
        expect(refused.message).not.toBe('')
        const gone = yield* run(client, (api) => Effect.flip(api.DeleteMeal({ time: meal.time })))
        expect(gone).toMatchObject({ _tag: 'Refused' })
      })
    )

    test.effect(
      'logs a food, shows it on its day and in the recents, deletes it; reads nothing without Claude',
      () =>
        Effect.gen(function* () {
          const skyr = {
            name: 'Skyr',
            nutrients: { kcal: 63, carb_g: 4, protein_g: 10, fat_g: null },
            quantity: { amount: 150, per: 100, unit: 'g' as const },
          }
          yield* parts(client, ['nutrition'])
          const logged = yield* run(client, (api) => api.LogFood({ meal: 'lunch', foods: [skyr] }))
          expect(logged.foods).toMatchObject([
            { meal: 'lunch', amount: 150, nutrients: { kcal: 94.5, protein_g: 15, fat_g: null } },
          ])
          const page = yield* run(client, (api) => api.FoodDay({}))
          expect(page).toMatchObject({
            day: page.today,
            assistant: false,
            eaten: { kcal: 95, protein_g: 15, partial: ['fat_g'] },
            recents: [{ name: 'Skyr', quantity: { amount: 150 } }],
          })
          expect(page.meal).not.toBeNull()
          // A day to come shows today
          const later = yield* run(client, (api) => api.FoodDay({ day: '2999-01-01' }))
          expect(later.day).toBe(later.today)

          const id = yield* decodeInstant(logged.foods[0]?.id)
          yield* run(client, (api) => api.DeleteFood({ day: logged.day, id }))
          const after = yield* run(client, (api) => api.FoodDay({}))
          expect(after.eaten.logged).toBe(false)
          const gone = yield* run(client, (api) =>
            Effect.flip(api.DeleteFood({ day: logged.day, id }))
          )
          expect(gone).toMatchObject({
            _tag: 'Refused',
            message: 'Cet aliment n’est plus dans le journal de ce jour.',
          })
          const unread = yield* run(client, (api) =>
            Effect.flip(api.ReadFood({ text: 'une banane', photo: null }))
          )
          expect(unread.message).toMatch(
            /^Pour lire ici, Health a besoin de ton abonnement Claude/u
          )
          yield* parts(client, [])
        })
    )

    test.effect('lights the lantern of the home from the parts that are on', () =>
      Effect.gen(function* () {
        const lantern = Effect.map(
          run(client, (api) => api.Day()),
          (day) => day.lantern
        )
        const under = (features: ReadonlyArray<Feature>) =>
          Effect.andThen(parts(client, features), lantern)
        expect(yield* under(['goals', 'nutrition'])).toBeNull()
        expect(yield* under(['game'])).toBeNull()
        expect(yield* under(['game', 'goals'])).not.toBeNull()
        const waiting = { days: 0, stage: 0, sentence: 'Ta lanterne attend son premier jour.' }
        expect(yield* under(['game', 'nutrition'])).toStrictEqual(waiting)

        const meal = yield* run(client, (api) => api.LogMeal({ kind: 'dinner', note: 'pâtes' }))
        expect(yield* lantern).toMatchObject({ days: 1, stage: 1 })
        // The nutrition off, its meals feed nothing
        expect(yield* under(['game', 'goals'])).toMatchObject({ days: 0 })
        // Goals that do not read: no lantern, rather than one that forgets them
        yield* brokenFile('goals.json')
        expect(yield* under(['game', 'goals', 'nutrition'])).toBeNull()
        yield* run(client, (api) => api.DeleteMeal({ time: meal.time }))
        yield* parts(client, [])
      }).pipe(Effect.scoped)
    )

    test.effect('feeds the lantern with a food, a day spent ill and a goal’s action', () =>
      Effect.gen(function* () {
        yield* parts(client, ['today', 'game', 'goals', 'nutrition'])
        const shown = run(client, (api) => api.Day())
        const { today } = yield* shown
        const [before, yesterday] = [addDays(today, -2), addDays(today, -1)]
        const banana = {
          name: 'Banane',
          nutrients: { kcal: 89, carb_g: 23, protein_g: 1, fat_g: 0 },
          quantity: { amount: 120, per: 100, unit: 'g' as const },
        }
        const [food, goal, tick] = yield* run(client, (api) =>
          Effect.gen(function* () {
            const logged = yield* api.LogFood({ day: before, meal: 'lunch', foods: [banana] })
            yield* api.SetStatus({ from: yesterday, to: yesterday, kind: 'ill', note: 'un rhume' })
            const none = { why: null, by: null, measure: null }
            const { id } = yield* api.CreateGoal({ title: 'Cuisiner', ...none })
            const soup = { text: 'Une soupe', cue: 'le soir', per_week: 7, check: null }
            const plan = { name: 'Le soir', why: null, actions: [soup] }
            const { method } = yield* api.StartMethod({ id, plan })
            const action = yield* Effect.fromNullishOr(method?.actions[0]?.id)
            const done = { id, action, day: today }
            yield* api.TickAction({ ...done, done: true })
            return [logged.foods[0]?.id, id, done] as const
          })
        )
        const { goals, lantern } = yield* shown
        expect(Arr.map(goals, ({ id }) => id)).toContain(goal)
        expect(lantern).toMatchObject({ days: 2, stage: 1 })
        const id = yield* decodeInstant(food)
        yield* run(client, (api) =>
          Effect.all([
            api.DeleteFood({ day: before, id }),
            api.DeleteStatus({ from: yesterday, kind: 'ill' }),
            api.TickAction({ ...tick, done: false }),
          ])
        )
        yield* parts(client, [])
      })
    )

    test.effect(
      'puts a food right, shows it on its day and gives it back changed; copies a past meal',
      () =>
        Effect.gen(function* () {
          yield* parts(client, ['nutrition'])
          const oats = (amount: number) => ({
            nutrients: { kcal: 380, carb_g: 65, protein_g: 12, fat_g: 8 },
            quantity: { amount, per: 100, unit: 'g' as const },
          })
          const { today } = yield* run(client, (api) => api.FoodDay({}))
          const day = addDays(today, -1)
          const logged = yield* run(client, (api) =>
            api.LogFood({
              day,
              meal: 'breakfast',
              foods: [{ name: 'Flocons d’avoine', ...oats(50) }],
            })
          )
          const id = yield* decodeInstant(logged.foods[0]?.id)
          const was = {
            amount: 50,
            unit: 'g',
            nutrients: { kcal: 190, carb_g: 32.5, protein_g: 6, fat_g: 4 },
          }
          const edit = (amount: number) =>
            run(client, (api) => api.EditFood({ day, id, was, portion: oats(amount) }))
          expect(yield* edit(80)).toMatchObject({
            kind: 'corrected',
            saved: { id, amount: 80, nutrients: { kcal: 304, protein_g: 9.6 } },
            replaced: was,
          })
          expect(yield* edit(60)).toMatchObject({ kind: 'changed', food: { id, amount: 80 } })
          const past = yield* run(client, (api) => api.FoodDay({ day }))
          expect(past.eaten).toMatchObject({ kcal: 304, protein_g: 10 })
          expect(Arr.last(past.days)).toMatchObject({ value: { day, kcal: 304 } })

          const page = yield* run(client, (api) => api.FoodDay({}))
          expect(page.again).toStrictEqual({
            breakfast: day,
            lunch: null,
            snack: null,
            dinner: null,
          })
          const repeat = run(client, (api) => api.RepeatMeal({ day, meal: 'breakfast' }))
          const copied = yield* repeat
          expect(copied).toMatchObject({
            day: today,
            foods: [{ name: 'Flocons d’avoine', meal: 'breakfast', amount: 80 }],
          })
          expect(yield* Effect.flip(repeat)).toMatchObject({
            _tag: 'Refused',
            status: 400,
            message: 'Ces aliments sont déjà notés aujourd’hui pour ce repas.',
          })
          const copy = yield* decodeInstant(copied.foods[0]?.id)
          yield* run(client, (api) => api.DeleteFood({ day: today, id: copy }))
          yield* run(client, (api) => api.DeleteFood({ day, id }))
          expect(yield* Effect.flip(edit(80))).toMatchObject({
            _tag: 'Refused',
            message: 'Cet aliment n’est plus dans le journal de ce jour.',
          })
          yield* parts(client, [])
        })
    )

    test.effect(
      'adds a product once however often its form sends it, and says it was removed',
      () =>
        Effect.gen(function* () {
          yield* parts(client, ['nutrition'])
          const { today } = yield* run(client, (api) => api.FoodDay({}))
          const day = addDays(today, -1)
          const id = instantOf(yield* Clock.currentTimeMillis)
          const send = (amount: number) =>
            run(client, (api) =>
              api.LogFood({
                id,
                day,
                meal: 'lunch',
                foods: [
                  {
                    name: 'Yaourt nature',
                    nutrients: { kcal: 62, carb_g: 4.7, protein_g: 4.1, fat_g: 3 },
                    quantity: { amount, per: 100, unit: 'g' },
                  },
                ],
              })
            )
          yield* send(125)
          expect(yield* send(150)).toMatchObject({ day, foods: [{ id, amount: 150 }] })
          const page = yield* run(client, (api) => api.FoodDay({ day }))
          expect(page.eaten).toMatchObject({ kcal: 93 })
          yield* run(client, (api) => api.DeleteFood({ day, id }))
          expect(yield* Effect.flip(send(125))).toMatchObject({
            _tag: 'Refused',
            status: 404,
            message: 'Cet aliment n’est plus dans le journal de ce jour.',
          })
          yield* parts(client, [])
        })
    )

    test.effect('changes the bounds of the gain under way, and nothing without one', () =>
      Effect.gen(function* () {
        yield* parts(client, ['nutrition'])
        const gain = { min: 0.1, max: 0.2 }
        expect(yield* run(client, (api) => Effect.flip(api.SetGain({ gain })))).toMatchObject({
          _tag: 'Refused',
          status: 400,
          message: 'Aucune prise de poids n’est en cours. Elle se convient avec le coach.',
        })
        const today = yield* parisToday
        const under = { ...GAIN, from: today, to: addDays(today, 30) }
        yield* planned({ ...DEFAULT_PLAN, phases: [under] })
        expect(yield* run(client, (api) => api.SetGain({ gain }))).toStrictEqual({
          ...DEFAULT_PLAN,
          phases: [{ ...under, gain_kg_per_week: gain }],
        })
        yield* parts(client, [])
      }).pipe(Effect.scoped)
    )

    test.effect('lays a change over a day of measurements, and erases the sheet shown alone', () =>
      Effect.gen(function* () {
        yield* parts(client, ['nutrition'])
        const day = '2026-05-03'
        const save = (change: Change) => run(client, (api) => api.SaveMeasurements({ day, change }))
        const erase = (was: Entry) => run(client, (api) => api.EraseMeasurements({ was }))
        const first = { day, waist: 78 }
        expect(yield* save({ waist: 78 })).toStrictEqual(first)
        const entry = { ...first, hips: 95 }
        expect(yield* save({ hips: 95 })).toStrictEqual(entry)
        expect((yield* run(client, (api) => api.Measurements())).days).toStrictEqual([entry])
        expect(yield* erase(first)).toStrictEqual({ kind: 'changed', entry })
        expect(yield* erase(entry)).toStrictEqual({ kind: 'erased' })
        expect((yield* run(client, (api) => api.Measurements())).days).toStrictEqual([])
        expect(yield* save({ waist: null })).toBeNull()
        yield* parts(client, [])
      })
    )

    test.effect('finds the product of a code, or none', () =>
      Effect.gen(function* () {
        yield* parts(client, ['nutrition'])
        const found = yield* run(client, (api) =>
          Effect.all([api.FindProduct({ code: YOGHURT }), api.FindProduct({ code: NO_PRODUCT })])
        )
        expect(found).toMatchObject([{ code: YOGHURT, name: 'Yaourt nature', unit: 'g' }, null])
        yield* parts(client, [])
      })
    )

    test.effect(
      'saves a blood test, shows it with its levels, deletes it; reads nothing without Claude',
      () =>
        Effect.gen(function* () {
          const day = '2026-05-03'
          const markers = [
            {
              name: 'Ferritine',
              marker: 'ferritin' as const,
              value: 22,
              qualifier: null,
              unit: 'µg/L',
              low: 30,
              high: 400,
            },
          ]
          yield* parts(client, ['blood'])
          expect(yield* run(client, (api) => api.SaveBlood({ day, markers }))).toMatchObject({
            day,
            reading: null,
          })
          const page = yield* run(client, (api) => api.Blood({}))
          expect(page).toMatchObject({
            assistant: false,
            test: {
              day,
              days: [day],
              rows: [{ label: 'Ferritine', level: { range: 'low', urgent: { kind: 'no' } } }],
            },
          })
          const later = yield* run(client, (api) =>
            Effect.flip(api.SaveBlood({ day: '2999-01-01', markers }))
          )
          expect(later).toMatchObject({
            _tag: 'Refused',
            message: 'Un jour à venir ne se note pas.',
          })
          const unread = yield* run(client, (api) =>
            Effect.all([
              Effect.flip(api.ExplainBlood({ day })),
              Effect.flip(
                api.ReadBlood({
                  files: [{ media_type: 'application/pdf', bytes: new Uint8Array([37, 80]) }],
                })
              ),
            ])
          )
          expect(Arr.map(unread, (refused) => refused.message)).toStrictEqual([
            expect.stringMatching(/^Pour lire ici, Health a besoin de ton abonnement Claude/u),
            expect.stringMatching(/^Pour lire ici, Health a besoin de ton abonnement Claude/u),
          ])

          yield* run(client, (api) => api.DeleteBlood({ day }))
          expect((yield* run(client, (api) => api.Blood({}))).test).toBeNull()
          const gone = yield* run(client, (api) => Effect.flip(api.DeleteBlood({ day })))
          expect(gone).toMatchObject({ _tag: 'Refused', message: 'Pas de bilan ce jour-là.' })
          yield* parts(client, [])
        })
    )

    test.effect(
      'saves a trial, refuses one on its days, then drops it; asks nothing unmeasured',
      () =>
        Effect.gen(function* () {
          yield* parts(client, ['experiments'])
          const empty = yield* run(client, (api) => api.Experiments())
          const { today } = empty
          expect(empty).toStrictEqual({
            today,
            next_day: today,
            experiments: [],
            goals: [],
            leaves: ['tes données de sommeil'],
            assistant: false,
          })
          const input = { ...TRIAL, from: today }
          const saved = yield* run(client, (api) => api.SaveExperiment(input))
          expect(saved).toStrictEqual({ id: saved.id, ...input, decision: null })
          const again = yield* run(client, (api) => Effect.flip(api.SaveExperiment(input)))
          expect(again).toMatchObject({
            status: 400,
            message: expect.stringMatching(/^Essaie un seul changement à la fois\./u),
          })
          const asked = yield* run(client, (api) => Effect.flip(api.ProposeExperiments()))
          expect(asked.message).toBe('Il manque des mesures pour comparer les deux périodes.')
          const { id } = saved
          yield* run(client, (api) => api.DecideExperiment({ id, to: 'dropped', note: null }))
          expect((yield* run(client, (api) => api.Experiments())).experiments).toStrictEqual([])
          yield* parts(client, [])
        })
    )

    test.effect(
      'refuses the writes and the questions to Claude of a part turned off, before anything',
      () =>
        Effect.gen(function* () {
          yield* parts(client, [])
          const day = '2026-05-03'
          const id = yield* decodeInstant('2026-05-03T08:00:00.000Z')
          const banana = {
            name: 'Banane',
            nutrients: { kcal: 89, carb_g: 23, protein_g: 1, fat_g: 0 },
            quantity: { amount: 120, per: 100, unit: 'g' as const },
          }
          const refused = yield* run(client, (api) =>
            Effect.all([
              Effect.flip(api.ReadFood({ text: 'une banane', photo: null })),
              Effect.flip(api.LogFood({ meal: 'lunch', foods: [banana] })),
              Effect.flip(
                api.EditFood({
                  day,
                  id,
                  was: { amount: 120, unit: 'g', nutrients: null },
                  portion: banana,
                })
              ),
              Effect.flip(api.RepeatMeal({ day, meal: 'lunch' })),
              Effect.flip(api.FindProduct({ code: YOGHURT })),
              Effect.flip(api.SetGain({ gain: { min: 0.1, max: 0.2 } })),
              Effect.flip(api.Measurements()),
              Effect.flip(api.SaveMeasurements({ day, change: { waist: 77 } })),
              Effect.flip(api.EraseMeasurements({ was: { day, waist: 77 } })),
              Effect.flip(
                api.ReadBlood({
                  files: [{ media_type: 'application/pdf', bytes: new Uint8Array([37, 80]) }],
                })
              ),
              Effect.flip(api.ExplainBlood({ day })),
              Effect.flip(api.DeleteBlood({ day })),
              Effect.flip(api.ProposePlans({ id })),
              Effect.flip(api.ProposeVariants({ id, action: id })),
              Effect.flip(api.TickAction({ id, action: id, day, done: true })),
              Effect.flip(api.SetMilestone({ id, change: { milestone: id, to: null } })),
              Effect.flip(
                api.StartChallenge({ id, action: id, lever: 'move_slot', idea: 'Le matin.' })
              ),
              Effect.flip(api.ArrangeScreen({ goal: id, was: null, to: null })),
              Effect.flip(api.TickLine({ goal: id, line: id, done: true })),
              Effect.flip(
                api.AnswerQuestion({ goal: id, question: id, day, text: 'x', was: null })
              ),
              Effect.flip(api.ProposeScreen({ goal: id })),
              Effect.flip(api.Remember({ text: 'appeler le kiné demain' })),
              Effect.flip(api.Profile()),
              Effect.flip(api.KeepFact({ id })),
              Effect.flip(
                api.SaveFact({ id: null, category: 'equipment', text: 'J’ai un tapis.' })
              ),
              Effect.flip(api.DeleteFact({ id })),
              Effect.flip(api.Progression()),
              Effect.flip(api.Seasons()),
              Effect.flip(api.SeasonReview({ id })),
              Effect.flip(api.SaveSeason({ id: null, season: { name: 'Hiver' } })),
              Effect.flip(api.DeleteSeason({ id })),
              Effect.flip(api.DraftSeasonReview({ id })),
              Effect.flip(api.Experiments()),
              Effect.flip(api.SaveExperiment(TRIAL)),
              Effect.flip(api.DecideExperiment({ id, to: 'kept', note: null })),
              Effect.flip(api.ProposeExperiments()),
            ])
          )
          expect(Arr.map(refused, (refusal) => refusal.message)).toStrictEqual([
            ...Arr.replicate('La partie Nutrition est éteinte. Rallume-la dans les Réglages.', 9),
            'La partie Bilans sanguins est éteinte. Rallume-la dans les Réglages.',
            'La partie Bilans sanguins est éteinte. Rallume-la dans les Réglages.',
            'La partie Bilans sanguins est éteinte. Rallume-la dans les Réglages.',
            ...Arr.replicate('La partie Objectifs est éteinte. Rallume-la dans les Réglages.', 9),
            ...Arr.replicate('La partie Mémoire est éteinte. Rallume-la dans les Réglages.', 5),
            ...Arr.replicate('La partie Progression est éteinte. Rallume-la dans les Réglages.', 6),
            ...Arr.replicate('La partie Essais est éteinte. Rallume-la dans les Réglages.', 4),
          ])
        })
    )

    test.effect('keeps what the page adds and what Claude proposed, corrects and erases', () =>
      Effect.gen(function* () {
        yield* parts(client, ['memory'])
        const mat = { category: 'equipment', text: 'J’ai un tapis.' } as const
        const { id } = yield* Profile.use((profile) =>
          profile.propose({ category: 'nutrition', text: 'Je cuisine le dimanche.' })
        )
        yield* run(client, (api) =>
          Effect.gen(function* () {
            const facts = Effect.map(api.Profile(), (view) => view.facts)
            expect(yield* facts).toMatchObject([{ id, confirmed: false }])
            yield* api.KeepFact({ id })
            const added = yield* api.SaveFact({ id: null, ...mat })
            expect(yield* facts).toMatchObject([
              { id, source: 'claude', confirmed: true },
              { ...mat, source: 'user', confirmed: true },
            ])
            yield* api.SaveFact({ id: added.id, ...mat, text: 'J’ai deux tapis.' })
            yield* api.DeleteFact({ id })
            expect(yield* facts).toMatchObject([{ id: added.id, text: 'J’ai deux tapis.' }])
            yield* api.DeleteFact({ id: added.id })
            expect(yield* facts).toStrictEqual([])
          })
        )
      })
    )

    test.effect('arranges the screen of a goal, one of its blocks a later version’s', () =>
      Effect.gen(function* () {
        yield* parts(client, ['goals'])
        const at = (n: number) => decodeInstant(`2026-05-03T08:00:00.00${n}Z`)
        const [list, line, asked, later] = yield* Effect.all([at(1), at(2), at(3), at(4)])
        const input = { title: 'Lire', why: null, by: null, measure: null }
        const { id: goal } = yield* run(client, (api) => api.CreateGoal(input))
        const blocks: Blocks = [
          { id: list, kind: 'list', title: 'Avant', lines: [{ id: line, text: 'Choisir' }] },
          { id: asked, kind: 'question', title: 'Et ensuite ?', cadence: 'daily' },
          { id: later, kind: 'other', raw: { id: later, kind: 'timer', every: 3 } },
        ]
        const arrange = (was: Blocks | null, to: Blocks | null) =>
          run(client, (api) => api.ArrangeScreen({ goal, was, to }))
        expect(yield* arrange(null, blocks)).toBeNull()
        yield* run(client, (api) => api.TickLine({ goal, line, done: true }))
        const day = '2026-05-03'
        const answer = { question: asked, day, text: 'Un roman' }
        yield* run(client, (api) => api.AnswerQuestion({ goal, ...answer, was: null }))
        const { screens } = yield* run(client, (api) => api.Goals())
        const arranged = { goal, shown: true, blocks, done: [line], answers: [answer] }
        expect(screens).toMatchObject({
          kind: 'read',
          screens: expect.arrayContaining([expect.objectContaining(arranged)]),
        })
        // From blocks that are no longer there: nothing is written, and those that are come back
        expect(yield* arrange(Arr.take(blocks, 1), null)).toStrictEqual(blocks)
        expect(yield* arrange(blocks, null)).toBeNull()
        yield* run(client, (api) => api.SetGoalState({ id: goal, to: 'dropped' }))
        yield* parts(client, [])
      })
    )

    test.effect('leads from the goals to the levels while they are on', () =>
      Effect.gen(function* () {
        const leads = Effect.map(
          run(client, (api) => api.Goals()),
          ({ progression }) => progression
        )
        yield* parts(client, ['goals'])
        expect(yield* leads).toBe(false)
        yield* parts(client, ['goals', 'game'])
        expect(yield* leads).toBe(true)
        yield* parts(client, [])
      })
    )

    test.effect('says when the goals were read', () =>
      Effect.gen(function* () {
        const before = yield* Clock.currentTimeMillis
        const { at } = yield* run(client, (api) => api.Goals())
        expect(at).toBeGreaterThanOrEqual(before)
      })
    )

    test.effect('names a season on the goals’ page while it runs, and tells it once over', () =>
      Effect.gen(function* () {
        yield* parts(client, ['goals', 'game'])
        const { today } = yield* run(client, (api) => api.Seasons())
        const season = {
          name: 'Cap sur l’hiver',
          from: addDays(today, -7),
          to: addDays(today, 76),
          focus_goals: [],
          bosses: [],
          note: null,
        }
        const saved = yield* run(client, (api) => api.SaveSeason({ id: null, season }))
        expect(saved).toStrictEqual({ ...season, id: saved.id, review: null })
        const { id } = saved
        expect((yield* run(client, (api) => api.Seasons())).head).toStrictEqual({
          season: saved,
          time: { state: 'active', weeks: 12, week: 2, left: 76 },
          focus: [],
          bosses: [],
        })
        const tag = Effect.map(
          run(client, (api) => api.Goals()),
          (goals) => goals.season
        )
        expect(yield* tag).toStrictEqual({ name: season.name, week: 2, weeks: 12, goals: [] })
        yield* parts(client, ['goals'])
        expect(yield* tag).toBeNull()
        yield* parts(client, ['game'])
        const review = run(client, (api) => api.SeasonReview({ id }))
        expect(yield* review).toStrictEqual({ today, report: null, assistant: false })

        const over = { from: addDays(today, -84), to: addDays(today, -1) }
        yield* run(client, (api) => api.SaveSeason({ id, season: over }))
        expect((yield* review).report).toMatchObject({ season: { id, ...over }, weeks: 12 })
        const asked = yield* run(client, (api) => Effect.flip(api.DraftSeasonReview({ id })))
        expect(asked.message).toMatch(/^Pour lire ici, Health a besoin de ton abonnement Claude/u)
        yield* run(client, (api) => api.DeleteSeason({ id }))
        const gone = yield* run(client, (api) => Effect.flip(api.DeleteSeason({ id })))
        expect(gone).toMatchObject({ status: 400, message: 'Cette saison n’existe plus.' })
        yield* parts(client, [])
      })
    )

    test.effect(
      'sets a status period while the day is on, and refuses one that overlaps in French',
      () =>
        Effect.gen(function* () {
          const set = (from: string) =>
            run(client, (api) =>
              Effect.flip(api.SetStatus({ from, kind: 'ill', note: 'Je ne me sens pas bien' }))
            )
          expect((yield* set('2026-01-05')).message).toBe(
            'La partie Aujourd’hui est éteinte. Rallume-la dans les Réglages.'
          )
          yield* parts(client, ['today'])
          const saved = yield* run(client, (api) =>
            api.SetStatus({ from: '2026-01-05', to: '2026-01-07', kind: 'ill', note: 'Rhume' })
          )
          // Run twice over one data folder: the second time it rewrites the first one's
          expect(saved.saved).toStrictEqual({
            from: '2026-01-05',
            to: '2026-01-07',
            kind: 'ill',
            note: 'Rhume',
          })
          // Its year too, once that year is over
          expect((yield* set('2026-01-06')).message).toMatch(
            /^Rien n’est gardé\. Une période « malade » est déjà notée du lundi 5 au mercredi 7 janvier(?: 2026)?\.$/u
          )
          yield* parts(client, [])
        })
    )

    test.effect('keeps what the owner chose of the coach, and the browsers it speaks to', () =>
      Effect.gen(function* () {
        const coach = run(client, (api) => api.Coach())
        expect(yield* coach).toMatchObject({ prefs: DEFAULT_PREFS, devices: [], failed: null })
        const prefs: CoachPrefs = { ...DEFAULT_PREFS, mode: 'nudge', way: { kind: 'push' } }
        const equal = { ...prefs, quiet_to: prefs.quiet_from }
        const refused = yield* run(client, (api) => Effect.flip(api.SaveCoach(equal)))
        expect(refused).toMatchObject({
          _tag: 'Refused',
          status: 400,
          message: 'Choisis deux horaires différents.',
        })
        yield* run(client, (api) => api.SaveCoach(prefs))

        const key = yield* run(client, (api) => api.PushKey())
        expect(key).toMatch(/^B[\w-]{86}$/u)
        const endpoint = 'https://relay.example/phone'
        const keys = { p256dh: new Uint8Array(65), auth: new Uint8Array(16) }
        yield* run(client, (api) => api.AddDevice({ endpoint, keys }))
        expect(yield* coach).toMatchObject({ prefs, devices: [endpoint] })
        yield* run(client, (api) => api.RemoveDevice({ endpoint }))
        expect((yield* coach).devices).toStrictEqual([])
        yield* run(client, (api) => api.SaveCoach(DEFAULT_PREFS))
      })
    )

    test.effect('closes one of the coach’s messages', () =>
      Effect.gen(function* () {
        const LOG = 'proactive-log.json'
        const at = '2026-12-07T19:04:00.000Z'
        const said = { at, went: { kind: 'app' }, closed: false }
        yield* put(LOG, [
          { ...said, reason: 'morning', session: 31 },
          { ...said, reason: 'evening' },
        ])
        yield* run(client, (api) => api.CloseMessage({ reason: 'evening' }))
        yield* run(client, (api) => api.CloseMessage({ reason: 'morning', keeps: 31 }))
        const path = yield* Path.Path
        const fs = yield* FileSystem.FileSystem
        const text = yield* fs.readFileString(path.join(yield* dataDir, LOG))
        expect(text).toMatch(/"session":31,.*"closed":"kept"\},.*"evening",.*"closed":true\}/u)
      })
    )

    test.effect('leaves a part whose file is broken out of the day, the rest kept', () =>
      Effect.gen(function* () {
        yield* parts(client, ['today', 'nutrition'])
        yield* planned('{ not json')
        const day = yield* run(client, (api) => api.Day())
        expect(day.energy).toBeNull()
        expect(day.garmin.connected).toBe(false)
        yield* parts(client, [])
      }).pipe(Effect.scoped)
    )

    test.effect('finds the last good sync past eight failed ones', () =>
      Effect.gen(function* () {
        // One good run, then nine that failed, a minute apart
        const at = (minute: number) => `2026-12-01T08:${10 + minute}:00.000Z`
        yield* Effect.forEach(Arr.range(0, 9), (minute) =>
          rows(
            sql`INSERT INTO sync_runs (started_at, finished_at, ok)
              VALUES (${at(minute)}, ${at(minute)}, ${minute === 0 ? 1 : 0})`
          )
        )
        const day = yield* run(client, (api) => api.Day())
        expect(day.garmin.last_ok).toBe(at(0))
      }).pipe(Effect.ensuring(Effect.orDie(rows(sql`DELETE FROM sync_runs`))))
    )

    test.effect('passes over a day of a goal with its cause, and says what it held', () =>
      Effect.gen(function* () {
        yield* parts(client, ['goals'])
        const held = yield* run(client, (api) =>
          Effect.gen(function* () {
            const none = { why: null, by: null, measure: null }
            const { id } = yield* api.CreateGoal({ title: 'Lire', ...none })
            const lire = { text: 'Lire', cue: 'au lit', per_week: 5, check: null }
            const plan = { name: 'Le soir', why: null, actions: [lire] }
            const { method } = yield* api.StartMethod({ id, plan })
            const { from: day, actions } = yield* Effect.fromNullishOr(method)
            const { id: action } = yield* Effect.fromOption(Arr.head(actions))
            const skip = { id, action, day, done: false }
            const first = yield* api.TickAction({ ...skip, why: 'tired' })
            const second = yield* api.TickAction(skip)
            return [first.replaced, second.replaced]
          })
        )
        expect(held).toStrictEqual([null, { done: false, why: 'tired' }])
      })
    )

    test.effect('logs a coffee, shows it today, then deletes it', () =>
      Effect.gen(function* () {
        const intake = yield* run(client, (api) => api.LogCaffeine({ kind: 'espresso' }))
        const page = yield* run(client, (api) => api.Dashboard())
        expect(Arr.map(page.caffeine.intakes, (one) => one.time)).toStrictEqual([intake.time])
        yield* run(client, (api) => api.DeleteCaffeine({ time: intake.time }))
        const after = yield* run(client, (api) => api.Dashboard())
        expect(after.caffeine.intakes).toStrictEqual([])
      })
    )

    test.effect('logs in to Yazio and out, on the page with the nutrition part', () =>
      Effect.gen(function* () {
        const yazio = run(client, (api) => Effect.map(api.Connections(), (page) => page.yazio))
        const login = (password: string) =>
          run(client, (api) => api.YazioLogin({ email: 'ada@example.com', password }))
        expect(yield* yazio).toBeNull()
        yield* run(client, (api) => api.SaveSettings({ theme: 'classic', features: ['nutrition'] }))
        expect(yield* yazio).toMatchObject({ logged_in: false })
        expect(yield* login('not-the-password')).toBe('refused')
        expect(yield* login('yazio-password')).toBe('connected')
        expect(yield* yazio).toMatchObject({ logged_in: true, refused: false, last: null })
        yield* run(client, (api) => api.YazioLogout())
        expect(yield* yazio).toMatchObject({ logged_in: false })
        yield* run(client, (api) => api.SaveSettings({ theme: 'classic', features: [] }))
      })
    )

    test.effect('reads and saves the settings', () =>
      Effect.gen(function* () {
        const saved = yield* run(client, (api) =>
          api.SaveSettings({ theme: 'paper', features: ['races'] })
        )
        expect(saved).toStrictEqual({ theme: 'paper', features: ['races'] })
        expect(yield* run(client, (api) => api.Settings())).toStrictEqual(saved)
        yield* run(client, (api) => api.SaveSettings({ theme: 'classic', features: [] }))
      })
    )
  })

  describe('the site in the answers', () => {
    test.effect(
      "prints the MCP's URL, the Withings callback and Strava's from the Host the browser named",
      () =>
        Effect.gen(function* () {
          const [access, connections] = yield* run(overHttp, (api) =>
            Effect.all([api.Access(), api.Connections()])
          )
          expect(access).toStrictEqual({ mcp: `https://${HOST}/mcp`, grants: [] })
          expect(connections.withings.redirect_uri).toBe(`https://${HOST}/withings/callback`)
          expect(connections.strava.callback_domain).toBe(HOST)
        })
    )

    test.effect('takes the Host the render passes on, and localhost as it is', () =>
      Effect.gen(function* () {
        const passed = yield* run(inProcess, (api) =>
          api.Access().pipe(RpcClient.withHeaders({ host: 'localhost:3000' }))
        )
        expect(passed.mcp).toBe('http://localhost:3000/mcp')
      })
    )
  })

  describe('the sources of a session of strength', () => {
    const SOURCES = ['program', 'home', 'free', 'hevy']
    const log = (source: string, minute: number) => ({
      time: `2026-11-30T18:0${minute}:00.000Z`,
      finished: `2026-11-30T18:0${minute}:30.000Z`,
      source,
      session: 'A',
      title: 'Séance',
      variant: null,
      sets: [
        {
          exercise: 'wall_sit',
          name: 'Chaise contre le mur',
          set: 1,
          side: null,
          reps: null,
          weight_kg: null,
          seconds: 45,
          effort: null,
          target_reps: null,
          target_seconds: null,
          target_kg: null,
          equipment: 'bodyweight',
        },
      ],
    })

    test.effect('two to follow, three to save: an import’s has its own call', () =>
      Effect.gen(function* () {
        const followed = yield* Effect.filter(SOURCES, (source) =>
          isAnswered('StrengthRun', { source, id: 'A', variant: 'gym' })
        )
        expect(followed).toStrictEqual(['program', 'home'])
        const saved = yield* Effect.filter(SOURCES, (source: string, minute: number) =>
          isAnswered('StrengthSave', log(source, minute))
        )
        expect(saved).toStrictEqual(['program', 'home', 'free'])
        expect(
          yield* rows(sql`SELECT source FROM strength_log ORDER BY session_time`)
        ).toStrictEqual([{ source: 'program' }, { source: 'home' }, { source: 'free' }])
      })
    )
  })
})
