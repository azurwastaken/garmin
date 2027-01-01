// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Effect, Layer, Array as Arr } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { ActivityView } from '../../api/views.ts'
import type { Feature } from '../../features.ts'
import type { AreaProgress } from '../../races/areas.ts'
import { MapReport, ShowRaceMap } from '../map/race-map.ts'
import type { MapScene } from '../map/race-map.ts'
import { AppRoute } from '../routes.ts'
import { NO_SETS } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import {
  ActivityPage,
  effortsOf,
  exercisesOf,
  sessionLead,
  strengthLead,
  zonesSaid,
} from './activity-page.ts'

// An activity's page on a test host: its states, the flat route without the races, the 3D map
// and its area's download with them, and the cursor the charts and the map share. The map itself
// never runs: the test reports for it.

type Activity = NonNullable<ActivityView>

const route = AppRoute.Activity({ params: { id: '31' } })

// A made-up run: six minutes, a track point every 40 s and 150 m, climbing 5 m a point
const track: Activity['track'] = Array.from(
  { length: 9 },
  (_, i) => [2.35 + i * 0.001, 48.85, 200 + i * 5, i * 150, i * 40] as const
)

const minutes: Activity['minutes'] = Array.from({ length: 6 }, (_, minute) => ({
  minute,
  hr: 130 + minute * 4,
  pace_s: 330 - minute * 2,
  speed_kmh: 10.9 + minute * 0.1,
  alt: 200 + minute * 7,
  cadence: 170,
}))

const AWS: NonNullable<Activity['dem']> = {
  area: null,
  tiles: 'https://tiles.test/{z}/{x}/{y}.png',
  minzoom: 0,
  maxzoom: 12,
  attribution: 'AWS',
  bounds: null,
}

const IGN: NonNullable<Activity['dem']> = {
  area: 'activity-31',
  tiles: '/terrain/activity-31/{z}/{x}/{y}.png',
  minzoom: 8,
  maxzoom: 16,
  attribution: '© IGN',
  bounds: [2, 48, 3, 49],
}

const PHOTOS: NonNullable<Activity['ortho']> = {
  area: 'activity-31',
  tiles: '/ortho/activity-31/{z}/{x}/{y}.jpg',
  minzoom: 10,
  maxzoom: 17,
  attribution: '© IGN',
  bounds: [2, 48, 3, 49],
}

const run: Activity = {
  id: 31,
  day: '2026-03-14',
  start_local: '2026-03-14T08:47:00',
  name: 'Sortie longue',
  sport: 'trail_running',
  on_foot: true,
  distance_km: 12.34,
  moving_s: 4000,
  elapsed_s: 4200,
  pace_s: 324,
  speed_kmh: 11.1,
  avg_hr: 148,
  max_hr: 171,
  ascent_m: 310,
  descent_m: 305,
  cadence: 172,
  ground_contact_ms: 251,
  vertical_oscillation_cm: 8.9,
  vertical_ratio_pct: 8.2,
  step_length_m: 1.08,
  avg_power: null,
  calories: 820,
  training_load: 95,
  aerobic_te: 3.1,
  anaerobic_te: 0.4,
  te_label: null,
  vo2max: 54,
  rpe: 6,
  workout_name: 'Seuil 3x10',
  gear: 'Speedgoat 6',
  device: 'Forerunner',
  decoupling_pct: 3.2,
  zones: { z1_s: 600, z2_s: 1800, z3_s: 900, z4_s: 600, z5_s: 100 },
  route: [
    [48.85, 2.35],
    [48.851, 2.354],
    [48.85, 2.358],
  ],
  track,
  bounds: [2.35, 48.85, 2.358, 48.85],
  minutes,
  splits: [
    {
      km: 1,
      distance_km: 1,
      time: '5:20',
      pace: '5:20',
      avg_hr: 140,
      max_hr: 150,
      cadence: 170,
      ground_contact_ms: 252,
      vertical_oscillation_cm: 8.9,
      vertical_ratio_pct: 8.3,
      step_length_m: 1.07,
      ascent_m: 20,
      descent_m: 5,
    },
    {
      km: 2,
      distance_km: 0.34,
      time: '1:50',
      pace: '5:24',
      avg_hr: 150,
      max_hr: 160,
      cadence: null,
      ground_contact_ms: null,
      vertical_oscillation_cm: null,
      vertical_ratio_pct: null,
      step_length_m: null,
      ascent_m: 3,
      descent_m: 12,
    },
  ],
  laps: [
    {
      lap: 1,
      distance_m: 1000,
      moving_s: 320,
      pace_s: 320,
      speed_kmh: 11.2,
      avg_hr: 140,
      max_hr: 150,
      cadence: 170,
      ascent_m: 20,
      intensity: 'warmup',
    },
    {
      lap: 2,
      distance_m: null,
      moving_s: 110,
      pace_s: null,
      speed_kmh: null,
      avg_hr: null,
      max_hr: null,
      cadence: null,
      ascent_m: null,
      intensity: 'tempo',
    },
  ],
  dem: IGN,
  ortho: PHOTOS,
}

