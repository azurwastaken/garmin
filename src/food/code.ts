import { Array as Arr, Number as Num, Result, Schema, String as Str } from 'effect'

// The code under a pack's bars, without I/O, for the page and the server alike: 8 digits (EAN-8) or 13
// (EAN-13), the last of which the others give. A wrong digit is then seen before anything is asked, and
// what is asked of Open Food Facts is such a code alone, by its type.

const LENGTHS = /^(?:\d{8}|\d{13})$/u

// Counted from the last digit, which weighs 1, each other one weighs 3: a multiple of ten in all
const hasKey = (code: string) =>
  Num.sumAll(
    Arr.map(Arr.reverse(Str.split(code, '')), (digit, rank) =>
      rank % 2 === 0 ? Number(digit) : 3 * Number(digit)
    )
  ) %
    10 ===
  0

export const CodeSchema = Schema.String.check(
  Schema.isPattern(LENGTHS),
  Schema.makeFilter((code) => hasKey(code) || 'its last digit is not the one the others give')
).pipe(Schema.brand('Code'))
export type Code = typeof CodeSchema.Type
export const codeOf = Schema.decodeOption(CodeSchema)

// The digits as typed, apart as they are printed
export const codeTyped = (text: string): Result.Result<Code, string> => {
  const digits = Str.replaceAll(/\s/gu, '')(text)
  return LENGTHS.test(digits)
    ? Result.fromOption(codeOf(digits), () => 'Ce code n’est pas valide. Vérifie les chiffres.')
    : Result.fail('Saisis les 8 ou 13 chiffres du code.')
}
