import { assert, describe, it as test } from '@effect/vitest'
import { Effect, Option, Array as Arr } from 'effect'

import { HHMMSchema } from '../../races/race.ts'

import {
  climbsOf,
  clockAfter,
  countdownOf,
  dateSaid,
  marginSaid,
  nextRace,
  paceOf,
  placesOf,
  raceLead,
  racesLead,
  whenSaid,
} from './race-words.ts'
import type { Course } from './race-words.ts'

// The race pages' words, from made-up races

const today = '2026-12-26'

const listed = (
  name: string,
  date: string,
  more: Partial<{ planned: boolean; predicted_s: number | null }> = {}
) => ({
  name,
  date,
  planned: more.planned ?? false,
  predicted_s: more.predicted_s === undefined ? 12_300 : more.predicted_s,
})

const segment = (
  index: number,
  kind: 'climb' | 'descent' | 'flat',
  from: number,
  to: number,
  dPlus: number,
  plan: { readonly pace_s?: number } | null = null
) => ({
  index,
  kind,
  from_km: from,
  to_km: to,
  km: to - from,
  d_plus: dPlus,
  grade_pct: (dPlus / ((to - from) * 1000)) * 100,
  plan,
})

const course: Course = {
  name: 'Trail des Crêtes',
  date: '2027-06-13',
  planned: true,
  facts: {
    start_time: '07:00',
    aid_stations: [
      { km: 4, name: 'Refuge' },
      { km: 11.9, name: 'Col Blanc' },
    ],
    cutoffs: [{ km: 11.9 }],
  },
  segments: [
    segment(1, 'climb', 0, 2, 120),
    segment(2, 'flat', 2, 4, 10),
    segment(3, 'climb', 4, 6, 60),
    segment(4, 'climb', 10, 11.6, 400),
    segment(5, 'descent', 11.6, 14, 0),
  ],
  prediction: {
    total_s: 7380,
    segments: [
      { time_s: 900, clock: { end: '07:15' } },
      { time_s: 700, clock: { end: '07:27' } },
      { time_s: 1000, clock: { end: '07:43' } },
      { time_s: 2000, clock: { end: '08:17' } },
      { time_s: 2780, clock: { end: '09:03' } },
    ],
  },
}

describe('whenSaid', () => {
  test.effect('counts in days, then weeks, then months, both ways', () =>
    Effect.sync(() => {
      assert.strictEqual(whenSaid(0), 'aujourd’hui')
      assert.strictEqual(whenSaid(1), 'demain')
      assert.strictEqual(whenSaid(-1), 'hier')
      assert.strictEqual(whenSaid(2), 'dans 2 jours')
      assert.strictEqual(whenSaid(13), 'dans 13 jours')
      assert.strictEqual(whenSaid(14), 'dans 2 semaines')
      assert.strictEqual(whenSaid(59), 'dans 8 semaines')
      assert.strictEqual(whenSaid(169), 'dans 6 mois')
      assert.strictEqual(whenSaid(-20), 'il y a 3 semaines')
    })
  )
})

describe('countdownOf', () => {
  test.effect('leads with the days, the start on the day and the day before', () =>
    Effect.sync(() => {
      assert.deepStrictEqual(countdownOf(169, '07:00'), { figure: '169', unit: 'jours' })
      assert.deepStrictEqual(countdownOf(1, '07:00'), { figure: '07:00', unit: 'départ' })
      assert.deepStrictEqual(countdownOf(0, undefined), { figure: 'Jour J', unit: '' })
      assert.deepStrictEqual(countdownOf(1, undefined), { figure: 'Demain', unit: '' })
      assert.deepStrictEqual(countdownOf(-1, undefined), { figure: '1', unit: 'jour écoulé' })
      assert.deepStrictEqual(countdownOf(-83, '08:30'), { figure: '83', unit: 'jours écoulés' })
    })
  )
})

