import { describe, expect, test } from '@effect/vitest'
import { Array as Arr, Option, Result, String as Str } from 'effect'

import { codeOf, codeTyped } from './code.ts'

// Made up, of the numbers kept for a shop's own goods, each digit another weight would change
const LONG = '2012345678903'
const SHORT = '20123451'
const DIGITS = Arr.range(0, 9)

const typed = (text: string) => Result.merge(codeTyped(text))

describe('the code under the bars', () => {
  test.for([LONG, SHORT])('%s: taken as it is, refused with any one digit wrong', (code) => {
    expect(codeOf(code)).toStrictEqual(Option.some(code))
    const wrong = Arr.flatMap(Arr.range(0, code.length - 1), (at) =>
      Arr.flatMap(DIGITS, (digit) =>
        code[at] === String(digit)
          ? []
          : [`${Str.slice(0, at)(code)}${digit}${Str.slice(at + 1)(code)}`]
      )
    )
    expect(wrong).toHaveLength(code.length * 9)
    expect(Arr.filter(wrong, (other) => Option.isSome(codeOf(other)))).toStrictEqual([])
  })

  test('is read as it is printed, its digits apart', () => {
    expect(typed('2 012345 678903')).toBe(LONG)
    expect(typed(' 2012\u00A03451\u202F')).toBe(SHORT)
  })

  test('says its length first, then that a digit is wrong', () => {
    const LENGTH = 'Saisis les 8 ou 13 chiffres du code.'
    // Twelve digits, those of a code of the United States
    for (const text of ['', 'yaourt', '201234567890', '20123456789031', '2012345a', '-2012345']) {
      expect(typed(text)).toBe(LENGTH)
    }
    for (const text of ['2012345678904', '2 012345 678930', '20123452']) {
      expect(typed(text)).toBe('Ce code n’est pas valide. Vérifie les chiffres.')
    }
  })
})
