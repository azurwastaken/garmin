import { Number as Num } from 'effect'
import { describe, expect, test } from 'vitest'

import type { Measure } from '../../experiments/experiment.ts'
import { GAUGES } from '../../experiments/reading.ts'
import type { Unit } from '../../experiments/reading.ts'
import { PIANO } from '../../goals/testing.ts'

import { decidedOn, TOO_FEW, trialView, underWay } from './testing.ts'
import {
  adviceOf,
  askedWords,
  figureOf,
  foreseenWords,
  gapWords,
  howWords,
  illWords,
  leadOf,
  leavesWords,
  overWords,
  progressOf,
  rowWords,
  tooFewOf,
  triedDays,
} from './words.ts'
import type { Compared } from './words.ts'

// The sentences of the drawing (lot 5), a trial of fourteen days from Monday the 16th of November 2026

const SCORE = { metric: 'sleep_score' } as const
const STEPS = { metric: 'steps' } as const
const WEIGHT = { metric: 'weight_slope' } as const
const VOLUME = { metric: 'goal_volume', goal: PIANO } as const

const TOO_FEW_LEAD = 'Il manque des mesures pour comparer les deux périodes.'

describe('before its last day is over', () => {
  const said = (measure: Measure, state: ReturnType<typeof underWay>, today = '2026-11-21') => ({
    lead: leadOf(trialView(state, { measure }), today, false),
    ...progressOf(measure.metric, state),
  })

  test('says it is saved, then what is still needed, then when one can decide', () => {
    const waits = 'La comparaison commencera quand il y aura assez de mesures.'
    expect(said(SCORE, { kind: 'planned' })).toStrictEqual({
      lead: 'Ton essai est enregistré.',
      count: null,
      text: waits,
    })
    expect(said(SCORE, underWay(1, 0, 10))).toStrictEqual({
      lead: 'Ton essai est enregistré.',
      count: '0 nuit mesurée pendant l’essai',
      text: waits,
    })
    expect(said(SCORE, underWay(6, 5, 5))).toStrictEqual({
      lead: 'Encore cinq nuits mesurées pour comparer les deux périodes.',
      count: '5 nuits mesurées pendant l’essai',
      text: 'La période de référence compte 28 nuits. Il faut au moins 10 nuits de chaque côté.',
    })
    expect(said(SCORE, underWay(12, 11, 0))).toStrictEqual({
      lead: 'Tu pourras décider à partir du 30 novembre.',
      count: '11 nuits mesurées pendant l’essai',
      text: 'La période de référence compte 28 nuits. Le résultat sera disponible à la fin de l’essai.',
    })
    expect(said(SCORE, underWay(13, 6, null)).lead).toBe(TOO_FEW_LEAD)
  })

  test('counts nights, days and weigh-ins, one or several', () => {
    const lead = (measure: Measure, missing: number) => said(measure, underWay(6, 1, missing)).lead
    expect(lead(SCORE, 1)).toBe('Encore une nuit mesurée pour comparer les deux périodes.')
    expect(lead(STEPS, 1)).toBe('Encore un jour mesuré pour comparer les deux périodes.')
    expect(lead(STEPS, 6)).toBe('Encore six jours mesurés pour comparer les deux périodes.')
    expect(lead(WEIGHT, 5)).toBe('Encore cinq pesées mesurées pour comparer les deux périodes.')
    expect(said(STEPS, underWay(6, 1, 6))).toMatchObject({
      count: '1 jour mesuré pendant l’essai',
      text: 'La période de référence compte 28 jours. Il faut au moins 10 jours avant l’essai et 7 pendant.',
    })
  })

  test('counts what there is even once it can no longer be enough', () => {
    expect(said(SCORE, underWay(12, 0, null))).toMatchObject({
      lead: TOO_FEW_LEAD,
      count: '0 nuit mesurée pendant l’essai',
      text: 'La période de référence compte 28 nuits. Il faut au moins 10 nuits de chaque côté.',
    })
  })
})

const compared = (
  unit: Unit,
  [before, during]: readonly [number, number],
  says: Compared['says']
): Compared => ({
  kind: 'compared',
  measured: { before: 28, during: 14 },
  ill: { before: 0, during: 0 },
  unit,
  before,
  during,
  gap: Num.round(during - before, GAUGES[unit].digits),
  says,
  asked: null,
})