describe('dateSaid', () => {
  test.effect('writes the year only when it is not this one', () =>
    Effect.sync(() => {
      assert.strictEqual(dateSaid('2026-12-27', today), 'dimanche 27 décembre')
      assert.strictEqual(dateSaid('2027-06-13', today), 'dimanche 13 juin 2027')
    })
  )
})

describe('nextRace and racesLead', () => {
  test.effect('names the nearest race to come, its prediction and what follows', () =>
    Effect.sync(() => {
      const races = [
        listed('Ronde des Cratères', '2027-06-13'),
        listed('Marathon des Brumes', '2027-04-11', { predicted_s: 12_300 }),
        listed('Semi des Quais', '2026-10-04'),
      ]
      assert.strictEqual(Option.getOrThrow(nextRace(today, races)).name, 'Marathon des Brumes')
      assert.strictEqual(
        racesLead(today, races),
        'Marathon des Brumes est ta prochaine course. Puis Ronde des Cratères en juin.'
      )
      assert.strictEqual(
        racesLead(today, [...races, listed('Trail du Lac', '2027-09-05')]),
        'Marathon des Brumes est ta prochaine course. 2 autres suivent d’ici septembre.'
      )
    })
  )

  test.effect('asks for the plan within two months, and says the eve and the day', () =>
    Effect.sync(() => {
      assert.strictEqual(
        racesLead(today, [listed('10 km du parc', '2027-01-05', { predicted_s: null })]),
        '10 km du parc est ta prochaine course. Ton plan n’est pas encore écrit, demande-le à Claude.'
      )
      assert.strictEqual(
        racesLead(today, [listed('10 km du parc', '2027-01-05', { planned: true })]),
        '10 km du parc est ta prochaine course. Ton plan est écrit.'
      )
      assert.strictEqual(
        racesLead(today, [listed('10 km du parc', '2026-12-27', { planned: true })]),
        '10 km du parc, c’est demain. Relis ton plan et couche-toi tôt.'
      )
      assert.strictEqual(
        racesLead(today, [listed('10 km du parc', today)]),
        '10 km du parc, c’est aujourd’hui. Bonne course.'
      )
    })
  )

  test.effect('says when there is no race, or only past ones', () =>
    Effect.sync(() => {
      assert.isTrue(Option.isNone(nextRace(today, [listed('Semi des Quais', '2026-10-04')])))
      assert.strictEqual(
        racesLead(today, []),
        'Pas encore de course. Ajoute son parcours en GPX, je calcule la prévision et le plan.'
      )
      assert.strictEqual(
        racesLead(today, [listed('Semi des Quais', '2026-10-04')]),
        'Aucune course à venir. La dernière, Semi des Quais, c’était dimanche 4 octobre. Ajoute la prochaine.'
      )
    })
  )
})

describe('climbsOf', () => {
  test.effect('names the big climbs by a place near their top, else by their start', () =>
    Effect.sync(() => {
      assert.deepStrictEqual(
        Arr.map(climbsOf(course), (climb) => [climb.name, climb.d_plus]),
        [
          ['Côte du km 0', 120],
          ['Montée vers Col Blanc', 400],
        ]
      )
      // A place at the climb's foot: after it
      assert.deepStrictEqual(
        Arr.map(
          climbsOf({ ...course, facts: { aid_stations: [{ km: 10.1, name: 'Fontaine' }] } }),
          (climb) => climb.name
        ),
        ['Côte du km 0', 'Montée après Fontaine']
      )
    })
  )

  test.effect('names none on a rolling course', () =>
    Effect.sync(() => {
      assert.deepStrictEqual(
        climbsOf({
          facts: {},
          segments: [segment(1, 'climb', 0, 5, 40), segment(2, 'flat', 5, 10, 5)],
        }),
        []
      )
    })
  )
})

