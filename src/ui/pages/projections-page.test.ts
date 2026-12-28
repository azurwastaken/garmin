// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Effect, Layer, Array as Arr } from 'effect'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { ProjectionsView } from '../../api/views.ts'
import { addDays } from '../../days.ts'
import type { Feature } from '../../features.ts'
import { unbroken } from '../../format.ts'
import type { Slug } from '../../races/slug.ts'
import type { Projection } from '../../vision/trend.ts'
import { apiOf } from '../testing.ts'

import { ProjectionsPage } from './projections-page.ts'

// The neighbours of a row read as one text
// cspell:words longuedim Natationlun

// The /projections page on a test host, over made-up trends: the race's parts only while the races
// part is on, the weight only while the nutrition part is

const TODAY = '2026-12-05'
const RACE = {
  slug: 'marathon-de-paris-2027' as Slug,
  name: 'Marathon de Paris',
  date: addDays(TODAY, 14),
  km: 42.195,
  km_effort: 42.6,
  predicted_s: 12_900,
}

// Twelve weeks from `start`, `step` a week, then two weeks ahead to the race in a band of two steps
// each side
const ahead = (day: string, value: number, step: number) => ({
  day,
  value,
  low: value - 2 * Math.abs(step),
  high: value + 2 * Math.abs(step),
})
const trend = (
  start: number,
  step: number,
  slope: number
): Extract<Projection, { readonly kind: 'trend' }> => ({
  kind: 'trend',
  weeks: Array.from({ length: 12 }, (_, index) => ({
    day: addDays(TODAY, -7 * (11 - index)),
    value: start + step * index,
  })),
  slope,
  slope_low: slope - 1,
  slope_high: slope + 1,
  ahead: [
    ahead(addDays(TODAY, 7), start + step * 12, step),
    ahead(RACE.date, start + step * 13, step),
  ],
})

const viewOf = (over: Partial<ProjectionsView> = {}): ProjectionsView => ({
  today: TODAY,
  race: RACE,
  time: {
    label: 'marathon',
    last: { day: TODAY, value: 13_020 },
    projection: trend(13_500, -40, -45),
  },
  weight: { last: { day: addDays(TODAY, -1), value: 72.4 }, projection: trend(74, -0.2, -0.2) },
  // Garmin's latest prediction for each distance
  predictions: {
    day: TODAY,
    race_5k_s: 1183,
    race_10k_s: 2467,
    race_half_s: 5460,
    race_marathon_s: 13_020,
  },
  load: {
    points: [
      { day: addDays(TODAY, -1), acute: 400, chronic: 380, ratio: 400 / 380, projected: false },
      { day: TODAY, acute: 420, chronic: 400, ratio: 1.05, projected: false },
      { day: addDays(TODAY, 1), acute: 560, chronic: 410, ratio: 1.6, projected: true },
    ],
    planned: [
      { day: addDays(TODAY, 1), name: 'Sortie longue', sport: 'running', load: 140 },
      { day: addDays(TODAY, 2), name: 'Natation', sport: 'lap_swimming', load: null },
    ],
  },
  ...over,
})

const projections = (
  features: ReadonlyArray<Feature>,
  options: { readonly view?: ProjectionsView; readonly calls?: Parameters<typeof apiOf>[0] } = {}
) =>
  apiOf({
    Settings: () => Effect.succeed({ theme: 'classic' as const, features }),
    Projections: () => Effect.succeed(options.view ?? viewOf()),
    ...options.calls,
  }).pipe(Layer.provideMerge(TestHost.layer()))

// A card's facts, each label and value apart
const PART = Locator.make('a fact’s label or value', (root) => {
  const parts = new Set(
    Arr.flatMap(['label', 'value'], (name) => Locator.all(root, Locator.className(name)))
  )
  return Arr.filter(Locator.elements(root), (node) => parts.has(node))
})
const partsOf = (node: Locator.Node | undefined) =>
  node === undefined ? [] : Arr.map(Locator.all(node, PART), (part) => Locator.textOf(part))
