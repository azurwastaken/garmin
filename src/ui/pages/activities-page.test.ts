// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Effect, Layer, String as Str, Array as Arr } from 'effect'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { ActivitiesView } from '../../api/views.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

import {
  ActivitiesPage,
  daySaid,
  effortOf,
  figuresOf,
  groupTitle,
  periodLead,
  periodStart,
  timeSaid,
} from './activities-page.ts'

// The diary of sessions: what the period holds, its card, the sessions of the period by week or by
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

// A server holding these activities, which answers one sport's when asked
const serverOf = (activities: ReadonlyArray<Activity>) =>
  apiOf({
    Activities: ({ sport }) =>
      Effect.succeed({
        today: TODAY,
        activities: Arr.filter(activities, (row) => sport === null || row.sport === sport),
        sports: activities.length === 0 ? [] : sports,
      }),
  }).pipe(Layer.provideMerge(TestHost.layer()))

const pageAt = (sport?: string) =>
  HtmlPlay.make(ActivitiesPage, {
    route: AppRoute.Activities({ search: sport === undefined ? {} : { sport } }),
  })

const filter = HtmlLocator.role('navigation', { name: 'Choisir un sport' })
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
      assert.strictEqual(daySaid('2025-06-01', TODAY), 'Dimanche 1er juin 2025')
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

  test.effect('says what the period holds, and where its time went', () =>
    Effect.sync(() => {
      const quarter = Arr.take(all, 4)
      assert.strictEqual(
        periodLead(quarter, all, 5, 'quarter', TODAY),
        '4 séances en trois mois, plus de la moitié du temps en course à pied.'
      )
      assert.strictEqual(
        periodLead(Arr.drop(quarter, 2), all, 5, 'quarter', TODAY),
        '2 séances en trois mois, plus de la moitié du temps en vélo.'
      )
      assert.strictEqual(
        periodLead(Arr.drop(quarter, 1), all, 5, 'quarter', TODAY),
        '3 séances en trois mois, le plus de temps en course à pied.'
      )
      assert.strictEqual(
        periodLead(Arr.take(all, 3), all, 5, 'weeks', TODAY),
        '3 séances en quatre semaines, plus de la moitié du temps en course à pied.'
      )
      assert.strictEqual(
        periodLead(
          [...Arr.take(all, 2), ...Arr.take(all, 2), ...Arr.take(Arr.drop(all, 3), 1)],
          all,
          5,
          'all',
          TODAY
        ),
        '5 séances en tout, presque tout le temps en course à pied.'
      )
    })
  )

  test.effect('says one sport’s sessions with their time and the longest', () =>
    Effect.sync(() => {
      const runs = Arr.filter(all, (a) => a.sport === 'running')
      assert.strictEqual(
        periodLead(runs, runs, 5, 'all', TODAY),
        '3 séances de course à pied en tout, 3 h 20, la plus longue 21,1 km.'
      )
      // Without a distance, the longest by its time; alone, no longest
      const strength = activity(13, '2026-02-03T19:00:00', 'strength_training', { moving_s: 2400 })
      const renfo = Arr.filter(all, (a) => a.sport === 'strength_training')
      assert.strictEqual(
        periodLead([strength, ...renfo], [strength, ...renfo], 5, 'quarter', TODAY),
        '2 séances de renfo en trois mois, 1 h 10, la plus longue 40 min.'
      )
      assert.strictEqual(
        periodLead(renfo, [strength, ...renfo], 5, 'quarter', TODAY),
        '1 séance de renfo en trois mois, 30 min.'
      )
    })
  )

  test.effect('says when the last session was, and the first one as such', () =>
    Effect.sync(() => {
      assert.strictEqual(
        periodLead([], Arr.drop(all, 4), 5, 'weeks', TODAY),
        'Aucune séance en quatre semaines. La dernière, dimanche 1er juin 2025.'
      )
      assert.strictEqual(
        periodLead(Arr.take(all, 1), Arr.take(all, 1), 1, 'quarter', TODAY),
        'Ta première séance, hier. Les suivantes s’ajouteront ici.'
      )
      assert.strictEqual(periodLead([], [], 0, 'quarter', TODAY), 'Pas encore de séance.')
    })
  )
})