describe('raceLead', () => {
  test.effect('names the climb that matters, and what is missing', () =>
    Effect.sync(() => {
      assert.strictEqual(
        raceLead(today, course),
        'Le gros morceau est la montée vers Col Blanc, 400 m en 1,6 km.'
      )
      assert.strictEqual(
        raceLead(today, {
          ...course,
          facts: {},
          segments: [segment(1, 'flat', 0, 10, 30)],
          planned: false,
          prediction: null,
        }),
        'Le parcours est roulant, sans vraie montée. Pas encore de prévision, il faut une sortie de 3 km ou plus dans l’année. Ton plan n’est pas encore écrit, demande-le à Claude.'
      )
    })
  )

  test.effect('gives the start and its pace on the day and the day before', () =>
    Effect.sync(() => {
      assert.strictEqual(
        raceLead('2027-06-12', course),
        'C’est demain. Départ à 07:00. Pars à 7:30 le kilomètre, pas plus vite.'
      )
      // The plan's pace wins over the predicted one; no start time, no clock
      assert.strictEqual(
        raceLead('2027-06-13', {
          ...course,
          facts: {},
          segments: [segment(1, 'climb', 0, 2, 120, { pace_s: 420 }), ...course.segments.slice(1)],
        }),
        'C’est aujourd’hui. Pars à 7:00 le kilomètre, pas plus vite.'
      )
    })
  )

  test.effect('looks back once run', () =>
    Effect.sync(() => {
      assert.strictEqual(
        raceLead('2027-06-20', course),
        'Course passée. Son plan reste là, pour t’en servir la prochaine fois.'
      )
    })
  )
})

describe('placesOf', () => {
  const cutoff = (km: number, name: string | null, timed = true) => ({
    kind: 'cutoff' as const,
    km,
    name,
    at_s: 3600,
    cutoff: HHMMSchema.make('10:45'),
    timing: timed ? { clock: '08:00', margin_s: 9900 } : null,
  })
  const aid = (km: number, name: string, offers: string | null) => ({
    kind: 'aid' as const,
    km,
    name,
    offers,
    at_s: 3600,
    clock: '08:00',
  })

  test.effect('gives a place a row, its cutoff on it', () =>
    Effect.sync(() => {
      const margin = { text: '2 h 45 de marge', tight: false }
      assert.deepStrictEqual(
        placesOf([aid(7.5, 'Refuge', 'eau, soupe'), cutoff(7.52, 'Refuge'), cutoff(12, null)]),
        [
          {
            km: 7.5,
            title: 'Refuge',
            said: 'km 7,5, eau, soupe, ferme à 10:45',
            passed: '08:00',
            margin,
          },
          { km: 12, title: 'Barrière', said: 'km 12, ferme à 10:45', passed: '08:00', margin },
        ]
      )
    })
  )

  test.effect('counts from the start without a clock, and has no margin then', () =>
    Effect.sync(() => {
      assert.deepStrictEqual(placesOf([cutoff(12, 'Col', false)]), [
        {
          km: 12,
          title: 'Barrière, Col',
          said: 'km 12, ferme à 10:45',
          passed: '1:00:00',
          margin: null,
        },
      ])
    })
  )
})

describe('paceOf, marginSaid, clockAfter', () => {
  test.effect('reads a pace, a margin and a clock', () =>
    Effect.sync(() => {
      assert.strictEqual(paceOf({ km: 2, plan: null }, { time_s: 900 }), 450)
      assert.strictEqual(paceOf({ km: 2, plan: { pace_s: 400 } }, undefined), 400)
      assert.strictEqual(paceOf({ km: 2, plan: null }, undefined), null)
      assert.deepStrictEqual(marginSaid(3480), { text: '58 min de marge', tight: false })
      assert.deepStrictEqual(marginSaid(660), { text: '11 min de marge', tight: true })
      assert.deepStrictEqual(marginSaid(-120), { text: '2 min de retard', tight: true })
      assert.deepStrictEqual(marginSaid(7000), { text: '1 h 57 de marge', tight: false })
      assert.strictEqual(clockAfter('08:30', 1500), '08:55')
      assert.strictEqual(clockAfter('23:30', 3600), '00:30')
      assert.strictEqual(clockAfter(undefined, 1500), null)
    })
  )
})
