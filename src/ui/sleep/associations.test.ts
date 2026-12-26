import { assert, describe, test } from '@effect/vitest'
import { Array as Arr, Option } from 'effect'

import type { CaffeineVsSleep } from '../../caffeine/sleep.ts'

import { analysesLead, associationsOf, sentenceOf, strengthOf, thanWords } from './associations.ts'
import { insightsOf } from './testing.ts'

// What goes with a better night, said as sentences: the words, the strength, the order, and what
// waits for more nights

const measured = (mean: number, ci95: number, n: number) =>
  ({ kind: 'measured', n, mean, ci95 }) as const
const few = { kind: 'few', n: 2 } as const
const recovery = (score: ReturnType<typeof measured> | typeof few) => ({
  score,
  hrv: few,
  resting_hr: few,
  body_battery: few,
  readiness: few,
})

describe('the words', () => {
  test('elide « que » before a vowel', () => {
    assert.strictEqual(thanWords('après 7 h'), 'qu’après 7 h')
    assert.strictEqual(thanWords('endormi tard'), 'qu’endormi tard')
    assert.strictEqual(thanWords('sans entraînement'), 'que sans entraînement')
  })

  test('say the best group against the worst, one point or several, or the same', () => {
    const late = { when: 'endormi après 00:30', score: 78.4 }
    assert.strictEqual(
      sentenceOf({ when: 'endormi avant 23:30', score: 83.7 }, late),
      'Endormi avant 23:30, ton score de sommeil est de 84 en moyenne, 5 points de plus qu’endormi après 00:30.'
    )
    assert.strictEqual(
      sentenceOf({ when: 'sans entraînement la veille', score: 79.2 }, late),
      'Sans entraînement la veille, ton score de sommeil est de 79 en moyenne, un point de plus qu’endormi après 00:30.'
    )
    assert.strictEqual(
      sentenceOf({ when: 'endormi avant 23:30', score: 78.6 }, late),
      'Endormi avant 23:30 ou endormi après 00:30, ton score de sommeil est le même, 79 en moyenne.'
    )
  })
})

describe('strengthOf', () => {
  test('weighs the gap against the two intervals', () => {
    assert.strictEqual(strengthOf(8, 4.7), 'net')
    // Past its noise, but under 2 points
    assert.strictEqual(strengthOf(1.5, 1), 'possible')
    assert.strictEqual(strengthOf(3, 5), 'possible')
    assert.strictEqual(strengthOf(2, 5), 'faible')
    assert.strictEqual(strengthOf(0.8, 0.5), 'faible')
    assert.strictEqual(strengthOf(0, 0), 'faible')
  })
})

