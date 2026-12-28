import { Array as Arr, Option } from 'effect'
import { describe, expect, test } from 'vitest'

import type { Feat } from '../../game/achievements.ts'
import type { GameView } from '../../game/game.ts'

import {
  COMEBACK,
  ENDURANCE,
  FIRST_MILESTONE,
  FRESH,
  HABIT,
  HEAVY,
  HOURS,
  PIANO_RANK,
  PIANO_RECORDS,
  READING_RANK,
  READING_RECORDS,
  TODAY,
  VIEW,
} from './testing.ts'
import { earnedOf, latestWeek, leadOf, recordsToCome } from './words.ts'

const FIRST_DAY = 'Tes domaines prendront forme au fil des jours.'

const said = (tab: Parameters<typeof leadOf>[1], over: Partial<GameView>) =>
  leadOf({ ...VIEW, ...over }, tab)

describe('the sentence of the domains', () => {
  test('is what was done for the first goal', () => {
    expect(said('domains', {})).toBe('Tu as cumulé 32 h sur «\u00A0Apprendre le piano\u00A0».')
    expect(said('domains', { pillars: [ENDURANCE, READING_RANK] })).toBe(READING_RANK.done)
  })

  test('is the tenth level first, wherever it is', () => {
    const top = {
      ...ENDURANCE,
      level: 10,
      done: 'Tu as atteint le niveau 10 en endurance.',
    }
    expect(said('domains', { pillars: [PIANO_RANK, top] })).toBe(top.done)
  })

  test('sends to the figures while nothing stands out, and waits for them on a first day', () => {
    const waiting = { ...PIANO_RANK, done: null, metrics: [] }
    expect(said('domains', { pillars: [waiting, ENDURANCE] })).toBe(
      'Retrouve les chiffres qui déterminent ton niveau dans chaque domaine.'
    )
    expect(said('domains', FRESH)).toBe(FIRST_DAY)
  })
})

describe('the sentence of the records', () => {
  test('is the latest best week, in hours or in times', () => {
    expect(said('records', { records: { goals: [PIANO_RECORDS], lifts: [] } })).toBe(
      'Ta meilleure semaine sur «\u00A0Apprendre le piano\u00A0» a duré 4 h 10.'
    )
    // Counted in times, its week began a week later
    expect(said('records', {})).toBe(
      'Ta meilleure semaine pour «\u00A0Lire vingt livres\u00A0» compte trois actions validées.'
    )
    const counting = (times: number) => {
      const best_week = { week: '2026-12-21', times, minutes: null }
      return said('records', {
        records: { goals: [{ ...READING_RECORDS, best_week }], lifts: [] },
      })
    }
    expect(counting(14)).toBe(
      'Ta meilleure semaine pour «\u00A0Lire vingt livres\u00A0» compte 14 actions validées.'
    )
    expect(counting(1)).toBe(
      'Ta meilleure semaine pour «\u00A0Lire vingt livres\u00A0» compte une action validée.'
    )
  })

  test('is the heaviest lift without a goal, and says where they will be without any', () => {
    expect(said('records', { records: { goals: [], lifts: VIEW.records.lifts } })).toBe(
      'Ton record de charge sur «\u00A0Presse à cuisses\u00A0» est de 80 kg.'
    )
    expect(said('records', { records: FRESH.records })).toBe('Tes records s’afficheront ici.')
    expect(said('records', FRESH)).toBe(FIRST_DAY)
  })

  test('keeps the half kilo of a load', () => {
    const lifts = Arr.map(VIEW.records.lifts, (lift) => ({ ...lift, top_kg: 82.5 }))
    expect(said('records', { records: { goals: [], lifts } })).toBe(
      'Ton record de charge sur «\u00A0Presse à cuisses\u00A0» est de 82,5 kg.'
    )
  })

  test('takes the first of two weeks alike', () => {
    const alike = {
      ...READING_RECORDS,
      best_week: { ...READING_RECORDS.best_week, week: '2026-12-14' },
    }
    expect(Option.map(latestWeek([PIANO_RECORDS, alike]), ({ title }) => title)).toStrictEqual(
      Option.some('Apprendre le piano')
    )
    expect(Option.isNone(latestWeek([]))).toBe(true)
  })
})

describe('the records to come', () => {
  // True before the first one, once the only goal is reached, and of sessions without a load
  test.for([
    {
      feats: [FIRST_MILESTONE, HEAVY],
      shown:
        'Tu verras ici la meilleure semaine de chaque objectif en cours et la charge la plus lourde de chaque exercice.',
    },
    {
      feats: [FIRST_MILESTONE],
      shown: 'Tu verras ici la meilleure semaine de chaque objectif en cours.',
    },
    { feats: [HEAVY], shown: 'Tu verras ici la charge la plus lourde de chaque exercice.' },
  ])('$shown', ({ feats, shown }) => {
    expect(recordsToCome(feats)).toBe(shown)
  })
})

describe('the sentence of the feats', () => {
  const on = (day: string): Feat => ({ ...HABIT, state: 'earned', on: day })
  test.for([
    {
      feats: [FIRST_MILESTONE, HABIT, HOURS],
      lead: 'Tu as obtenu deux hauts faits. Le dernier date du 20 décembre.',
    },
    {
      feats: [on(TODAY), FIRST_MILESTONE],
      lead: 'Tu as obtenu deux hauts faits. Le dernier date d’aujourd’hui.',
    },
    {
      feats: [on('2026-12-23'), FIRST_MILESTONE],
      lead: 'Tu as obtenu deux hauts faits. Le dernier date d’hier.',
    },
    {
      feats: [on('2025-05-01'), on('2025-04-01')],
      lead: 'Tu as obtenu deux hauts faits. Le dernier date du 1er mai 2025.',
    },
    { feats: [HABIT, HOURS], lead: 'Tu as obtenu un haut fait le 20 décembre.' },
    { feats: [on('2025-05-01')], lead: 'Tu as obtenu un haut fait le 1er mai 2025.' },
    { feats: [on('2026-12-23')], lead: 'Tu as obtenu un haut fait hier.' },
    { feats: [COMEBACK, HOURS, HEAVY], lead: 'Voici comment obtenir ton premier haut fait.' },
  ])('$lead', ({ feats, lead }) => {
    expect(said('feats', { feats })).toBe(lead)
  })

  test('waits for them on a first day', () => {
    expect(said('feats', FRESH)).toBe(FIRST_DAY)
  })

  test('puts the latest one first', () => {
    expect(earnedOf([FIRST_MILESTONE, HOURS, HABIT])).toStrictEqual([HABIT, FIRST_MILESTONE])
  })
})