// A ride: a speed instead of a pace, no altitude, no zones, no name
const ride: Activity = {
  ...run,
  name: null,
  sport: 'road_biking',
  on_foot: false,
  elapsed_s: 4030,
  speed_kmh: 27.4,
  cadence: 84,
  ground_contact_ms: null,
  vertical_oscillation_cm: null,
  vertical_ratio_pct: null,
  step_length_m: null,
  avg_power: 185,
  rpe: null,
  workout_name: null,
  gear: null,
  decoupling_pct: null,
  zones: null,
  minutes: Arr.map(minutes, (minute) => ({ ...minute, alt: null, hr: null })),
}

// The scene the page's map is given, but for `changes`
const scene = (changes: Partial<MapScene> = {}): MapScene => ({
  track,
  bounds: [2.35, 48.85, 2.358, 48.85],
  cuts: [],
  marks: [],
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

// The page over the parts that are on. No Area call is answered: asking for one is a defect
// unless the test says how.
const hostOf = (
  features: ReadonlyArray<Feature>,
  answer: Effect.Effect<ActivityView, Refused>,
  asked: Array<number> = []
) =>
  apiOf({
    Settings: () => Effect.succeed({ theme: 'classic' as const, features }),
    Activity: ({ id }) => {
      asked.push(id)
      return answer
    },
  }).pipe(Layer.provideMerge(TestHost.layer()))

const chart = (title: string) =>
  HtmlLocator.role('img', { name: `${title} : flèches gauche et droite pour lire les valeurs` })
const flatRoute = (name: string) => HtmlLocator.role('img', { name: `Tracé de ${name}` })
const heading = (name: string) => HtmlLocator.role('heading', { name })
// A row of a folded table
const row = (name: RegExp) => HtmlLocator.role('row', { name, hidden: true })
const readout = Locator.className('hud-readout')
const crosshair = Locator.className('crosshair')
const tooltip = Locator.className('tooltip')
const map = Locator.className('race-map')
const see3d = HtmlLocator.role('button', { name: 'Voir en 3D' })
const zones = HtmlLocator.role('group', { name: 'Temps par zone de FC' })

describe('ActivityPage', () => {
  test.effect('shows the loading line until the activity arrives', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ActivityPage, { route })
      assert.strictEqual(play.root.head().title, 'Séance')
      yield* play.expect(Locator.text('Chargement…')).toHaveAttribute('class', 'muted')
    }).pipe(over(hostOf([], Effect.never)))
  )

  test.effect('says so when the activity does not load', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ActivityPage, { route })
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('L’activité ne se charge pas.')
    }).pipe(over(hostOf([], Effect.fail(new Refused({ status: 500, message: 'boom' })))))
  )

  test.effect('says so when there is no activity of that id', () => {
    const asked: Array<number> = []
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ActivityPage, { route })
      yield* play.expect(heading('Séance introuvable')).toExist()
      yield* play
        .expect(Locator.className('note'))
        .toHaveText('Elle n’est pas (encore) en base. Retour aux séances')
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Retour aux séances' }))
        .toHaveAttribute('href', '/activities')
      assert.deepStrictEqual(asked, [31])
      assert.strictEqual(play.root.head().title, 'Séance')
    }).pipe(over(hostOf([], Effect.succeed(null), asked)))
  })

  for (const id of ['0', '99999999999999999999']) {
    test.effect(`asks nothing for an address that cannot be an activity: ${id}`, () => {
      const asked: Array<number> = []
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(ActivityPage, {
          route: AppRoute.Activity({ params: { id } }),
        })
        yield* play.expect(heading('Séance introuvable')).toExist()
        assert.deepStrictEqual(asked, [])
      }).pipe(over(hostOf([], Effect.succeed(run), asked)))
    })
  }

  test.effect('says what the session was, then its figure, and folds the rest', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ActivityPage, { route })
      assert.strictEqual(play.root.head().title, 'Sortie longue')
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Séances' }))
        .toHaveAttributes({ href: '/activities', class: 'back' })
      yield* play.expect(heading('Sortie longue')).toExist()
      yield* play
        .expect(Locator.className('kicker'))
        .toHaveText('Trail, samedi 14 mars 2026 à 08:47')
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText(
          'Une sortie soutenue, 27 min au-dessus de l’endurance. Ton cœur est resté stable d’une moitié à l’autre.'
        )
      yield* play.expect(Locator.className('hero')).toHaveText('12,34km')
      yield* play
        .expect(
          Locator.className('facts').pipe(Locator.inside(Locator.className('session-figure')))
        )
        .toHaveText('Durée1:06:40Allure5:24/kmFC moyenne148bpmD+310m')
      yield* play
        .expect(Locator.className('facts').pipe(Locator.inside(Locator.className('session-more'))))
        .toHaveText(
          'Pauses comprises1:10:00FC max171bpmD−305mCadence172pas/minContact au sol251msOscillation verticale8,9cmRapport vertical8,2%Longueur de pas1,08mCharge95Effet aérobie / anaérobie3,1 / 0,4Découplage allure/FC3,2%Effort ressenti6/ 10Calories820kcal'
        )
      yield* play
        .expect(Locator.className('session-about'))
        .toHaveText('Séance prévueSeuil 3x10MatérielSpeedgoat 6MontreForerunner')
      yield* play
        .expect(Locator.text('Le découplage dit de combien la vitesse par battement baisse'))
        .toHaveAttribute('class', 'note muted')
      yield* play
        .expect(Locator.text('mesurés au poignet et suivent la vitesse'))
        .toHaveAttribute('class', 'note muted')
      yield* play
        .expect(Locator.className('session-zones-said'))
        .toHaveText('40 min facile, 15 min au tempo, 12 min au seuil et au-delà.')

      // Folded until asked for
      yield* play.expect(heading('Kilomètre par kilomètre')).toExist()
      yield* play
        .expect(row(/^km Temps Allure/u))
        .toHaveText('kmTempsAllureFC moy.FC maxCadenceD+ / D−')
      yield* play.expect(row(/^1 5:20/u)).toHaveText('15:205:2014015017020 / 5')
      // The last kilometre is partial
      yield* play.expect(row(/^2 \(0,34 km\)/u)).toHaveText('2 (0,34 km)1:505:24150160–3 / 12')

      yield* play.expect(heading('Les 2 tours')).toExist()
      yield* play
        .expect(row(/^Tour Type/u))
        .toHaveText('TourTypeDistanceTempsAllureFC moy.FC maxD+')
      yield* play.expect(row(/^1 échauffement/u)).toHaveText('1échauffement1 km5:205:2014015020')
      // A kind of lap without a French name keeps Garmin's
      yield* play.expect(row(/^2 tempo/u)).toHaveText('2tempo–1:50––––')
    }).pipe(over(hostOf([], Effect.succeed(run))))
  )

  test.effect('draws the route flat without the races, and asks for no area', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ActivityPage, { route })
      yield* play.expect(heading('Tracé')).toExist()
      yield* play.expect(flatRoute('Sortie longue')).toExist()
      yield* play.expect(zones).toExist()
      // Nothing of the 3D map: no map, no offer, no readout
      yield* play.expect(map).toBeAbsent()
      yield* play.expect(see3d).toBeAbsent()
      yield* play.expect(heading('Tracé en 3D')).toBeAbsent()
      yield* play.expect(readout).toBeAbsent()
      yield* play.expect(Locator.className('race-area')).toBeAbsent()
      // The charts' cursor marks its place on the flat route too
      yield* play.expect(Locator.className('route-cursor')).toBeAbsent()
      yield* play.focus(chart('Allure'))
      yield* play.press('Home')
      yield* play.expect(Locator.className('route-cursor')).toExist()
      // The run is outside every local area: with the races on, the page would ask about its
      // area, and this host answers no such call
    }).pipe(over(hostOf([], Effect.succeed({ ...run, dem: AWS, ortho: null }))))
  )

  test.effect('shares one crosshair between the minute charts', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ActivityPage, { route })
      yield* play.expect(heading('Au fil de la sortie')).toExist()
      yield* play.expect(heading('Allure min/km, plus haut plus rapide')).toExist()
      yield* play.expect(heading('Cœur bpm')).toExist()
      yield* play.expect(heading('Altitude m')).toExist()
      yield* play.expect(chart('Allure')).toHaveAttribute('viewBox', /^0 0 \d+ 130$/u)
      yield* play.expect(chart('Altitude')).toHaveAttribute('viewBox', /^0 0 \d+ 110$/u)
      yield* play.expect(crosshair).toBeAbsent()

      yield* play.focus(chart('FC'))
      yield* play.press('Home')
      yield* play.press('ArrowRight')
      yield* play.expect(crosshair).toHaveCount(3)
      yield* play
        .expect(tooltip.pipe(Locator.inside(Locator.className('stack-charts'))))
        .toHaveCount(3)
      yield* play.expect(Locator.text('1 min : 5:28')).toExist()
      yield* play.expect(Locator.text('1 min : 134')).toExist()
      yield* play.expect(Locator.text('1 min : 207')).toExist()
      yield* play.blur(chart('FC'))
      yield* play.expect(crosshair).toBeAbsent()
    }).pipe(over(hostOf([], Effect.succeed(run))))
  )

  test.effect.each(['trail_running', 'ultra_run'])(
    'leaves out of a run’s pace a minute slower than 15 min/km: %s',
    (sport) =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(ActivityPage, { route })
        yield* play.focus(chart('FC'))
        yield* play.press('Home')
        yield* play.press('ArrowRight')
        yield* play.expect(Locator.text('1 min : 134')).toExist()
        yield* play.expect(Locator.text('1 min : 16:40')).toBeAbsent()
        yield* play.blur(chart('FC'))
      }).pipe(
        over(
          hostOf(
            [],
            Effect.succeed({
              ...run,
              sport,
              minutes: Arr.map(minutes, (m) => (m.minute === 1 ? { ...m, pace_s: 1000 } : m)),
            })
          )
        )
      )
  )

  test.effect('shows a ride with a speed, and only the charts it has data for', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ActivityPage, { route })
      assert.strictEqual(play.root.head().title, 'Séance')
      // Every session goes back to the one list of them
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Séances' }))
        .toHaveAttribute('href', '/activities')
      yield* play.expect(heading('Vélo route')).toExist()
      yield* play
        .expect(Locator.className('kicker'))
        .toHaveText('Vélo route, samedi 14 mars 2026 à 08:47')
      // No zones: the figures say it
      yield* play.expect(Locator.className('lead')).toHaveText('12,3 km en 1 h 07, à 27,4 km/h.')
      yield* play
        .expect(
          Locator.className('facts').pipe(Locator.inside(Locator.className('session-figure')))
        )
        .toHaveText('Durée1:06:40Vitesse27,4km/hFC moyenne148bpmD+310m')
      yield* play
        .expect(Locator.className('facts').pipe(Locator.inside(Locator.className('session-more'))))
        .toHaveText(
          'FC max171bpmD−305mCadence84tr/minPuissance185WCharge95Effet aérobie / anaérobie3,1 / 0,4Calories820kcal'
        )
      yield* play.expect(Locator.className('session-about')).toHaveText('MontreForerunner')
      yield* play.expect(Locator.text('mesurés au poignet et suivent la vitesse')).toBeAbsent()
      yield* play.expect(flatRoute('l’activité')).toExist()
      // No card for zones the watch did not send
      yield* play.expect(heading('Intensité')).toBeAbsent()
      yield* play.expect(heading('Vitesse km/h')).toExist()
      yield* play.expect(chart('Vitesse')).toExist()
      yield* play.expect(chart('Allure')).toBeAbsent()
      yield* play.expect(chart('FC')).toBeAbsent()
      yield* play.expect(chart('Altitude')).toBeAbsent()
      // The kilometres are a runner's; the laps give a speed
      yield* play.expect(heading('Kilomètre par kilomètre')).toBeAbsent()
      yield* play.expect(heading('Les 2 tours')).toExist()
      yield* play
        .expect(row(/^Tour Type/u))
        .toHaveText('TourTypeDistanceTempsVitesseFC moy.FC maxD+')
      yield* play
        .expect(row(/^1 échauffement/u))
        .toHaveText('1échauffement1 km5:2011,2 km/h14015020')
    }).pipe(over(hostOf([], Effect.succeed(ride))))
  )

  test.effect('stands the route in 3D with the races, where a local area holds it', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ActivityPage, { route })
      yield* play.expect(heading('Tracé en 3D')).toExist()
      yield* play.expectMount(Locator.className('race-map-canvas'), ShowRaceMap(scene()))
      yield* play.expect(map.pipe(Locator.inside(Locator.className('hud-map')))).toExist()
      yield* play.expect(Locator.className('race-map-hint')).toExist()
      yield* play
        .expect(readout)
        .toHaveText('Survole le tracé ou les courbesSuis le tracé ou les courbes du doigt')
      yield* play.expect(readout).toHaveAttribute('aria-live', 'polite')
      // The flat drawing is the page's without the races
      yield* play.expect(flatRoute('Sortie longue')).toBeAbsent()
      yield* play.expect(zones).toExist()
      yield* play.expect(see3d).toBeAbsent()
    }).pipe(over(hostOf(['races'], Effect.succeed(run))))
  )

  test.effect('shares one cursor between the charts and the map', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ActivityPage, { route })
      // A minute of the charts: the map's cursor goes to the track point of its middle
      yield* play.focus(chart('Allure'))
      yield* play.press('Home')
      yield* play.expectMount(ShowRaceMap(scene({ hover: 1 })))
      yield* play.expect(readout).toHaveText('km 0,15 · 205 m · 0:40')
      yield* play.expect(crosshair).toHaveCount(3)
      yield* play.press('End')
      yield* play.expectMount(ShowRaceMap(scene({ hover: 8 })))
      yield* play.expect(readout).toHaveText('km 1,2 · 240 m · 5:20')
      yield* play.blur(chart('Allure'))
      yield* play.expectMount(ShowRaceMap(scene()))
      yield* play
        .expect(readout)
        .toHaveText('Survole le tracé ou les courbesSuis le tracé ou les courbes du doigt')
      yield* play.expect(crosshair).toBeAbsent()

      // A point of the map (its pointer, or its flight): the charts go to its minute
      yield* play.mounted(ShowRaceMap, MapReport.Hovered({ index: 7 }))
      yield* play.expectMount(ShowRaceMap(scene({ hover: 7 })))
      yield* play.expect(readout).toHaveText('km 1,05 · 235 m · 4:40')
      yield* play.expect(crosshair).toHaveCount(3)
      yield* play.expect(Locator.text('4 min : 146')).toExist()
      yield* play.mounted(ShowRaceMap, MapReport.Hovered({ index: null }))
      yield* play.expect(crosshair).toBeAbsent()
      yield* play
        .expect(readout)
        .toHaveText('Survole le tracé ou les courbesSuis le tracé ou les courbes du doigt')
    }).pipe(over(hostOf(['races'], Effect.succeed(run))))
  )

  test.effect('reads a point of the map without an altitude when the watch gave none', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ActivityPage, { route })
      yield* play.mounted(ShowRaceMap, MapReport.Hovered({ index: 4 }))
      yield* play.expect(readout).toHaveText('km 0,6 · 2:40')
    }).pipe(over(hostOf(['races'], Effect.succeed(ride))))
  )

  test.effect('draws no route for an activity without a track', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ActivityPage, { route })
      yield* play.expect(heading('Tracé')).toBeAbsent()
      yield* play.expect(map).toBeAbsent()
      yield* play.expect(see3d).toBeAbsent()
      yield* play.expect(heading('Au fil de la sortie')).toExist()
    }).pipe(
      over(
        hostOf(
          ['races'],
          Effect.succeed({ ...run, route: [], track: [], bounds: null, dem: null, ortho: null })
        )
      )
    )
  )

  test.effect('leaves out the training effect neither half of which was measured', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ActivityPage, { route })
      yield* play.expect(Locator.text('Effet aérobie / anaérobie')).toBeAbsent()
      yield* play.expect(Locator.text('FC max')).toExist()
    }).pipe(
      over(hostOf(['races'], Effect.succeed({ ...run, aerobic_te: null, anaerobic_te: null })))
    )
  )

  test.effect(
    'offers the 3D where no local area holds the route, and downloads it when asked',
    () => {
      const server: {
        activity: Activity
        area: AreaProgress | null
        read: number
        builds: number
      } = { activity: { ...run, dem: AWS, ortho: null }, area: null, read: 0, builds: 0 }
      const progress = (phase: AreaProgress['phase'], done: number, total: number) => ({
        area: 'activity-31',
        phase,
        done,
        total,
        error: null,
      })
      const status = Locator.className('note').pipe(Locator.inside(Locator.className('race-area')))
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(ActivityPage, { route })
        yield* play.expect(heading('Tracé')).toExist()
        yield* play.expect(see3d).toHaveAttributes({ type: 'button', class: 'secondary small' })
        yield* play.expect(flatRoute('Sortie longue')).toExist()
        yield* play
          .expect(status)
          .toHaveText(
            'Pour la 3D, le relief vient d’IGN, qui reçoit la zone de ta sortie (AWS hors de France).'
          )
        // Not a map, nor anything of it, before the visitor asks
        yield* play.expect(map).toBeAbsent()
        assert.strictEqual(server.builds, 0)

        yield* play.click(see3d)
        assert.strictEqual(server.builds, 1)
        yield* play.expect(see3d).toBeDisabled()
        yield* play.expect(status).toHaveText('En attente d’un autre téléchargement…')

        server.area = progress('relief', 8, 32)
        yield* TestClock.adjust('2 seconds')
        yield* play.expect(status).toHaveText('Relief IGN · 8 / 32 tuiles')
        yield* play.expect(map).toBeAbsent()

        // Done: the activity is read again, its map on the area's own tiles
        server.area = progress('done', 64, 64)
        server.activity = run
        yield* TestClock.adjust('2 seconds')
        yield* play.expect(heading('Tracé en 3D')).toExist()
        yield* play.expectMount(ShowRaceMap(scene()))
        yield* play.expect(see3d).toBeAbsent()
        yield* play.expect(flatRoute('Sortie longue')).toBeAbsent()
        assert.isAtLeast(server.read, 2)
      }).pipe(
        over(
          apiOf({
            Settings: () => Effect.succeed({ theme: 'classic' as const, features: ['races'] }),
            Activity: () => {
              server.read += 1
              return Effect.succeed(server.activity)
            },
            Area: (payload) => {
              assert.deepStrictEqual(payload, { target: { activity: 31 } })
              return Effect.succeed(server.area)
            },
            BuildArea: (payload) => {
              assert.deepStrictEqual(payload, { target: { activity: 31 } })
              server.builds += 1
              server.area = progress('queued', 0, 0)
              return Effect.succeed(server.area)
            },
          }).pipe(Layer.provideMerge(TestHost.layer()))
        )
      )
    }
  )

  test.effect('renders on the server without the map’s code: its place with the races only', () =>
    Effect.gen(function* () {
      const result = yield* ssr(ActivityPage, { route })
      assert.include(result.html, 'Sortie longue')
      assert.include(result.html, 'Tracé en 3D')
      assert.include(result.html, 'class="race-map-canvas"')
    }).pipe(over(hostOf(['races'], Effect.succeed(run))))
  )

  test.effect('renders on the server with the flat route when the races are off', () =>
    Effect.gen(function* () {
      const result = yield* ssr(ActivityPage, { route })
      assert.include(result.html, 'Tracé de Sortie longue')
      assert.notInclude(result.html, 'race-map')
      assert.notInclude(result.html, 'Tracé en 3D')
    }).pipe(over(hostOf([], Effect.succeed(run))))
  )
})

