import { describe, expect, test } from '@effect/vitest'
import { Array as Arr, Option, Result, pipe } from 'effect'

import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'
import type { StatusPeriod } from '../morning/status.ts'
import type { Supplement } from '../nutrition/supplements.ts'

import {
  changeOf,
  contextOf,
  levelOf,
  markerTyped,
  notesOn,
  sameLine,
  shownTest,
  testView,
  withoutTest,
  withReading,
  withTest,
} from './analysis.ts'
import type { BloodContext, BloodMarker, Level, Reading, Session, TypedMarker } from './analysis.ts'
import { MARKERS } from './markers.ts'
import type { MarkerKey } from './markers.ts'

// A test read by rules, with made-up values: the levels against the printed bounds and G158's
// limits, the changes against the normal variation, the notes from the days before the draw, and
// the file's changes

const line = (
  marker: MarkerKey | null,
  value: number,
  unit: string,
  more: Partial<BloodMarker> = {}
): BloodMarker => ({
  name: marker === null ? 'Indice X' : MARKERS[marker].label,
  marker,
  value,
  qualifier: null,
  unit,
  low: null,
  high: null,
  ...more,
})

const NOTHING: BloodContext = {
  weights: null,
  long: null,
  endurance: false,
  ill: null,
  takes: { biotin: null, creatine: null },
}

// 2026-05-10 at noon in Paris
const MAY_10 = Date.parse('2026-05-10T10:00:00Z')

