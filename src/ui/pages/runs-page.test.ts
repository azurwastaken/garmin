// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer } from 'effect'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { RunRow, RunsSpan, RunsView } from '../../stats.ts'
import { App } from '../app.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

import { RunsPage, runsLead, sameHeart, weeksOf } from './runs-page.ts'

// The runs page on a test host: its states, the period it asks, its links

const run = (id: number, day: string, name: string | null, over: Partial<RunRow> = {}): RunRow => ({
  id,
  day,
  start_local: `${day}T08:47:00`,
  name,
  sport: 'running',
  distance_km: 10,
  moving_s: 3000,
  pace_s: 300,
  avg_hr: 150,
  ascent_m: 60,
  training_load: 95,
  aerobic_te: 3.1,
  ...over,
})

const runsView = (span: RunsSpan, runs: ReadonlyArray<RunRow>): RunsView => ({
  today: '2026-03-10',
  span,
  year: { runs: 21, distance_km: 240, moving_h: 26, ascent_m: 5100, pace_s: 330, avg_hr: 150 },
  last28: { runs: 9, distance_km: 101.5, moving_h: 10, ascent_m: 2000, pace_s: 320, avg_hr: 149 },
  previous28: {
    runs: 7,
    distance_km: 90,
    moving_h: 9,
    ascent_m: 1500,
    pace_s: 335,
    avg_hr: 149,
  },
  longest: runs[0] ?? null,
  vo2max: { day: '2026-03-08', value: 54.2 },
  predictions: {
    day: '2026-03-09',
    race_5k_s: 1230,
    race_10k_s: 2580,
    race_half_s: 5700,
    race_marathon_s: 12_000,
  },
  weeks: [
    { week: '2026-02-23', distance_km: 31, runs: 3 },
    { week: '2026-03-02', distance_km: 42.5, runs: 4 },
    // The week of today, a Tuesday
    { week: '2026-03-09', distance_km: 4.2, runs: 1 },
  ],
  zones: { z1_s: 600, z2_s: 7200, z3_s: 1800, z4_s: 900, z5_s: 120 },
  runs,
})

// Three runs in the last four weeks at 5:00 /km, three in the four before at 5:12, all at 150 bpm
const FASTER = [
  run(16, '2026-03-08', 'Sortie longue', { distance_km: 12.34 }),
  run(15, '2026-03-03', null),
  run(14, '2026-02-20', null),
  run(13, '2026-02-05', null, { pace_s: 312 }),
  run(12, '2026-01-30', null, { pace_s: 312 }),
  run(11, '2026-01-20', null, { pace_s: 312 }),
]

const RUNS = [
  run(12, '2026-03-08', 'Sortie longue', { distance_km: 12.34 }),
  run(11, '2026-03-05', null),
]

// The spans the page asked, in order, beside the answers
const hostOf = (
  answer: (span: RunsSpan) => Effect.Effect<RunsView, Refused>,
  asked: Array<RunsSpan> = []
) =>
  apiOf({
    Runs: ({ span }) => {
      asked.push(span)
      return answer(span)
    },
  }).pipe(Layer.provideMerge(TestHost.layer()))

const period = HtmlLocator.role('navigation', { name: 'Période' })
const periodLink = (name: string) => HtmlLocator.role('link', { name }).pipe(Locator.inside(period))

describe('the pace at the same heart', () => {
  test.effect('compares the last four weeks with the four before, at the usual heart rate', () =>
    Effect.sync(() => {
      assert.deepStrictEqual(sameHeart(FASTER, '2026-03-10'), {
        hr: 150,
        now: { pace_s: 300, runs: 3 },
        before: { pace_s: 312, runs: 3, month: 'janvier' },
      })
    })
  )

  test.effect('reads a run at another heart rate at the usual one', () =>
    Effect.sync(() => {
      // The usual heart is 155: 5:00 at 150 is 4:50 there, 5:00 at 160 is 5:10
      const runs = [
        ...Arr.take(FASTER, 3),
        run(13, '2026-02-05', null, { avg_hr: 160 }),
        run(12, '2026-01-30', null, { avg_hr: 160 }),
        run(11, '2026-01-20', null, { avg_hr: 160 }),
      ]
      assert.deepStrictEqual(sameHeart(runs, '2026-03-10'), {
        hr: 155,
        now: { pace_s: 290, runs: 3 },
        before: { pace_s: 310, runs: 3, month: 'janvier' },
      })
    })
  )

  test.effect(
    'leaves out the short runs, the climbs and the walks, and needs three runs a side',
    () =>
      Effect.sync(() => {
        const runs = [
          ...Arr.take(FASTER, 5),
          run(10, '2026-01-21', null, { distance_km: 2 }),
          run(9, '2026-01-22', null, { ascent_m: 300 }),
          run(8, '2026-01-23', null, { pace_s: 1000 }),
        ]
        assert.isNull(sameHeart(runs, '2026-03-10'))
      })
  )
})

