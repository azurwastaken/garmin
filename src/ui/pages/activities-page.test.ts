// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Effect, Layer, String as Str, Array as Arr } from 'effect'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { ActivitiesView, RunsView } from '../../api/views.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

import {
  ActivitiesPage,
  daySaid,
  effortOf,
  figuresOf,
  groupTitle,
  periodStart,
  timeSaid,
  weekLead,
  weekStory,
} from './activities-page.ts'
import type { WeekStory } from './activities-page.ts'

// The diary of sessions: the week against the usual one, the sessions of the period by week or by
// month, the sport filter (links to the page with its search), and the sentences it is made of

type Activity = ActivitiesView['activities'][number]

const activity = (
  id: number,
  start: string,
  sport: string,
  rest: Partial<Activity> = {}
): Activity => ({
  id,
  day: Str.slice(start, 0, 10),
  start_local: start,
  name: null,
  sport,
  distance_km: null,
  moving_s: null,
  pace_s: null,
  avg_hr: null,
  ascent_m: null,
  training_load: null,
  aerobic_te: null,
  on_foot: false,
  speed_kmh: null,
  ...rest,
})

// Wednesday 18 March 2026
const TODAY = '2026-03-18'

// Newest first, as the server sends them
const all: ReadonlyArray<Activity> = [
  activity(41, '2026-03-17T07:30:00', 'running', {
    name: 'Footing',
    distance_km: 8.2,
    moving_s: 2700,
    pace_s: 329,
    training_load: 60,
    on_foot: true,
  }),
  activity(31, '2026-03-14T08:47:00', 'running', {
    name: 'Sortie longue',
    distance_km: 21.14,
    moving_s: 6600,
    pace_s: 312,
    avg_hr: 148,
    ascent_m: 180,
    training_load: 210,
    on_foot: true,
  }),
  activity(30, '2026-03-10T18:05:00', 'cycling', {
    distance_km: 42,
    moving_s: 5400,
    speed_kmh: 28.4,
    avg_hr: 131,
    training_load: 120,
  }),
  activity(12, '2026-01-20T19:00:00', 'strength_training', {
    name: 'Renfo A - mar 20/01 - Lourd et lent',
    moving_s: 1800,
    avg_hr: 110,
    training_load: 30,
  }),
  activity(11, '2025-06-01T10:00:00', 'running', {
    name: 'Footing',
    distance_km: 8,
    moving_s: 2700,
    on_foot: true,
  }),
]

const sports = [
  { sport: 'running', count: 3 },
  { sport: 'cycling', count: 1 },
  { sport: 'strength_training', count: 1 },
]

const runsOn = (today: string): RunsView => {
  const period = { runs: 0, distance_km: 0, moving_h: 0, ascent_m: 0, pace_s: null, avg_hr: null }
  return {
    today,
    span: 26,
    year: period,
    last28: period,
    previous28: period,
    longest: null,
    vo2max: null,
    predictions: null,
    weeks: [],
    zones: { z1_s: 0, z2_s: 0, z3_s: 0, z4_s: 0, z5_s: 0 },
    runs: [],
  }
}

// A server holding these activities, which answers one sport's when asked
const serverOf = (activities: ReadonlyArray<Activity>) =>
  apiOf({
    Activities: ({ sport }) =>
      Effect.succeed({
        activities: Arr.filter(activities, (row) => sport === null || row.sport === sport),
        sports: activities.length === 0 ? [] : sports,
      }),
    Runs: () => Effect.succeed(runsOn(TODAY)),
  }).pipe(Layer.provideMerge(TestHost.layer()))

const pageAt = (sport?: string) =>
  HtmlPlay.make(ActivitiesPage, {
    route: AppRoute.Activities({ search: sport === undefined ? {} : { sport } }),
  })

const filter = HtmlLocator.role('navigation', { name: 'Sport' })
const sportLink = (name: string) => Locator.inside(filter, HtmlLocator.role('link', { name }))
const rows = Locator.className('session-row')
const groups = HtmlLocator.role('heading', { level: 2 }).pipe(
  Locator.inside(Locator.className('session-group'))
)
const groupNamed = (name: string) =>
  Locator.inside(Locator.className('session-group'), HtmlLocator.role('heading', { name }))
const lead = Locator.className('lead')
const period = HtmlLocator.role('combobox', { name: 'Période' })