describe('the sentences of a session', () => {
  const lap = (
    n: number,
    intensity: string | null,
    rest: Partial<Activity['laps'][number]> = {}
  ) => ({
    lap: n,
    distance_m: 1000,
    moving_s: 240,
    pace_s: 240,
    speed_kmh: 15,
    avg_hr: 170,
    max_hr: 175,
    cadence: 180,
    ascent_m: 0,
    intensity,
    ...rest,
  })

  test.effect('calls a session easy, hard or sustained from its zones', () =>
    Effect.sync(() => {
      assert.strictEqual(
        sessionLead({
          ...run,
          moving_s: 3480,
          decoupling_pct: null,
          ascent_m: 0,
          zones: { z1_s: 600, z2_s: 2520, z3_s: 360, z4_s: 0, z5_s: 0 },
        }),
        'Une sortie facile, 52 des 58 minutes en endurance.'
      )
      // The whole is the session's time, not the zones', which may cover less of it
      const under = {
        ...run,
        moving_s: 3480,
        decoupling_pct: null,
        ascent_m: 0,
        zones: { z1_s: 600, z2_s: 2100, z3_s: 0, z4_s: 0, z5_s: 0 },
      }
      assert.strictEqual(sessionLead(under), 'Une sortie facile, 45 des 58 minutes en endurance.')
      assert.strictEqual(
        sessionLead({ ...under, moving_s: null }),
        'Une sortie facile, 45 min en endurance.'
      )
      // Garmin counts the zones over the pauses too: never more minutes in endurance than in all
      assert.strictEqual(
        sessionLead({
          ...under,
          moving_s: 3310,
          zones: { z1_s: 900, z2_s: 2550, z3_s: 0, z4_s: 0, z5_s: 0 },
        }),
        'Une sortie facile, entièrement en endurance.'
      )
      assert.strictEqual(
        sessionLead({
          ...run,
          moving_s: 7500,
          decoupling_pct: null,
          ascent_m: 0,
          zones: { z1_s: 1200, z2_s: 4800, z3_s: 1500, z4_s: 0, z5_s: 0 },
        }),
        'Une sortie facile, 1 h 40 sur 2 h 05 en endurance.'
      )
      assert.strictEqual(
        sessionLead({
          ...run,
          decoupling_pct: null,
          ascent_m: 0,
          zones: { z1_s: 600, z2_s: 1200, z3_s: 600, z4_s: 900, z5_s: 300 },
        }),
        'Une sortie dure, 20 min au seuil ou au-delà.'
      )
    })
  )

  test.effect('says the figures without zones, the sport without a distance', () =>
    Effect.sync(() => {
      assert.strictEqual(sessionLead(ride), '12,3 km en 1 h 07, à 27,4 km/h.')
      assert.strictEqual(
        sessionLead({ ...ride, sport: 'yoga', distance_km: null, laps: [] }),
        'Une séance de yoga.'
      )
      assert.strictEqual(sessionLead({ ...ride, moving_s: null, laps: [] }), '')
    })
  )

  test.effect('says nothing of endurance for a strength session', () =>
    Effect.sync(() => {
      const strength = {
        ...ride,
        sport: 'strength_training',
        distance_km: null,
        moving_s: 3300,
        rpe: 7,
        decoupling_pct: 2,
        zones: { z1_s: 600, z2_s: 120, z3_s: 0, z4_s: 0, z5_s: 0 },
        laps: [lap(1, 'active'), lap(2, 'rest'), lap(3, 'active')],
      }
      assert.strictEqual(
        sessionLead(strength),
        'Une séance de renfo de 55 min, effort ressenti 7 sur 10.'
      )
      assert.strictEqual(
        sessionLead({ ...strength, moving_s: null, rpe: null }),
        'Une séance de renfo.'
      )
      // Its exercises counted once they are known, their sets on their own card
      assert.strictEqual(
        strengthLead(strength, 5),
        '5 exercices en 55 min, effort ressenti 7 sur 10.'
      )
      assert.strictEqual(strengthLead({ ...strength, moving_s: null, rpe: null }, 1), '1 exercice.')
    })
  )

  test.effect('adds the efforts, else the heart’s drift, else the climb', () =>
    Effect.sync(() => {
      const intervals = [
        lap(1, 'warmup', { distance_m: 2000, moving_s: 660 }),
        lap(2, 'active', { distance_m: 1000, moving_s: 230 }),
        lap(3, 'recovery'),
        lap(4, 'active', { distance_m: 1000, moving_s: 250 }),
      ]
      const easy = { ...run, zones: null, moving_s: 3600, distance_km: 10, pace_s: 360 }
      assert.strictEqual(
        sessionLead({ ...easy, laps: intervals }),
        '10 km en 1 h 00, à 6:00 /km. 2 efforts, à 4:00 /km en moyenne.'
      )
      assert.strictEqual(
        sessionLead({ ...easy, decoupling_pct: 7.2 }),
        '10 km en 1 h 00, à 6:00 /km. Ton cœur a monté à effort égal en seconde moitié (dérive de 7,2 %), souvent la fatigue ou la chaleur.'
      )
      assert.strictEqual(
        sessionLead({ ...easy, decoupling_pct: null }),
        '10 km en 1 h 00, à 6:00 /km. 310 m de montée.'
      )
      assert.strictEqual(
        sessionLead({ ...easy, decoupling_pct: null, ascent_m: 120 }),
        '10 km en 1 h 00, à 6:00 /km.'
      )
    })
  )

  test.effect('finds the efforts: the laps of intervals, or the active ones parted by rests', () =>
    Effect.sync(() => {
      assert.deepStrictEqual(
        Arr.map(effortsOf([lap(1, 'active'), lap(2, 'rest'), lap(3, 'active')]), (l) => l.lap),
        [1, 3]
      )
      assert.deepStrictEqual(
        Arr.map(
          effortsOf([lap(1, 'warmup'), lap(2, 'interval'), lap(3, 'cooldown')]),
          (l) => l.lap
        ),
        [2]
      )
      // Laps all of effort are a steady run, not intervals
      assert.deepStrictEqual(effortsOf([lap(1, 'active'), lap(2, 'active')]), [])
    })
  )

  test.effect('says the zones in three, leaving out what lasted under half a minute', () =>
    Effect.sync(() => {
      assert.strictEqual(
        zonesSaid({ z1_s: 600, z2_s: 2520, z3_s: 240, z4_s: 120, z5_s: 0 }),
        '52 min facile, 4 min au tempo, 2 min au seuil et au-delà.'
      )
      assert.strictEqual(
        zonesSaid({ z1_s: 0, z2_s: 3000, z3_s: 20, z4_s: 0, z5_s: 0 }),
        '50 min facile.'
      )
      assert.strictEqual(zonesSaid({ z1_s: 0, z2_s: 0, z3_s: 0, z4_s: 0, z5_s: 0 }), null)
    })
  )

  test.effect('reads a strength session’s exercises from the watch, else from the logbook', () =>
    Effect.sync(() => {
      const logged = [
        {
          time: '2026-03-14T18:00:00.000Z',
          day: '2026-03-14',
          title: 'Séance A',
          minutes: 41,
          source: 'program' as const,
          exercises: [{ name: 'Fente bulgare', summary: '3 × 10 à 12 kg par côté' }],
          volume_kg: 720,
        },
      ]
      const history = {
        target: 2,
        weeks: [],
        sets: NO_SETS,
        total: 2,
        progressions: [
          {
            key: 'PLANK/SIDE_PLANK',
            name: 'Gainage latéral',
            points: [
              {
                day: '2026-03-10',
                activity_id: 30,
                sets: 2,
                reps: 0,
                top_kg: null,
                e1rm_kg: null,
                volume_kg: 0,
                seconds: 60,
              },
            ],
          },
          {
            key: 'SQUAT/GOBLET_SQUAT',
            name: 'Squat gobelet',
            points: [
              {
                day: '2026-03-10',
                activity_id: 30,
                sets: 3,
                reps: 30,
                top_kg: 16,
                e1rm_kg: 20,
                volume_kg: 480,
                seconds: 0,
              },
            ],
          },
        ],
        last: {
          activity: { id: 31, day: '2026-03-14', name: 'Renfo', workout_name: null, minutes: 40 },
          exercises: [
            {
              key: null,
              name: 'Fente bulgare',
              summary: '2 × 10 à 12 kg par côté',
              sets: Arr.map(['left', 'right', 'left', 'right'] as const, (side) => ({
                side,
                reps: 10,
                weight_kg: 12,
                duration_s: 40,
              })),
            },
            {
              key: null,
              name: 'Gainage',
              summary: '30 s',
              sets: [{ side: null, reps: null, weight_kg: null, duration_s: 30 }],
            },
          ],
        },
        logged,
      }
      assert.deepStrictEqual(exercisesOf({ history, logged }, 31, '2026-03-14'), {
        from: 'watch',
        exercises: [
          { name: 'Fente bulgare', summary: '2 × 10 à 12 kg par côté' },
          { name: 'Gainage', summary: '30 s' },
        ],
      })
      assert.deepStrictEqual(exercisesOf({ history, logged }, 30, '2026-03-10'), {
        from: 'watch',
        exercises: [
          { name: 'Gainage latéral', summary: '2 séries, 60 s' },
          { name: 'Squat gobelet', summary: '3 séries, 30 répétitions, jusqu’à 16 kg' },
        ],
      })
      const notOnTheWatch = { ...history, last: null, progressions: [] }
      assert.deepStrictEqual(exercisesOf({ history: notOnTheWatch, logged }, 31, '2026-03-14'), {
        from: 'log',
        exercises: [{ name: 'Fente bulgare', summary: '3 × 10 à 12 kg par côté' }],
      })
      assert.deepStrictEqual(
        exercisesOf({ history: notOnTheWatch, logged }, 29, '2026-03-12').exercises,
        []
      )
    })
  )
})
