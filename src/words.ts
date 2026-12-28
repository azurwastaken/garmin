import { Array as Arr, Number as Num, String as Str, pipe } from 'effect'
import type { Order } from 'effect'

// Text as a search reads it, and French names in their order, without I/O, for the server and the
// browser alike

// Lowercase, without accents, the ligatures spelled out as they are typed without them: 'Vaste
// latéral' → 'vaste lateral', 'cœur' → 'coeur'. « œ » makes the text longer.
export const fold = (text: string) =>
  pipe(
    text,
    Str.normalize('NFD'),
    Str.replaceAll(/\p{M}/gu, ''),
    Str.toLowerCase,
    Str.replaceAll('œ', 'oe'),
    Str.replaceAll('æ', 'ae')
  )

export const words = (text: string) =>
  pipe(fold(text), Str.split(/[^a-z0-9]+/u), Arr.filter(Boolean))

// Whether two texts read the same, typed again with a capital or a straight apostrophe
export const isSameText = (one: string, other: string) =>
  Arr.join(words(one), ' ') === Arr.join(words(other), ' ')

// One collator for all: a localeCompare that names its locale makes its own each time, which
// sorts some hundred names 25 times slower
const french = new Intl.Collator('fr')
export const inFrench: Order.Order<string> = (a, b) => Num.sign(french.compare(a, b))