describe('the sentences of the diary', () => {
  test.effect('says a day as one says it', () =>
    Effect.sync(() => {
      assert.strictEqual(daySaid(TODAY, TODAY), 'Aujourd’hui')
      assert.strictEqual(daySaid('2026-03-17', TODAY), 'Hier')
      assert.strictEqual(daySaid('2026-03-14', TODAY), 'Samedi 14 mars')
      assert.strictEqual(daySaid('2025-06-01', TODAY), 'Dimanche 1 juin 2025')
    })
  )

  test.effect('names a week or a month of the list', () =>
    Effect.sync(() => {
      assert.strictEqual(groupTitle('2026-03-16', false, TODAY), 'Cette semaine')
      assert.strictEqual(groupTitle('2026-03-09', false, TODAY), 'La semaine dernière')
      assert.strictEqual(groupTitle('2026-01-19', false, TODAY), 'Semaine du 19 janvier')
      assert.strictEqual(groupTitle('2025-12-29', false, TODAY), 'Semaine du 29 décembre 2025')
      // A month whose first day is a Monday is still a month
      assert.strictEqual(groupTitle('2026-06-01', true, TODAY), 'Juin')
      assert.strictEqual(groupTitle('2025-06-01', true, TODAY), 'Juin 2025')
    })
  )

  test.effect('writes a time in minutes under an hour, in hours over', () =>
    Effect.sync(() => {
      assert.strictEqual(timeSaid(2700), '45 min')
      assert.strictEqual(timeSaid(4020), '1 h 07')
    })
  )

  test.effect('starts a period on a Monday, or on the first of a month for twelve months', () =>
    Effect.sync(() => {
      assert.strictEqual(periodStart('weeks', TODAY), '2026-02-23')
      assert.strictEqual(periodStart('quarter', TODAY), '2025-12-22')
      assert.strictEqual(periodStart('year', TODAY), '2025-04-01')
      assert.strictEqual(periodStart('all', TODAY), null)
    })
  )

  test.effect('gives each sport its two figures', () =>
    Effect.sync(() => {
      const [footing, long, ride, strength] = all
      assert.deepStrictEqual(footing && figuresOf(footing), ['8,2 km', '5:29 /km'])
      assert.deepStrictEqual(long && figuresOf({ ...long, sport: 'trail_running' }), [
        '21,1 km',
        '180 m D+',
      ])
      assert.deepStrictEqual(ride && figuresOf(ride), ['42 km', '28,4 km/h'])
      assert.deepStrictEqual(strength && figuresOf(strength), ['30 min', '110 bpm'])
      assert.deepStrictEqual(strength && figuresOf({ ...strength, avg_hr: null }), ['30 min', ''])
    })
  )

  test.effect('ranks a session’s load in thirds of the list, from three sessions on', () =>
    Effect.sync(() => {
      const effort = effortOf([60, 210, 120, 30])
      assert.strictEqual(effort(30), 1)
      assert.strictEqual(effort(60), 1)
      assert.strictEqual(effort(120), 2)
      assert.strictEqual(effort(210), 3)
      assert.strictEqual(effort(null), null)
      assert.strictEqual(effortOf([60, 210])(60), null)
    })
  )

  test.effect('holds this week against the four before', () =>
    Effect.sync(() => {
      assert.deepStrictEqual(weekStory(all, TODAY), {
        seconds: 2700,
        count: 1,
        usual: { seconds: 3000, count: 0.5 },
        left: 4,
        last: null,
      })
      // Only the weeks since the first session make the usual one
      assert.deepStrictEqual(weekStory(Arr.take(all, 2), TODAY).usual, { seconds: 6600, count: 1 })
      assert.strictEqual(weekStory([], TODAY).usual, null)
      assert.strictEqual(weekStory(Arr.drop(all, 1), TODAY).last, '2026-03-14')
    })
  )

  test.effect('says what the week means', () =>
    Effect.sync(() => {
      const story = (changes: Partial<WeekStory>): WeekStory => ({
        seconds: 3600,
        count: 2,
        usual: { seconds: 7200, count: 4 },
        left: 3,
        last: null,
        ...changes,
      })
      assert.strictEqual(
        weekLead(story({ seconds: 0, count: 0 }), TODAY),
        'Pas encore de séance cette semaine. D’habitude tu en fais 4 par semaine.'
      )
      assert.strictEqual(
        weekLead(story({ seconds: 0, count: 0, usual: null, last: '2026-03-14' }), TODAY),
        'Pas de séance depuis samedi 14 mars.'
      )
      assert.strictEqual(
        weekLead(story({ seconds: 0, count: 0, usual: null }), TODAY),
        'Pas encore de séance.'
      )
      assert.strictEqual(
        weekLead(story({ count: 1, usual: null }), TODAY),
        '1 séance cette semaine, la reprise.'
      )
      assert.strictEqual(
        weekLead(story({ seconds: 9800 }), TODAY),
        'Une semaine plus chargée que d’habitude, 2 séances déjà. Garde les prochaines faciles.'
      )
      assert.strictEqual(
        weekLead(story({ seconds: 8500 }), TODAY),
        'Un peu plus que d’habitude cette semaine, 2 séances.'
      )
      assert.strictEqual(
        weekLead(story({ seconds: 7000 }), TODAY),
        'Une semaine comme d’habitude, 2 séances jusqu’ici.'
      )
      assert.strictEqual(
        weekLead(story({ left: 0 }), TODAY),
        'Une semaine plus calme que d’habitude, 2 séances.'
      )
      assert.strictEqual(
        weekLead(story({ seconds: 2000 }), TODAY),
        '2 séances jusqu’ici, moins de la moitié de ton temps habituel.'
      )
      assert.strictEqual(
        weekLead(story({}), TODAY),
        '2 séances jusqu’ici, la moitié de ton temps habituel.'
      )
      assert.strictEqual(
        weekLead(story({ seconds: 5000 }), TODAY),
        '2 séances jusqu’ici, les trois quarts de ton temps habituel.'
      )
    })
  )
})

