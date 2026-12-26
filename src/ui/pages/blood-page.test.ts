// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Result } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { BloodView } from '../../api/views.ts'
import { shownTest, testView, withoutTest, withReading, withTest } from '../../blood/analysis.ts'
import type { BloodContext, BloodMarker, BloodTest, Reading } from '../../blood/analysis.ts'
import type { MarkerKey } from '../../blood/markers.ts'
import type { ReportAnswer } from '../../blood/reading.ts'
import { instantOf } from '../../caffeine/intake.ts'
import { readOnce } from '../goals/testing.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

import { BloodPage } from './blood-page.ts'

// The /bilans page on a test host, over made-up tests the fake server keeps and reads by the app's
// own rules

const TODAY = '2026-12-24'
const NOW = Date.parse(`${TODAY}T09:00:00Z`)

const line = (
  marker: MarkerKey | null,
  name: string,
  value: number,
  unit: string,
  low: number | null,
  high: number | null,
  qualifier: BloodMarker['qualifier'] = null
): BloodMarker => ({ name, marker, value, qualifier, unit, low, high })

const MAY: BloodTest = {
  day: '2026-05-03',
  markers: [
    line('ferritin', 'Ferritine', 46, 'µg/L', 30, 400),
    line('ck', 'CPK', 305, 'UI/L', 39, 308),
  ],
  reading: null,
}

const DECEMBER: BloodTest = {
  day: '2026-12-18',
  markers: [
    line('hemoglobin', 'Hémoglobine', 14.6, 'g/dL', 13, 17),
    line('potassium', 'Potassium', 6.8, 'mmol/L', 3.5, 5.1),
    line('ferritin', 'Ferritine', 24, 'µg/L', 30, 400),
    line('ck', 'CPK', 412, 'UI/L', 39, 308),
    line('magnesium', 'Magnésium', 0.85, 'mEq/l', 0.7, 1),
    line('alt', 'ALAT', 30, 'UI/L', null, null),
    line('crp', 'CRP', 4, 'mg/L', null, 5, '<'),
    line(null, 'Indice de coagulation', 3.2, 'u.a.', null, null),
  ],
  reading: null,
}

// A long run six days before the December test
const CONTEXT: BloodContext = {
  weights: null,
  long: { day: '2026-12-12', sport: 'running', minutes: 100 },
  endurance: false,
  ill: null,
  takes: { biotin: null, creatine: null },
}

const READING: Omit<Reading, 'at'> = {
  summary: 'Le potassium est au niveau où un labo appelle le médecin.',
  points: [{ title: 'Ferritine basse', text: 'Elle a baissé plus que la variation normale.' }],
  questions: ['Faut-il refaire le potassium ?'],
}

// What the server reads for a day: the tests by the app's rules
const viewOf = (tests: ReadonlyArray<BloodTest>, day: string | null): BloodView => {
  const test = shownTest(tests, day)
  return {
    today: TODAY,
    assistant: true,
    test: test === null ? null : testView(test, tests, CONTEXT, TODAY),
  }
}

type Calls = Parameters<typeof apiOf>[0]
type Saved = Parameters<NonNullable<Calls['SaveBlood']>>[0]

const refusedBy = <A>(
  result: Result.Result<{ next: ReadonlyArray<BloodTest>; answer: A }, string>,
  keep: (next: ReadonlyArray<BloodTest>) => void
) =>
  Result.match(result, {
    onFailure: (message) => Effect.fail(new Refused({ status: 400, message })),
    onSuccess: ({ next, answer }) =>
      Effect.sync(() => {
        keep(next)
        return answer
      }),
  })

