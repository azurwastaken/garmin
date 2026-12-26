// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Effect, Layer, Array as Arr } from 'effect'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { DashboardView } from '../../api/views.ts'
import type { DayView, Moment } from '../../day/day.ts'
import { DAY, dayInput, night } from '../../day/testing.ts'
import { dayViewOf } from '../../day/view.ts'
import { addDays } from '../../days.ts'
import { FEATURES } from '../../features.ts'
import type { Feature, Theme } from '../../features.ts'
import { leverWindows } from '../../nutrition/levers.ts'
import { nutritionView } from '../../nutrition/nutrition.ts'
import { DEFAULT_PLAN } from '../../nutrition/plan.ts'
import { dailyWeighIns } from '../../nutrition/trend.ts'
import { SlugSchema } from '../../races/slug.ts'
import { todayOf } from '../caffeine/testing.ts'
import { BATTERIES, memoryTrackerOf, THINGS } from '../memory/testing.ts'
import { HomePage } from '../pages/home-page.ts'
import { apiOf } from '../testing.ts'

// The home page as a board on a test host: the head, the band, the tiles a part each, what can be
// ticked, a read that fails

const TICKED: Moment = {
  id: 'thing batteries',
  kind: 'thing',
  clock: '20:00',
  state: 'ahead',
  minutes: null,
  place: 'day',
  sport: null,
  title: 'Acheter des piles',
  detail: null,
  href: '/memoire',
  tick: { of: 'thing', id: BATTERIES.id },
}

const BASE = dayViewOf(dayInput({ clock: '14:00' }))
const VIEW: DayView = {
  ...BASE,
  moments: [...BASE.moments, TICKED],
  energy: {
    eaten_kcal: 1200,
    target_kcal: 2600,
    protein_g: 80,
    protein_target_g: 130,
    partial: [],
  },
  race: {
    slug: SlugSchema.make('trail-des-cretes'),
    name: 'Trail des Crêtes',
    date: '2027-01-17',
    days: 41,
    km: 42.3,
    predicted_s: 19_500,
  },
  goals: [{ id: 'g1', title: 'Lire vingt livres', done: 3, due: 4, verdict: 'keep' }],
}

// 28 nights, the last one the day's
const NIGHTS = Arr.makeBy(28, (index) => ({
  ...night(25_200 + (index % 3) * 600, addDays(DAY, index - 27)),
  hrv: 40 + (index % 5),
}))

const WEEKS = Arr.makeBy(12, (index) => ({
  week: addDays('2026-09-21', index * 7),
  run_h: 3,
  bike_h: 0,
  other_h: 0,
  moving_h: 3,
  training_load: 300 + index * 10,
}))

const dashboardOf = (): DashboardView => {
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

const WEIGHT = nutritionView({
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
      }
    })
  ),
  done: [],
  planned: [],
  z4FloorBpm: null,
  supplements: [],
  facts: { active_days: 20, strength_sessions: 4, running_km: 240, steps: [], nights: [] },
  windows: leverWindows(DAY),
  food: [],
})

const board = (
  features: ReadonlyArray<Feature>,
  dashboard: Effect.Effect<DashboardView, Refused> = Effect.sync(dashboardOf),
  view: DayView = VIEW,
  theme: Theme = 'classic'
) => {
  const memory = memoryTrackerOf(THINGS)
  return {
    memory,
    layer: apiOf({
      Settings: () => Effect.succeed({ theme, home: 'board', features }),
      Day: () => Effect.succeed(view),
      Dashboard: () => dashboard,
      ...(features.includes('nutrition') ? { Nutrition: () => Effect.succeed(WEIGHT) } : {}),
      ...memory.calls,
    }).pipe(Layer.provideMerge(TestHost.layer())),
  }
}

const heading = (name: string | RegExp) => HtmlLocator.role('heading', { name })
const link = (name: string | RegExp) => HtmlLocator.role('link', { name })
const text = (part: string) => Locator.text(part, { exact: false })