describe('ActivitiesPage', () => {
  test.effect('says what three months hold, their card, then lists them by week', () =>
    Effect.gen(function* () {
      const play = yield* pageAt()
      assert.strictEqual(play.root.head().title, 'Séances')
      yield* play
        .expect(lead)
        .toHaveText('4 séances en trois mois, plus de la moitié du temps en course à pied.')
      // The week and its twelve weeks are Semaine's
      yield* play.expect(HtmlLocator.role('img', { name: /Heures par semaine/u })).toBeAbsent()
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
      // The period summed up: its time large, the rest small, each sport a way to its sessions
      yield* play.expect(HtmlLocator.role('heading', { name: 'Sur 3 mois' })).toExist()
      yield* play.expect(Locator.className('hero')).toHaveText('4 h 35')
      yield* play
        .expect(Locator.className('facts').pipe(Locator.inside(Locator.className('session-sums'))))
        .toHaveText('Séances4Distance71kmCharge420')
      const share = (name: RegExp) =>
        Locator.inside(Locator.className('sport-shares'), HtmlLocator.role('link', { name }))
      yield* play.expect(share(/^Vélo/u)).toHaveAttribute('href', '/activities?sport=cycling')
      yield* play
        .expect(share(/^Course à pied/u))
        .toHaveAttribute('href', '/activities?sport=running')
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Voir semaine par semaine' }))
        .toHaveAttribute('href', '/semaine')
      // The rows' three bars, named once over the list
      yield* play.expect(Locator.className('effort-key')).toHaveText('Charge, de légère à forte')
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
        .expect(sportLink('Tout'))
        .toHaveAttributes({ href: '/activities', class: 'on', 'aria-current': 'page' })
      yield* play.expect(sportLink('Course à pied')).toHaveAttributes({
        href: '/activities?sport=running',
        class: false,
        'aria-current': false,
      })
      yield* play
        .expect(sportLink('Renfo'))
        .toHaveAttribute('href', '/activities?sport=strength_training')
    }).pipe(over(serverOf(all)))
  )

  test.effect('shows one sport when the URL asks, and another when it changes', () =>
    Effect.gen(function* () {
      const play = yield* pageAt('running')
      yield* play.expect(rows).toHaveCount(2)
      yield* play
        .expect(sportLink('Course à pied'))
        .toHaveAttributes({ class: 'on', 'aria-current': 'page' })
      yield* play
        .expect(sportLink('Tout'))
        .toHaveAttributes({ class: false, 'aria-current': false })
      // What following the Vélo link does: the route's search changes, the page stays
      play.root.setProps({ route: AppRoute.Activities({ search: { sport: 'cycling' } }) })
      yield* play.expect(rows).toHaveCount(1)
      yield* play.expect(lead).toHaveText('1 séance de vélo en trois mois, 1 h 30.')
      // One sport: no shares to choose from
      yield* play.expect(Locator.className('sport-shares')).toBeAbsent()
      yield* play
        .expect(sportLink('Vélo'))
        .toHaveAttributes({ class: 'on', 'aria-current': 'page' })
      yield* play.expect(sportLink('Course à pied')).toHaveAttribute('aria-current', false)
    }).pipe(over(serverOf(all)))
  )

  test.effect('offers all of them when the period holds none', () =>
    Effect.gen(function* () {
      const play = yield* pageAt()
      yield* play.change(period, 'weeks')
      yield* play
        .expect(lead)
        .toHaveText('Aucune séance en quatre semaines. La dernière, dimanche 1er juin 2025.')
      yield* play.click(HtmlLocator.role('button', { name: 'Voir toutes les séances' }))
      yield* play.expect(rows).toHaveCount(1)
      yield* play.expect(period).toHaveValue('all')
      // One session: nothing to rank it against
      yield* play.expect(lead).toHaveText('1 séance de course à pied en tout, 45 min.')
      yield* play.expect(Locator.className('effort-key')).toBeAbsent()
    }).pipe(over(serverOf(Arr.drop(all, 4))))
  )

  test.effect('keeps the sports when the address names one without a session', () =>
    Effect.gen(function* () {
      const play = yield* pageAt('swimming')
      yield* play.expect(lead).toHaveText('Aucune séance de ce sport.')
      yield* play.expect(sportLink('Tout')).toHaveAttribute('href', '/activities')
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