// The fake server: the tests, read by the app's rules; what was saved; ReadBlood as the test says.
// A write named in `slow` answers 2 seconds late
const serverOf = (
  initial: ReadonlyArray<BloodTest>,
  {
    calls = {},
    view = {},
    slow = [],
  }: {
    readonly calls?: Calls
    readonly view?: Partial<BloodView>
    readonly slow?: ReadonlyArray<'SaveBlood' | 'ExplainBlood'>
  } = {}
) => {
  let tests = initial
  const saved: Array<Saved> = []
  const keep = (next: ReadonlyArray<BloodTest>) => {
    tests = next
  }
  const late = <A, E>(name: (typeof slow)[number], effect: Effect.Effect<A, E>) =>
    slow.includes(name) ? Effect.delay(effect, '2 seconds') : effect
  const layer = apiOf({
    Blood: ({ day }) => Effect.sync(() => ({ ...viewOf(tests, day ?? null), ...view })),
    SaveBlood: (input) =>
      late(
        'SaveBlood',
        Effect.suspend(() => {
          saved.push(input)
          return refusedBy(withTest(tests, input, NOW), keep)
        })
      ),
    ExplainBlood: ({ day }) =>
      late(
        'ExplainBlood',
        Effect.suspend(() => {
          const test = shownTest(tests, day)
          return test === null
            ? Effect.fail(new Refused({ status: 400, message: 'Pas de bilan ce jour-là.' }))
            : refusedBy(withReading(tests, test, { ...READING, at: instantOf(NOW) }), keep)
        })
      ),
    DeleteBlood: ({ day }) => Effect.suspend(() => refusedBy(withoutTest(tests, day), keep)),
    ...calls,
  })
  return { saved, layer: layer.pipe(Layer.provideMerge(TestHost.layer())) }
}

const page = (day?: string) =>
  HtmlPlay.make(BloodPage, { route: AppRoute.Blood({ search: day === undefined ? {} : { day } }) })

const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
const text = (said: string) => Locator.text(said, { exact: false })
const PDF = new File([new Uint8Array([37, 80, 68, 70])], 'bilan.pdf', { type: 'application/pdf' })
// The first step's file button, and the second's, for another page of the same test
const files = HtmlLocator.label('Photo ou PDF')
const more = HtmlLocator.label('Lire une autre page')
const start = button('Commencer')

const answer = (report: Partial<ReportAnswer>): ReportAnswer => ({
  day: null,
  markers: [],
  unread: [],
  ...report,
})

