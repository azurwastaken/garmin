import { Array as Arr, String as Str } from 'effect'

import { fold } from '../words.ts'

import { all } from './clocks.ts'

// What says something done, and where: a day that is today, or a lone clock past, in a clause that
// says something done is no thing to do (« pris mon comprimé ce matin », « posté la lettre à 9h »).
// The words are read with their accents in `written`, the places are those of `folded`, its fold
// letter by letter: both have the same length.

// The line as it is written, its letters in one piece and in lower case, « œ » and « æ » spelled
// out as `fold` does, so that folding keeps every place
export const writtenOf = (text: string) =>
  Str.replaceAll('æ', 'ae')(Str.replaceAll('œ', 'oe')(Str.toLowerCase(Str.normalize('NFC')(text))))

// Its fold, letter by letter: a letter whose fold is longer or shorter (« ǅ », a Hangul syllable)
// stays as it is
export const foldedOf = (written: string) =>
  Str.replaceAll(
    '’',
    "'"
  )(
    Arr.join(
      Arr.map(Arr.fromIterable(written), (letter) => {
        const folded = fold(letter)
        return folded.length === letter.length ? folded : letter
      }),
      ''
    )
  )

// Neither after « pas », « pas encore », « jamais » nor « non »: « pas encore payé ». A letter is
// looked for first: the lookbehinds, which read back over a blank, run at a word's start only
const SAID = String.raw`(?=\p{L})(?<!\p{L})(?<!(?<!\p{L})(?:pas(?:\s+encore)?|jamais|non)\s+)`
// « prise », « vue » and « reçu » are nouns after an article or before « de »: « prise de sang »,
// « envoyer le reçu », « contrôle de la vue »
const NOT_AFTER_AN_ARTICLE = String.raw`(?<!(?<!\p{L})(?:le|la|les|un|une|des|du|mon|ma|mes|ton|ta|tes|son|sa|ses|notre|votre|leurs?|ce|cet|cette|ces)\s+|(?<!\p{L})l['’])`
const NOT_BEFORE_DE = String.raw`(?!\s+d(?:e(?!\p{L})|['’]))`
// With their feminine and plural; « prise », « vue » and « reçu » are read above
const PARTICIPLES = 'mangé|payé|réglé|acheté|appelé|rappelé|envoyé|posté|donné|levé|couché'
const AS_THEY_ARE = 'pris|reçue|reçues|vus'

// The words of something done: the participles (and their feminine and plural), « vu » but not
// « vu que », « bu » but never « bus », « faite », « fait » first in the line or right after « ai »,
// « été », « déjà » or « bien » (« au fait », « il fait froid » say nothing done), a measure noted
// (« tension 13/8 »); for a lone clock, « déjà », « dernier » and « dernière » too
const DONE_WORDS = [
  `${SAID}${NOT_AFTER_AN_ARTICLE}(?:prises?|vues?|reçus?)(?!\\p{L})${NOT_BEFORE_DE}`,
  `${SAID}(?:(?:${PARTICIPLES})(?:e|s|es)?|${AS_THEY_ARE}|vu(?!\\p{L})(?!\\s+que(?!\\p{L}))|bu(?:e|es)?|faites?)(?!\\p{L})`,
  `(?:^\\s*|(?<!\\p{L})(?:ai|été|déjà|bien)\\s+)fait(?!\\p{L})`,
  `(?<!\\p{L})(?:tension|ta)\\s+\\d`,
]
const doneWords = (lone: boolean) =>
  new RegExp(
    Arr.join(
      lone ? [...DONE_WORDS, '(?<!\\p{L})(?:déjà|dernier|dernière)(?!\\p{L})'] : DONE_WORDS,
      '|'
    ),
    'gu'
  )
const DONE_OF_A_DAY = doneWords(false)
const DONE_OF_A_CLOCK = doneWords(true)

// What begins another clause: a comma, a full stop, a colon, a bracket, « qui », « à » before an
// infinitive (« colis reçu, le rendre aujourd'hui », « facture reçue à payer aujourd'hui »). A
// comma, a dot or a colon before a figure is in a number or a clock
const CLAUSE =
  /[;()[\]]|[,.:](?!\d)|(?<![a-z])qui(?![a-z])|(?<![a-z])a(?=\s+[a-z]+(?:er|ir|re)(?![a-z']))/gu

// Whether the clause that holds a place says something done, for a day (`lone` false) or a lone
// clock (`lone` true)
export const doneIn = (written: string, folded: string) => {
  const breaks = Arr.map(all(CLAUSE, folded), ({ index = 0 }) => index)
  const clauseOf = (place: number) => Arr.length(Arr.filter(breaks, (at) => at <= place))
  const clausesOf = (pattern: RegExp) =>
    Arr.map(all(pattern, written), ({ index = 0 }) => clauseOf(index))
  const ofADay = clausesOf(DONE_OF_A_DAY)
  const ofAClock = clausesOf(DONE_OF_A_CLOCK)
  return (place: number, lone: boolean) => Arr.contains(lone ? ofAClock : ofADay, clauseOf(place))
}