// The page's first sentence, what the decision says, and the gap
const read = (measure: Measure, ...result: Parameters<typeof compared>) => {
  const outcome = compared(...result)
  const trial = trialView({ kind: 'over', result: outcome }, { measure })
  return [leadOf(trial, '2026-11-30', false), adviceOf(outcome), gapWords(outcome)]
}

const KEEP = 'Tu peux garder ce changement si tu le souhaites.'
const DROP = 'Tu peux abandonner cet essai si tu le souhaites.'
const FELT = 'Qu’as-tu ressenti\u00A0?'

describe('once it is over', () => {
  test('says how far apart the periods are, each measure in its own words', () => {
    expect(read(SCORE, 'points', [72, 78], 'keep')).toStrictEqual([
      'Ton score de sommeil a augmenté de 6 points pendant l’essai.',
      `L’écart dépasse le seuil de 3 points. ${KEEP}`,
      '+6 points',
    ])
    expect(read({ metric: 'sleep_h' }, 'minutes', [420, 445], 'keep')).toStrictEqual([
      'Tu as dormi en moyenne 25 min de plus par nuit pendant l’essai.',
      `L’écart dépasse le seuil de 20 min. ${KEEP}`,
      '+25 min',
    ])
    expect(read({ metric: 'hrv' }, 'ms', [52, 57], 'keep')).toStrictEqual([
      'Ta variabilité cardiaque a augmenté de 5 ms pendant l’essai.',
      `L’écart dépasse le seuil de 4 ms. ${KEEP}`,
      '+5 ms',
    ])
    expect(read({ metric: 'resting_hr' }, 'bpm', [52, 49.5], 'keep')).toStrictEqual([
      'Ta fréquence cardiaque au repos a baissé de 2,5 bpm pendant l’essai.',
      `L’écart dépasse le seuil de 2 bpm. ${KEEP}`,
      '−2,5 bpm',
    ])
    expect(read(STEPS, 'steps', [8200, 9350], 'keep')).toStrictEqual([
      'Tu as fait en moyenne 1\u202F150 pas de plus par jour pendant l’essai.',
      `L’écart dépasse le seuil de 1\u202F000 pas par jour. ${KEEP}`,
      '+1\u202F150 pas par jour',
    ])
    expect(
      read({ metric: 'goal_adherence', goal: PIANO }, 'percent', [60, 80], 'keep')
    ).toStrictEqual([
      'Ta régularité est passée de 60 % à 80 %.',
      `L’écart dépasse le seuil de 15 points. ${KEEP}`,
      '+20 points',
    ])
    expect(read(VOLUME, 'minutes_a_week', [135, 180], 'keep')).toStrictEqual([
      'Le temps consacré à ton objectif est passé de 2 h 15 à 3 h par semaine.',
      `L’écart dépasse le seuil de 30 min par semaine. ${KEEP}`,
      '+45 min par semaine',
    ])
    expect(read(VOLUME, 'times_a_week', [3, 4], 'keep')).toStrictEqual([
      'Tu as fait 4 séances par semaine pendant l’essai, contre 3 avant.',
      `L’écart atteint le seuil de 1 fois par semaine. ${KEEP}`,
      '+1 fois par semaine',
    ])
  })

  test('says the other way with the same words, and offers to drop it', () => {
    expect(read(SCORE, 'points', [72, 68], 'drop')).toStrictEqual([
      'Ton score de sommeil a baissé de 4 points pendant l’essai.',
      `L’écart dépasse le seuil de 3 points. ${DROP}`,
      '−4 points',
    ])
    expect(read({ metric: 'sleep_h' }, 'minutes', [485, 420], 'drop')).toStrictEqual([
      'Tu as dormi en moyenne 65 min de moins par nuit pendant l’essai.',
      `L’écart dépasse le seuil de 20 min. ${DROP}`,
      '−65 min',
    ])
    expect(read(VOLUME, 'times_a_week', [3.5, 1.5], 'drop')[0]).toBe(
      'Tu as fait 1,5 séance par semaine pendant l’essai, contre 3,5 avant.'
    )
  })

  test('calls a small gap too small, and says when it is on the threshold', () => {
    expect(read(SCORE, 'points', [72, 73], 'inconclusive')).toStrictEqual([
      'Un point d’écart, c’est trop peu pour trancher.',
      `L’écart reste sous le seuil de 3 points. ${FELT}`,
      '+1 point',
    ])
    expect(read(SCORE, 'points', [72, 73.9], 'inconclusive')[0]).toBe(
      '1,9 point d’écart, c’est trop peu pour trancher.'
    )
    expect(read(SCORE, 'points', [72.4, 74.5], 'inconclusive')).toStrictEqual([
      '2,1 points d’écart, c’est trop peu pour trancher.',
      `L’écart reste sous le seuil de 3 points. ${FELT}`,
      '+2,1 points',
    ])
    expect(read(SCORE, 'points', [72, 75], 'keep')[1]).toBe(
      `L’écart atteint le seuil de 3 points. ${KEEP}`
    )
    expect(read(SCORE, 'points', [72, 72], 'inconclusive')).toStrictEqual([
      'Aucun écart entre les deux périodes.',
      `L’écart reste sous le seuil de 3 points. ${FELT}`,
      '0 point',
    ])
  })

  test('gives a weight its two slopes whatever their gap, and never says which is better', () => {
    expect(read(WEIGHT, 'kg_a_week', [-0.14, -0.42], 'inconclusive')).toStrictEqual([
      'La variation de ton poids est passée de −0,14 à −0,42 kg par semaine.',
      `L’écart dépasse le seuil de 0,25 kg par semaine. ${FELT}`,
      '−0,28 kg par semaine',
    ])
    expect(read(WEIGHT, 'kg_a_week', [-0.14, 0.02], 'inconclusive')[0]).toBe(
      'La variation de ton poids est passée de −0,14 à 0,02 kg par semaine.'
    )
  })

  test('says what is missing when the days cannot be compared', () => {
    expect(leadOf(trialView({ kind: 'over', result: TOO_FEW }), '2026-11-30', false)).toBe(
      TOO_FEW_LEAD
    )
    expect(adviceOf(TOO_FEW)).toBe(
      'Tu peux décider en fonction de ton ressenti, même sans comparaison.'
    )
    expect(tooFewOf('sleep_score', 14, { before: 28, during: 6 })).toStrictEqual({
      title: '6 nuits mesurées sur 14',
      text: 'Il faut au moins 10 nuits mesurées avant l’essai et 10 pendant. Tu en as 28 avant et 6 pendant.',
    })
    expect(tooFewOf('steps', 14, { before: 28, during: 1 })).toStrictEqual({
      title: '1 jour mesuré sur 14',
      text: 'Il faut au moins 10 jours mesurés avant l’essai et 7 pendant. Tu en as 28 avant et 1 pendant.',
    })
  })
})