describe('the page’s sentence', () => {
  const view = runsView(26, RUNS)

  test.effect('says how the pace at the same heart moved', () =>
    Effect.sync(() => {
      const heart = sameHeart(FASTER, '2026-03-10')
      assert.strictEqual(
        runsLead(view, heart),
        'Tu cours 12 s plus vite au kilomètre au même cœur qu’en janvier.'
      )
      assert.strictEqual(
        runsLead(view, heart === null ? null : { ...heart, now: { pace_s: 321, runs: 3 } }),
        'Tu cours 9 s plus lentement au kilomètre au même cœur qu’en janvier.'
      )
      assert.strictEqual(
        runsLead(view, heart === null ? null : { ...heart, now: { pace_s: 310, runs: 3 } }),
        'Au même cœur, ton allure ne bouge pas depuis janvier.'
      )
    })
  )

  test.effect('falls back on the distance, then on the last run, then on nothing', () =>
    Effect.sync(() => {
      assert.strictEqual(
        runsLead(view, null),
        'Tu as couru 12 km de plus ces quatre semaines que les quatre d’avant.'
      )
      assert.strictEqual(
        runsLead({ ...view, previous28: { ...view.previous28, distance_km: 101.3 } }, null),
        'Tu as couru autant ces quatre semaines que les quatre d’avant.'
      )
      assert.strictEqual(
        runsLead({ ...view, previous28: { ...view.previous28, distance_km: 120 } }, null),
        'Tu as couru 18 km de moins ces quatre semaines que les quatre d’avant.'
      )
      const still = { ...view.last28, runs: 0, distance_km: 0 }
      assert.strictEqual(
        runsLead({ ...view, last28: still }, null),
        'Pas de sortie depuis le 8 mars.'
      )
      assert.isNull(runsLead({ ...view, last28: still, runs: [] }, null))
    })
  )
})

describe('week by week', () => {
  test.effect('gives each week its distance, pace, heart and pace at the same heart', () =>
    Effect.sync(() => {
      const weeks = weeksOf(
        runsView(26, [
          run(2, '2026-03-04', null, { pace_s: 300, moving_s: 3000, distance_km: 10, avg_hr: 140 }),
          run(1, '2026-03-03', null, { pace_s: 330, moving_s: 660, distance_km: 2, avg_hr: 160 }),
        ]),
        150
      )
      assert.deepStrictEqual(weeks[0], {
        week: '2026-02-23',
        running: false,
        km: 31,
        runs: 3,
        pace_s: null,
        hr: null,
        same_heart_s: null,
        trend_s: null,
      })
      assert.strictEqual(weeks[1]?.pace_s, 305)
      assert.strictEqual(weeks[1]?.hr, 144)
      // The short one does not count: 5:00 at 140 bpm is 4:40 at 150
      assert.strictEqual(weeks[1]?.same_heart_s, 280)
      assert.deepStrictEqual(
        Arr.map(weeks, (week) => week.running),
        [false, false, true]
      )
    })
  )
})

