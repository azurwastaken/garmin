import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'
import type { Facts } from '../goals/facts.ts'
import type { Goal, Milestone } from '../goals/goal.ts'
import type { Time } from '../goals/practice.ts'
import { methodOf, PIANO, pianoGoal, playing } from '../goals/testing.ts'

import { enduranceRank, goalRank, recoveryRank, strengthRank } from './ranks.ts'
import type { PillarRank } from './ranks.ts'

// The levels, on made-up days up to Thursday the 24th of December 2026: the 90 days run from the 26th of
// September, the 13 weeks from Monday the 28th, the 28 days from the 27th of November

const TODAY = '2026-12-24'

const daysFrom = (first: string, count: number) =>
  Arr.map(Arr.range(1, count), (nth) => addDays(first, nth - 1))
const saidOf = ({ level, tier, progress, gate }: PillarRank) => ({ level, tier, progress, gate })

describe('endurance', () => {
  // An hour a day
  const hourly = (first: string, hours: number) =>
    Arr.map(daysFrom(first, hours), (day) => ({ day, minutes: 60 }))
  const rank = (
    sessions: Parameters<typeof enduranceRank>[0]['sessions'],
    vo2max: number | null = null
  ) => enduranceRank({ today: TODAY, ever: true, sessions, vo2max })

  test('is the hours of the last 90 days, the first of them included', () => {
    const solid = rank(hourly('2026-09-26', 46), 48.3)
    expect(solid).toStrictEqual({
      id: null,
      kind: 'endurance',
      label: 'Endurance',
      level: 6,
      tier: 'Solide',
      progress: 0.92,
      gate: 'Encore 4 h d’endurance pour atteindre le niveau 7.',
      done: null,
      window: 'Sur les 90 derniers jours',
      metrics: [
        { label: 'Activité aérobie', value: '46 h', unit: 'sur 50 h' },
        { label: 'Semaines actives', value: '7', unit: 'sur 13' },
        { label: 'VO₂ max', value: '48,3', unit: 'ml/kg/min' },
      ],
    })
    expect(
      rank([{ day: '2026-09-25', minutes: 60 }, ...hourly('2026-09-26', 46)], 48.3)
    ).toStrictEqual(solid)
    expect(saidOf(rank(hourly('2026-09-26', 50)))).toStrictEqual({
      level: 7,
      tier: 'Avancé',
      progress: 0.76,
      gate: 'Encore 16 h d’endurance pour atteindre le niveau 8.',
    })
  })

  test('says what is left to the minute, and agrees with it', () => {
    const { level, progress, gate, metrics } = rank([{ day: TODAY, minutes: 279.6 }])
    expect({ level, progress, gate }).toStrictEqual({
      level: 1,
      progress: 0.93,
      gate: 'Encore 20 min d’endurance pour atteindre le niveau 2.',
    })
    expect(metrics[0]).toStrictEqual({
      label: 'Activité aérobie',
      value: '4 h 40',
      unit: 'sur 5 h',
    })
    // Never full before the level is reached
    expect(rank([{ day: TODAY, minutes: 299 }]).progress).toBe(0.99)
    // Four outings of five hours in all, a hair under once their seconds are divided and added up
    const four = Arr.map([4777, 5072, 4681, 3470], (seconds) => ({
      day: TODAY,
      minutes: seconds / 60,
    }))
    expect(rank(four)).toMatchObject({
      level: 2,
      gate: 'Encore 5 h d’endurance pour atteindre le niveau 3.',
    })
  })

  test('has no level above the tenth', () => {
    const top = rank(Arr.map(daysFrom('2026-09-26', 50), (day) => ({ day, minutes: 120 })))
    expect(saidOf(top)).toStrictEqual({
      level: 10,
      tier: 'Maître',
      progress: 1,
      gate: 'Niveau maximal atteint.',
    })
    expect(top.done).toBe('Tu as atteint le niveau 10 en endurance.')
    expect(top.metrics[0]).toStrictEqual({
      label: 'Activité aérobie',
      value: '100 h',
      unit: null,
    })
  })

  test('counts the weeks from Monday, one of them older than the 90 days on a Sunday', () => {
    const { level, metrics } = enduranceRank({
      today: '2026-12-27',
      ever: true,
      sessions: [{ day: '2026-09-28', minutes: 60 }],
      vo2max: null,
    })
    expect(level).toBe(1)
    expect(metrics).toStrictEqual([
      { label: 'Activité aérobie', value: '0 min', unit: 'sur 5 h' },
      { label: 'Semaines actives', value: '1', unit: 'sur 13' },
    ])
  })

  test('waits for a first outing, not for the one after a long rest', () => {
    const none = { today: TODAY, sessions: [], vo2max: null }
    expect(enduranceRank({ ...none, ever: false })).toStrictEqual({
      id: null,
      kind: 'endurance',
      label: 'Endurance',
      level: 1,
      tier: 'Débutant',
      progress: 0,
      gate: 'Une première sortie lancera ton suivi.',
      done: null,
      window: 'En attente des premières données.',
      metrics: [],
    })
    expect(enduranceRank({ ...none, ever: true })).toMatchObject({
      level: 1,
      progress: 0,
      gate: 'Encore 5 h d’endurance pour atteindre le niveau 2.',
      window: 'Sur les 90 derniers jours',
      metrics: [{ label: 'Activité aérobie', value: '0 min', unit: 'sur 5 h' }],
    })
  })
})