describe('the figures', () => {
  test('have their unit beside them, and what they are given by under it', () => {
    expect(figureOf('points', 72.4)).toStrictEqual({ value: '72,4', small: '/ 100', per: '' })
    expect(figureOf('minutes', 420)).toStrictEqual({ value: '7 h', small: '', per: '' })
    expect(figureOf('minutes_a_week', 135)).toStrictEqual({
      value: '2 h 15',
      small: '',
      per: 'par semaine',
    })
    expect(figureOf('steps', 9350)).toStrictEqual({
      value: '9\u202F350',
      small: 'pas',
      per: 'par jour',
    })
    // A weight that hardly moves, not « −0 »
    expect(figureOf('kg_a_week', -0.001).value).toBe('0')
  })

  test('are read with the threshold, the chance and the days one tried', () => {
    const better = compared('points', [72, 78], 'keep')
    expect(howWords('sleep_score', better, 14)).toStrictEqual([
      'On compare la moyenne des scores de sommeil. Le seuil retenu est de 3 points.',
      'Un écart de cette taille peut aussi venir du hasard. D’autres changements ont pu jouer pendant ces deux semaines.',
    ])
    expect(howWords('sleep_score', compared('points', [72, 72], 'inconclusive'), 28)[1]).toBe(
      'D’autres changements ont pu jouer pendant ces quatre semaines.'
    )
    expect(howWords('sleep_score', better, 21)[1]).toMatch(/pendant ces 21 jours\.$/u)
    expect(howWords('goal_volume', compared('times_a_week', [3, 4], 'keep'), 14)[0]).toBe(
      'Une durée manque. Pour les deux périodes, on compare le nombre de séances par semaine de suivi. Le seuil retenu est de 1 fois par semaine.'
    )
  })

  test('leave the days of an illness out, on one side or on both', () => {
    expect(illWords({ before: 2, during: 2 })).toBe(
      '4 jours de maladie écartés, 2 avant et 2 pendant l’essai.'
    )
    expect(illWords({ before: 2, during: 0 })).toBe('2 jours de maladie écartés avant l’essai.')
    expect(illWords({ before: 0, during: 1 })).toBe('1 jour de maladie écarté pendant l’essai.')
  })

  test('say what the goal asked, when it was less or more', () => {
    expect(askedWords('less')).toBe('Ton objectif demandait moins pendant l’essai qu’avant.')
    expect(askedWords('more')).toBe('Ton objectif demandait plus pendant l’essai qu’avant.')
  })
})