describe('associationsOf', () => {
  test('compares the duration buckets, and waits where two are not measured', () => {
    const { found, waiting } = associationsOf(insightsOf(), null)
    assert.deepStrictEqual(
      Arr.map(found, (a) => [a.key, a.strength, a.sentence]),
      [
        [
          'duration',
          'net',
          'Après 7 h à 7 h 30 de sommeil, ton score de sommeil est de 84 en moyenne, 8 points de plus qu’après 6 h 30 à 7 h de sommeil.',
        ],
      ]
    )
    // The plateau is named among the numbers, the best group drawn as such
    const [duration] = found
    assert.deepStrictEqual(
      Arr.map(duration?.numbers ?? [], (row) => row.label),
      ['6 h 30–7 h', '7 h–7 h 30, le plateau']
    )
    assert.deepStrictEqual(
      Arr.map(duration?.groups ?? [], (g) => [g.label, g.best]),
      [
        ['6 h 30–7 h', false],
        ['7 h–7 h 30', true],
      ]
    )
    // One bedtime bucket measured, no load, no dinner; no caffeine while its part is off
    assert.deepStrictEqual(
      Arr.map(waiting, (w) => [w.key, w.reason]),
      [
        ['bedtime', 'Il faut 5 nuits au moins dans deux tranches. Une seule les a.'],
        ['load', 'Il faut 5 nuits au moins dans deux tranches. Aucune ne les a.'],
        [
          'dinner',
          'Aucun dîner noté sur la période. « J’ai dîné » sur la page Sommeil, ou un mot à Claude, et chaque dîner vient ici à côté de la nuit qui le suit.',
        ],
      ]
    )
  })

  test('says the load of the day before, the strongest first', () => {
    const { found } = associationsOf(
      insightsOf({
        load: [
          {
            label: 'aucune',
            nights: 40,
            median_s: 26_000,
            from: null,
            to: 1,
            recovery: recovery(measured(83, 2, 40)),
          },
          {
            label: 'moins de 100',
            nights: 20,
            median_s: 26_000,
            from: 1,
            to: 100,
            recovery: recovery(measured(84, 2, 20)),
          },
          {
            label: '200 et plus',
            nights: 6,
            median_s: 26_000,
            from: 200,
            to: null,
            recovery: recovery(measured(74, 9, 6)),
          },
        ],
      }),
      null
    )
    assert.deepStrictEqual(
      Arr.map(found, (a) => [a.key, a.strength]),
      [
        ['duration', 'net'],
        ['load', 'net'],
      ]
    )
    assert.strictEqual(
      found[1]?.sentence,
      'Après une charge de moins de 100 la veille, ton score de sommeil est de 84 en moyenne, 10 points de plus qu’après une charge de 200 ou plus la veille.'
    )
  })

  test('compares the caffeine left at bedtime while its part is on, never as net', () => {
    const compared: CaffeineVsSleep = {
      kind: 'compared',
      high: 12,
      low: 15,
      metrics: [
        {
          kind: 'compared',
          key: 'sleep_score',
          high: { n: 12, mean: 71.4 },
          low: { n: 15, mean: 78 },
          diff: -6.6,
        },
        { kind: 'too-few', key: 'hrv', high_n: 4, low_n: 15 },
      ],
    }
    const caffeine = associationsOf(insightsOf(), compared).found[1]
    assert.strictEqual(caffeine?.strength, 'possible')
    assert.strictEqual(
      caffeine?.sentence,
      'Avec 50 mg ou moins au coucher, ton score de sommeil est de 78 en moyenne, 7 points de plus qu’avec plus de 50 mg de caféine au coucher.'
    )
    assert.deepStrictEqual(caffeine?.numbers, [
      {
        key: 'sleep_score',
        label: 'Score',
        figures: [
          ['Plus de 50 mg (12 nuits)', '71,4'],
          ['50 mg ou moins (15 nuits)', '78'],
          ['Écart', '−6,6'],
        ],
      },
      { key: 'hrv', label: 'HRV', figures: [['Nuits', '4 et 15 sur 10, trop peu']] },
    ])

    const waiting = associationsOf(insightsOf(), { kind: 'too-few', high: 3, low: 6, needed: 10 })
    assert.strictEqual(
      Option.getOrNull(Arr.findFirst(waiting.waiting, (w) => w.key === 'caffeine'))?.reason,
      'Il faut 10 nuits de chaque côté. Tu en as 3 avec plus de 50 mg au coucher et 6 avec 50 mg ou moins. Les nuits comptent à partir du surlendemain de ton premier café noté.'
    )
  })

  test('compares the nights before and since the supplements, or says how many are missing', () => {
    const side = (mean: number) => ({
      nights: 28,
      score: measured(mean, 1.4, 28),
      hrv: few,
      resting_hr: few,
    })
    const { found } = associationsOf(
      insightsOf({
        tags: {
          nights: [],
          supplements: {
            kind: 'compared',
            first_night: '2026-02-02',
            before: side(85.4),
            after: side(82.9),
          },
        },
      }),
      null
    )
    const supplements = Option.getOrNull(Arr.findFirst(found, (a) => a.key === 'supplements'))
    assert.strictEqual(supplements?.strength, 'net')
    assert.strictEqual(
      supplements?.sentence,
      'Avant tes compléments, ton score de sommeil est de 85 en moyenne, 3 points de plus que depuis tes compléments.'
    )
    const { waiting } = associationsOf(
      insightsOf({
        tags: {
          nights: [],
          supplements: {
            kind: 'too-few',
            first_night: '2026-02-02',
            before: 28,
            after: 4,
            needed: 7,
          },
        },
      }),
      null
    )
    assert.include(
      Arr.map(waiting, (w) => w.reason),
      'Il faut 7 nuits avant et après la nuit du 2 février. Tu en as 28 avant et 4 après.'
    )
  })
})

describe('analysesLead', () => {
  test('names what the strongest link is about, or that none stands out', () => {
    const { found } = associationsOf(insightsOf(), null)
    assert.strictEqual(
      analysesLead(23, found),
      'Sur tes 23 dernières nuits, le lien le plus net est avec la durée de tes nuits.'
    )
    assert.strictEqual(
      analysesLead(23, []),
      'Sur tes 23 dernières nuits, aucun lien ne ressort encore.'
    )
  })
})