describe('a level', () => {
  test.for<[string, BloodMarker, Level['range']]>([
    ['under its bounds', line('ferritin', 22, 'µg/L', { low: 30, high: 400 }), 'low'],
    ['over them', line('ck', 412, 'UI/L', { low: 30, high: 200 }), 'high'],
    ['inside', line('hemoglobin', 14.6, 'g/dL', { low: 13, high: 17 }), 'normal'],
    ['on its lower bound', line('hemoglobin', 13, 'g/dL', { low: 13, high: 17 }), 'normal'],
    ['on its upper bound', line('hemoglobin', 17, 'g/dL', { low: 13, high: 17 }), 'normal'],
    ['without bounds', line(null, 1.2, 'u.a.'), 'none'],
    ['under an upper bound alone', line('ldl', 1.12, 'g/L', { high: 1.6 }), 'normal'],
    ['over an upper bound alone', line('ldl', 1.7, 'g/L', { high: 1.6 }), 'high'],
    ['under a lower bound alone', line('hdl', 0.3, 'g/L', { low: 0.4 }), 'low'],
    [
      '« < 5 » against 0 to 5',
      line('crp', 5, 'mg/L', { qualifier: '<', low: 0, high: 5 }),
      'normal',
    ],
    ['« < 5 » against 5 alone', line('crp', 5, 'mg/L', { qualifier: '<', high: 5 }), 'normal'],
    ['« < 5 » against 1 to 5', line('crp', 5, 'mg/L', { qualifier: '<', low: 1, high: 5 }), 'none'],
    [
      '« < 0,5 » against 1 to 5',
      line('crp', 0.5, 'mg/L', { qualifier: '<', low: 1, high: 5 }),
      'low',
    ],
    [
      '« > 200 » against 0 to 150',
      line('ck', 200, 'UI/L', { qualifier: '>', low: 0, high: 150 }),
      'high',
    ],
    [
      '« > 200 » against 0 to 300',
      line('ck', 200, 'UI/L', { qualifier: '>', low: 0, high: 300 }),
      'none',
    ],
    ['« > 5 » against 5 and up', line('crp', 5, 'mg/L', { qualifier: '>', low: 5 }), 'normal'],
  ])('is read %s', ([_, marker, range]) => {
    expect(levelOf(marker).range).toBe(range)
  })

  // Each G158 limit just under, on it and just over, and in another unit its table knows
  test.for<[MarkerKey, number, string, Level['urgent']['kind'], number | null]>([
    ['sodium', 119.9, 'mmol/L', 'low', null],
    ['sodium', 120, 'mmol/L', 'low', null],
    ['sodium', 120.1, 'mmol/L', 'no', null],
    ['sodium', 159.9, 'mmol/L', 'no', null],
    ['sodium', 160, 'mmol/L', 'high', null],
    ['sodium', 160.1, 'mmol/L', 'high', null],
    ['sodium', 120, 'mEq/L', 'low', null],
    ['potassium', 2.4, 'mmol/L', 'low', null],
    ['potassium', 2.5, 'mmol/L', 'low', null],
    ['potassium', 2.6, 'mmol/L', 'no', null],
    ['potassium', 6.4, 'mmol/L', 'no', null],
    ['potassium', 6.5, 'mmol/L', 'high', null],
    ['potassium', 6.6, 'mmol/L', 'high', null],
    ['potassium', 6.5, 'mEq/L', 'high', null],
    ['glucose', 2.4, 'mmol/L', 'low', null],
    ['glucose', 2.5, 'mmol/L', 'low', null],
    ['glucose', 2.6, 'mmol/L', 'no', null],
    ['glucose', 24.9, 'mmol/L', 'no', null],
    ['glucose', 25, 'mmol/L', 'high', null],
    ['glucose', 25.1, 'mmol/L', 'high', null],
    ['glucose', 0.44, 'g/L', 'low', null],
    ['glucose', 0.46, 'g/L', 'no', null],
    ['glucose', 4.5, 'g/L', 'no', null],
    ['glucose', 4.51, 'g/L', 'high', null],
    ['adjusted_calcium', 1.4, 'mmol/L', 'low', null],
    ['adjusted_calcium', 1.5, 'mmol/L', 'low', null],
    ['adjusted_calcium', 1.6, 'mmol/L', 'no', null],
    ['adjusted_calcium', 3.4, 'mmol/L', 'no', null],
    ['adjusted_calcium', 3.5, 'mmol/L', 'high', null],
    ['adjusted_calcium', 3.6, 'mmol/L', 'high', null],
    ['adjusted_calcium', 60, 'mg/L', 'low', null],
    ['adjusted_calcium', 141, 'mg/L', 'high', null],
    ['magnesium', 0.39, 'mmol/L', 'low', null],
    ['magnesium', 0.4, 'mmol/L', 'low', null],
    ['magnesium', 0.41, 'mmol/L', 'no', null],
    ['magnesium', 9.7, 'mg/L', 'low', null],
    ['magnesium', 9.8, 'mg/L', 'no', null],
    ['phosphate', 0.29, 'mmol/L', 'low', null],
    ['phosphate', 0.3, 'mmol/L', 'low', null],
    ['phosphate', 0.31, 'mmol/L', 'no', null],
    ['phosphate', 9.2, 'mg/L', 'low', null],
    ['phosphate', 9.3, 'mg/L', 'no', null],
    ['urea', 29.9, 'mmol/L', 'no', null],
    ['urea', 30, 'mmol/L', 'high', null],
    ['urea', 30.1, 'mmol/L', 'high', null],
    ['urea', 1.8, 'g/L', 'no', null],
    ['urea', 1.81, 'g/L', 'high', null],
    ['creatinine', 353, 'µmol/L', 'no', null],
    ['creatinine', 354, 'µmol/L', 'high', null],
    ['creatinine', 355, '\u03BCmol/L', 'high', null],
    ['creatinine', 40, 'mg/L', 'no', null],
    ['creatinine', 40.1, 'mg/L', 'high', null],
    ['ck', 4999, 'UI/L', 'no', null],
    ['ck', 5000, 'UI/L', 'high', null],
    ['ck', 5001, 'UI/L', 'high', null],
    ['ck', 5000, 'U/L', 'high', null],
    ['triglycerides', 29.9, 'mmol/L', 'no', null],
    ['triglycerides', 30, 'mmol/L', 'high', null],
    ['triglycerides', 30.1, 'mmol/L', 'high', null],
    ['triglycerides', 26.5, 'g/L', 'no', null],
    ['triglycerides', 26.6, 'g/L', 'high', null],
    ['crp', 299, 'mg/L', 'no', null],
    ['crp', 300, 'mg/L', 'high', null],
    ['crp', 301, 'mg/L', 'high', null],
    ['crp', 29.9, 'mg/dL', 'no', null],
    ['crp', 30, 'mg/dL', 'high', null],
    ['hemoglobin', 69, 'g/L', 'low', null],
    ['hemoglobin', 70, 'g/L', 'low', null],
    ['hemoglobin', 71, 'g/L', 'no', null],
    ['hemoglobin', 189, 'g/L', 'no', null],
    ['hemoglobin', 190, 'g/L', 'high', null],
    ['hemoglobin', 191, 'g/L', 'high', null],
    ['hemoglobin', 7, 'g/dL', 'low', null],
    ['hemoglobin', 7.1, 'g/dL', 'no', null],
    ['hemoglobin', 19, 'g/dL', 'high', null],
    ['hematocrit', 54.9, '%', 'no', null],
    ['hematocrit', 55, '%', 'high', null],
    ['hematocrit', 0.56, 'L/L', 'high', null],
    ['neutrophils', 0.49, 'G/L', 'low', null],
    ['neutrophils', 0.5, 'G/L', 'low', null],
    ['neutrophils', 0.51, 'G/L', 'no', null],
    ['neutrophils', 49.9, 'G/L', 'no', null],
    ['neutrophils', 50, 'G/L', 'high', null],
    ['neutrophils', 50.1, 'G/L', 'high', null],
    ['neutrophils', 500, '/mm³', 'low', null],
    ['neutrophils', 510, '/mm3', 'no', null],
    ['lymphocytes', 49.9, 'G/L', 'no', null],
    ['lymphocytes', 50, 'G/L', 'high', null],
    ['lymphocytes', 50.1, 'G/L', 'high', null],
    ['lymphocytes', 50, '10^9/L', 'high', null],
    ['platelets', 29, 'G/L', 'low', null],
    ['platelets', 30, 'G/L', 'low', null],
    ['platelets', 31, 'G/L', 'no', null],
    ['platelets', 599, 'G/L', 'no', null],
    ['platelets', 600, 'G/L', 'high', null],
    ['platelets', 601, 'G/L', 'high', null],
    ['platelets', 30_000, '/mm³', 'low', null],
    ['platelets', 600, '10⁹/L', 'high', null],
    // AST and ALT: 15 times the upper bound printed, in whatever unit the line is
    ['ast', 599, 'UI/L', 'no', 40],
    ['ast', 600, 'UI/L', 'high', 40],
    ['ast', 601, 'U/L', 'high', 40],
    ['alt', 614, 'UI/L', 'no', 41],
    ['alt', 615, 'UI/L', 'high', 41],
    ['alt', 616, 'IU/L', 'high', 41],
    ['alt', 10, 'µkat/L', 'high', 0.6],
  ])('%s %s %s is %s', ([marker, value, unit, kind, high]) => {
    expect(levelOf(line(marker, value, unit, { high })).urgent).toStrictEqual({ kind })
  })

  test.for<[string, BloodMarker, Level['urgent']]>([
    [
      '« > 200 » against 300',
      line('crp', 200, 'mg/L', { qualifier: '>' }),
      { kind: 'unchecked', why: 'qualifier' },
    ],
    ['« > 300 » against 300', line('crp', 300, 'mg/L', { qualifier: '>' }), { kind: 'high' }],
    ['« < 4 » against 300', line('crp', 4, 'mg/L', { qualifier: '<' }), { kind: 'no' }],
    ['« < 300 » against 300', line('crp', 300, 'mg/L', { qualifier: '<' }), { kind: 'no' }],
    ['« < 0,5 » against 0,5', line('neutrophils', 0.5, 'G/L', { qualifier: '<' }), { kind: 'low' }],
    [
      '« < 1 » against 0,5 and 50',
      line('neutrophils', 1, 'G/L', { qualifier: '<' }),
      { kind: 'unchecked', why: 'qualifier' },
    ],
    [
      '« > 4000 » against 15 times 300',
      line('ast', 4000, 'UI/L', { qualifier: '>', high: 300 }),
      { kind: 'unchecked', why: 'qualifier' },
    ],
    [
      'an ALT without its upper bound',
      line('alt', 28, 'UI/L', { low: 5 }),
      { kind: 'unchecked', why: 'upper' },
    ],
    [
      'a potassium in a unit its table does not know',
      line('potassium', 9.5, 'mg/L', { low: 3.5, high: 5.1 }),
      { kind: 'unchecked', why: 'unit' },
    ],
    ['a marker without alert limits', line('ferritin', 2, 'µg/L'), { kind: 'no' }],
    ['a line outside the catalogue', line(null, 9000, 'u.a.'), { kind: 'no' }],
  ])('reads %s', ([_, marker, urgent]) => {
    expect(levelOf(marker).urgent).toStrictEqual(urgent)
  })
})