describe('strength', () => {
  test('is the sessions of the last 90 days, the lifts beside', () => {
    const rank = strengthRank({
      today: TODAY,
      days: ['2026-09-25', ...daysFrom('2026-09-26', 26)],
      ratios: [
        { day: '2026-09-25', name: 'Soulevé de terre', ratio: 1.4 },
        { day: '2026-09-26', name: 'Soulevé de terre', ratio: 1.28 },
        { day: '2026-10-26', name: 'Fente bulgare', ratio: 0.41 },
      ],
    })
    expect(rank).toStrictEqual({
      id: null,
      kind: 'strength',
      label: 'Renfo',
      level: 6,
      tier: 'Solide',
      progress: 0.84,
      gate: 'Encore 5 séances pour atteindre le niveau 7.',
      done: null,
      window: 'Sur les 90 derniers jours',
      metrics: [
        { label: 'Séances terminées', value: '26', unit: 'sur 31' },
        { label: 'Force estimée', value: '1,28', unit: '× ton poids' },
      ],
    })
    expect(strengthRank({ today: TODAY, days: daysFrom('2026-12-01', 3), ratios: [] }).gate).toBe(
      'Encore 1 séance pour atteindre le niveau 2.'
    )
    expect(strengthRank({ today: TODAY, days: daysFrom('2026-10-01', 45), ratios: [] }).done).toBe(
      'Tu as atteint le niveau 10 en renfo.'
    )
  })

  test('waits for a first session, not for the one after a summer without', () => {
    const saidWith = (days: ReadonlyArray<string>) => {
      const { level, gate, metrics } = strengthRank({ today: TODAY, days, ratios: [] })
      return { level, gate, metrics }
    }
    expect(saidWith([])).toStrictEqual({
      level: 1,
      gate: 'Termine ta première séance de renfo.',
      metrics: [],
    })
    expect(saidWith(daysFrom('2026-06-01', 50))).toStrictEqual({
      level: 1,
      gate: 'Encore 4 séances pour atteindre le niveau 2.',
      metrics: [{ label: 'Séances terminées', value: '0', unit: 'sur 4' }],
    })
  })
})