const chart = (name: string) =>
  HtmlLocator.role('img', { name: `${name} : flèches gauche et droite pour lire les valeurs` })
const text = (part: string) => Locator.text(part, { exact: false })
const H2 = HtmlLocator.role('heading', { level: 2 })
const textsOf = (nodes: ReadonlyArray<Locator.Node>) =>
  Arr.map(nodes, (node) => Locator.textOf(node))
const lead = Locator.className('lead')

describe('ProjectionsPage', () => {
  test.effect('shows the shape of the page until the projections arrive', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProjectionsPage, {})
      assert.strictEqual(play.root.head().title, 'Projections')
      yield* play.expect(HtmlLocator.role('heading', { name: 'Projections', level: 1 })).toExist()
      yield* play.expect(Locator.className('skeleton')).toHaveText('Chargement…')
    }).pipe(over(projections([], { calls: { Projections: () => Effect.never } })))
  )

  test.effect('says so when they do not load', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProjectionsPage, {})
      yield* play
        .expect(HtmlLocator.role('alert'))
        .toHaveText('Les projections ne se chargent pas.')
    }).pipe(
      over(
        projections([], {
          calls: { Projections: () => Effect.fail(new Refused({ status: 500, message: 'boom' })) },
        })
      )
    )
  )

  test.effect('writes a time under an hour as a watch does', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProjectionsPage, {})
      yield* play.expect(lead).toHaveText(/^Sur route plate, 47:10 aujourd’hui/u)
      yield* play.expect(Locator.className('hero')).toHaveText('47:10')
    }).pipe(
      over(
        projections([], {
          view: viewOf({
            race: { ...RACE, name: '10 km de la ville', km: 10, km_effort: 10.1 },
            time: {
              label: '10 km',
              last: { day: TODAY, value: 2830 },
              projection: trend(2900, -5, -5),
            },
          }),
        })
      )
    )
  )

  test.effect(
    'gives the race’s time, how it moved and where it leads, then the load and the weight',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(ProjectionsPage, {})
        // 160 s better than four weeks before, the 7th of November
        yield* play
          .expect(lead)
          .toHaveText(
            'Sur route plate, 3 h 37 aujourd’hui et 3 h 36 le samedi 19 décembre si ça continue. Sur le parcours de ta course, compte 3 h 35.'
          )
        assert.deepStrictEqual(textsOf(play.root.all(H2)), [
          'Marathon, selon ta montre',
          'Charge et forme',
          'Tes autres distances',
          'Ce qui le ferait bouger',
          'Séances prévues',
          'Poids',
        ])
        yield* play.expect(Locator.className('hero')).toHaveText('3 h 37')
        // The card in the sentence's order: the flat time and how it moved, its band, the course
        assert.deepStrictEqual(
          Arr.map(play.root.all(Locator.className('proj-against')), (node) => Locator.textOf(node)),
          [
            unbroken('Une estimation de Garmin, sur route plate. 3 min de mieux qu’en novembre.'),
            unbroken('Le samedi 19 décembre, entre 3 h 35 et 3 h 38 si ça continue.'),
          ]
        )
        // The course's time is the sentence's: the card only leads to it
        yield* play
          .expect(Locator.className('proj-course'))
          .toHaveText('Voir le parcours de ta course')
        yield* play
          .expect(HtmlLocator.role('link', { name: 'Voir le parcours de ta course' }))
          .toHaveAttribute('href', '/races/marathon-de-paris-2027')
        yield* play.expect(chart('Prédiction Garmin')).toExist()

        // The other distances, the race's own left out
        const [load, others] = play.root.all(Locator.className('facts'))
        assert.deepStrictEqual(partsOf(others), [
          '5 km',
          '19:43',
          '10 km',
          '41:07',
          'Semi',
          '1 h 31',
        ])
        yield* play.expect(text(unbroken('Selon Garmin, le samedi 5 décembre.'))).toExist()

        // What would move it: today's load in its zone, the plan taking it into a spike
        assert.deepStrictEqual(
          Arr.map(
            play.root.all(
              Locator.inside(Locator.className('proj-levers'), HtmlLocator.role('listitem'))
            ),
            (node) => Locator.textOf(node)
          ),
          [
            unbroken('Ta charge est à 1,05 fois ton habitude, là où la forme se construit.'),
            unbroken(
              'Avec les séances prévues, elle sera à 1,6 fois ton habitude le dimanche 6 décembre, en plein pic. Allège une séance.'
            ),
          ]
        )

        // The load, its chart and the sessions planned
        assert.deepStrictEqual(partsOf(load), ['7 derniers jours', '420', 'Ton habitude', '400'])
        yield* play.expect(chart('Ta charge des 7 jours face à ton habitude')).toExist()
        assert.deepStrictEqual(
          Arr.map(
            play.root.all(
              HtmlLocator.role('listitem', { hidden: true }).pipe(
                Locator.inside(HtmlLocator.role('list', { name: 'Séances prévues', hidden: true }))
              )
            ),
            (node) => Locator.textOf(node)
          ),
          [
            'Sortie longue dim. 6 déc.charge 140',
            'Natation lun. 7 déc., non estimée, pas de séance récente de Natation',
          ]
        )
        assert.deepStrictEqual(
          Arr.map(
            play.root.all(Locator.tag('span').pipe(Locator.inside(Locator.className('legend')))),
            (node) => Locator.textOf(node)
          ),
          [
            'Prédiction Garmin',
            'si la tendance continue',
            'fourchette à 80 %',
            'Ta charge des 7 jours face à ton habitude',
            'avec les séances prévues',
            'la forme se construit',
            'Poids',
            'si la tendance continue',
            'fourchette à 80 %',
          ]
        )

        // The weight, in a sentence with its band
        yield* play
          .expect(Locator.className('proj-said'))
          .toHaveText(
            '72,4 kg à ta dernière pesée, vendredi 4 décembre. Si ça continue, 71,4 kg le samedi 19 décembre, entre 71 et 71,8.'
          )
        // The slopes, with the method, folded
        yield* play
          .expect(text(unbroken('Sur 12 semaines, ta prédiction')))
          .toHaveText(
            'Sur 12 semaines, ta prédiction −45 s par semaine, ton poids −0,2 kg par semaine.'
          )
      }).pipe(over(projections(['races', 'nutrition'])))
  )

  test.effect('shows the next three sessions planned, the others one tap away', () => {
    const { load } = viewOf()
    const planned = Arr.makeBy(5, (index) => ({
      day: addDays(TODAY, index + 1),
      name: `Séance ${index + 1}`,
      sport: 'running',
      load: 100,
    }))
    const listed = (name: string) =>
      HtmlLocator.role('listitem', { hidden: true }).pipe(
        Locator.inside(HtmlLocator.role('list', { name, hidden: true }))
      )
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProjectionsPage, {})
      assert.lengthOf(play.root.all(listed('Séances prévues')), 3)
      yield* play.expect(text('Les 2 suivantes')).toExist()
      assert.lengthOf(play.root.all(listed('Les suivantes')), 2)
    }).pipe(over(projections([], { view: viewOf({ load: { ...load, planned } }) })))
  })

  test.effect('leaves the race and the weight out while their parts are off', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProjectionsPage, {})
      assert.deepStrictEqual(textsOf(play.root.all(H2)), [
        'Marathon, selon ta montre',
        'Charge et forme',
        'Tes autres distances',
        'Ce qui le ferait bouger',
        'Séances prévues',
      ])
      yield* play.expect(lead).toHaveText('Sur route plate, 3 h 37 aujourd’hui.')
      // Carried nowhere, and no word of a race
      yield* play.expect(text('si ça continue')).toBeAbsent()
      yield* play.expect(text('trop loin')).toBeAbsent()
    }).pipe(
      over(
        projections([], {
          view: viewOf({
            race: null,
            time: {
              label: 'marathon',
              last: { day: TODAY, value: 13_020 },
              projection: { ...trend(13_500, -40, -45), ahead: [] },
            },
          }),
        })
      )
    )
  )

  test.effect('says why a trend goes nowhere, too few weeks, a trail, an empty plan', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProjectionsPage, {})
      yield* play
        .expect(lead)
        .toHaveText(
          'Marathon de Paris est un trail. Les prédictions de Garmin, sur route, ne s’y appliquent pas.'
        )
      // The course's own prediction, and every distance of Garmin's
      assert.deepStrictEqual(textsOf(play.root.all(H2))[0], 'Marathon de Paris')
      yield* play.expect(Locator.className('hero')).toHaveText('3 h 35')
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Voir la course' }))
        .toHaveAttribute('href', '/races/marathon-de-paris-2027')
      yield* play.expect(text('Tes distances')).toExist()
      yield* play
        .expect(text('Pas encore assez de recul'))
        .toHaveText('Pas encore assez de recul. 4 semaines sur les 6 qu’il faut, avec une pesée.')
      yield* play.expect(text(unbroken('Pas encore 28 jours de séances'))).toExist()
      yield* play.expect(text('Rien n’est prévu au calendrier Garmin')).toExist()
      yield* play.expect(Locator.className('proj-load')).toBeAbsent()
    }).pipe(
      over(
        projections(['races', 'nutrition'], {
          view: viewOf({
            time: null,
            weight: { last: { day: TODAY, value: 72 }, projection: { kind: 'too-few', weeks: 4 } },
            load: { points: [], planned: [] },
          }),
        })
      )
    )
  )

  test.effect('says what will come and what to do when there is nothing yet', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProjectionsPage, {})
      yield* play.expect(lead).toHaveText('Ta montre n’a pas encore de prédiction.')
      yield* play.expect(Locator.className('empty')).toExist()
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Relier ma montre' }))
        .toHaveAttribute('href', '/garmin')
    }).pipe(
      over(
        projections(['races', 'nutrition'], {
          view: viewOf({
            race: null,
            time: { label: 'marathon', last: null, projection: { kind: 'too-few', weeks: 0 } },
            weight: { last: null, projection: { kind: 'too-few', weeks: 0 } },
            load: { points: [], planned: [] },
            predictions: null,
          }),
        })
      )
    )
  )

  test.effect('gives a slope that reads zero no sign', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProjectionsPage, {})
      yield* play.expect(text('ton poids 0 kg par semaine')).toExist()
    }).pipe(
      over(
        projections(['races', 'nutrition'], {
          view: viewOf({
            weight: { last: { day: TODAY, value: 70.6 }, projection: trend(70.6, -0.03, -0.03) },
          }),
        })
      )
    )
  )

  test.effect('says a race is too far for the weeks read', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProjectionsPage, {})
      yield* play
        .expect(
          Locator.text(
            unbroken(
              'Marathon de Paris est à plus de 24 semaines, trop loin pour y prolonger 12 semaines.'
            )
          )
        )
        .toHaveCount(2)
    }).pipe(
      over(
        projections(['races', 'nutrition'], {
          view: viewOf({
            race: { ...RACE, date: addDays(TODAY, 200) },
            time: {
              label: 'marathon',
              last: { day: TODAY, value: 13_020 },
              projection: { ...trend(13_500, -40, -45), ahead: [] },
            },
            weight: {
              last: { day: TODAY, value: 72 },
              projection: { ...trend(74, -0.2, -0.2), ahead: [] },
            },
          }),
        })
      )
    )
  )

  test.effect('hydrates what the server rendered', () =>
    Effect.gen(function* () {
      const result = yield* ssr(ProjectionsPage, {})
      assert.include(result.html, 'Charge et forme')
      assert.include(result.adopted, '/ProjectionsPage/LineChart[load]')
    }).pipe(over(projections(['races'])))
  )
})