describe('a change', () => {
  test.for<[string, BloodMarker, BloodMarker, boolean]>([
    ['10⁹/L and G/L', line('leukocytes', 5, '10⁹/L'), line('leukocytes', 6, 'G/L'), true],
    ['micro sign and mu', line('ferritin', 5, 'µg/L'), line('ferritin', 6, '\u03BCg/L'), true],
    ['g/L and mmol/L', line('glucose', 0.9, 'g/L'), line('glucose', 5, 'mmol/L'), true],
    ['HbA1c in % and in mmol/mol', line('hba1c', 5.4, '%'), line('hba1c', 36, 'mmol/mol'), false],
    ['two HbA1c in mmol/mol', line('hba1c', 38, 'mmol/mol'), line('hba1c', 36, 'mmol/mol'), true],
    ['two markers', line('ldl', 1, 'g/L'), line('hdl', 1, 'g/L'), false],
    [
      'the same name outside the catalogue',
      line(null, 1, 'u.a.', { name: 'Indice  X ' }),
      line(null, 2, 'U.A.', { name: 'indice x' }),
      true,
    ],
    [
      'two names outside the catalogue',
      line(null, 1, 'u.a.', { name: 'Indice X' }),
      line(null, 2, 'u.a.', { name: 'Indice Y' }),
      false,
    ],
  ])('compares %s: %s', ([_, a, b, same]) => {
    expect(sameLine(a, b)).toBe(same)
  })

  test('is real past the limit of its direction, else noise', () => {
    // Ferritin: −35.4 % or +54.9 %
    expect(changeOf(line('ferritin', 22, 'µg/L'), line('ferritin', 46, 'ng/mL'))).toMatchObject({
      verdict: 'real',
      limit: expect.closeTo(35.4, 1),
    })
    expect(changeOf(line('ferritin', 32, 'µg/L'), line('ferritin', 46, 'µg/L'))).toMatchObject({
      verdict: 'noise',
    })
    // +50 % is under the rise's 54.9 %, while −34 % is near the fall's limit
    expect(changeOf(line('ferritin', 69, 'µg/L'), line('ferritin', 46, 'µg/L'))).toStrictEqual({
      percent: 50,
      verdict: 'noise',
      limit: expect.closeTo(54.9, 1),
    })
    // Converted by the table: 0.99 g/L is 5.495 mmol/L
    expect(changeOf(line('glucose', 0.99, 'g/L'), line('glucose', 5, 'mmol/L'))).toMatchObject({
      percent: expect.closeTo(9.9, 1),
      verdict: 'noise',
    })
  })

  test('says the percent alone when no verdict can be given', () => {
    // A unit the table does not know, the same on both reports
    expect(changeOf(line('lpa', 75, 'nmol/L'), line('lpa', 50, 'nmol/L'))).toStrictEqual({
      percent: 50,
      verdict: 'unknown',
    })
    // No published variation
    expect(changeOf(line('vitamin_d', 21, 'ng/mL'), line('vitamin_d', 42, 'ng/mL'))).toStrictEqual({
      percent: -50,
      verdict: 'unknown',
    })
    expect(changeOf(line(null, 3, 'u.a.'), line(null, 2, 'u.a.'))).toStrictEqual({
      percent: 50,
      verdict: 'unknown',
    })
  })

  test('is none with a « < » or « > », or nothing before', () => {
    expect(changeOf(line('crp', 4, 'mg/L', { qualifier: '<' }), line('crp', 8, 'mg/L'))).toBeNull()
    expect(changeOf(line('crp', 8, 'mg/L'), line('crp', 4, 'mg/L', { qualifier: '<' }))).toBeNull()
    expect(changeOf(line('crp', 8, 'mg/L'), line('crp', 0, 'mg/L'))).toBeNull()
  })
})