describe('HomeBoard', () => {
  test.effect('lays out the head, the day as a band and a tile a figure', () => {
    const { layer } = board(FEATURES)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(HtmlLocator.role('heading', { level: 1 })).toHaveText(VIEW.brief.hello)
      yield* play.expect(Locator.className('coach-words')).toExist()
      yield* play.expect(HtmlLocator.role('img', { name: /^Ta journée en 24 heures\./u })).toExist()
      yield* play.expect(link('Ta nuit')).toHaveAttribute('href', '/sleep')
      yield* play.expect(text('Comme d’habitude, 40')).toExist()
      yield* play.expect(heading('Cœur au repos')).toExist()
      yield* play.expect(link('Charge d’entraînement')).toHaveAttribute('href', '/semaine')
      yield* play.expect(text('11\u00A0% de plus que les 7\u00A0jours d’avant')).toExist()
      yield* play.expect(link('Poids')).toHaveAttribute('href', '/nutrition')
      yield* play.expect(text('kcal à manger')).toExist()
      yield* play.expect(text('Protéines 80 g sur 130')).toExist()
      yield* play
        .expect(link('Trail des Crêtes'))
        .toHaveAttribute('href', '/races/trail-des-cretes')
      yield* play.expect(heading('Ton objectif')).toExist()
      yield* play.expect(heading('À cocher')).toExist()
      yield* play.expect(HtmlLocator.role('button', { name: 'Je ne me sens pas bien' })).toExist()
    }).pipe(over(layer))
  })

  test.effect('counts down to a race as the race page does, « Jour J » on its day', () => {
    const race = VIEW.race === null ? null : { ...VIEW.race, date: DAY, days: 0 }
    const { layer } = board(FEATURES, Effect.sync(dashboardOf), { ...VIEW, race })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      const tile = Locator.inside(Locator.className('board-tile'), text('Jour J'))
      yield* play.expect(tile).toExist()
      yield* play.expect(text('0 jours')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('says that all is ticked, never « 0 reste »', () => {
    const ticked = { ...VIEW, moments: [...BASE.moments, { ...TICKED, state: 'done' as const }] }
    const { layer } = board(FEATURES, Effect.sync(dashboardOf), ticked)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(text('est coché')).toExist()
      yield* play.expect(text('0reste')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('ticks what has a box from the board', () => {
    const { layer, memory } = board(FEATURES)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.click(HtmlLocator.role('button', { name: 'Fait : Acheter des piles' }))
      yield* play.expect(HtmlLocator.role('button', { name: 'Fait : Acheter des piles' })).toExist()
      assert.deepStrictEqual(
        Arr.map(memory.called, ([tag]) => tag),
        ['ChangeThing']
      )
      assert.deepStrictEqual(memory.called[0]?.[1], { id: BATTERIES.id, done: true })
    }).pipe(over(layer))
  })

  test.effect('leaves out the tile of a part that is off', () => {
    const { layer } = board(Arr.filter(FEATURES, (feature) => feature !== 'nutrition'))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(heading('Ta nuit')).toExist()
      yield* play.expect(heading('Poids')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('keeps the day’s figures when the curves do not load', () => {
    const { layer } = board(FEATURES, Effect.fail(new Refused({ status: 500, message: 'boom' })))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('Tes courbes ne se chargent pas.')
      yield* play.expect(heading('Ta nuit')).toExist()
      yield* play.expect(heading('Énergie')).toExist()
    }).pipe(over(layer))
  })

  test.effect('says what will come before the first night, and leaves out an empty load', () => {
    const empty: DayView = {
      ...VIEW,
      night: null,
      week: { ...VIEW.week, load: { last7: 0, before7: 0 } },
      garmin: { ...VIEW.garmin, connected: false },
    }
    const memory = memoryTrackerOf(THINGS)
    const layer = apiOf({
      Settings: () => Effect.succeed({ theme: 'classic', home: 'board', features: [] }),
      Day: () => Effect.succeed(empty),
      Dashboard: () =>
        Effect.sync(() => {
          const read = dashboardOf()
          return {
            ...read,
            dashboard: {
              ...read.dashboard,
              night: null,
              nights: [],
              weeks: Arr.map(WEEKS, (week) => ({ ...week, training_load: 0 })),
            },
          }
        }),
      ...memory.calls,
    }).pipe(Layer.provideMerge(TestHost.layer()))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play
        .expect(Locator.className('board-waiting'))
        .toHaveText(/dès que ta montre sera connectée/u)
      yield* play.expect(heading('Ta nuit')).toBeAbsent()
      yield* play.expect(heading('Charge d’entraînement')).toBeAbsent()
    }).pipe(over(layer))
  })
})

describe('HomeBoard in Refuge', () => {
  const lake = (features: ReadonlyArray<Feature>, view: DayView = VIEW) =>
    board(features, Effect.sync(dashboardOf), view, 'refuge')
  const metric = (name: RegExp) => Locator.inside(Locator.className('lake-metrics'), link(name))

  test.effect(
    'gives the night in four figures, the programme and the reminders a card each',
    () => {
      const { layer } = lake(FEATURES)
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(HomePage, {})
        yield* play.expect(metric(/^Sommeil/u)).toHaveAttribute('href', '/sleep')
        yield* play.expect(metric(/^Variabilité du cœur.*D’habitude 40$/u)).toExist()
        yield* play.expect(metric(/^Cœur au repos/u)).toExist()
        yield* play.expect(heading('Au programme')).toExist()
        yield* play.expect(link('Semaine')).toHaveAttribute('href', '/semaine')
        yield* play.expect(heading('À retenir')).toExist()
        yield* play.expect(heading('Énergie')).toExist()
        yield* play.expect(link('Charge d’entraînement')).toHaveAttribute('href', '/semaine')
        yield* play.expect(link('Poids')).toHaveAttribute('href', '/nutrition')
        yield* play.expect(Locator.className('board-tile-ticks')).toBeAbsent()
        yield* play.expect(HtmlLocator.role('img', { name: /en 24 heures/u })).toBeAbsent()
      }).pipe(over(layer))
    }
  )

  test.effect('ticks a reminder on its paper, which the programme leaves to it', () => {
    const { layer, memory } = lake(FEATURES)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play
        .expect(Locator.inside(Locator.className('lake-programme'), text(TICKED.title)))
        .toBeAbsent()
      yield* play.click(
        Locator.inside(
          Locator.className('lake-reminders'),
          HtmlLocator.role('button', { name: 'Fait : Acheter des piles' })
        )
      )
      assert.deepStrictEqual(memory.called[0]?.[1], { id: BATTERIES.id, done: true })
    }).pipe(over(layer))
  })

  test.effect('leaves out the card of a part that is off, or that has nothing today', () => {
    const { layer } = lake([])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(heading('Au programme')).toExist()
      yield* play.expect(heading('À retenir')).toBeAbsent()
      yield* play.expect(heading('Poids')).toBeAbsent()
      yield* play.expect(heading('Tes actions')).toBeAbsent()
      yield* play.expect(heading('Ton journal')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('shows the last two notes, the others folded, and the way to the body', () => {
    const notes = Arr.makeBy(3, (index) => ({
      time: `2026-12-0${7 - index}T19:00:00.000Z`,
      day: addDays(DAY, -index),
      text: `Note ${index + 1}`,
      where: index === 0 ? 'Mollet droit' : null,
      body: null,
    }))
    const { layer } = lake(FEATURES, { ...VIEW, notes })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      const card = Locator.className('lake-notes')
      yield* play.expect(Locator.inside(card, text('mollet droit'))).toExist()
      yield* play.expect(Locator.inside(card, text('Les 14 derniers jours'))).toExist()
      yield* play.expect(Locator.inside(card, link('Corps'))).toHaveAttribute('href', '/body')
    }).pipe(over(layer))
  })
})
