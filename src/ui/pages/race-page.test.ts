// @vitest-environment happy-dom
// The rows read as one text, their cells joined: cspell:words Montéekm Descentekm Refugekm Barrièrekm Colkm Arrivéekm
import { assert, describe, it as test } from '@effect/vitest'
import { Effect, Layer, Array as Arr } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { RaceView } from '../../api/views.ts'
import { unbroken } from '../../format.ts'
import type { AreaProgress } from '../../races/areas.ts'
import { HHMMSchema } from '../../races/race.ts'
import { SlugSchema } from '../../races/slug.ts'
import { MapReport, ShowRaceMap } from '../map/race-map.ts'
import type { MapScene } from '../map/race-map.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

import { RacePage } from './race-page.ts'

// The neighbours of a row read as one text
// cspell:words Montéekm Descentekm Refugekm Barrièrekm Colkm Arrivéekm

// A race's page on a test host: its states, its plan, the cursor its map and its profile share,
// and the download of its map area. The map itself never runs: the test reports for it.

type Race = NonNullable<RaceView>

const slug = SlugSchema.make('trail-des-cretes-2027')
const route = AppRoute.Race({ params: { slug } })

// A made-up course: ten points 1 050 m apart, up to 1 400 m then down, 8 min a point
const ALTITUDES = [1000, 1100, 1200, 1300, 1400, 1300, 1200, 1100, 1000, 950]
const track: Race['track'] = Arr.map(
  ALTITUDES,
  (altitude, i) => [6.1 + i * 0.01, 45.5, altitude, i * 1050, i * 480] as const
)

const AWS: Race['dem'] = {
  area: null,
  tiles: 'https://tiles.test/{z}/{x}/{y}.png',
  minzoom: 0,
  maxzoom: 12,
  attribution: 'AWS',
  bounds: null,
}

const IGN: Race['dem'] = {
  area: 'trail-des-cretes-2027',
  tiles: '/terrain/trail-des-cretes-2027/{z}/{x}/{y}.png',
  minzoom: 8,
  maxzoom: 16,
  attribution: '© IGN',
  bounds: [6, 45, 7, 46],
}

const PHOTOS: NonNullable<Race['ortho']> = {
  area: 'trail-des-cretes-2027',
  tiles: '/ortho/trail-des-cretes-2027/{z}/{x}/{y}.jpg',
  minzoom: 10,
  maxzoom: 17,
  attribution: '© IGN',
  bounds: [6, 45, 7, 46],
}