const DRAW = '2026-05-10'

const session = (day: string, sport: string, minutes = 60): Session => ({ day, sport, minutes })

const supplement = (name: string, more: Partial<Supplement> = {}): Supplement => ({
  name,
  brand: 'Marque',
  unit_name: 'gélule',
  intakes: [{ moment: 'breakfast', units: 1 }],
  serving_units: 1,
  contents: [],
  every_days: 1,
  start: '2026-01-01',
  ...more,
})

const ill = (from: string, to?: string, kind: StatusPeriod['kind'] = 'ill'): StatusPeriod => ({
  from,
  ...(to === undefined ? {} : { to }),
  kind,
  note: 'fièvre et toux',
})

const around = (
  input: Partial<{
    sessions: ReadonlyArray<Session>
    supplements: ReadonlyArray<Supplement>
    statuses: ReadonlyArray<StatusPeriod>
  }>
) => contextOf(DRAW, { sessions: [], supplements: [], statuses: [], ...input })

describe('the days around a draw', () => {
  test.for<[string, ReadonlyArray<Session>, Session | null]>([
    [
      '7 days before',
      [session('2026-05-03', 'strength_training')],
      session('2026-05-03', 'strength_training'),
    ],
    ['8 days before', [session('2026-05-02', 'strength_training')], null],
    ['the draw’s own day', [session(DRAW, 'strength_training')], null],
    [
      'the latest of two',
      [session('2026-05-04', 'strength_training'), session('2026-05-08', 'strength_training')],
      session('2026-05-08', 'strength_training'),
    ],
  ])('a strength session %s', ([_, sessions, weights]) => {
    expect(around({ sessions }).weights).toStrictEqual(weights)
  })

  test.for<[string, Session, boolean]>([
    ['8 days before', session('2026-05-02', 'running', 90), true],
    ['9 days before', session('2026-05-01', 'running', 120), false],
    ['of 89 minutes', session('2026-05-05', 'trail_running', 89), false],
    ['a ride', session('2026-05-05', 'road_biking', 150), true],
    ['a hike', session('2026-05-05', 'hiking', 240), false],
    ['the draw’s own day', session(DRAW, 'running', 150), false],
  ])('a long outing %s: %s', ([_, outing, counted]) => {
    expect(around({ sessions: [outing] }).long).toStrictEqual(counted ? outing : null)
  })

  test('counts 12 runs, rides or swims in the 28 days before as endurance', () => {
    const days = Arr.map(Arr.range(1, 12), (back) => addDays(DRAW, -2 * back))
    const sports = ['running', 'cycling', 'lap_swimming']
    const twelve = Arr.map(days, (day, index) => session(day, sports[index % 3] ?? 'running'))
    expect(around({ sessions: twelve }).endurance).toBe(true)
    expect(around({ sessions: Arr.drop(twelve, 1) }).endurance).toBe(false)
    // Strength does not count, nor the draw's own day
    expect(
      around({
        sessions: [...Arr.drop(twelve, 1), session('2026-05-01', 'strength_training')],
      }).endurance
    ).toBe(false)
    expect(around({ sessions: [...Arr.drop(twelve, 1), session(DRAW, 'running')] }).endurance).toBe(
      false
    )
  })

  test.for<[string, StatusPeriod, BloodContext['ill']]>([
    [
      'covering the draw',
      ill('2026-05-10', '2026-05-12'),
      { from: '2026-05-10', to: '2026-05-12' },
    ],
    [
      'ended 7 days before',
      ill('2026-05-01', '2026-05-03'),
      { from: '2026-05-01', to: '2026-05-03' },
    ],
    ['ended 8 days before', ill('2026-05-01', '2026-05-02'), null],
    ['begun after', ill('2026-05-11', '2026-05-14'), null],
    ['still going', ill('2026-04-20'), { from: '2026-04-20' }],
    ['a journey', ill('2026-05-08', '2026-05-12', 'travel'), null],
  ])('an illness %s', ([_, status, expected]) => {
    expect(around({ statuses: [status] }).ill).toStrictEqual(expected)
  })

  test.for<[string, Supplement, BloodContext['takes']]>([
    ['named biotine', supplement('Biotine 5 mg'), { biotin: 'Biotine 5 mg', creatine: null }],
    [
      'holding vitamin B8',
      supplement('Cheveux et ongles', {
        contents: [{ nutrient: 'vitamin_b8', amount: 5, unit: 'mg' }],
      }),
      { biotin: 'Cheveux et ongles', creatine: null },
    ],
    ['named vitamine B7', supplement('Vitamine B7'), { biotin: 'Vitamine B7', creatine: null }],
    [
      'named créatine',
      supplement('Créatine monohydrate'),
      { biotin: null, creatine: 'Créatine monohydrate' },
    ],
    [
      'stopped before',
      supplement('Biotine', { stop: '2026-05-09' }),
      { biotin: null, creatine: null },
    ],
    [
      'started after',
      supplement('Créatine', { start: '2026-05-11' }),
      { biotin: null, creatine: null },
    ],
    [
      'off that day of its rhythm',
      supplement('Biotine', { every_days: 2, start: '2026-05-09' }),
      { biotin: 'Biotine', creatine: null },
    ],
    ['of vitamin B12', supplement('Vitamine B12'), { biotin: null, creatine: null }],
  ])('a supplement %s', ([_, taken, takes]) => {
    expect(around({ supplements: [taken] }).takes).toStrictEqual(takes)
  })
})

