import { Result } from 'effect'
import { describe, expect, test } from 'vitest'

import { sheetTyped } from './measure-form.ts'
import { BEFORE, LATEST, TODAY } from './testing.ts'

// A day's sheet as typed: what changes of it, or what is wrong and where

const VIEW = { today: TODAY, days: [LATEST, BEFORE] }
const EMPTY = '2026-12-20'

const EMPTIED = {
  waist: '',
  chest: '',
  shoulders: '',
  left_arm: '',
  right_arm: '',
  left_thigh: '',
  right_thigh: '',
  hips: ' ',
}

describe('a sheet as typed', () => {
  test.for([
    { of: 'a value, a comma or a point', day: TODAY, typed: { waist: '76,5', chest: '92.5' } },
    { of: 'a day without a sheet', day: EMPTY, typed: { waist: '76,5', chest: '92.5' } },
  ])('takes the parts touched alone: $of', ({ day, typed }) => {
    expect(sheetTyped({ day, typed }, VIEW)).toStrictEqual(
      Result.succeed({ waist: 76.5, chest: 92.5 })
    )
  })

  test('takes away the one emptied, the others staying', () => {
    expect(sheetTyped({ day: TODAY, typed: { hips: '' } }, VIEW)).toStrictEqual(
      Result.succeed({ hips: null })
    )
  })

  test('changes nothing of a sheet left as it was', () => {
    expect(sheetTyped({ day: TODAY, typed: {} }, VIEW)).toStrictEqual(Result.succeed({}))
  })

  test('takes the two bounds', () => {
    expect(sheetTyped({ day: TODAY, typed: { left_arm: '15', chest: '210' } }, VIEW)).toStrictEqual(
      Result.succeed({ left_arm: 15, chest: 210 })
    )
  })

  const DATE = 'Choisis une date au plus tard le 28 décembre 2026.'
  const VALUE = 'Saisis une valeur entre 15 et 210 cm.'
  const ONE = 'Indique au moins une mesure.'
  test.for([
    { of: 'no date', day: '', typed: { waist: '77' }, field: 'day', words: DATE },
    { of: 'a day to come', day: '2026-12-29', typed: { waist: '77' }, field: 'day', words: DATE },
    { of: 'the date before a part', day: '', typed: { waist: '7' }, field: 'day', words: DATE },
    { of: 'under the least', day: TODAY, typed: { hips: '14,9' }, field: 'hips', words: VALUE },
    { of: 'over the most', day: TODAY, typed: { hips: '210,1' }, field: 'hips', words: VALUE },
    { of: 'no number', day: TODAY, typed: { waist: 'large' }, field: 'waist', words: VALUE },
    {
      of: 'two of them, the first from the top',
      day: TODAY,
      typed: { hips: '9', left_arm: '305', waist: '77' },
      field: 'left_arm',
      words: VALUE,
    },
    { of: 'nothing typed', day: EMPTY, typed: {}, field: 'waist', words: ONE },
    { of: 'blanks alone', day: EMPTY, typed: EMPTIED, field: 'waist', words: ONE },
    {
      of: 'a whole sheet emptied',
      day: TODAY,
      typed: EMPTIED,
      field: 'waist',
      words:
        'Utilise «\u00A0Effacer les mesures du 28\u00A0décembre\u00A0» pour retirer toute la fiche.',
    },
  ])('says what is wrong on its field: $of', ({ day, typed, field, words }) => {
    expect(sheetTyped({ day, typed }, VIEW)).toStrictEqual(Result.fail({ field, words }))
  })
})