describe('a decision', () => {
  const decided = (...of: Parameters<typeof decidedOn>) => trialView(decidedOn(...of))

  test('is said as it is taken, then by its day', () => {
    const lead = (...of: Parameters<typeof decidedOn>) => [
      leadOf(decided(...of), of[1], true),
      leadOf(decided(...of), '2026-12-02', false),
    ]
    expect(lead('kept', '2026-11-30')).toStrictEqual([
      'Tu as choisi de garder ce changement.',
      'Tu as gardé ce changement le 30 novembre.',
    ])
    expect(lead('dropped', '2026-12-01')).toStrictEqual([
      'Tu as choisi d’abandonner ce changement.',
      'Tu as abandonné ce changement hier.',
    ])
  })

  test('counts the days it was tried: those before it, when it was dropped on the way', () => {
    expect(triedDays(decided('dropped', '2026-11-21'))).toBe(5)
    expect(triedDays(decided('dropped', '2026-11-30'))).toBe(14)
    expect(triedDays(decided('kept', '2026-11-30'))).toBe(14)
  })
})

test('a trial has its days over its name, and where it is beside it in a list', () => {
  const said = (state: Parameters<typeof trialView>[0], today: string) => [
    overWords(trialView(state), today),
    rowWords(trialView(state), today),
  ]
  expect(said({ kind: 'planned' }, '2026-11-15')).toStrictEqual([
    'Du 16 au 29 nov.',
    'Commence demain',
  ])
  expect(said({ kind: 'planned' }, '2026-11-10')[1]).toBe('Commence le 16 novembre')
  expect(said(underWay(6, 5, 5), '2026-11-21')).toStrictEqual([
    'Du 16 au 29 nov.',
    'En cours · jusqu’au 29 novembre',
  ])
  expect(said({ kind: 'over', result: TOO_FEW }, '2026-11-30')).toStrictEqual([
    'Essai terminé · 14 jours',
    'À décider',
  ])
  expect(said(decidedOn('kept', '2026-11-30'), '2026-12-02')).toStrictEqual([
    'Gardé · 14 jours',
    'Gardé · 30 novembre',
  ])
  expect(said(decidedOn('dropped', '2026-11-21'), '2027-01-02')).toStrictEqual([
    'Abandonné · 5 jours',
    'Abandonné · 21 novembre 2026',
  ])
})

test('the form says both periods from what is typed', () => {
  const said = (from: string, days: number, baseline_days: number, today = '2026-11-15') =>
    foreseenWords({ from, days, baseline_days }, today)
  expect(said('2026-11-16', 14, 28)).toBe(
    'Du 16 au 29 nov., à comparer à la période du 19 oct. au 15 nov.'
  )
  // « mars » is written whole: the sentence gives it its full stop
  expect(said('2027-04-01', 14, 14, '2027-03-30')).toBe(
    'Du 1er au 14 avr., à comparer à la période du 18 au 31 mars.'
  )
})

test('what leaves for Claude is named before it does', () => {
  const then = 'Tu choisiras ensuite ce que tu veux essayer.'
  expect(
    leavesWords([
      'tes données de sommeil et de caféine',
      'tes objectifs et leurs actions',
      'les raisons de tes séances manquées',
      'tes essais',
    ])
  ).toBe(
    `Si tu continues, tes données de sommeil et de caféine, tes objectifs et leurs actions, les raisons de tes séances manquées et tes essais seront envoyés à Anthropic. ${then}`
  )
  expect(leavesWords(['tes données de sommeil'])).toBe(
    `Si tu continues, tes données de sommeil seront envoyées à Anthropic. ${then}`
  )
})