const texts = (marker: BloodMarker, context: BloodContext, test: ReadonlyArray<BloodMarker> = []) =>
  Arr.map(notesOn(marker, [marker, ...test], context, '2026-12-24'), (found) => [
    found.text,
    found.source,
    found.look,
  ])

describe('the notes', () => {
  test('name the session and its day, on the markers it moves', () => {
    const context = { ...NOTHING, weights: session('2026-05-08', 'strength_training', 50) }
    expect(texts(line('ck', 412, 'UI/L'), context)).toStrictEqual([
      [
        'Séance de renfo de 0 h 50 le 8 mai : la musculation fait monter cette valeur jusqu’à 7 jours après.',
        'https://pmc.ncbi.nlm.nih.gov/articles/PMC2291230',
        false,
      ],
    ])
    // Neither GGT nor ALP
    expect(texts(line('ggt', 30, 'UI/L'), context)).toStrictEqual([])
    const long = { ...NOTHING, long: session('2026-05-06', 'running', 125) }
    expect(texts(line('ldh', 200, 'UI/L'), long)).toStrictEqual([
      [
        'Sortie longue de 2 h 05 le 6 mai : elle fait monter cette valeur plusieurs jours, jusqu’à 8 jours après.',
        'https://pubmed.ncbi.nlm.nih.gov/31045685/',
        false,
      ],
    ])
    expect(texts(line('ferritin', 80, 'µg/L'), long)[0]?.[1]).toMatch(/experts\.umn\.edu/u)
  })

  test('name an illness by its days, never by what was noted, with its year when not today’s', () => {
    const context = { ...NOTHING, ill: { from: '2025-05-03', to: '2025-05-06' } }
    expect(texts(line('crp', 12, 'mg/L'), context)).toStrictEqual([
      [
        'Maladie du 3 mai 2025 au 6 mai 2025 : une infection fait monter la CRP.',
        'https://medlineplus.gov/lab-tests/c-reactive-protein-crp-test/',
        false,
      ],
    ])
    const going = { ...NOTHING, ill: { from: '2026-05-03' } }
    expect(texts(line('neutrophils', 8, 'G/L'), going)[0]?.[0]).toBe(
      'Maladie depuis le 3 mai : une infection fait monter les globules blancs.'
    )
  })

  test('name the supplement that distorts a value', () => {
    const context = { ...NOTHING, takes: { biotin: 'Biotine 5 mg', creatine: 'Créatine' } }
    expect(texts(line('tsh', 1.9, 'mUI/L'), context)[0]?.[0]).toBe(
      'Tu prends Biotine 5 mg, avec de la biotine : elle fausse ce dosage. Dis-le au labo avant la prochaine prise de sang.'
    )
    expect(texts(line('creatinine', 98, 'µmol/L'), context)[0]?.[1]).toBe(
      'https://pubmed.ncbi.nlm.nih.gov/41199218/'
    )
    expect(texts(line('glucose', 5, 'mmol/L'), context)).toStrictEqual([])
  })

  test('explain a low haemoglobin by endurance, not one in its bounds', () => {
    const context = { ...NOTHING, endurance: true }
    expect(texts(line('hemoglobin', 12.6, 'g/dL', { low: 13, high: 17 }), context)).toHaveLength(1)
    expect(texts(line('hemoglobin', 14, 'g/dL', { low: 13, high: 17 }), context)).toStrictEqual([])
  })

  test('ask for a look at a ferritin inside the lab’s bounds', () => {
    const trains = { ...NOTHING, endurance: true }
    const look = (
      marker: BloodMarker,
      context: BloodContext,
      test: ReadonlyArray<BloodMarker> = []
    ) =>
      Arr.map(
        Arr.filter(notesOn(marker, [marker, ...test], context, DRAW), (found) => found.look),
        (found) => found.source
      )
    expect(look(line('ferritin', 32, 'ng/mL', { low: 30, high: 400 }), trains)).toStrictEqual([
      'https://link.springer.com/10.1007/s00421-019-04157-y',
    ])
    expect(look(line('ferritin', 35, 'µg/L'), trains)).toStrictEqual([])
    expect(look(line('ferritin', 32, 'µg/L'), NOTHING)).toStrictEqual([])
    // 70 or less with a CRP above 5: inflammation can hide a lack of iron, the lower the truer
    const crp = line('crp', 8, 'mg/L')
    for (const ferritin of [20, 34.9, 50, 70]) {
      expect(look(line('ferritin', ferritin, 'µg/L'), NOTHING, [crp])).toStrictEqual([
        'https://www.who.int/publications-detail/9789240000124',
      ])
    }
    expect(look(line('ferritin', 50, 'µg/L'), NOTHING, [line('crp', 5, 'mg/L')])).toStrictEqual([])
    expect(
      look(line('ferritin', 50, 'µg/L'), NOTHING, [line('crp', 4, 'mg/L', { qualifier: '<' })])
    ).toStrictEqual([])
    expect(look(line('ferritin', 75, 'µg/L'), NOTHING, [crp])).toStrictEqual([])
  })
})

