import { String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { DEFAULT_PLAN } from '../../nutrition/plan.ts'
import { GAIN } from '../../nutrition/testing.ts'
import type { Status, Trend } from '../../nutrition/trend.ts'

import { gainWords, statusText, weightLead } from './words.ts'

const DEFICIT = { kind: 'deficit', from: '2026-11-19', to: '2027-01-31' } as const

const measured = (kg_per_week: number): Trend => ({
  kind: 'measured',
  from: '2026-11-26',
  to: '2026-12-24',
  weigh_ins: 12,
  kg_per_week,
})

// fmt writes a thousand and a unit with a no-break space
const said = (text: string) => Str.replaceAll(Str.replaceAll(text, '\u202F', ' '), '\u00A0', ' ')

describe('weightLead', () => {
  test.for<[Status, number, string]>([
    ['on-track', -0.32, 'Tu perds 320 g par semaine, c’est ce que tu visais.'],
    [
      'too-fast',
      -1.2,
      'Tu perds 1,2 kg par semaine, plus vite que prévu. Mange un peu plus les jours faciles, pour garder ton muscle.',
    ],
    ['slow', -0.15, 'Tu perds 150 g par semaine, un peu moins que visé. Ça avance quand même.'],
    [
      'slow',
      0.2,
      'Tu prends 200 g par semaine, le plan vise plutôt une perte. Ça se rattrape, un jour à la fois.',
    ],
    // Under 50 g a week is no change: not « un peu moins que visé, ça avance »
    [
      'slow',
      -0.03,
      'Ton poids est stable, le plan vise plutôt une perte. Ça se rattrape, un jour à la fois.',
    ],
    // Rounded before the unit: 996 g is 1 kg, never « 1 000 g »
    ['on-track', -0.996, 'Tu perds 1 kg par semaine, c’est ce que tu visais.'],
    [
      'stalled',
      -0.02,
      'Ton poids est stable, après plus de 21 jours de déficit. C’est le moment d’en parler avec le coach.',
    ],
    [
      'maintenance',
      0.01,
      'Ton poids est stable. En maintien, c’est un poids stable qu’on cherche.',
    ],
    ['no-phase', -0.4, 'Tu perds 400 g par semaine. Aucune phase du plan ne couvre aujourd’hui.'],
  ])('%s at %d kg a week', ([status, kg, sentence]) => {
    expect(said(weightLead(status, measured(kg), DEFAULT_PLAN, DEFICIT))).toBe(sentence)
  })

  test.for<[Status, number, string]>([
    ['on-track', 0.2, 'Tu prends 200 g par semaine, c’est ce que tu visais.'],
    [
      'too-fast',
      0.34,
      'Tu prends 340 g par semaine, plus vite que prévu. Mange un peu moins les jours faciles.',
    ],
    ['slow', 0.08, 'Tu prends 80 g par semaine, un peu moins que visé. Ça avance quand même.'],
    [
      'slow',
      0.03,
      'Ton poids est stable, le plan vise plutôt une prise. Ça se rattrape, un jour à la fois.',
    ],
    [
      'slow',
      -0.2,
      'Tu perds 200 g par semaine, le plan vise plutôt une prise. Ça se rattrape, un jour à la fois.',
    ],
  ])('in a gain, %s at %d kg a week', ([status, kg, sentence]) => {
    expect(said(weightLead(status, measured(kg), DEFAULT_PLAN, GAIN))).toBe(sentence)
  })

  test('asks for weigh-ins before it speaks of a trend', () => {
    expect(
      weightLead(
        'too-few',
        { kind: 'too-few', from: '2026-12-10', to: '2026-12-24', weigh_ins: 2 },
        DEFAULT_PLAN,
        DEFICIT
      )
    ).toBe(
      'Pas encore assez de pesées pour une tendance. Pèse-toi le matin, plusieurs fois par semaine.'
    )
  })
})

describe('statusText', () => {
  const statuses: ReadonlyArray<Status> = [
    'on-track',
    'too-fast',
    'slow',
    'stalled',
    'too-few',
    'maintenance',
    'no-phase',
  ]

  // A weight that rises is slow too: the advice says the fact, never « ça avance »
  test('says a slow trend as it is, under the plan’s target', () => {
    expect(said(statusText('slow', DEFAULT_PLAN, DEFICIT).advice)).toBe(
      'Moins de 0,3 kg perdus par semaine, sous la cible du plan.'
    )
  })

  // Nothing of a loss, and too fast is no danger: never `bad`
  test('speaks of a gain in its own words, by its own bounds', () => {
    const inGain = (status: Status) => {
      const { label, tone, advice } = statusText(status, DEFAULT_PLAN, GAIN)
      return [label, tone, said(advice)]
    }
    expect(inGain('on-track')).toStrictEqual([
      'Dans le rythme',
      'good',
      'Entre 0,15 et 0,25 kg pris par semaine, continue ainsi.',
    ])
    expect(inGain('too-fast')).toStrictEqual([
      'Trop vite',
      'wait',
      'Plus de 0,25 kg par semaine, le surplus part surtout en graisse. Mange un peu moins les jours faciles.',
    ])
    expect(inGain('slow')).toStrictEqual([
      'Trop lent',
      'wait',
      'Moins de 0,15 kg pris par semaine, sous la cible du plan.',
    ])
    expect(statusText('too-few', DEFAULT_PLAN, GAIN)).toStrictEqual({
      ...statusText('too-few', DEFAULT_PLAN, DEFICIT),
      label: 'Tendance à venir',
    })
  })

  test.for(statuses)('joins no two clauses with a colon, %s', (status) => {
    for (const phase of [DEFICIT, GAIN]) {
      expect(statusText(status, DEFAULT_PLAN, phase).advice).not.toMatch(/ : /u)
    }
  })
})

test('a gain is said by its two bounds, each with its sign', () => {
  expect(said(gainWords(GAIN.gain_kg_per_week))).toBe('+0,15 à +0,25 kg par semaine')
})