describe('RunsPage', () => {
  test.effect('waits for the runs, its period switch already there', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RunsPage, { route: AppRoute.Runs() })
      assert.strictEqual(play.root.head().title, 'Tendances')
      yield* play.expect(Locator.className('skeleton')).toExist()
      yield* play.expect(HtmlLocator.role('heading', { name: 'Tendances' })).toExist()
      yield* play.expect(periodLink('26 semaines')).toHaveAttribute('aria-current', 'page')
    }).pipe(over(hostOf(() => Effect.never)))
  )

  test.effect('says so when the runs do not load', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RunsPage, { route: AppRoute.Runs() })
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('Tes sorties ne se chargent pas.')
    }).pipe(over(hostOf(() => Effect.fail(new Refused({ status: 500, message: 'boom' })))))
  )

  test.effect('says what will come before the first run', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RunsPage, { route: AppRoute.Runs() })
      yield* play.expect(Locator.className('empty')).toExist()
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Connecter ta montre' }))
        .toHaveAttribute('href', '/garmin')
      yield* play.expect(Locator.className('lead')).toBeAbsent()
      yield* play.expect(HtmlLocator.role('navigation', { name: 'Période' })).toBeAbsent()
    }).pipe(
      over(
        hostOf((span) => {
          const none = {
            runs: 0,
            distance_km: 0,
            moving_h: 0,
            ascent_m: 0,
            pace_s: null,
            avg_hr: null,
          }
          return Effect.succeed({
            ...runsView(span, []),
            year: none,
            last28: none,
            previous28: none,
          })
        })
      )
    )
  )

  test.effect('keeps the periods for a runner back from a long break', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RunsPage, { route: AppRoute.Runs() })
      yield* play.expect(Locator.className('empty')).toBeAbsent()
      yield* play
        .expect(
          HtmlLocator.role('link', { name: 'Tout' }).pipe(
            Locator.inside(HtmlLocator.role('navigation', { name: 'Période' }))
          )
        )
        .toHaveAttribute('href', '/runs?span=all')
    }).pipe(
      over(
        hostOf((span) => {
          const none = {
            runs: 0,
            distance_km: 0,
            moving_h: 0,
            ascent_m: 0,
            pace_s: null,
            avg_hr: null,
          }
          // A run more than 26 weeks ago, none since
          return Effect.succeed({
            ...runsView(span, []),
            year: none,
            last28: none,
            previous28: none,
            longest: run(3, '2025-06-01', 'Sortie longue', { distance_km: 21.1 }),
          })
        })
      )
    )
  )

  test.effect('shows the pace at the same heart, large, the other measures small', () => {
    const asked: Array<RunsSpan> = []
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RunsPage, {
        route: AppRoute.Runs({ search: { span: 52 } }),
      })
      assert.deepStrictEqual(asked, [52])
      yield* play.expect(periodLink('1 an')).toHaveAttributes({
        href: '/runs?span=52',
        class: 'on',
        'aria-current': 'page',
      })
      yield* play.expect(periodLink('26 semaines')).toHaveAttributes({
        href: '/runs',
        class: false,
        'aria-current': false,
      })
      yield* play.expect(periodLink('Tout')).toHaveAttribute('href', '/runs?span=all')
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText('Tu cours 12 s plus vite au kilomètre au même cœur qu’en janvier.')
      yield* play.expect(Locator.className('hero')).toHaveText('5:00/km à 150 bpm')
      yield* play.expect(Locator.text('5:12 /km en janvier, au même cœur')).toExist()
      yield* play.expect(Locator.className('runs-multiple')).toHaveCount(3)
      // The last whole week is the distance's, the one under way named beside it and in the table
      const titled = Locator.inside(Locator.className('runs-chart-title'), Locator.tag('b'))
      yield* play.expect(Locator.and(titled, Locator.text('42,5 km'))).toExist()
      yield* play.expect(Locator.text('9 mars, en cours')).toExist()
      // The four weeks against the four before
      yield* play.expect(Locator.text('+11,5 km')).toExist()
      yield* play.expect(Locator.text('0:15 /km plus vite')).toExist()
      yield* play.expect(Locator.text('comme avant')).toExist()
      // The tables and the method folded, the runs one by one in Séances
      yield* play.expect(Locator.text('Les semaines en chiffres')).toExist()
      yield* play.expect(Locator.text('Comment c’est calculé')).toExist()
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Toutes tes séances, une à une' }))
        .toHaveAttribute('href', '/activities')
      yield* play
        .expect(HtmlLocator.role('link', { name: '12,3 km' }))
        .toHaveAttribute('href', '/activities/16')
      yield* play.expect(Locator.text('Prédictions Garmin du lun. 9 mars')).toExist()
    }).pipe(over(hostOf((span) => Effect.succeed(runsView(span, FASTER)), asked)))
  })

  test.effect('makes the distance the hero while the runs are too few to compare', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RunsPage, { route: AppRoute.Runs() })
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText('Tu as couru 12 km de plus ces quatre semaines que les quatre d’avant.')
      yield* play.expect(Locator.className('hero')).toHaveText('102km en 4 semaines')
      yield* play.expect(Locator.className('runs-multiple')).toHaveCount(2)
    }).pipe(over(hostOf((span) => Effect.succeed(runsView(span, RUNS)))))
  )

  test.effect('reads the runs again when a period link is followed', () => {
    const asked: Array<RunsSpan> = []
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(Locator.className('hero')).toExist()
      const href = AppRoute.Runs.href({ search: { span: 'all' } })
      yield* play.expect(periodLink('Tout')).toHaveAttribute('href', href)
      const router = yield* Router.Router
      yield* router.navigate(href)
      yield* play.expect(periodLink('Tout')).toHaveAttribute('aria-current', 'page')
      assert.deepStrictEqual(asked, [26, 'all'])
    }).pipe(
      over(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, url: '/runs' }),
          apiOf({
            Settings: () => Effect.succeed({ theme: 'classic' as const, features: [] }),
            // The shell's « Dis-moi », not read here
            Runs: ({ span }) => {
              asked.push(span)
              return Effect.succeed(runsView(span, RUNS))
            },
          })
        ).pipe(Layer.provideMerge(TestHost.layer()))
      )
    )
  })

  test.effect('hydrates what the server rendered', () =>
    Effect.gen(function* () {
      const result = yield* ssr(RunsPage, { route: AppRoute.Runs() })
      assert.include(result.html, 'Allure au même cœur')
      assert.include(result.html, 'Comment c’est calculé')
    }).pipe(over(hostOf((span) => Effect.succeed(runsView(span, FASTER)))))
  )
})