const test1 = (
  day: string,
  markers: ReadonlyArray<BloodMarker>,
  reading: Reading | null = null
) => ({
  day,
  markers,
  reading,
})

const READING: Reading = {
  at: instantOf(Date.parse('2026-05-11T08:00:00.000Z')),
  summary: 'Rien d’urgent.',
  points: [],
  questions: [],
}

describe('the file of tests', () => {
  test('refuses a day to come', () => {
    expect(withTest(null, test1('2026-05-11', [line('crp', 3, 'mg/L')]), MAY_10)).toStrictEqual(
      Result.fail('Un jour à venir ne se note pas.')
    )
    expect(Result.isSuccess(withTest(null, test1(DRAW, [line('crp', 3, 'mg/L')]), MAY_10))).toBe(
      true
    )
  })

  test('merges two reports of one day: a same line replaced, the others kept, the reading dropped', () => {
    const first = test1(DRAW, [line('ferritin', 22, 'µg/L'), line('hba1c', 5.4, '%')], READING)
    const older = test1('2026-01-04', [line('crp', 2, 'mg/L')])
    const merged = withTest(
      [older, first],
      test1(DRAW, [line('ferritin', 25, 'ng/mL'), line('hba1c', 36, 'mmol/mol')]),
      MAY_10
    )
    const expected = test1(DRAW, [
      line('hba1c', 5.4, '%'),
      line('ferritin', 25, 'ng/mL'),
      line('hba1c', 36, 'mmol/mol'),
    ])
    expect(merged).toStrictEqual(Result.succeed({ next: [expected, older], answer: expected }))
  })

  test('drops the readings of the later days when an earlier test is added, merged or removed', () => {
    const later = test1(DRAW, [line('ferritin', 40, 'µg/L')], READING)
    const earlier = test1('2026-01-04', [line('ferritin', 90, 'µg/L')], READING)
    const readings = (
      changed: Result.Result<
        { readonly next: ReadonlyArray<{ day: string; reading: Reading | null }> },
        string
      >
    ) => Result.map(changed, ({ next }) => Arr.map(next, (test) => [test.day, test.reading]))
    expect(
      readings(withTest([later], test1('2026-01-04', [line('ferritin', 90, 'µg/L')]), MAY_10))
    ).toStrictEqual(
      Result.succeed([
        [DRAW, null],
        ['2026-01-04', null],
      ])
    )
    expect(
      readings(withTest([later, earlier], test1('2026-01-04', [line('crp', 2, 'mg/L')]), MAY_10))
    ).toStrictEqual(
      Result.succeed([
        [DRAW, null],
        ['2026-01-04', null],
      ])
    )
    expect(readings(withoutTest([later, earlier], '2026-01-04'))).toStrictEqual(
      Result.succeed([[DRAW, null]])
    )
    // A later test leaves the readings of the days before it
    expect(
      readings(withTest([earlier], test1(DRAW, [line('crp', 2, 'mg/L')]), MAY_10))
    ).toStrictEqual(
      Result.succeed([
        [DRAW, null],
        ['2026-01-04', READING],
      ])
    )
    expect(readings(withoutTest([later, earlier], DRAW))).toStrictEqual(
      Result.succeed([['2026-01-04', READING]])
    )
  })

  test('holds 150 lines a day', () => {
    const many = Arr.map(Arr.range(1, 100), (index) =>
      line(null, index, 'u.a.', { name: `Ligne ${index}` })
    )
    const more = Arr.map(Arr.range(101, 151), (index) =>
      line(null, index, 'u.a.', { name: `Ligne ${index}` })
    )
    expect(withTest([test1(DRAW, many)], test1(DRAW, more), MAY_10)).toStrictEqual(
      Result.fail('150 analyses au plus pour un jour.')
    )
  })

  test('keeps a reading only beside the test it explained', () => {
    const shown = test1(DRAW, [line('ferritin', 22, 'µg/L')])
    expect(withReading([shown], shown, READING)).toStrictEqual(
      Result.succeed({
        next: [{ ...shown, reading: READING }],
        answer: { ...shown, reading: READING },
      })
    )
    const changed = test1(DRAW, [line('ferritin', 25, 'µg/L')])
    expect(withReading([changed], shown, READING)).toStrictEqual(
      Result.fail('Le bilan a changé pendant la lecture. Redemande une lecture.')
    )
    expect(withReading([], shown, READING)).toStrictEqual(Result.fail('Ce bilan n’est plus là.'))
  })

  test('removes a test by its day, and shows the day asked or the latest', () => {
    const may = test1(DRAW, [line('crp', 3, 'mg/L')])
    const winter = test1('2026-01-04', [line('crp', 2, 'mg/L')])
    expect(withoutTest([may, winter], DRAW)).toStrictEqual(
      Result.succeed({ next: [winter], answer: may })
    )
    expect(withoutTest([winter], DRAW)).toStrictEqual(Result.fail('Pas de bilan ce jour-là.'))
    expect(shownTest([winter, may], null)).toBe(may)
    expect(shownTest([winter, may], '2026-01-04')).toBe(winter)
    expect(shownTest([winter, may], '2026-02-01')).toBe(may)
    expect(shownTest([], null)).toBeNull()
  })
})

