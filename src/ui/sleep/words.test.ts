import { assert, describe, test } from '@effect/vitest'
import { Array as Arr } from 'effect'

import { addDays } from '../../days.ts'
import type { Regularity } from '../../sleep-insights.ts'
import type { SleepAverages } from '../../stats.ts'

import { nightOf, TODAY } from './testing.ts'
import {
  dayWords,
  gapWords,
  nightLead,
  nightName,
  periodSentence,
  regularityWords,
  scheduleSentence,
  usualNight,
  usualWords,
} from './words.ts'

// The sleep page's sentences: their cases, the plural and the missing data among them

const usual = (sleep_s: number | null) => ({ nights: 30, sleep_s, bed_min: 670, wake_min: 1120 })

const averages = (over: Partial<SleepAverages> = {}): SleepAverages => ({
  nights: 30,
  sleep_s: 26_400,
  sleep_score: 80,
  deep_pct: 20,
  rem_pct: 22,
  bed_min: 670,
  wake_min: 1120,
  bed_spread_min: 25,
  hrv: 60,
  resting_hr: 48,
  ...over,
})

describe('usualNight', () => {
  test('is the median of the 30 nights measured before the last one', () => {
    const nights = Arr.map(Arr.range(1, 40), (n) =>
      nightOf(addDays(TODAY, n - 40), { sleep_s: n * 60, bed_min: n })
    )
    const last = nightOf(TODAY, { sleep_s: 1 })
    // Nights 10 to 39 (the 40th is the last one's day), their median 24 h 30 min… in minutes
    assert.deepStrictEqual(usualNight([...nights, last], last), {
      nights: 30,
      sleep_s: 24.5 * 60,
      bed_min: 24.5,
      wake_min: 1120,
    })
  })

  test('skips the nights not measured, and knows none before the first', () => {
    const last = nightOf(TODAY)
    const unmeasured = nightOf(addDays(TODAY, -1), { sleep_s: null })
    assert.deepStrictEqual(usualNight([unmeasured, last], last), {
      nights: 0,
      sleep_s: null,
      bed_min: null,
      wake_min: null,
    })
  })
})

describe('gapWords', () => {
  test('says a gap as one would', () => {
    assert.strictEqual(gapWords(12 * 60), '12 min')
    assert.strictEqual(gapWords(-29 * 60), 'une demi-heure')
    assert.strictEqual(gapWords(61 * 60), 'une heure')
    assert.strictEqual(gapWords(80 * 60), '1 h 20')
  })
})

describe('nightLead', () => {
  test('says the night against the usual one, then where its HRV sits', () => {
    const night = nightOf(TODAY, { sleep_s: 29_040 })
    assert.strictEqual(
      nightLead(night, usual(25_200), TODAY),
      'Tu as dormi 8 h 04, une heure de plus que d’habitude. Ta HRV est dans ta plage habituelle.'
    )
    assert.strictEqual(
      nightLead(nightOf(TODAY, { hrv: 75 }), usual(26_100), TODAY),
      'Tu as dormi 7 h 15, comme d’habitude. Ta HRV est au-dessus de ta plage habituelle.'
    )
  })

  // What to do today is the home's decision, from the 28-night mean and the resting heart: the
  // sleep page, which reads Garmin's range, never says « tu peux y aller » nor « garde la journée
  // facile » against it
  test('says the facts only, never what to do today', () => {
    const tired = nightOf(TODAY, { hrv: 40 })
    assert.strictEqual(
      nightLead(tired, usual(null), TODAY),
      'Tu as dormi 7 h 15. Ta HRV est sous ta plage habituelle.'
    )
    const short = nightOf(TODAY, { sleep_s: 21_600 })
    assert.strictEqual(
      nightLead(short, usual(25_200), TODAY),
      'Tu as dormi 6 h 00, une heure de moins que d’habitude. Ta HRV est dans ta plage habituelle.'
    )
  })

  test('without the HRV, speaks of the length alone', () => {
    assert.strictEqual(
      nightLead(nightOf(TODAY, { sleep_s: 21_600, hrv: null }), usual(25_200), TODAY),
      'Tu as dormi 6 h 00, une heure de moins que d’habitude.'
    )
    assert.strictEqual(
      nightLead(nightOf(TODAY, { hrv_baseline_low: null }), usual(26_100), TODAY),
      'Tu as dormi 7 h 15, comme d’habitude.'
    )
  })

  test('says when the last night measured is an older one, or was not measured', () => {
    assert.strictEqual(
      nightLead(nightOf(addDays(TODAY, -1)), usual(26_100), TODAY),
      'Pas de nuit mesurée cette nuit. La dernière, hier, a duré 7 h 15.'
    )
    assert.strictEqual(
      nightLead(nightOf(TODAY, { sleep_s: null }), usual(26_100), TODAY),
      'Ta montre n’a pas mesuré la nuit.'
    )
  })
})

