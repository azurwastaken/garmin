import { Array as Arr, Option, Order, String as Str, pipe } from 'effect'

import { vowelFirst } from '../format.ts'
import { SIDE_LABEL } from '../journal/body-terms.ts'
import type { Side } from '../journal/body-terms.ts'

// cspell:words intertransversaires lombricaux
// An area of the anatomy catalog as one speaks of it to its owner (« ta bandelette ilio-tibiale
// droite »), without I/O, for the server and the browser alike: the body page and the home's coach
// say it the same way.

// The first words of the catalogue's French names (and of the everyday names the coach uses) that
// are feminine or plural: every other is masculine (a muscle, a tendon, a bone). An ordinal
// (« 10e côte ») gives way to the word after it.
const FEMININE: ReadonlySet<string> = new Set([
  'aponévrose',
  'apophyse',
  'arcade',
  'articulation',
  'bandelette',
  'bourse',
  'capsule',
  'clavicule',
  'coiffe',
  'côte',
  'crête',
  'épine',
  'fibula',
  'gaine',
  'graisse',
  'ligne',
  'malléole',
  'mandibule',
  'membrane',
  'phalange',
  'plaque',
  'pommette',
  'rotule',
  'scapula',
  'symphyse',
  'tête',
  'ulna',
  'vertèbre',
])
const FEMININE_PLURAL: ReadonlySet<string> = new Set(['bourses', 'phalanges', 'plaques'])
const PLURAL: ReadonlySet<string> = new Set([
  'intercostaux',
  'intertransversaires',
  'ligaments',
  'lombricaux',
  'sésamoïdes',
  'tendons',
])

type Gender = 'masculine' | 'feminine' | 'masculine-plural' | 'feminine-plural'

const isOrdinal = (word: string) => /^\d+(?:e|er|re)$|^(?:premier|deuxième|troisième)$/u.test(word)

// The noun a name starts with: its first word, past an ordinal, without its punctuation
const nounOf = (french: string) =>
  pipe(
    Str.split(Str.toLowerCase(french), /[\s'’]+/u),
    Arr.map((word) => Str.replaceAll(word, /[,()]/gu, '')),
    Arr.filter((word) => word !== ''),
    Arr.findFirst((word) => !isOrdinal(word)),
    Option.getOrElse(() => '')
  )

const genderOf = (french: string): Gender => {
  const noun = nounOf(french)
  if (FEMININE_PLURAL.has(noun)) {
    return 'feminine-plural'
  }
  if (PLURAL.has(noun)) {
    return 'masculine-plural'
  }
  return FEMININE.has(noun) ? 'feminine' : 'masculine'
}

const isPlural = (gender: Gender) => gender === 'masculine-plural' || gender === 'feminine-plural'

const SIDE_WORD: Record<Gender, Record<'left' | 'right', string>> = {
  masculine: { left: 'gauche', right: 'droit' },
  feminine: { left: 'gauche', right: 'droite' },
  'masculine-plural': { left: 'gauches', right: 'droits' },
  'feminine-plural': { left: 'gauches', right: 'droites' },
}

// « ton », « ta », « tes »; « ton » before a vowel whatever the gender (« ton aponévrose »), never
// before an h (« ta hanche »)
const possessive = (gender: Gender, name: string) => {
  if (isPlural(gender)) {
    return 'tes'
  }
  return gender === 'feminine' && !vowelFirst(name) ? 'ta' : 'ton'
}

// The side after the noun and its words, before what is in brackets or after a comma:
// « vaste latéral droit (quadriceps) »
const withSide = (french: string, side: Side, gender: Gender) => {
  if (side === 'midline') {
    return french
  }
  const word = SIDE_WORD[gender][side]
  const cut = pipe(
    Arr.getSomes([Str.indexOf(' (')(french), Str.indexOf(',')(french)]),
    Arr.filter((at) => at > 0),
    Arr.match({
      onEmpty: () => Option.none<number>(),
      onNonEmpty: (cuts) => Option.some(Arr.min(cuts, Order.Number)),
    })
  )
  return Option.match(cut, {
    onNone: () => `${french} ${word}`,
    onSome: (at) => `${Str.slice(french, 0, at)} ${word}${Str.slice(french, at)}`,
  })
}

const PRONOUN: Record<Gender, string> = {
  masculine: 'il',
  feminine: 'elle',
  'masculine-plural': 'ils',
  'feminine-plural': 'elles',
}

export interface Area {
  // « ta bandelette ilio-tibiale droite »
  readonly said: string
  // The same without its possessive: « bandelette ilio-tibiale droite »
  readonly name: string
  readonly plural: boolean
  // What stands for it in a question: « Où en est-elle ? »
  readonly pronoun: string
}

// An area as one speaks of it to its owner, from its French name and its side
export const areaOf = (french: string, side: Side): Area => {
  const gender = genderOf(french)
  const name = withSide(french, side, gender)
  return {
    said: `${possessive(gender, french)} ${name}`,
    name,
    plural: isPlural(gender),
    pronoun: PRONOUN[gender],
  }
}

// The everyday names the catalog gives between parentheses (« gastrocnémien médial (mollet) »), the
// coach's word for the structure; any other note between parentheses is left out
const EVERYDAY: ReadonlySet<string> = new Set([
  'mollet',
  'quadriceps',
  'ischio-jambier',
  'coiffe des rotateurs',
  'plancher pelvien',
  'dos du pied',
  'pommette',
  'psoas-iliaque',
  'canal carpien',
])

// A label as structureLabel writes it, back to the French name and the side
const nameAndSide = (label: string): readonly [string, Side] =>
  pipe(
    Arr.findFirst(['left', 'right'] as const, (side) =>
      Str.endsWith(`, ${SIDE_LABEL[side]}`)(label)
    ),
    Option.match({
      onNone: () => [label, 'midline'] as const,
      onSome: (side) => [Str.slice(label, 0, -`, ${SIDE_LABEL[side]}`.length), side] as const,
    })
  )

// A label as structureLabel writes it, said plainly: « gastrocnémien médial (mollet), côté droit »
// is « ton mollet droit »; null for an id without the catalog to name it, told by its underscore
// (« sacrum » is a name)
export const plainArea = (label: string): Area | null => plainNames(label)?.area ?? null

// A label said plainly, with the anatomical name when the everyday one is not it: « gastrocnémien
// médial (mollet), côté droit » is the area « ton mollet droit » and « gastrocnémien médial »
export const plainNames = (
  label: string
): { readonly area: Area; readonly anatomical: string | null } | null => {
  if (/^[a-z0-9]+(?:_[a-z0-9]+)+$/u.test(label)) {
    return null
  }
  const [french, side] = nameAndSide(label)
  const between = Option.getOrNull(Str.match(/ \(([^)]+)\)/u)(french))?.[1]
  const anatomical = Str.replace(/ \([^)]+\)/u, '')(french)
  return between !== undefined && EVERYDAY.has(between)
    ? { area: areaOf(between, side), anatomical }
    : { area: areaOf(anatomical, side), anatomical: null }
}

// A label said whole, the everyday name first: « mollet droit, gastrocnémien médial »; as it is
// when nothing names it plainly
export const wholeName = (label: string) => {
  const names = plainNames(label)
  if (names === null) {
    return label
  }
  return names.anatomical === null ? names.area.name : `${names.area.name}, ${names.anatomical}`
}