describe('a test’s view', () => {
  test('puts what to look at first, urgent ones first, then the rest by group', () => {
    const before = test1('2025-11-08', [
      line('ldl', 1.24, 'g/L', { high: 1.6 }),
      line('hba1c', 38, 'mmol/mol'),
    ])
    const now = test1(DRAW, [
      line('tsh', 1.9, 'mUI/L', { low: 0.27, high: 4.2 }),
      line('ferritin', 50, 'µg/L', { low: 30, high: 400 }),
      line('ldl', 0.9, 'g/L', { high: 1.6 }),
      line(null, 1.2, 'u.a.'),
      line('vitamin_d', 21, 'ng/mL', { low: 30, high: 100 }),
      line('potassium', 6.8, 'mmol/L', { low: 3.5, high: 5.1 }),
      line('hemoglobin', 14.6, 'g/dL', { low: 13, high: 17 }),
      line('crp', 8, 'mg/L', { high: 5 }),
      line('hba1c', 5.4, '%', { low: 4, high: 6 }),
    ])
    const view = testView(now, [before, now], NOTHING, '2026-12-24')
    expect(Arr.map(view.rows, (row) => [row.label, row.place])).toStrictEqual([
      ['Potassium', 'look'],
      ['Vitamine D', 'look'],
      ['CRP', 'look'],
      ['Cholestérol LDL', 'look'],
      ['Ferritine', 'look'],
      ['Hémoglobine', 'fine'],
      ['Hémoglobine glyquée (HbA1c)', 'fine'],
      ['TSH', 'fine'],
      ['Indice X', 'unranked'],
    ])
    expect(view.days).toStrictEqual([DRAW, '2025-11-08'])
    const change = (label: string) =>
      Option.getOrUndefined(Arr.findFirst(view.rows, (row) => row.label === label))?.change
    expect(change('Cholestérol LDL')).toMatchObject({ since: '2025-11-08', verdict: 'real' })
    // Measured before, never in a unit that compares
    expect(change('Hémoglobine glyquée (HbA1c)')).toBe('unit')
    expect(change('TSH')).toBeNull()
  })

  test('puts an urgency that could not be checked, on a line without a level, beside what is out of range', () => {
    const now = test1(DRAW, [
      line('ferritin', 50, 'µg/L', { low: 30, high: 400 }),
      line('alt', 900, 'UI/L'),
      line('vitamin_d', 21, 'ng/mL', { low: 30, high: 100 }),
      line('potassium', 6.8, ''),
      line(null, 1.2, 'u.a.'),
    ])
    expect(
      Arr.map(testView(now, [now], NOTHING, DRAW).rows, (row) => [row.label, row.place])
    ).toStrictEqual([
      ['ALAT', 'look'],
      ['Vitamine D', 'look'],
      ['Potassium', 'look'],
      ['Ferritine', 'fine'],
      ['Indice X', 'unranked'],
    ])
  })

  test('looks at a ferritin of 70 or less with a CRP above 5, in someone who does not train', () => {
    const placeOf = (ferritin: number) => {
      const now = test1(DRAW, [
        line('ferritin', ferritin, 'µg/L', { low: 15, high: 400 }),
        line('crp', 8, 'mg/L', { high: 5 }),
      ])
      return pipe(
        Arr.findFirst(
          testView(now, [now], NOTHING, DRAW).rows,
          (row) => row.marker.marker === 'ferritin'
        ),
        Option.map((row) => row.place),
        Option.getOrNull
      )
    }
    expect([placeOf(20), placeOf(36), placeOf(70), placeOf(71)]).toStrictEqual([
      'look',
      'look',
      'look',
      'fine',
    ])
  })

  test('leaves a row without a level among those without one, unless it really changed', () => {
    const before = test1('2026-01-04', [line(null, 2, 'u.a.')])
    const now = test1(DRAW, [line(null, 9, 'u.a.')])
    expect(testView(now, [before, now], NOTHING, DRAW).rows[0]).toMatchObject({
      place: 'unranked',
      change: { percent: 350, verdict: 'unknown', since: '2026-01-04' },
    })
  })
})