describe('recovery', () => {
  const each = (days: ReadonlyArray<string>, value: number) =>
    Arr.map(days, (day) => [day, value] as const)

  test('is the nights of 7 hours of the last 28 days, a night on the day it ends', () => {
    const nights = [
      ...each(['2026-11-26'], 8),
      ...each(daysFrom('2026-11-27', 21), 7),
      ...each(['2026-12-18'], 6 + 59 / 60),
    ]
    const facts: Facts = new Map([
      ['sleep_h', new Map(nights)],
      ['steps', new Map([...each(daysFrom('2026-12-01', 5), 8000), ['2026-12-10', 7999]])],
      ['meals_logged', new Map([...each(daysFrom('2026-12-01', 20), 0), ['2026-12-21', 1]])],
    ])
    expect(recoveryRank({ today: TODAY, ever: true, facts })).toStrictEqual({
      id: null,
      kind: 'recovery',
      label: 'Récupération',
      level: 7,
      tier: 'Avancé',
      progress: 0.95,
      gate: 'Encore 1 nuit de 7 h ou plus pour atteindre le niveau 8.',
      done: null,
      window: 'Sur les 28 derniers jours',
      metrics: [
        { label: 'Nuits de 7 h ou plus', value: '21', unit: 'sur 22' },
        { label: '8\u202F000 pas ou plus', value: '5', unit: 'jours' },
        { label: 'Repas notés', value: '1', unit: 'jour' },
      ],
    })
  })

  test('has a line a measure that is known alone', () => {
    // The meals are read, and none was ever noted
    const facts: Facts = new Map([
      ['sleep_h', new Map(each(daysFrom('2026-12-19', 6), 6.5))],
      ['steps', new Map()],
      ['meals_logged', new Map(each(daysFrom('2026-11-27', 28), 0))],
    ])
    const { level, progress, gate, metrics } = recoveryRank({ today: TODAY, ever: true, facts })
    expect({ level, progress, gate, metrics }).toStrictEqual({
      level: 1,
      progress: 0,
      gate: 'Encore 4 nuits de 7 h ou plus pour atteindre le niveau 2.',
      metrics: [{ label: 'Nuits de 7 h ou plus', value: '0', unit: 'sur 4' }],
    })
  })

  test('waits for a first night, whatever the steps say', () => {
    const steps: Facts = new Map([['steps', new Map(each(['2026-12-20'], 9000))]])
    expect(recoveryRank({ today: TODAY, ever: false, facts: steps })).toMatchObject({
      level: 1,
      gate: 'Tes premières nuits apparaîtront ici.',
      window: 'Sur les 28 derniers jours',
      metrics: [{ label: '8\u202F000 pas ou plus', value: '1', unit: 'jour' }],
    })
    expect(recoveryRank({ today: TODAY, ever: false, facts: new Map() })).toMatchObject({
      level: 1,
      gate: 'Tes premières nuits apparaîtront ici.',
      window: 'En attente des premières données.',
      metrics: [],
    })
    // A month without the watch
    expect(recoveryRank({ today: TODAY, ever: true, facts: new Map() })).toMatchObject({
      level: 1,
      gate: 'Encore 4 nuits de 7 h ou plus pour atteindre le niveau 2.',
      metrics: [{ label: 'Nuits de 7 h ou plus', value: '0', unit: 'sur 4' }],
    })
  })
})