describe('the days', () => {
  test('are said as one would', () => {
    assert.strictEqual(dayWords(addDays(TODAY, -1), TODAY), 'hier')
    assert.strictEqual(dayWords(addDays(TODAY, -2), TODAY), 'avant-hier')
    assert.strictEqual(dayWords('2026-03-05', TODAY), 'jeudi 5 mars')
    assert.strictEqual(nightName(TODAY, TODAY), 'Cette nuit')
    assert.strictEqual(nightName('2026-03-05', TODAY), 'Nuit du mercredi au jeudi 5 mars')
  })
})

describe('usualWords', () => {
  test('gives the usual length and hours, or what is known of them', () => {
    assert.strictEqual(usualWords(usual(26_760)), 'D’habitude 7 h 26, de 23:10 à 06:40.')
    assert.strictEqual(usualWords({ ...usual(26_760), bed_min: null }), 'D’habitude 7 h 26.')
    assert.strictEqual(usualWords(usual(null)), null)
  })
})

describe('scheduleSentence', () => {
  test('says when, and how regular', () => {
    assert.strictEqual(
      scheduleSentence(averages()),
      'Tu t’endors vers 23:10 et tu te lèves vers 06:40. Ton coucher est régulier, à 25 min près.'
    )
    assert.strictEqual(
      scheduleSentence(averages({ bed_spread_min: 44 })),
      'Tu t’endors vers 23:10 et tu te lèves vers 06:40. Ton coucher varie de 44 min d’un soir à l’autre.'
    )
    assert.strictEqual(
      scheduleSentence(averages({ bed_spread_min: null })),
      'Tu t’endors vers 23:10 et tu te lèves vers 06:40.'
    )
    assert.strictEqual(
      scheduleSentence(averages({ bed_min: null })),
      'Pas encore d’heure de coucher sur la période.'
    )
  })
})

describe('periodSentence', () => {
  test('holds the period against the one before', () => {
    assert.strictEqual(
      periodSentence(30, averages(), averages({ sleep_s: 26_280 })),
      '7 h 20 par nuit en moyenne, 2 min de plus que les 30 nuits d’avant.'
    )
    assert.strictEqual(
      periodSentence(365, averages(), averages({ sleep_s: 28_200 })),
      '7 h 20 par nuit en moyenne, une demi-heure de moins que l’année d’avant.'
    )
    assert.strictEqual(
      periodSentence(90, averages(), averages({ sleep_s: 26_430 })),
      '7 h 20 par nuit en moyenne, autant que les 90 nuits d’avant.'
    )
  })

  test('has nothing before the whole history, and counts its nights', () => {
    assert.strictEqual(
      periodSentence('all', averages(), averages()),
      '7 h 20 par nuit en moyenne, sur 30 nuits.'
    )
    assert.strictEqual(
      periodSentence('all', averages({ nights: 1 }), averages()),
      '7 h 20 par nuit en moyenne, sur 1 nuit.'
    )
    assert.strictEqual(
      periodSentence(30, averages({ sleep_s: null }), averages()),
      'Aucune nuit mesurée sur la période.'
    )
  })
})

describe('regularityWords', () => {
  const regularity = (over: Partial<Regularity> = {}): Regularity => ({
    bed_sd: { kind: 'measured', nights: 20, minutes: 42 },
    wake_sd: { kind: 'measured', nights: 20, minutes: 35 },
    social_jetlag: { kind: 'measured', minutes: 57, weekend: 6, weekday: 14 },
    weekdays: [],
    ...over,
  })

  test('gives the spreads and the weekend’s shift', () => {
    assert.strictEqual(
      regularityWords(regularity()),
      'Tu t’endors à 42 min près et tu te lèves à 35 min près. Le vendredi et le samedi, ta nuit se décale d’une heure plus tard.'
    )
    assert.strictEqual(
      regularityWords(
        regularity({ social_jetlag: { kind: 'measured', minutes: -5, weekend: 6, weekday: 14 } })
      ),
      'Tu t’endors à 42 min près et tu te lèves à 35 min près. Le week-end, tes nuits restent à la même heure.'
    )
  })

  test('says how many nights are missing', () => {
    assert.strictEqual(
      regularityWords(
        regularity({
          wake_sd: { kind: 'few', nights: 3 },
          social_jetlag: { kind: 'few', weekend: 1, weekday: 2 },
        })
      ),
      'Il faut 5 nuits pour dire si tes horaires sont réguliers, tu en as 3. Trop peu de nuits pour comparer le week-end.'
    )
  })
})