describe('ActivitiesPage', () => {
  test.effect('holds the week against the usual one, then lists three months by week', () =>
    Effect.gen(function* () {
      const play = yield* pageAt()
      assert.strictEqual(play.root.head().title, 'Séances')
      yield* play.expect(lead).toHaveText('Une semaine comme d’habitude, 1 séance jusqu’ici.')
      yield* play.expect(Locator.className('hero')).toHaveText('45 min')
      yield* play
        .expect(Locator.text('1 séance, sur 50 min d’habitude'))
        .toHaveAttribute('class', 'sub')
      yield* play
        .expect(HtmlLocator.role('img', { name: /Heures par semaine et par sport/u }))
        .toExist()
      yield* play.expect(period).toHaveValue('quarter')
      yield* play.expect(groups).toHaveCount(3)
      for (const name of ['Cette semaine', 'La semaine dernière', 'Semaine du 19 janvier']) {
        yield* play.expect(groupNamed(name)).toExist()
      }
      yield* play.expect(rows).toHaveCount(4)
      yield* play
        .expect(HtmlLocator.role('link', { name: /Sortie longue/u }))
        .toHaveText(
          'Sortie longueSamedi 14 mars, 08:4721,1 km5:12 /kmCharge parmi les plus fortes de la liste'
        )
      yield* play
        .expect(HtmlLocator.role('link', { name: /Sortie longue/u }))
        .toHaveAttribute('href', '/activities/31')
      // No name: the sport's; on wheels a speed
      yield* play
        .expect(HtmlLocator.role('link', { name: /Mardi 10 mars/u }))
        .toHaveText('VéloMardi 10 mars, 18:0542 km28,4 km/hCharge dans la moyenne de la liste')
      // The date its plan put in a name, the row says already
      yield* play
        .expect(HtmlLocator.role('link', { name: /Renfo A/u }))
        .toHaveText(
          'Renfo A · Lourd et lentMardi 20 janvier, 19:0030 min110 bpmCharge parmi les plus légères de la liste'
        )
      // The period summed up
      yield* play.expect(HtmlLocator.role('heading', { name: 'Sur 3 mois' })).toExist()
      yield* play
        .expect(Locator.className('facts').pipe(Locator.inside(Locator.className('session-sums'))))
        .toHaveText('Séances4Temps4 h 35Distance71kmCharge420')
    }).pipe(over(serverOf(all)))
  )

  test.effect('lists every session by month when asked for all of them', () =>
    Effect.gen(function* () {
      const play = yield* pageAt()
      yield* play.change(period, 'all')
      yield* play.expect(groups).toHaveCount(3)
      for (const name of ['Mars', 'Janvier', 'Juin 2025']) {
        yield* play.expect(groupNamed(name)).toExist()
      }
      yield* play.expect(rows).toHaveCount(5)
      yield* play.expect(HtmlLocator.role('heading', { name: 'Depuis le début' })).toExist()
      yield* play.change(period, 'weeks')
      yield* play.expect(rows).toHaveCount(3)
    }).pipe(over(serverOf(all)))
  )

  test.effect('offers each sport as a link to the page with its search', () =>
    Effect.gen(function* () {
      const play = yield* pageAt()
      yield* play
        .expect(sportLink('Tout (5)'))
        .toHaveAttributes({ href: '/activities', class: 'on', 'aria-current': 'page' })
      yield* play.expect(sportLink('Course à pied (3)')).toHaveAttributes({
        href: '/activities?sport=running',
        class: false,
        'aria-current': false,
      })
      yield* play
        .expect(sportLink('Renfo (1)'))
        .toHaveAttribute('href', '/activities?sport=strength_training')
    }).pipe(over(serverOf(all)))
  )

  test.effect('shows one sport when the URL asks, and another when it changes', () =>
    Effect.gen(function* () {
      const play = yield* pageAt('running')
      yield* play.expect(rows).toHaveCount(2)
      yield* play
        .expect(sportLink('Course à pied (3)'))
        .toHaveAttributes({ class: 'on', 'aria-current': 'page' })
      yield* play
        .expect(sportLink('Tout (5)'))
        .toHaveAttributes({ class: false, 'aria-current': false })
      // What following the Vélo link does: the route's search changes, the page stays
      play.root.setProps({ route: AppRoute.Activities({ search: { sport: 'cycling' } }) })
      yield* play.expect(rows).toHaveCount(1)
      yield* play
        .expect(lead)
        .toHaveText('Pas encore de séance cette semaine. D’habitude tu en fais 1 par semaine.')
      yield* play
        .expect(sportLink('Vélo (1)'))
        .toHaveAttributes({ class: 'on', 'aria-current': 'page' })
      yield* play.expect(sportLink('Course à pied (3)')).toHaveAttribute('aria-current', false)
    }).pipe(over(serverOf(all)))
  )

  test.effect('offers all of them when the period holds none', () =>
    Effect.gen(function* () {
      const play = yield* pageAt()
      yield* play.change(period, 'weeks')
      yield* play.expect(Locator.text('Aucune séance sur cette période.')).toExist()
      yield* play.click(HtmlLocator.role('button', { name: 'Voir tout' }))
      yield* play.expect(rows).toHaveCount(1)
      yield* play.expect(period).toHaveValue('all')
    }).pipe(over(serverOf(Arr.drop(all, 4))))
  )

  test.effect('keeps the sports when the address names one without a session', () =>
    Effect.gen(function* () {
      const play = yield* pageAt('swimming')
      yield* play.expect(lead).toHaveText('Aucune séance de ce sport.')
      yield* play.expect(sportLink('Tout (5)')).toHaveAttribute('href', '/activities')
      yield* play.expect(rows).toHaveCount(0)
    }).pipe(over(serverOf(all)))
  )

  test.effect('points to the Garmin connection when there is no activity', () =>
    Effect.gen(function* () {
      const play = yield* pageAt()
      yield* play.expect(lead).toHaveText('Pas encore de séance.')
      yield* play
        .expect(Locator.className('empty'))
        .toHaveText(
          'Tes séances arrivent ici dès que ta montre les envoie à Garmin.Connecter Garmin'
        )
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Connecter Garmin' }))
        .toHaveAttribute('href', '/garmin')
      yield* play.expect(filter).toBeAbsent()
    }).pipe(over(serverOf([])))
  )

  test.effect('waits for the activities', () =>
    Effect.gen(function* () {
      const play = yield* pageAt()
      yield* play.expect(Locator.text('Chargement…')).toExist()
      yield* play.expect(filter).toBeAbsent()
    }).pipe(
      over(
        apiOf({
          Activities: () => Effect.never,
          Runs: () => Effect.succeed(runsOn(TODAY)),
        }).pipe(Layer.provideMerge(TestHost.layer()))
      )
    )
  )

  test.effect('says when the activities do not load', () =>
    Effect.gen(function* () {
      const play = yield* pageAt()
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('Les séances ne se chargent pas.')
    }).pipe(
      over(
        apiOf({
          Activities: () =>
            Effect.fail(new Refused({ status: 500, message: 'The server could not answer.' })),
          Runs: () => Effect.succeed(runsOn(TODAY)),
        }).pipe(Layer.provideMerge(TestHost.layer()))
      )
    )
  )

  test.effect('lists the sessions without the week when today is not known', () =>
    Effect.gen(function* () {
      const play = yield* pageAt()
      yield* play.expect(lead).toHaveText('5 séances.')
      yield* play.expect(Locator.className('session-week')).toBeAbsent()
      // The newest session's day stands for today
      yield* play.expect(rows).toHaveCount(4)
    }).pipe(
      over(
        apiOf({
          Activities: () => Effect.succeed({ activities: all, sports }),
          Runs: () => Effect.fail(new Refused({ status: 500, message: 'boom' })),
        }).pipe(Layer.provideMerge(TestHost.layer()))
      )
    )
  )

  test.effect('hydrates what the server rendered', () =>
    Effect.gen(function* () {
      const result = yield* ssr(ActivitiesPage, {
        route: AppRoute.Activities({ search: { sport: 'running' } }),
      })
      assert.include(result.html, 'Sortie longue')
      assert.notInclude(result.html, '/activities/30')
      assert.include(result.adopted, '/ActivitiesPage')
    }).pipe(over(serverOf(all)))
  )
})
