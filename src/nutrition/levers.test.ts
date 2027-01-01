import { Array as Arr, Option, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import type { ProteinDays } from './eaten.ts'
import { leversOf, leverWindows } from './levers.ts'
import type { Lever, LeverFacts } from './levers.ts'
import { GAIN } from './testing.ts'

// Made-up facts: no real health data in the repository

const TODAY = '2026-11-24'
const WINDOWS = leverWindows(TODAY)

// 28 nights of 7 h asleep at 23:30 in Paris (22:30Z in winter)
const nights = (count: number, sleep_s: number | null = 7 * 3600, start = '22:30') =>
  Array.from({ length: count }, (_, index) => ({
    sleep_s,
    sleep_start: `2026-11-${Str.padStart(String(index + 1), 2, '0')}T${start}:00.000Z`,
  }))

const FACTS: LeverFacts = {
  active_days: 12,
  strength_sessions: 16,
  running_km: 8 * 30,
  steps: Array.from({ length: 28 }, () => 10_000),
  nights: nights(28),
}

// In a deficit, at 70 kg, nothing noted of what was eaten
const DEFICIT = { kind: 'deficit', from: '2026-11-19', to: '2027-01-31' } as const
const GIVEN = {
  target: { base_kcal: 1900, protein_g: 130 },
  weight: { kg: 70, from: '2026-11-11', to: TODAY },
  phase: DEFICIT,
  protein: { ...WINDOWS.days, noted: 0, mean_g: null },
}
type Given = Omit<Parameters<typeof leversOf>[0], 'facts' | 'windows'>

const levers = (facts: Partial<LeverFacts> = {}, given: Partial<Given> = {}) =>
  leversOf({ facts: { ...FACTS, ...facts }, windows: WINDOWS, ...GIVEN, ...given })

const lever = (key: Lever['key'], ...args: Parameters<typeof levers>) => {
  const found = Option.getOrUndefined(
    Arr.findFirst(levers(...args), (candidate) => candidate.key === key)
  )
  if (found === undefined) {
    throw new Error(`no ${key}`)
  }
  return found
}

describe('leverWindows', () => {
  test('takes the 28 days before today, the 28 nights to this morning, the 8 full weeks before this one', () => {
    // A Tuesday
    expect(leverWindows('2026-11-24')).toStrictEqual({
      days: { from: '2026-10-27', to: '2026-11-23' },
      nights: { from: '2026-10-28', to: '2026-11-24' },
      weeks: { from: '2026-09-28', to: '2026-11-22' },
    })
    // A Monday's week is its own: the 8 weeks end the day before
    expect(leverWindows('2026-11-23').weeks).toStrictEqual({ from: '2026-09-28', to: '2026-11-22' })
    // A Sunday is still in the week begun 6 days earlier
    expect(leverWindows('2026-11-29').weeks).toStrictEqual({ from: '2026-09-28', to: '2026-11-22' })
  })
})

describe('the levers', () => {
  test('counts the rest days, untracked, with the base the target is on them', () => {
    expect(lever('rest-days')).toMatchObject({
      status: 'untracked',
      measured: { value: 16, unit: 'jours sans séance', from: '2026-10-27', to: '2026-11-23' },
      kcal_per_day: null,
      text: expect.stringMatching(
        /^16 jours sans séance sur 28\. Sans séance, la cible est ta base, 1 900 kcal\. 300 kcal de trop ces jours-là font environ 39 g de graisse\.$/u
      ),
    })
  })

  test('gives the breakfast swap its saving, with nothing measured', () => {
    expect(lever('breakfast')).toMatchObject({
      status: 'untracked',
      measured: null,
      kcal_per_day: { min: 200, max: 300 },
    })
  })

  test('gives the batch cooking, the frozen vegetables and the snack their facts, untracked', () => {
    const untracked = { status: 'untracked', measured: null, kcal_per_day: null }
    expect(lever('batch-cooking')).toMatchObject({
      ...untracked,
      text: 'L’invité mystère : les soirs où tu cuisines, fais une portion de plus, mise en boîte au frigo pour le déjeuner du lendemain. C’est un déjeuner déjà prêt et dosé, sans cuisiner plus.',
    })
    expect(lever('frozen-veg')).toMatchObject({
      ...untracked,
      text: expect.stringMatching(/environ 8 min.*2 à 3 fois par semaine à la place des pâtes/u),
    })
    expect(lever('snack')).toMatchObject({
      ...untracked,
      text: expect.stringMatching(
        /vers 17–18 h.*pas en plus des kcal du jour.*au moins 2 h avant/u
      ),
    })
  })

  // At a weight of today's
  const at = (kg: number, given: Partial<Given> = {}): Partial<Given> => ({
    weight: { kg, from: TODAY, to: TODAY },
    ...given,
  })

  test('judges the plan’s protein per kg: room under 1.8 g/kg, above past 2.2, none without a weight', () => {
    // 130 g: 1.8 g/kg at 72.2 kg, under it a kg heavier
    expect(lever('protein', {}, at(72.2))).toMatchObject({
      status: 'fine',
      measured: { value: 1.8, unit: 'g/kg', from: TODAY, to: TODAY },
      text: expect.stringContaining('dans la fourchette'),
    })
    const under = lever('protein', {}, at(73.2))
    expect(under).toMatchObject({ status: 'room', measured: { value: 1.78 } })
    expect(under.text).toContain('sous la fourchette')
    expect(under.text).not.toContain('Vise le haut')
    // In the range up to 2.2 g/kg, with the advice; past it, above the range and no advice to eat more
    const top = lever('protein', {}, at(59))
    expect(top).toMatchObject({ status: 'fine', measured: { value: 2.2 } })
    expect(top.text).toContain('dans la fourchette')
    expect(top.text).toContain('Vise le haut les jours durs')
    const above = lever('protein', {}, at(58.9))
    expect(above).toMatchObject({ status: 'fine', measured: { value: 2.21 } })
    expect(above.text).toContain('au-dessus de la fourchette')
    expect(above.text).not.toContain('Vise le haut')
    expect(lever('protein', {}, { weight: null })).toMatchObject({
      status: 'no-data',
      measured: null,
    })
  })

  // Twelve days noted, 96 g on average
  const EATEN: ProteinDays = { ...WINDOWS.days, noted: 12, mean_g: 96 }

  test('judges the protein on what was eaten, once enough days are noted', () => {
    expect(lever('protein', {}, at(68.2, { phase: GAIN, protein: EATEN }))).toMatchObject({
      status: 'room',
      // The days of the meals, not those of the weight
      measured: { value: 1.41, unit: 'g/kg', from: '2026-10-27', to: '2026-11-23' },
      text: 'Tu manges 96 g de protéines par jour en moyenne (12 jours notés), 1,41 g/kg : sous la fourchette qui construit le muscle (1,6 à 2,2 g/kg, soit 109 à 150 g pour 68,2 kg).',
    })
    // The plan's 130 g would be over the range's foot
    const few = at(68.2, { protein: { ...EATEN, noted: 6, mean_g: null } })
    expect(lever('protein', {}, few)).toMatchObject({
      status: 'fine',
      measured: { value: 1.91, from: TODAY, to: TODAY },
      text: expect.stringMatching(/^Le plan prévoit 130 g de protéines, 1,91 g\/kg : dans /u),
    })
  })

  test.for([
    [GAIN, 'qui construit le muscle (1,6 à 2,2 g/kg, soit 112 à 154 g pour 70 kg)'],
    [DEFICIT, 'qui garde le muscle en déficit (1,8 à 2,2 g/kg, soit 126 à 154 g pour 70 kg)'],
    [
      { ...DEFICIT, kind: 'maintenance' },
      'qui garde le muscle (1,8 à 2,2 g/kg, soit 126 à 154 g pour 70 kg)',
    ],
    [null, 'qui garde le muscle (1,8 à 2,2 g/kg, soit 126 à 154 g pour 70 kg)'],
  ] as const)('the range of the protein is the phase’s: %o', ([phase, words]) => {
    expect(lever('protein', {}, { phase }).text).toContain(`dans la fourchette ${words}.`)
  })

  test('counts no kcal to lose in a gain', () => {
    const gaining = levers({ running_km: 80, steps: [8000] }, { phase: GAIN })
    expect(Arr.map(gaining, (each) => each.key)).toStrictEqual([
      'rest-days',
      'batch-cooking',
      'frozen-veg',
      'snack',
      'protein',
      'strength',
      'sleep',
    ])
    // Enough km, enough steps: nothing to burn is asked, they stay
    expect(levers({}, { phase: GAIN })).toHaveLength(9)
  })

  test('wants 2 strength sessions a week over the weeks given', () => {
    expect(lever('strength', { strength_sessions: 16 })).toMatchObject({
      status: 'fine',
      measured: { value: 16, unit: 'séances', from: '2026-09-28', to: '2026-11-22' },
      text: '16 séances de renforcement en 8 semaines, pour 16 attendues : 2 par semaine gardent le muscle, c’est tenu.',
    })
    expect(lever('strength', { strength_sessions: 15 })).toMatchObject({
      status: 'room',
      text: '15 séances de renforcement en 8 semaines, pour 16 attendues : 2 par semaine gardent le muscle.',
    })
  })

  test('compares running km a week with a first marathon plan’s first week, and burns the difference', () => {
    expect(lever('running', { running_km: 8 * 24 })).toMatchObject({
      status: 'fine',
      measured: { value: 24, unit: 'km/sem.' },
      kcal_per_day: null,
    })
    // 23.9 km a week: 0.1 km short, 75 kcal/km ÷ 7 days
    expect(lever('running', { running_km: 8 * 23.9 })).toMatchObject({
      status: 'room',
      measured: { value: 23.9 },
      kcal_per_day: { min: 1, max: 1 },
    })
    // 10 km a week: 14 km short, 150 kcal a day
    expect(lever('running', { running_km: 80 })).toMatchObject({
      kcal_per_day: { min: 150, max: 150 },
      text: expect.stringMatching(/en montant de 10 % par semaine au plus\.$/u),
    })
  })

  test('compares steps with 10 000 a day, 100 kcal per 2 000 missing, none without a day', () => {
    expect(lever('steps', { steps: [10_000, 10_000] })).toMatchObject({
      status: 'fine',
      measured: { value: 10_000, unit: 'pas/jour', from: '2026-10-27', to: '2026-11-23' },
    })
    expect(lever('steps', { steps: [9_999, 9_999] })).toMatchObject({ status: 'room' })
    expect(lever('steps', { steps: [8_000, 8_000] })).toMatchObject({
      kcal_per_day: { min: 100, max: 100 },
    })
    expect(lever('steps', { steps: [] })).toMatchObject({ status: 'no-data', measured: null })
  })

  test('wants 7 h of sleep and at most one night a week after 00:30', () => {
    expect(lever('sleep')).toMatchObject({
      status: 'fine',
      measured: { value: 7, unit: 'h', from: '2026-10-28', to: TODAY },
      text: expect.stringMatching(/^7 h 00 de sommeil en moyenne sur 28 nuits, 0 coucher après/u),
    })
    expect(lever('sleep', { nights: nights(28, 7 * 3600 - 60) })).toMatchObject({ status: 'room' })
    // 4 of 28 after 00:30 is one a week: still fine; 5 is more
    const late = (count: number) => [...nights(count, 7 * 3600, '23:31'), ...nights(28 - count)]
    expect(lever('sleep', { nights: late(4) })).toMatchObject({ status: 'fine' })
    expect(lever('sleep', { nights: late(5) })).toMatchObject({
      status: 'room',
      text: expect.stringContaining('5 couchers après 00 h 30 sur 28 nuits'),
    })
    // 00:30 itself is not after 00:30
    expect(lever('sleep', { nights: nights(28, 7 * 3600, '23:30') })).toMatchObject({
      status: 'fine',
    })
  })

  test('says the bedtimes are unknown rather than judge them, and has nothing without a night', () => {
    const noBedtime = Arr.map(nights(28), (night) => Object.assign(night, { sleep_start: null }))
    expect(lever('sleep', { nights: noBedtime })).toMatchObject({
      status: 'fine',
      text: expect.stringContaining('heures de coucher inconnues'),
    })
    expect(lever('sleep', { nights: nights(28, null) })).toMatchObject({
      status: 'no-data',
      measured: null,
    })
  })

  test('reads the window lengths from the windows', () => {
    const fortnight = {
      days: { from: '2026-11-10', to: '2026-11-23' },
      nights: { from: '2026-11-11', to: TODAY },
      weeks: { from: '2026-11-09', to: '2026-11-22' },
    }
    const short = leversOf({
      facts: { ...FACTS, active_days: 4, strength_sessions: 4, running_km: 48 },
      windows: fortnight,
      ...GIVEN,
      weight: null,
    })
    expect(
      Option.getOrUndefined(Arr.findFirst(short, (each) => each.key === 'rest-days'))?.measured
        ?.value
    ).toBe(10)
    expect(
      Option.getOrUndefined(Arr.findFirst(short, (each) => each.key === 'strength'))
    ).toMatchObject({ status: 'fine' })
    expect(
      Option.getOrUndefined(Arr.findFirst(short, (each) => each.key === 'running'))?.measured?.value
    ).toBe(24)
  })

  test('ranks room first, then untracked, then fine, then no-data, the biggest effect first', () => {
    const ranked = levers(
      { strength_sessions: 0, running_km: 80, steps: [8_000], nights: nights(28, null) },
      { weight: null }
    )
    expect(Arr.map(ranked, (each) => [each.key, each.status])).toStrictEqual([
      // running 150 kcal a day, steps 100, strength none
      ['running', 'room'],
      ['steps', 'room'],
      ['strength', 'room'],
      // breakfast 300 kcal a day, the others none, in the order they are built
      ['breakfast', 'untracked'],
      ['rest-days', 'untracked'],
      ['batch-cooking', 'untracked'],
      ['frozen-veg', 'untracked'],
      ['snack', 'untracked'],
      ['protein', 'no-data'],
      ['sleep', 'no-data'],
    ])
  })
})