describe('BloodPage', () => {
  test.effect('first visit: says there is none yet, the import first', () => {
    const { layer } = serverOf([])
    return Effect.gen(function* () {
      const play = yield* page()
      assert.strictEqual(play.root.head().title, 'Bilans')
      yield* play.expect(text('Aucun bilan pour l’instant.')).toExist()
      yield* play.expect(HtmlLocator.role('heading', { name: 'Ajouter un bilan' })).toExist()
      yield* play.expect(HtmlLocator.role('heading', { name: 'La lecture de Claude' })).toBeAbsent()
      yield* play.expect(text('avec ton nom s’il est écrit dessus')).toExist()
      // Open from the start, with no way out: it is the page's way in
      yield* play.expect(start).toBeAbsent()
      yield* play.expect(button('Annuler')).toBeAbsent()
      yield* play.expect(files).toExist()
    }).pipe(over(layer))
  })

  test.effect('adds a test once asked, and closes again before any line', () => {
    const { layer } = serverOf([MAY])
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.expect(files).toBeAbsent()
      yield* play.click(start)
      yield* play.expect(text('Étape 1 sur 2')).toExist()
      yield* play.click(button('Annuler'))
      yield* play.expect(files).toBeAbsent()
      yield* play.expect(start).toExist()
    }).pipe(over(layer))
  })

  test.effect('types a test by hand, a line at a time, checked before it is saved', () => {
    const { layer, saved } = serverOf([MAY])
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.click(start)
      yield* play.click(button('Saisir à la main'))
      yield* play.expect(text('Étape 2 sur 2')).toExist()
      // Another page can still be read: what leaves is said beside it
      yield* play.expect(more).toExist()
      yield* play
        .expect(text('Le document part chez Anthropic pour être lu'))
        .toHaveText(/Anthropic garde l’échange 30 jours/u)
      yield* play.type(HtmlLocator.label('Prélevé le'), '2026-12-18')
      yield* play.type(HtmlLocator.label('Nom'), 'Ferritine')
      yield* play.click(button('Enregistrer'))
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('Ferritine : écris la valeur.')
      assert.deepStrictEqual(saved, [])
      yield* play.type(HtmlLocator.label('Ferritine'), '22')
      yield* play.type(HtmlLocator.label('Unité'), 'µg/L')
      yield* play.click(button('Ajouter une ligne'))
      yield* play.expect(HtmlLocator.label('Nouvelle analyse')).toExist()
      yield* play.click(button('Retirer : Nouvelle analyse'))
      yield* play.click(button('Enregistrer'))
      assert.strictEqual(saved.length, 1)
      yield* play
        .expect(HtmlLocator.role('status'))
        .toHaveText('Bilan du 18 décembre enregistré. Le voir')
      assert.strictEqual(saved[0]?.markers.length, 1)
    }).pipe(over(layer))
  })

  test.effect('without the sign-in, says how to do without it, and asks nothing', () => {
    const { layer } = serverOf([MAY], { view: { assistant: false } })
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.expect(button('Demander une lecture')).toBeAbsent()
      yield* play.click(start)
      yield* play.expect(files).toBeAbsent()
      yield* play.expect(button('Saisir à la main')).toExist()
      yield* play
        .expect(text('envoyer le PDF à Claude dans son app'))
        .toHaveText(/^Pour lire une photo ici, Health a besoin de ton abonnement Claude\./u)
      yield* play.expect(text('demande à Claude dans son app de lire ce bilan')).toExist()
    }).pipe(over(layer))
  })

  test.effect(
    'alerts first, the count in the lead, then what to look at, the rest by family',
    () => {
      const { layer } = serverOf([DECEMBER, MAY])
      return Effect.gen(function* () {
        const play = yield* page()
        yield* play
          .expect(HtmlLocator.role('alert'))
          .toHaveText(
            /^Potassium 6,8\smmol\/L le 18 décembre\. À ce niveau, un labo britannique téléphone au médecin\. Si le tien ne t’en a pas parlé, appelle-le, le 15 si tu te sens mal\. source$/u
          )
        yield* play
          .expect(Locator.className('lead'))
          .toHaveText(/^Une valeur est au niveau où un labo appelle le médecin\./u)
        yield* play
          .expect(HtmlLocator.role('link', { name: '18 décembre' }))
          .toHaveAttribute('aria-current', 'page')
        yield* play.expect(HtmlLocator.role('navigation', { name: 'Bilans' })).toExist()
        // Each value by its plain name first, the lab’s word under it
        const look = HtmlLocator.role('list', { name: 'À regarder' })
        yield* play
          .expect(look)
          .toHaveText(
            /^Sel du cœur et des musclesPotassium6,8\smmol\/L.*Au-dessus de la norme.*Réserves de ferFerritine24\sµg\/L.*Sous la norme.*Enzyme des musclesCréatine kinase412\sUI\/L.*Au-dessus de la norme.*ALAT30\sUI\/L/u
          )
        yield* play.expect(text('norme 30 à 400')).toExist()
        yield* play
          .expect(text('−48\u00A0% depuis le 3 mai'))
          .toHaveText(/^−48\s% depuis le 3 mai, plus que la variation normale \(35\s%\)\.$/u)
        yield* play.expect(text('+35\u00A0%')).toHaveText(/dans la variation normale \(49\s%\)\.$/u)
        // The long run's notes, each with its source
        yield* play
          .expect(text('Sortie longue de 1 h 40 le 12 décembre : elle fait monter cette valeur'))
          .toHaveText(/source$/u)
        // The others, folded by family, then those without a range
        yield* play.expect(Locator.className('blood-family')).toHaveCount(4)
        yield* play.expect(text('Sans norme')).toExist()
        yield* play.expect(text('Urgence non vérifiée : unité non reconnue.')).toExist()
        yield* play
          .expect(text('Urgence non vérifiée : le labo n’a pas imprimé sa borne haute.'))
          .toExist()
        yield* play.expect(text('Pas de norme imprimée')).toHaveCount(2)
      }).pipe(over(layer))
    }
  )

  test.effect('draws no scale for a value without a level', () => {
    const { layer } = serverOf([
      {
        day: '2026-12-18',
        markers: [
          line('folate', 'Folates', 5, 'µg/L', 3, 20, '<'),
          line('ferritin', 'Ferritine', 50, 'µg/L', 30, 400),
        ],
        reading: null,
      },
    ])
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.expect(text('Sans norme')).toExist()
      yield* play.expect(Locator.className('blood-scale')).toHaveCount(1)
    }).pipe(over(layer))
  })

  test.effect('writes the year of a test of another year', () => {
    const old = { ...MAY, day: '2025-11-08' }
    const { layer } = serverOf([old])
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.expect(text('Prise de sang du samedi 8 novembre 2025')).toExist()
      yield* play.expect(button('Supprimer le bilan du 8 novembre 2025')).toExist()
      // One test alone needs no way to another
      yield* play.expect(HtmlLocator.role('navigation', { name: 'Bilans' })).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('reads a report into lines to check, then saves what was checked', () => {
    const { layer, saved } = serverOf([MAY], {
      calls: {
        ReadBlood: () =>
          Effect.succeed(
            answer({
              day: '2026-12-18',
              markers: [
                line('ferritin', 'Ferritine', 22, 'µg/L', 30, 400),
                line('crp', 'CRP', 4, 'mg/L', null, 5, '<'),
                line('hemoglobin', 'Hémoglobine', 14.2, 'g/dL', 13, 17),
              ],
              unread: ['Sérologie de Lyme'],
            })
          ),
      },
    })
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.click(start)
      yield* play.change(files, { files: [PDF] })
      yield* play.expect(HtmlLocator.label('Prélevé le')).toHaveValue('2026-12-18')
      yield* play.expect(HtmlLocator.label('Hémoglobine')).toHaveValue('14,2')
      yield* play.expect(text('g/dL, bornes 13 à 17')).toExist()
      yield* play.expect(text('Pas repris : Sérologie de Lyme')).toExist()

      // A value that does not read is refused by its name, beside the button
      yield* play.type(HtmlLocator.label('Ferritine'), '')
      yield* play.click(button('Enregistrer'))
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('Ferritine : écris la valeur.')
      assert.deepStrictEqual(saved, [])

      yield* play.type(HtmlLocator.label('Ferritine'), '22,5')
      yield* play.click(button('Retirer : Hémoglobine'))
      yield* play.click(button('Enregistrer'))
      assert.deepStrictEqual(saved, [
        {
          day: '2026-12-18',
          markers: [
            line('ferritin', 'Ferritine', 22.5, 'µg/L', 30, 400),
            line('crp', 'CRP', 4, 'mg/L', null, 5, '<'),
          ],
        },
      ])
      yield* play
        .expect(HtmlLocator.role('status'))
        .toHaveText('Bilan du 18 décembre enregistré. Le voir')
      yield* play.expect(HtmlLocator.label('Ferritine')).toBeAbsent()
      // The new test is the latest: the page shows it
      yield* play
        .expect(HtmlLocator.role('link', { name: '18 décembre' }))
        .toHaveAttribute('aria-current', 'page')
    }).pipe(over(layer))
  })

  test.effect('says at the check which marker each line read was taken for', () => {
    const { layer } = serverOf([], {
      calls: {
        ReadBlood: () =>
          Effect.succeed(
            answer({
              day: '2026-12-18',
              markers: [
                line('crp', 'Protéine C réactive', 4, 'mg/L', null, 5),
                line('potassium', 'Calcium', 2.4, 'mmol/L', 2.2, 2.6),
                line(null, 'VGM', 90, 'fL', 80, 100),
                line('ferritin', 'FERRITINE', 22, 'µg/L', 30, 400),
              ],
            })
          ),
      },
    })
    const small = (said: string) => Locator.and(Locator.tag('small'), Locator.text(said))
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.change(files, { files: [PDF] })
      yield* play.expect(small('CRP, mg/L, borne haute 5')).toExist()
      yield* play.expect(small('Potassium, mmol/L, bornes 2,2 à 2,6')).toExist()
      yield* play.expect(small('Autre analyse, fL, bornes 80 à 100')).toExist()
      // Its own name, whatever its case: the unit and the bounds alone
      yield* play.expect(small('µg/L, bornes 30 à 400')).toExist()
    }).pipe(over(layer))
  })

  test.effect('keeps one test to one day, and a line read twice once', () => {
    const DEC = answer({
      day: '2026-12-18',
      markers: [line('ferritin', 'Ferritine', 22, 'µg/L', 30, 400)],
    })
    const MAY_REPORT = answer({
      day: '2026-05-03',
      markers: [line('crp', 'CRP', 4, 'mg/L', null, 5)],
    })
    const UNDATED = answer({
      markers: [line('hemoglobin', 'Hémoglobine', 14.2, 'g/dL', 13, 17)],
    })
    const answers = [DEC, MAY_REPORT, DEC, MAY_REPORT, UNDATED]
    const { layer } = serverOf([], {
      calls: {
        ReadBlood: () => Effect.sync(() => answers.shift() ?? answer({})),
      },
    })
    const day = HtmlLocator.label('Prélevé le')
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.change(files, { files: [PDF] })
      // A document of another day waits until the lines there are saved
      yield* play.change(more, { files: [PDF] })
      yield* play
        .expect(HtmlLocator.role('alert'))
        .toHaveText('Ce document est du 3 mai. Enregistre d’abord les lignes du 18 décembre.')
      yield* play.expect(HtmlLocator.label('CRP')).toBeAbsent()
      yield* play.expect(day).toHaveValue('2026-12-18')
      // The same document again adds nothing
      yield* play.change(more, { files: [PDF] })
      yield* play
        .expect(HtmlLocator.role('alert'))
        .toHaveText('Ces lignes sont déjà dans la liste.')
      yield* play.expect(HtmlLocator.label('Ferritine')).toHaveCount(1)
      // Every line removed, the next document brings its own day
      yield* play.click(button('Retirer : Ferritine'))
      yield* play.change(files, { files: [PDF] })
      yield* play.expect(day).toHaveValue('2026-05-03')
      yield* play.expect(HtmlLocator.label('CRP')).toHaveValue('4')
      // ...or none, when it prints none
      yield* play.click(button('Retirer : CRP'))
      yield* play.change(files, { files: [PDF] })
      yield* play.expect(HtmlLocator.label('Hémoglobine')).toHaveValue('14,2')
      yield* play.expect(day).toHaveValue('')
    }).pipe(over(layer))
  })

  test.effect('refuses more lines than a test holds in a sentence, and keeps them', () => {
    const analyses = (from: number, to: number) =>
      Arr.map(Arr.range(from, to), (index) => line(null, `Analyse ${index}`, 1, 'g/L', null, null))
    const answers = [
      answer({ day: '2026-12-18', markers: analyses(1, 100) }),
      answer({ day: '2026-12-18', markers: analyses(101, 151) }),
    ]
    const { layer, saved } = serverOf([], {
      calls: { ReadBlood: () => Effect.sync(() => answers.shift() ?? answer({})) },
    })
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.change(files, { files: [PDF] })
      yield* play.change(more, { files: [PDF] })
      yield* play.click(button('Enregistrer'))
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('150 analyses au plus.')
      assert.deepStrictEqual(saved, [])
      yield* play.expect(HtmlLocator.label('Analyse 151')).toHaveValue('1')
    }).pipe(over(layer))
  })

  test.effect('says when a document holds nothing to read, and what the server refused', () => {
    let reads = 0
    const { layer } = serverOf([], {
      calls: {
        ReadBlood: () => {
          reads += 1
          return reads === 1
            ? Effect.succeed(answer({ unread: ['Groupe sanguin'] }))
            : Effect.fail(new Refused({ status: 400, message: '6 fichiers au plus.' }))
        },
      },
    })
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.change(files, { files: [PDF] })
      yield* play
        .expect(HtmlLocator.role('alert'))
        .toHaveText('Aucune analyse lue dans ce document.')
      yield* play.expect(text('Pas repris : Groupe sanguin')).toExist()
      yield* play.change(files, { files: [PDF] })
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('6 fichiers au plus.')
    }).pipe(over(layer))
  })

  test.effect('a report read later joins the list and erases nothing typed meanwhile', () => {
    let reads = 0
    const { layer } = serverOf([], {
      calls: {
        ReadBlood: () => {
          reads += 1
          return reads === 1
            ? Effect.succeed(
                answer({ markers: [line('ferritin', 'Ferritine', 22, 'µg/L', 30, 400)] })
              )
            : Effect.as(
                Effect.sleep('2 seconds'),
                answer({ markers: [line('crp', 'CRP', 4, 'mg/L', null, 5, '<')] })
              )
        },
      },
    })
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.change(files, { files: [PDF] })
      yield* play.type(HtmlLocator.label('Prélevé le'), '2026-12-16')
      yield* play.change(more, { files: [PDF] })
      // While Claude reads, the button says so, and the day it may fill is held with « Enregistrer »
      yield* play.expect(HtmlLocator.label('Lecture…')).toBeDisabled()
      yield* play.expect(HtmlLocator.label('Prélevé le')).toBeDisabled()
      yield* play.expect(button('Enregistrer')).toBeDisabled()
      yield* play.type(HtmlLocator.label('Ferritine'), '25')
      yield* TestClock.adjust('2 seconds')
      yield* play.expect(HtmlLocator.label('CRP')).toHaveValue('4')
      yield* play.expect(HtmlLocator.label('Ferritine')).toHaveValue('25')
      yield* play.expect(HtmlLocator.label('Prélevé le')).toHaveValue('2026-12-16')
      yield* play.expect(HtmlLocator.label('Prélevé le')).toBeDisabled(false)
    }).pipe(over(layer))
  })

  test.effect('holds the lines while they are sent, and says when they are saved', () => {
    const { layer, saved } = serverOf([], {
      slow: ['SaveBlood'],
      calls: {
        ReadBlood: () =>
          Effect.succeed(
            answer({
              day: '2026-12-18',
              markers: [line('ferritin', 'Ferritine', 22, 'µg/L', 30, 400)],
            })
          ),
      },
    })
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.change(files, { files: [PDF] })
      yield* play.click(button('Enregistrer'))
      yield* play.expect(button('Enregistrement…')).toBeDisabled()
      yield* play.expect(HtmlLocator.label('Ferritine')).toBeDisabled()
      yield* play.expect(button('Retirer : Ferritine')).toBeDisabled()
      yield* play.expect(more).toBeDisabled()
      assert.deepStrictEqual(saved, [])
      yield* TestClock.adjust('2 seconds')
      yield* play
        .expect(HtmlLocator.role('status'))
        .toHaveText(/^Bilan du 18 décembre enregistré\./u)
      assert.strictEqual(saved.length, 1)
    }).pipe(over(layer))
  })

  test.effect('asks Claude for a reading, the button held until it is there', () => {
    const { layer } = serverOf([DECEMBER, MAY], { slow: ['ExplainBlood'] })
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.click(button('Demander une lecture'))
      yield* play.expect(button('Lecture…')).toBeDisabled()
      yield* play.expect(text('Le potassium est au niveau')).toBeAbsent()
      yield* TestClock.adjust('2 seconds')
      yield* play.expect(text('Le potassium est au niveau')).toExist()
      yield* play.expect(button('Relire')).toBeDisabled(false)
    }).pipe(over(layer))
  })

  test.effect('shows the reading kept, with its day and what to ask the doctor', () => {
    const { layer } = serverOf([{ ...DECEMBER, reading: { ...READING, at: instantOf(NOW) } }, MAY])
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.expect(text('Le potassium est au niveau')).toExist()
      yield* play.expect(HtmlLocator.role('heading', { name: 'Ferritine basse' })).toExist()
      yield* play.expect(HtmlLocator.role('heading', { name: 'À demander au médecin' })).toExist()
      yield* play.expect(text('Faut-il refaire le potassium ?')).toExist()
      yield* play.expect(text('Lue le 24 décembre.')).toExist()
      yield* play.expect(button('Relire')).toExist()
    }).pipe(over(layer))
  })

  test.effect('keeps the lines being checked when the read again fails, and says so', () => {
    const { layer } = serverOf([DECEMBER, MAY], {
      calls: {
        Blood: readOnce(() => Effect.succeed(viewOf([DECEMBER, MAY], null))),
        ReadBlood: () =>
          Effect.succeed(
            answer({
              day: '2026-12-20',
              markers: [line('ferritin', 'Ferritine', 22, 'µg/L', 30, 400)],
            })
          ),
      },
    })
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.click(start)
      yield* play.change(files, { files: [PDF] })
      yield* play.type(HtmlLocator.label('Ferritine'), '23')
      // Asking for a reading reads the page again, and that read fails
      yield* play.click(button('Demander une lecture'))
      yield* play.expect(text('Pas à jour : la dernière lecture a échoué.')).toExist()
      yield* play.expect(HtmlLocator.label('Ferritine')).toHaveValue('23')
      yield* play.expect(HtmlLocator.label('Prélevé le')).toHaveValue('2026-12-20')
      yield* play.expect(HtmlLocator.role('list', { name: 'À regarder' })).toExist()
    }).pipe(over(layer))
  })

  test.effect('says so when the tests cannot be read', () => {
    const { layer } = serverOf([], {
      calls: {
        Blood: () => Effect.fail(new Refused({ status: 500, message: 'Not read.' })),
      },
    })
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.expect(HtmlLocator.role('heading', { name: 'Bilans' })).toExist()
      yield* play
        .expect(HtmlLocator.role('alert'))
        .toHaveText('Les prises de sang ne se chargent pas.')
    }).pipe(over(layer))
  })

  test.effect('deletes the test shown, then shows the one left', () => {
    const { layer } = serverOf([DECEMBER, MAY])
    return Effect.gen(function* () {
      const play = yield* page()
      // The bin asks first, and « Garder » keeps it
      const bin = button('Supprimer le bilan du 18 décembre')
      yield* play.click(bin)
      yield* play.expect(bin).toHaveAttribute('aria-expanded', 'true')
      yield* play.expect(text('partent pour de bon')).toExist()
      yield* play.click(button('Garder'))
      yield* play.expect(text('partent pour de bon')).toBeAbsent()
      yield* play.click(bin)
      yield* play.click(button('Supprimer'))
      yield* play.expect(bin).toBeAbsent()
      yield* play.expect(text('Prise de sang du dimanche 3 mai')).toExist()
      yield* play.expect(button('Supprimer le bilan du 3 mai')).toExist()
    }).pipe(over(layer))
  })
})
