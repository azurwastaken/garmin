import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../../caffeine/intake.ts'
import type { BossChoice, BossRef, GoalChoice } from '../../game/season.ts'
import { SlugSchema } from '../../races/slug.ts'

import { offeredBosses, offeredGoals } from './season-offers.ts'
import { BOOK_REF, QUAYS_REF, READING, RUNNING, WOODS_REF } from './testing-seasons.ts'

const SPAN = { from: '2026-12-01', to: '2027-02-28' }
const raceOn = (day: string): BossChoice => ({
  ref: { kind: 'race', slug: SlugSchema.make(`${day}-tour-du-lac`) },
  name: `Tour du lac ${day}`,
  day,
  until: day,
})
const milestone = (day: string | null, until: string | null = null): BossChoice => ({
  ref: BOOK_REF,
  name: 'Finir le deuxième livre',
  day,
  until,
})
const named = (offers: ReadonlyArray<{ readonly name: string }>) =>
  Arr.map(offers, ({ name }) => name)
const racesOf = (days: ReadonlyArray<string>, span = SPAN, kept: ReadonlyArray<BossRef> = []) =>
  Arr.map(
    offeredBosses({ goals: null, races: Arr.map(days, raceOn), milestones: null }, span, kept),
    ({ day }) => day
  )
const milestonesOf = (one: BossChoice, kept: ReadonlyArray<BossRef> = []) =>
  offeredBosses({ goals: null, races: null, milestones: [one] }, SPAN, kept)

describe('goals', () => {
  const goals: ReadonlyArray<GoalChoice> = [
    { ref: READING, name: 'Lire vingt livres', until: '2026-11-30' },
    { ref: RUNNING, name: 'Courir 10 km', until: '2026-12-01' },
  ]

  test('offers those open on the first day', () => {
    expect(named(offeredGoals(goals, '2026-12-01', []))).toStrictEqual(['Courir 10 km'])
  })

  test('keeps the one it has, though over, and says one that is gone', () => {
    const gone = instantOf(Date.parse('2026-01-01T09:00:00.000Z'))
    expect(offeredGoals(goals, '2027-01-01', [READING, gone])).toStrictEqual([
      { ref: READING, name: 'Lire vingt livres', day: null, line: null },
      { ref: gone, name: 'Référence indisponible', day: null, line: 'À remplacer' },
    ])
  })
})

describe('tests', () => {
  test('offers the races of both ends and in between, by date', () => {
    expect(
      racesOf(['2027-02-28', '2026-11-30', '2027-03-01', '2026-12-01', '2027-01-03'])
    ).toStrictEqual(['2026-12-01', '2027-01-03', '2027-02-28'])
  })

  test('offers none while a date is missing', () => {
    expect(racesOf(['2027-01-03'], { ...SPAN, from: '' })).toStrictEqual([])
    expect(racesOf(['2027-01-03'], { ...SPAN, to: '' })).toStrictEqual([])
  })

  test('says its kind and its day', () => {
    expect(
      offeredBosses(
        { goals: null, races: [raceOn('2027-01-03')], milestones: [milestone('2027-01-10')] },
        SPAN,
        []
      )
    ).toMatchObject([
      { name: 'Tour du lac 2027-01-03', day: '2027-01-03', line: 'Course · 3 janv. 2027' },
      { name: 'Finir le deuxième livre', day: '2027-01-10', line: 'Jalon · 10 janv. 2027' },
    ])
  })

  test('leaves out a milestone reached before the first day', () => {
    expect(named(milestonesOf(milestone('2027-01-10', '2026-11-30')))).toStrictEqual([])
    expect(named(milestonesOf(milestone('2027-01-10', '2026-12-01')))).toHaveLength(1)
  })

  test('offers no milestone without a date, but keeps the one it has', () => {
    expect(milestonesOf(milestone(null))).toStrictEqual([])
    expect(milestonesOf(milestone(null), [BOOK_REF])).toMatchObject([{ day: null, line: 'Jalon' }])
  })

  test('keeps what was chosen once the dates have moved away, the undated after, the gone last', () => {
    const far = raceOn('2027-05-01')
    const offers = offeredBosses(
      { goals: null, races: [far], milestones: [milestone(null)] },
      SPAN,
      [WOODS_REF, BOOK_REF, far.ref]
    )
    expect(named(offers)).toStrictEqual([
      'Tour du lac 2027-05-01',
      'Finir le deuxième livre',
      'Référence indisponible',
    ])
  })

  test('says nothing of a part that is off', () => {
    const kept = [QUAYS_REF, BOOK_REF]
    expect(
      Arr.map(
        offeredBosses({ goals: null, races: null, milestones: [] }, SPAN, kept),
        ({ ref }) => ref
      )
    ).toStrictEqual([BOOK_REF])
    expect(
      Arr.map(
        offeredBosses({ goals: null, races: [], milestones: null }, SPAN, kept),
        ({ ref }) => ref
      )
    ).toStrictEqual([QUAYS_REF])
  })
})