const view: Race['view'] = {
  slug,
  name: 'Trail des Crêtes',
  date: '2027-03-21',
  km: 9.5,
  d_plus: 400,
  d_minus: 450,
  km_effort: 13.4,
  planned: true,
  facts: {
    name: 'Trail des Crêtes',
    date: '2027-03-21',
    start_time: HHMMSchema.make('08:00'),
    aid_stations: [{ km: 4.2, name: 'Refuge', offers: 'eau, coca' }],
    cutoffs: [
      { km: 4.2, time: HHMMSchema.make('09:30') },
      { km: 8.4, time: HHMMSchema.make('09:15'), name: 'Col' },
    ],
    elevation: { source: 'gpx' },
  },
  ele_min: 950,
  ele_max: 1400,
  segments: [
    {
      index: 1,
      kind: 'climb',
      from_km: 0,
      to_km: 4.2,
      km: 4.2,
      d_plus: 400,
      d_minus: 0,
      grade_pct: 9.5,
      km_effort: 8.2,
      equivalent_km: 7.1,
      plan: {
        segment: 1,
        from_km: 0,
        to_km: 4.2,
        pace_s: 480,
        hr: { low: 150, high: 160 },
        fuel: 'un gel au sommet',
        notes: 'marcher les raidillons',
      },
    },
    {
      index: 2,
      kind: 'descent',
      from_km: 4.2,
      to_km: 9.5,
      km: 5.3,
      d_plus: 0,
      d_minus: 450,
      grade_pct: -8.7,
      km_effort: 5.2,
      equivalent_km: 4.6,
      plan: null,
    },
  ],
  fuel: { carbs_g_per_h: 60, gel_carbs_g: 25, water_ml_per_h: 500 },
  gel_every_s: 1500,
  notes: 'Partir prudemment.',
  warnings: ['Plan du segment 3 (km 9–12) : le parcours a changé, non appliqué.'],
  prediction: {
    total_s: 4320,
    reference: {
      id: 12,
      day: '2027-02-14',
      name: 'Sortie longue',
      distance_m: 21_100,
      moving_s: 6300,
      equivalent_m: 23_400,
    },
    segments: [
      {
        index: 1,
        time_s: 1920,
        start_s: 0,
        end_s: 1920,
        clock: { start: '08:00', end: '08:32' },
        gels: 1,
        water_ml: 267,
      },
      { index: 2, time_s: 2400, start_s: 1920, end_s: 4320, clock: null, gels: 2, water_ml: 333 },
    ],
    passings: [
      { kind: 'aid', km: 4.2, name: 'Refuge', offers: 'eau, coca', at_s: 1920, clock: '08:32' },
      {
        kind: 'cutoff',
        km: 4.2,
        name: null,
        at_s: 1920,
        cutoff: HHMMSchema.make('09:30'),
        timing: { clock: '08:32', margin_s: 3480 },
      },
      {
        kind: 'cutoff',
        km: 8.4,
        name: 'Col',
        at_s: 3840,
        cutoff: HHMMSchema.make('09:15'),
        timing: { clock: '09:04', margin_s: 660 },
      },
      {
        kind: 'cutoff',
        km: 9,
        name: 'Arrivée',
        at_s: 4100,
        cutoff: HHMMSchema.make('09:06'),
        timing: { clock: '09:08', margin_s: -120 },
      },
    ],
    gels: [
      { at_s: 1500, km: 3.3 },
      { at_s: 3000, km: 6.6 },
    ],
  },
}

const race: Race = { view, track, dem: IGN, ortho: PHOTOS, bounds: [6.1, 45.5, 6.19, 45.5] }

// The scene the page's map is given, but for `changes`
const scene = (changes: Partial<MapScene> = {}): MapScene => ({
  track,
  bounds: race.bounds,
  cuts: [4],
  marks: [
    { km: 4.2, label: 'Refuge, ferme à 09:30', kind: 'cutoff' },
    { km: 8.4, label: 'Ferme à 09:15', kind: 'cutoff' },
  ],
  dem: IGN,
  ortho: PHOTOS,
  hover: null,
  ground: 'satellite',
  motion: 'still',
  turned: 0,
  flightSteps: 0,
  orbitSteps: 0,
  ...changes,
})

// No Area call is answered: a race on its own area asks for none
const hostOf = (answer: Effect.Effect<RaceView, Refused>) =>
  apiOf({
    Race: (payload) => {
      assert.deepStrictEqual(payload, { slug })
      return answer
    },
  }).pipe(Layer.provideMerge(TestHost.layer()))

const found = hostOf(Effect.succeed(race))

// The plan's rows, folded behind « Segment par segment »
const row = (name: RegExp) => HtmlLocator.role('row', { name, hidden: true })
const readout = Locator.className('hud-readout')
const profile = HtmlLocator.role('img', {
  name: 'Profil du parcours : flèches gauche et droite pour le parcourir',
})
const download = HtmlLocator.role('button', { name: 'Télécharger le relief et les photos IGN' })

// Saturday 26 December 2026, 85 days before the race; the day before it
const TODAY = Date.parse('2026-12-26T09:00:00Z')
const EVE = Date.parse('2027-03-20T09:00:00Z')
const on =
  (at: number) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.andThen(TestClock.setTime(at), effect)
const onTheDay = on(TODAY)

const noPrediction = hostOf(
  Effect.succeed({
    ...race,
    view: {
      ...view,
      facts: { name: view.name, date: view.date, elevation: { source: 'gpx' as const } },
      segments: Arr.map(view.segments, (segment) => ({ ...segment, plan: null })),
      notes: null,
      warnings: [],
      prediction: null,
    },
  })
)