describe('one marker twice in a report', () => {
  const fasting = (value: number, unit = 'g/L') =>
    line('glucose', value, unit, { name: 'Glycémie à jeun', low: 0.7, high: 1.1 })
  const afterMeal = (value: number) =>
    line('glucose', value, 'g/L', { name: 'Glycémie post-prandiale', high: 1.4 })
  const changes = (now: ReturnType<typeof test1>, earlier: ReturnType<typeof test1>) =>
    Arr.map(testView(now, [now, earlier], NOTHING, DRAW).rows, (row) => [
      row.label,
      row.change === null || row.change === 'unit' ? row.change : Math.round(row.change.percent),
    ])

  test('compares a line with the line of its name, and names both as printed', () => {
    const before = test1('2026-01-04', [fasting(0.95), afterMeal(1.6)])
    const now = test1(DRAW, [afterMeal(0.9), fasting(0.9)])
    expect(changes(now, before)).toStrictEqual([
      ['Glycémie post-prandiale', -44],
      ['Glycémie à jeun', -5],
    ])
  })

  test('says no change with no line of its name; once on each side, the names do not matter', () => {
    const glucose = (value: number, name: string) =>
      line('glucose', value, 'g/L', { name, low: 0.7, high: 1.1 })
    const before = test1('2026-01-04', [fasting(0.95), afterMeal(1.6)])
    expect(changes(test1(DRAW, [glucose(0.9, 'Glycémie')]), before)).toStrictEqual([
      ['Glycémie', null],
    ])
    const once = test1('2026-01-04', [glucose(1, 'Glucose')])
    expect(changes(test1(DRAW, [glucose(0.9, 'Glycémie')]), once)).toStrictEqual([
      ['Glycémie', -10],
    ])
  })

  test('replaces only the line of its name in a second report of the day', () => {
    const first = test1(DRAW, [fasting(0.95), afterMeal(1.6)])
    const merged = withTest([first], test1(DRAW, [fasting(5.2, 'mmol/L')]), MAY_10)
    expect(Result.map(merged, ({ answer }) => answer.markers)).toStrictEqual(
      Result.succeed([afterMeal(1.6), fasting(5.2, 'mmol/L')])
    )
  })
})

describe('a line as typed', () => {
  const typed: TypedMarker = {
    name: 'Hémoglobine',
    value: '14,1',
    unit: 'g/dL',
    low: '13',
    high: '17',
    marker: 'hemoglobin',
    qualifier: null,
  }

  test('reads « 14,1 » as 14.1, an empty bound as none', () => {
    expect(markerTyped(typed)).toStrictEqual(
      Result.succeed(line('hemoglobin', 14.1, 'g/dL', { low: 13, high: 17 }))
    )
    expect(markerTyped({ ...typed, low: ' ', qualifier: '<' })).toStrictEqual(
      Result.succeed(line('hemoglobin', 14.1, 'g/dL', { qualifier: '<', high: 17 }))
    )
  })

  test.for<[string, Partial<TypedMarker>, string]>([
    ['no name', { name: ' ' }, 'Écris le nom de l’analyse.'],
    ['no value', { value: '' }, 'Hémoglobine : écris la valeur.'],
    ['a bound in words', { high: 'dix-sept' }, 'Hémoglobine : les bornes s’écrivent en chiffres.'],
    [
      'bounds the wrong way',
      { low: '17', high: '13' },
      'Hémoglobine : la borne basse dépasse la borne haute.',
    ],
  ])('refuses %s', ([_, change, refusal]) => {
    expect(markerTyped({ ...typed, ...change })).toStrictEqual(Result.fail(refusal))
  })
})
