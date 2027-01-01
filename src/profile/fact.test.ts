import { Array as Arr, Result, Schema, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'

import {
  accepted,
  added,
  erased,
  FactJson,
  factText,
  keptOf,
  MAX_KEPT,
  MAX_WAITING,
  proposed,
  saved,
  waitingOf,
} from './fact.ts'
import type { Fact, FactChange, Facts } from './fact.ts'

// Tuesday 17 November 2026 at 00:30 in Paris, still the 16th in London, and ten days later
const AT = Date.parse('2026-11-16T23:30:00.000Z')
const LATER = AT + 10 * 86_400_000

const wellOf = <A>(change: FactChange<A>) => {
  if (Result.isFailure(change)) {
    return expect.fail(change.failure)
  }
  return change.success
}
const whyOf = <A>(change: FactChange<A>) => (Result.isFailure(change) ? change.failure : null)

const mine = (facts: Facts, text: string, at = AT) =>
  wellOf(added(facts, { category: 'schedule', text }, at)).next
const claudes = (facts: Facts, text: string, at = AT) =>
  wellOf(proposed(facts, { category: 'equipment', text }, at)).next
const lastOf = (facts: Facts): Fact => Arr.getUnsafe(facts, facts.length - 1)
const many = (count: number, grow: (facts: Facts, text: string) => Facts, facts: Facts = []) =>
  Arr.reduce(
    Arr.makeBy(count, (n) => `Information ${n}`),
    facts,
    grow
  )

describe('a fact', () => {
  test('is one trimmed line, dated today in Paris, the owner’s', () => {
    const { next, answer } = wellOf(
      added(null, { category: 'schedule', text: '  Je travaille chez moi \r\n  le vendredi. ' }, AT)
    )
    expect(answer).toStrictEqual({
      id: instantOf(AT),
      category: 'schedule',
      text: 'Je travaille chez moi le vendredi.',
      source: 'user',
      added_on: '2026-11-17',
      confirmed: true,
    })
    expect(next).toStrictEqual([answer])
  })

  test('has 1 to 300 characters once trimmed', () => {
    expect(factText(' \n ')).toStrictEqual(
      Result.fail('Écris une information avant de l’enregistrer.')
    )
    expect(factText(` ${Str.repeat('a', 300)} `)).toStrictEqual(
      Result.succeed(Str.repeat('a', 300))
    )
    expect(factText(Str.repeat('a', 301))).toStrictEqual(Result.fail('300 caractères au plus.'))
    // A paste from a notes app breaks its lines with its own separator
    expect(factText('Un\u2028deux')).toStrictEqual(Result.succeed('Un deux'))
  })

  test('is kept once, accents, case, punctuation and category aside', () => {
    const facts = mine([], 'Je vais au marché le samedi.')
    expect(
      whyOf(added(facts, { category: 'training', text: 'je vais au marche LE SAMEDI' }, AT))
    ).toBe('Cette information est déjà dans ta mémoire.')
    expect(
      whyOf(proposed(facts, { category: 'training', text: 'Je vais au marché le samedi.' }, AT))
    ).toBe('Cette information est déjà dans ta mémoire.')
    // Typed by hand while it waited, on a keyboard without « ’ »: the proposal can then only be erased
    const both = mine(claudes([], 'J’ai un tapis.'), "J'ai un tapis.")
    expect(whyOf(accepted(both, Arr.getUnsafe(both, 0).id, AT))).toBe(
      'Cette information est déjà dans ta mémoire.'
    )
  })

  test('two at one instant have two ids', () => {
    expect(Arr.map(mine(mine([], 'Un'), 'Deux'), (fact) => fact.id)).toStrictEqual([
      instantOf(AT),
      instantOf(AT + 1),
    ])
  })
})

describe('the limits', () => {
  test('are 40 kept and 10 waiting, each its own', () => {
    const full = many(MAX_KEPT, mine)
    expect(whyOf(added(full, { category: 'goals', text: 'Une de trop' }, AT))).toBe(
      'Tu gardes déjà 40 informations, c’est le plus possible. Effaces-en une d’abord.'
    )
    // Claude's have their own places, and wait there while the owner's are taken
    const both = claudes(full, 'J’ai un tapis.')
    expect(whyOf(accepted(both, lastOf(both).id, AT))).toMatch(/^Tu gardes déjà 40/u)
    // One kept can still be written again
    expect(whyOf(saved(full, lastOf(full).id, { category: 'goals', text: 'Autre' }, AT))).toBeNull()
    const waiting = many(MAX_WAITING, claudes)
    expect(whyOf(proposed(waiting, { category: 'goals', text: 'Une de trop' }, AT))).toBe(
      '10 propositions attendent déjà d’être relues, c’est le plus possible.'
    )
    expect(keptOf(many(MAX_KEPT, mine, waiting))).toHaveLength(MAX_KEPT)
  })
})

describe('a proposal', () => {
  const facts = claudes(claudes(mine([], 'Un'), 'J’ai un tapis.'), 'J’ai deux haltères.', LATER)

  test('waits once, the oldest first, and is not among what is kept', () => {
    expect(Arr.map(keptOf(facts), (fact) => fact.text)).toStrictEqual(['Un'])
    // One more goes behind the one being read, which « Garder » would keep
    expect(Arr.map(waitingOf(facts), (fact) => fact.text)).toStrictEqual([
      'J’ai un tapis.',
      'J’ai deux haltères.',
    ])
    expect(whyOf(proposed(facts, { category: 'learned', text: 'j’ai un tapis.' }, LATER))).toBe(
      'Cette information attend déjà d’être relue.'
    )
  })

  test('once kept is Claude’s, of that day, after the others', () => {
    const tapis = Arr.getUnsafe(facts, 1)
    const { next, answer } = wellOf(accepted(facts, tapis.id, LATER))
    expect(answer).toStrictEqual({ ...tapis, confirmed: true, added_on: '2026-11-27' })
    // The last of the file, so the first of its category on the page
    expect(Arr.map(next, (fact) => fact.text)).toStrictEqual([
      'Un',
      'J’ai deux haltères.',
      'J’ai un tapis.',
    ])
    expect(waitingOf(next)).toHaveLength(1)
    // Kept twice, from two tabs: it stays as it is
    expect(wellOf(accepted(next, tapis.id, LATER + 86_400_000)).next).toStrictEqual(next)
  })

  test('changed as it is kept is still Claude’s', () => {
    const tapis = Arr.getUnsafe(facts, 1)
    const words = { category: 'training', text: 'J’ai un tapis de yoga.' } as const
    expect(wellOf(saved(facts, tapis.id, words, LATER)).answer).toStrictEqual({
      ...tapis,
      ...words,
      confirmed: true,
      added_on: '2026-11-27',
    })
  })

  test('is never the owner’s: a file that says so does not read', () => {
    const isFact = Schema.is(FactJson)
    const tapis = Arr.getUnsafe(facts, 1)
    expect(isFact(tapis)).toBe(true)
    expect(isFact({ ...tapis, source: 'user' })).toBe(false)
    expect(isFact({ ...tapis, source: 'user', confirmed: true })).toBe(true)
  })
})

describe('a kept fact', () => {
  test('written again keeps its day, its source and its place', () => {
    const facts = mine(mine([], 'Un'), 'Deux')
    const [first] = facts
    if (first === undefined) {
      return expect.fail('no fact')
    }
    const words = { category: 'health', text: 'Un, autrement' } as const
    const { next, answer } = wellOf(saved(facts, first.id, words, LATER))
    expect(answer).toStrictEqual({ ...first, ...words })
    expect(Arr.map(next, (fact) => fact.text)).toStrictEqual(['Un, autrement', 'Deux'])
    // Its own words are not another's; another's are refused
    expect(whyOf(saved(facts, first.id, { category: 'health', text: 'un' }, LATER))).toBeNull()
    expect(whyOf(saved(facts, first.id, { category: 'health', text: 'deux' }, LATER))).toBe(
      'Cette information est déjà dans ta mémoire.'
    )
  })

  test('erased is gone, and says so the second time', () => {
    const facts = mine(claudes([], 'J’ai un tapis.'), 'Un')
    const { next, answer } = wellOf(erased(facts, lastOf(facts).id))
    expect(answer.text).toBe('Un')
    expect(next).toHaveLength(1)
    for (const change of [
      erased(next, answer.id),
      saved(next, answer.id, { category: 'goals', text: 'x' }, AT),
      accepted(next, answer.id, AT),
    ]) {
      expect(whyOf<unknown>(change)).toBe('Cette information n’est plus disponible.')
    }
  })
})
