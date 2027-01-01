import { Array as Arr, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import { flagsOf } from '../assistant/claude-code.ts'
import type { Question } from '../assistant/claude-code.ts'
import { instantOf } from '../caffeine/intake.ts'

import { toldTo, withAbout } from './about.ts'
import { FactCategoryJson } from './fact.ts'
import type { Fact, FactCategory } from './fact.ts'

const question: Question<string> = {
  instructions: 'Answer.',
  text: 'Je peux courir ?',
  files: [],
  answer: Schema.String,
}
const fact = (category: FactCategory, n: number): Fact => ({
  id: instantOf(n),
  category,
  text: `gardée ${category}`,
  source: 'user',
  added_on: '2026-11-16',
  confirmed: true,
})
const all: ReadonlyArray<Fact> = [
  ...Arr.map(FactCategoryJson.literals, fact),
  ...Arr.map(FactCategoryJson.literals, (category, n): Fact => ({
    ...fact(category, 100 + n),
    text: `en attente ${category}`,
    source: 'claude',
    confirmed: false,
  })),
]

describe('what a question carries of its owner', () => {
  test('is nothing, to the byte, while nothing is told', () => {
    expect(withAbout(question, [])).toBe(question)
  })

  test('is one line a fact after the rest, and none of it in the instructions', () => {
    const asked = withAbout(question, toldTo(all, 'answers'))
    expect(asked.text).toBe(`Je peux courir ?

Ce que je garde à mon sujet, une ligne par information :
- Emploi du temps : gardée schedule
- Matériel : gardée equipment
- Alimentation : gardée nutrition
- Entraînement : gardée training
- Objectifs : gardée goals
- Santé : gardée health
- Ce que j’ai appris : gardée learned`)
    expect(asked.instructions).toMatch(/^Answer\.\n\nThe message ends with « Ce que je garde/u)
    expect(Arr.join(flagsOf(asked), ' ')).not.toContain('gardée')
  })

  test('never has what waits, and the plans nothing of their health', () => {
    expect(toldTo(all, 'answers')).toHaveLength(7)
    expect(Arr.map(toldTo(all, 'plans'), ({ category }) => category)).toStrictEqual(
      Arr.filter(FactCategoryJson.literals, (category) => category !== 'health')
    )
  })
})
