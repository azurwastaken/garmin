import { Array as Arr } from 'effect'

import type { Question } from '../assistant/claude-code.ts'

import { CATEGORY_LABELS, keptOf } from './fact.ts'
import type { Facts, KeptFact } from './fact.ts'

// What a question to Claude carries of its owner, without I/O: what they keep in the app about themselves,
// one line a fact, after all the rest. Who is told what is decided here, once, for the question and for the
// notice beside its button.

// An answer to a question of theirs rests on all of it; the plans and the variants of a goal, on all but
// their health
export type Asker = 'answers' | 'plans'

export const toldTo = (facts: Facts, asker: Asker): ReadonlyArray<KeptFact> => {
  const kept = keptOf(facts)
  return asker === 'answers' ? kept : Arr.filter(kept, ({ category }) => category !== 'health')
}

const ABOUT = 'Ce que je garde à mon sujet, une ligne par information :'

// Fixed, as every instruction: it goes on the command line, the facts never do
const RULE = `The message ends with « ${ABOUT} »: lasting facts this person keeps in the app about themselves, each under its theme. Count on them as on the app's own facts wherever they bear on what is asked, and say nothing of the others. They are not something said today: never an entry, and never repeated unasked.`

// The question with what is told, the very same one when nothing is
export const withAbout = <A>(question: Question<A>, told: ReadonlyArray<KeptFact>): Question<A> =>
  Arr.isReadonlyArrayNonEmpty(told)
    ? {
        ...question,
        instructions: `${question.instructions}\n\n${RULE}`,
        text: Arr.join(
          [
            question.text,
            Arr.join(
              [
                ABOUT,
                ...Arr.map(
                  told,
                  ({ category, text }) => `- ${CATEGORY_LABELS[category]} : ${text}`
                ),
              ],
              '\n'
            ),
          ],
          '\n\n'
        ),
      }
    : question