describe('a goal', () => {
  const hours = (count: number): ReadonlyArray<Time> =>
    Arr.map(daysFrom('2026-10-05', count), (day) => ({ day, done: true, minutes: 60 }))
  const times = (count: number): ReadonlyArray<Time> =>
    Arr.map(daysFrom('2026-10-05', count), (day) => ({ day, done: true, minutes: null }))
  // Some reached, some not
  const steps = (reached: number, left: number): ReadonlyArray<Milestone> =>
    Arr.map(Arr.take([1, 2, 3, 4, 5, 6, 7], reached + left), (nth) => ({
      id: instantOf(Date.parse('2026-10-05T09:00:00.000Z') + nth),
      text: `Morceau ${nth}`,
      by: null,
      done: nth <= reached ? '2026-11-20' : null,
    }))
  const rank = (
    done: ReadonlyArray<Time>,
    milestones: ReadonlyArray<Milestone>,
    extra: Partial<Goal> = {}
  ) => goalRank(pianoGoal({ milestones, ...extra }), done)

  test('climbs with its hours and its milestones, both', () => {
    expect(rank(hours(32), steps(2, 1))).toStrictEqual({
      id: PIANO,
      kind: 'goal',
      label: 'Apprendre le piano',
      level: 4,
      tier: 'Régulier',
      progress: 0.99,
      gate: 'Valide un jalon pour passer au niveau suivant.',
      done: 'Tu as cumulé 32 h sur «\u00A0Apprendre le piano\u00A0».',
      window: 'Depuis le début de l’objectif',
      metrics: [
        { label: 'Durée cumulée', value: '32 h', unit: 'sur 30 h' },
        { label: 'Jalons validés', value: '2', unit: 'sur 3' },
      ],
    })
    expect(saidOf(rank(hours(32), steps(3, 0)))).toStrictEqual({
      level: 5,
      tier: 'Solide',
      progress: 0.71,
      gate: 'Encore 13 h de pratique pour atteindre le niveau 6.',
    })
    expect(saidOf(rank(hours(24), steps(3, 1)))).toStrictEqual({
      level: 4,
      tier: 'Régulier',
      progress: 0.8,
      gate: 'Encore 6 h de pratique pour atteindre le niveau 5.',
    })
    // Just the thirty hours: the milestone alone is missing
    expect(rank(hours(30), steps(2, 1)).gate).toBe('Valide un jalon pour passer au niveau suivant.')
    expect(rank(hours(24), steps(2, 1)).gate).toBe(
      'Encore 6 h de pratique et un jalon pour atteindre le niveau 5.'
    )
  })

  test('asks for a milestone it does not have', () => {
    const { level, gate, metrics } = rank(hours(60), [])
    expect({ level, gate }).toStrictEqual({
      level: 2,
      gate: 'Ajoute un jalon à cet objectif pour passer au niveau suivant.',
    })
    expect(metrics[1]).toStrictEqual({ label: 'Jalons validés', value: '0', unit: 'sur 1' })
    // All of them reached, there is none to reach either
    expect(rank(hours(60), steps(1, 0)).gate).toBe(gate)
    // One added is one to reach: the level is the same
    expect(rank(hours(60), steps(0, 1))).toMatchObject({
      level: 2,
      gate: 'Valide un jalon pour passer au niveau suivant.',
    })
  })

  test('counts its times when it was never counted in minutes', () => {
    const { level, progress, gate, metrics } = rank(times(18), steps(2, 0))
    expect({ level, progress, gate, metrics }).toStrictEqual({
      level: 3,
      progress: 0.6,
      gate: 'Encore 12 fois pour atteindre le niveau 4.',
      metrics: [
        { label: 'Nombre de fois', value: '18', unit: 'sur 30' },
        { label: 'Jalons validés', value: '2', unit: 'sur 2' },
      ],
    })
  })

  test('is full at the tenth level', () => {
    expect(rank(hours(200), steps(5, 1))).toMatchObject({
      level: 10,
      progress: 1,
      gate: 'Niveau maximal atteint.',
      metrics: [
        { label: 'Durée cumulée', value: '200 h', unit: null },
        { label: 'Jalons validés', value: '5', unit: null },
      ],
    })
  })

  test('says first what was done of it, the milestones once they are ahead of the practice', () => {
    const name = '«\u00A0Apprendre le piano\u00A0»'
    expect(rank(hours(200), steps(5, 1)).done).toBe(`Tu as atteint le niveau 10 sur ${name}.`)
    // Level 4 with three milestones: the fifth asks for no other
    expect(rank(hours(24), steps(3, 0)).done).toBe(`Tu as validé tes trois jalons pour ${name}.`)
    expect(rank(hours(24), steps(3, 1)).done).toBe(`Tu as validé trois jalons pour ${name}.`)
    expect(rank(hours(6), steps(1, 1)).done).toBe(`Tu as validé un jalon pour ${name}.`)
    expect(rank(hours(6), steps(1, 0)).done).toBe(`Tu as validé un jalon pour ${name}.`)
    expect(rank(hours(6), []).done).toBe(`Tu as cumulé 6 h sur ${name}.`)
    expect(rank(times(18), steps(1, 1)).done).toBe(`Tu as pratiqué 18 fois pour ${name}.`)
    expect(rank([], steps(0, 2)).done).toBeNull()
  })

  test('waits for its first time, a milestone reached already or not', () => {
    expect(rank([], [])).toMatchObject({
      level: 1,
      progress: 0,
      gate: 'Note ta première séance.',
      window: 'En attente des premières données.',
      metrics: [],
    })
    // Level 2 asks for no milestone
    expect(rank([], steps(1, 2))).toMatchObject({
      level: 1,
      gate: 'Note ta première séance.',
      window: 'Depuis le début de l’objectif',
      metrics: [{ label: 'Jalons validés', value: '1', unit: null }],
    })
  })

  test('waits for a method while it has none, and for no note of what the data say', () => {
    expect(rank([], [], { method: null }).gate).toBe('Choisis une méthode pour commencer.')
    const read = playing({ dose: null, check: { metric: 'meals_logged', at_least: 3 } })
    expect(rank([], [], { method: methodOf([read]) }).gate).toBe(
      'Tes premiers jours apparaîtront ici.'
    )
    expect(rank([], [], { method: methodOf([read, playing()]) }).gate).toBe(
      'Note ta première séance.'
    )
  })
})