describe('RacePage', () => {
  test.effect('waits for the race', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacePage, { route })
        assert.strictEqual(play.root.head().title, 'Course')
        yield* play.expect(Locator.className('skeleton')).toHaveAttribute('aria-busy', 'true')
        yield* play.expect(Locator.tag('main')).toHaveAttribute('class', 'race-page')
      })
    ).pipe(over(hostOf(Effect.never)))
  )

  test.effect('says so when the race does not load', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacePage, { route })
        yield* play.expect(HtmlLocator.role('alert')).toHaveText('La course ne se charge pas.')
      })
    ).pipe(over(hostOf(Effect.fail(new Refused({ status: 500, message: 'boom' })))))
  )

  test.effect('says so when there is no race of that slug', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacePage, { route })
        yield* play.expect(HtmlLocator.role('heading', { name: 'Course introuvable' })).toExist()
        yield* play
          .expect(HtmlLocator.role('link', { name: 'Courses' }))
          .toHaveAttributes({ href: '/races', class: 'back' })
        yield* play
          .expect(Locator.className('lead'))
          .toHaveText('Pas de course à cette adresse. Elle a peut-être changé de nom ou d’année.')
        assert.strictEqual(play.root.head().title, 'Course')
      })
    ).pipe(over(hostOf(Effect.succeed(null))))
  )

  test.effect('asks nothing for an address that cannot be a race', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacePage, {
          route: AppRoute.Race({ params: { slug: 'Pas Un Slug' } }),
        })
        yield* play.expect(HtmlLocator.role('heading', { name: 'Course introuvable' })).toExist()
        // Any call would be a defect: the test answers none
      })
    ).pipe(over(apiOf({}).pipe(Layer.provideMerge(TestHost.layer()))))
  )

  test.effect('leads with the climb that matters, the countdown and the figures', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacePage, { route })
        assert.strictEqual(play.root.head().title, 'Trail des Crêtes')
        yield* play
          .expect(HtmlLocator.role('link', { name: 'Courses' }))
          .toHaveAttributes({ href: '/races', class: 'back' })
        yield* play.expect(HtmlLocator.role('heading', { name: 'Trail des Crêtes' })).toExist()
        yield* play
          .expect(Locator.className('lead'))
          .toHaveText('Le gros morceau est la montée vers Refuge, 400 m en 4,2 km.')
        yield* play.expect(Locator.className('hero')).toHaveText('85jours')
        yield* play
          .expect(Locator.className('sub').pipe(Locator.inside(Locator.className('race-count'))))
          .toHaveText('dimanche 21 mars 2027, départ 08:00')
        yield* play
          .expect(Locator.className('facts'))
          .toHaveText('Prévision1 h 12Distance9,5 kmMontée400 m−450 m')
        // Not the day yet: the course before the plan
        yield* play.expect(Locator.className('with-pane')).toHaveAttribute('class', 'with-pane')
      })
    ).pipe(over(found))
  )

  test.effect('shows the plan segment by segment, with the predicted times', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacePage, { route })
        yield* play
          .expect(Locator.text(unbroken('D’après « Sortie longue » du dimanche 14 février.')))
          .toHaveAttribute('class', 'sub')
        // Read before the day: folded behind its title and its count
        yield* play
          .expect(Locator.tag('summary').pipe(Locator.inside(Locator.className('race-segments'))))
          .toHaveText('Segment par segment (2)')
        yield* play.expect(HtmlLocator.role('row', { name: /^1 ?Montée/u })).toBeAbsent()
        yield* play
          .expect(Locator.tag('thead').pipe(Locator.inside(Locator.className('race-plan'))))
          .toHaveText('SegmentReliefAllureTempsPassageRavitoNotes')
        const climb = row(/^1 ?Montée/u)
        yield* play.expect(climb).toHaveAttribute('class', 'seg-climb')
        yield* play
          .expect(climb)
          .toHaveText(
            '1Montéekm 0 → 4,2+400 m à 9,5 %8,2 km-effort8:00 /km cible FC 150–16032:0008:321 gel267 mlun gel au sommet, marcher les raidillons'
          )
        yield* play
          .expect(Locator.text('Montée').pipe(Locator.inside(climb)))
          .toHaveAttribute('class', 'hud-kind climb')
        // No plan for the descent: its predicted pace, and no clock, its passage from the start
        yield* play
          .expect(row(/^2 ?Descente/u))
          .toHaveText(
            '2Descentekm 4,2 → 9,5−450 m à 8,7 %5,2 km-effort7:33 /km40:001:12:002 gels333 ml'
          )
        yield* play
          .expect(Locator.tag('td').pipe(Locator.inside(row(/^2 ?Descente/u))))
          .toHaveCount(7)
        yield* play.expect(Locator.className('tip')).toHaveText('Partir prudemment.')
        yield* play
          .expect(Locator.className('race-warnings'))
          .toHaveText('Plan du segment 3 (km 9–12) : le parcours a changé, non appliqué.')
      })
    ).pipe(over(found))
  )

  test.effect('shows the aid stations, the cutoffs with their margin, and the fuelling', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacePage, { route })
        yield* play
          .expect(Locator.tag('li').pipe(Locator.inside(Locator.className('race-passings'))))
          .toHaveCount(3)
        yield* play.expect(Locator.className('race-passings')).toHaveText(
          'Ravitos et barrières' +
            // The cutoff of an aid station is on its row
            'Refugekm 4,2, eau, coca, ferme à 09:3008:3258 min de marge' +
            'Barrière, Colkm 8,4, ferme à 09:1509:0411 min de marge' +
            'Barrière, Arrivéekm 9, ferme à 09:0609:082 min de retard'
        )
        yield* play.expect(Locator.text('58 min de marge')).toHaveAttribute('class', 'status good')
        // Under half an hour of margin, and past the cutoff: said, and coloured
        yield* play.expect(Locator.text('11 min de marge')).toHaveAttribute('class', 'status bad')
        yield* play.expect(Locator.text('2 min de retard')).toHaveAttribute('class', 'status bad')
        yield* play
          .expect(
            Locator.text(
              unbroken(
                '60 g de glucides par heure, soit un gel de 25 g toutes les 25 min. Bois 500\u00A0ml d’eau par heure.'
              )
            )
          )
          .toExist()
        yield* play
          .expect(HtmlLocator.role('list', { name: 'Les gels' }))
          .toHaveText('08:25km 3,308:50km 6,6')
      })
    ).pipe(over(found))
  )

  test.effect('keeps the plan readable without a run to predict from', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacePage, { route })
        yield* play
          .expect(Locator.text('Pas de prévision sans sortie récente. Le plan reste lisible.'))
          .toHaveAttribute('class', 'sub')
        yield* play
          .expect(Locator.className('lead'))
          .toHaveText(
            'Le gros morceau est la côte du km 0, 400 m en 4,2 km. Pas encore de prévision, il faut une sortie de 3 km ou plus dans l’année.'
          )
        yield* play.expect(Locator.className('facts')).toHaveText(/^Prévision–/u)
        yield* play
          .expect(Locator.className('sub').pipe(Locator.inside(Locator.className('race-count'))))
          .toHaveText('dimanche 21 mars 2027')
        yield* play
          .expect(row(/^1 ?Montée/u))
          .toHaveText('1Montéekm 0 → 4,2+400 m à 9,5 %8,2 km-effort––––')
        yield* play.expect(Locator.className('race-passings')).toBeAbsent()
        yield* play.expect(Locator.className('race-fuel')).toBeAbsent()
        yield* play.expect(Locator.className('race-warnings')).toBeAbsent()
        yield* play
          .expect(Locator.tag('p').pipe(Locator.inside(Locator.className('folds'))))
          .toHaveCount(3)
        // No stations nor cutoffs to mark on the map
        yield* play.expectMount(ShowRaceMap(scene({ marks: [] })))
      })
    ).pipe(over(noPrediction))
  )

  test.effect('leads with the start, the plan before the course, the day before', () =>
    on(EVE)(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacePage, { route })
        yield* play
          .expect(Locator.className('lead'))
          .toHaveText('C’est demain. Départ à 08:00. Pars à 8:00 le kilomètre, pas plus vite.')
        yield* play.expect(Locator.className('hero')).toHaveText('08:00départ')
        yield* play
          .expect(Locator.className('sub').pipe(Locator.inside(Locator.className('race-count'))))
          .toHaveText('Demain, dimanche 21 mars')
        yield* play
          .expect(Locator.className('with-pane'))
          .toHaveAttribute('class', 'with-pane race-day')
      })
    ).pipe(over(found))
  )

  test.effect('gives the course to the 3D map, with its segment cuts and its marks', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacePage, { route })
        yield* play.expectMount(Locator.className('race-map-canvas'), ShowRaceMap(scene()))
        yield* play
          .expect(Locator.className('race-map').pipe(Locator.inside(Locator.className('hud-map'))))
          .toExist()
        yield* play
          .expect(Locator.className('race-map-hint'))
          .toHaveText(
            'Glisse avec le clic droit (ou avec Ctrl) pour pivoter et incliner la carte, ou prends Maj et les flèches.Deux doigts déplacent, zooment et tournent la carte, trois doigts l’inclinent. La boussole la remet à plat, le nord en haut.'
          )
        // The climbs the profile numbers, named under it
        yield* play
          .expect(HtmlLocator.role('list', { name: 'Les montées' }))
          .toHaveText('1Montée vers Refugekm 0 → 4,2, +400 m à 10 %')
        yield* play.expect(Locator.className('profile-pin')).toHaveCount(1)
        // On its own area already: no download to offer
        yield* play.expect(download).toBeAbsent()
        yield* play.expect(Locator.className('race-area')).toBeAbsent()
      })
    ).pipe(over(found))
  )

  test.effect('shares one cursor between the map, the profile and the plan', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacePage, { route })
        yield* play
          .expect(readout)
          .toHaveText('Survole le profil ou le tracéSuis le profil ou le tracé du doigt')
        yield* play.expect(readout).toHaveAttribute('aria-live', 'polite')
        yield* play.expect(profile).toHaveAttributes({ viewBox: '0 0 358 172', tabindex: '0' })
        yield* play.expect(Locator.className('crosshair')).toBeAbsent()

        // The map's pointer on the course: the readout and the profile's crosshair follow
        yield* play.mounted(ShowRaceMap, MapReport.Hovered({ index: 6 }))
        yield* play
          .expect(readout)
          .toHaveText('km 6,3 · 1 200 m · segment 2 (descente) · passage 08:48')
        yield* play.expect(Locator.className('crosshair')).toExist()
        yield* play.expectMount(ShowRaceMap(scene({ hover: 6 })))

        yield* play.mounted(ShowRaceMap, MapReport.Hovered({ index: 2 }))
        yield* play
          .expect(readout)
          .toHaveText('km 2,1 · 1 200 m · segment 1 (montée) · passage 08:16')

        // The profile read with the keys, 100 m a step: the map's cursor follows
        yield* play.focus(profile)
        yield* play.press('Home')
        yield* play
          .expect(readout)
          .toHaveText('km 0 · 1 000 m · segment 1 (montée) · passage 08:00')
        yield* play.expectMount(ShowRaceMap(scene({ hover: 0 })))
        yield* play.press('ArrowRight')
        yield* play.expectMount(ShowRaceMap(scene({ hover: 4 })))
        // The last step is the finish
        yield* play.press('End')
        yield* play.expectMount(ShowRaceMap(scene({ hover: 9 })))
        yield* play
          .expect(readout)
          .toHaveText('km 9,45 · 950 m · segment 2 (descente) · passage 09:12')

        yield* play.blur(profile)
        yield* play
          .expect(readout)
          .toHaveText('Survole le profil ou le tracéSuis le profil ou le tracé du doigt')
        yield* play.expectMount(ShowRaceMap(scene()))
      })
    ).pipe(over(found))
  )

  test.effect(
    'downloads the course’s area, quietly under the course, then stands the map on it',
    () => {
      const server: { race: Race; area: AreaProgress | null; races: number; builds: number } = {
        race: { ...race, dem: AWS, ortho: null },
        area: null,
        races: 0,
        builds: 0,
      }
      const progress = (phase: AreaProgress['phase'], done: number, total: number) => ({
        area: 'trail-des-cretes-2027',
        phase,
        done,
        total,
        error: null,
      })
      return onTheDay(
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(RacePage, { route })
          yield* play.expectMount(ShowRaceMap(scene({ dem: AWS, ortho: null, ground: 'relief' })))
          yield* play
            .expect(download)
            .toHaveAttributes({ type: 'button', class: 'secondary small' })
          yield* play
            .expect(Locator.className('note').pipe(Locator.inside(Locator.className('race-area'))))
            .toHaveText(
              'Le relief vient d’AWS, à 30 m. Au mètre et avec les photos, il vient d’IGN, qui reçoit la zone de ta course (AWS hors de France).'
            )
          assert.strictEqual(server.races, 1)

          yield* play.click(download)
          assert.strictEqual(server.builds, 1)
          yield* play.expect(download).toBeDisabled()
          yield* play
            .expect(
              Locator.attr('aria-live', 'polite').pipe(
                Locator.inside(Locator.className('race-area'))
              )
            )
            .toHaveText('En attente d’un autre téléchargement…')

          server.area = progress('photos', 30, 120)
          yield* TestClock.adjust('2 seconds')
          yield* play
            .expect(
              Locator.attr('aria-live', 'polite').pipe(
                Locator.inside(Locator.className('race-area'))
              )
            )
            .toHaveText('Photos IGN · 30 / 120 tuiles')

          // Done: the race is read again, with its own area's tiles and photos
          server.area = progress('done', 120, 120)
          server.race = race
          yield* TestClock.adjust('2 seconds')
          yield* play.expect(download).toBeAbsent()
          yield* play.expect(Locator.className('race-area')).toBeAbsent()
          yield* play.expectMount(ShowRaceMap(scene()))
          assert.isAtLeast(server.races, 2)
        })
      ).pipe(
        over(
          apiOf({
            Race: () => {
              server.races += 1
              return Effect.succeed(server.race)
            },
            Area: (payload) => {
              assert.deepStrictEqual(payload, { target: { race: slug } })
              return Effect.succeed(server.area)
            },
            BuildArea: () => {
              server.builds += 1
              server.area = progress('queued', 0, 0)
              return Effect.succeed(server.area)
            },
          }).pipe(Layer.provideMerge(TestHost.layer()))
        )
      )
    }
  )

  test.effect('renders on the server while its area downloads, without waiting for the end', () =>
    onTheDay(
      Effect.gen(function* () {
        const result = yield* ssr(RacePage, { route })
        assert.include(result.html, 'Relief IGN · 8 / 32 tuiles')
        assert.include(result.html, 'class="race-area-bar"')
        assert.include(result.html, 'class="race-map-canvas"')
      })
    ).pipe(
      over(
        apiOf({
          Race: () => Effect.succeed({ ...race, dem: AWS, ortho: null }),
          Area: () =>
            Effect.succeed({
              area: 'trail-des-cretes-2027',
              phase: 'relief' as const,
              done: 8,
              total: 32,
              error: null,
            }),
        }).pipe(Layer.provideMerge(TestHost.layer()))
      )
    )
  )

  test.effect('renders on the server, the map’s place, the profile and the plan included', () =>
    onTheDay(
      Effect.gen(function* () {
        const result = yield* ssr(RacePage, { route })
        assert.include(result.html, 'Trail des Crêtes')
        assert.include(result.html, 'class="race-map-canvas"')
        assert.include(result.html, 'class="race-profile-drawing"')
        assert.include(result.html, 'Le plan')
        assert.include(result.html, 'Ravitos et barrières')
      })
    ).pipe(over(found))
  )
})
