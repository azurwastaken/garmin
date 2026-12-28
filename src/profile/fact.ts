import { Array as Arr, Result, Schema, String as Str, pipe } from 'effect'

import { InstantSchema } from '../caffeine/intake.ts'
import type { Instant } from '../caffeine/intake.ts'
import { parisWall } from '../days.ts'
import { freeInstant } from '../goals/goal.ts'
import type { Changed } from '../json-files.ts'
import { foldedOf, writtenOf } from '../memory/done.ts'
import { StatusDay } from '../morning/status.ts'
import { Text } from '../nutrition/plan.ts'

// What the app knows of its owner for good, without I/O: a sentence under a category, theirs, Claude's or a
// trial's, kept since a day. What Claude proposes waits until the owner keeps it: `keptOf` alone says what is
// kept, and nothing that waits has its type. data/profile.json holds them all (profile.ts), in the order
// they were kept; every change here is a pure function of the list, a refusal a French sentence.

export const FactCategoryJson = Schema.Literals([
  'schedule',
  'equipment',
  'nutrition',
  'training',
  'goals',
  'health',
  'learned',
])
export type FactCategory = typeof FactCategoryJson.Type

export const CATEGORY_LABELS: Record<FactCategory, string> = {
  schedule: 'Emploi du temps',
  equipment: 'Matériel',
  nutrition: 'Alimentation',
  training: 'Entraînement',
  goals: 'Objectifs',
  health: 'Santé',
  learned: 'Ce que j’ai appris',
}

export const MAX_FACT = 300
// All of them go whole with a question (about.ts): 40 of 300 characters are 12,000 at most
export const MAX_KEPT = 40
// Of Claude's own, so that they never take the owner's places
export const MAX_WAITING = 10

const said = {
  id: InstantSchema,
  category: FactCategoryJson,
  text: Text(MAX_FACT),
  // The day it was kept; proposed, while it waits
  added_on: StatusDay,
}
const KeptFactJson = Schema.Struct({
  ...said,
  source: Schema.Literals(['user', 'claude', 'experiment']),
  confirmed: Schema.Literal(true),
})
export type KeptFact = typeof KeptFactJson.Type
const ProposalJson = Schema.Struct({
  ...said,
  source: Schema.Literal('claude'),
  confirmed: Schema.Literal(false),
})
export type Proposal = typeof ProposalJson.Type
export const FactJson = Schema.Union([KeptFactJson, ProposalJson])
export type Fact = typeof FactJson.Type
export const FactsJson = Schema.Array(FactJson)
export type Facts = ReadonlyArray<Fact>

export type FactWords = Pick<Fact, 'category' | 'text'>

// What may be told, to Claude or to a tool: never what waits
export const keptOf = (facts: Facts): ReadonlyArray<KeptFact> =>
  Arr.filter(facts, (fact): fact is KeptFact => fact.confirmed)

// Claude's proposals, the oldest first: one more never takes the place of the one being read
export const waitingOf = (facts: Facts): ReadonlyArray<Proposal> =>
  Arr.filter(facts, (fact): fact is Proposal => !fact.confirmed)

// The words as they are kept, on one line: a question carries one fact a line
export const factText = (typed: string): Result.Result<string, string> => {
  const text = pipe(typed, Str.replaceAll(/\s*[\n\r\u2028\u2029]\s*/gu, ' '), Str.trim)
  if (text === '') {
    return Result.fail('Écris une information avant de l’enregistrer.')
  }
  return text.length > MAX_FACT
    ? Result.fail(`${MAX_FACT} caractères au plus.`)
    : Result.succeed(text)
}

const GONE = 'Cette information n’est plus dans ta mémoire.'
const KNOWN = 'Cette information est déjà dans ta mémoire.'
const FULL = `Tu gardes déjà ${MAX_KEPT} informations, c’est le plus possible. Effaces-en une d’abord.`

// The same words, accents, case and « ’ » aside, whatever their category
const holds = (facts: Facts, text: string) =>
  Arr.some(facts, (fact) => foldedOf(writtenOf(fact.text)) === foldedOf(writtenOf(text)))

const found = (facts: Facts, id: Instant): Result.Result<Fact, string> =>
  Result.fromOption(
    Arr.findFirst(facts, (fact) => fact.id === id),
    () => GONE
  )
const without = (facts: Facts, id: Instant): Facts => Arr.filter(facts, (fact) => fact.id !== id)

// What a new one is made of besides its words: its id, free among the others, and today in Paris
const stamped = (facts: Facts, at: number) => ({
  id: freeInstant(new Set(Arr.map(facts, (fact) => fact.id)), at),
  added_on: parisWall(at).day,
})

export type FactChange<A> = Result.Result<Changed<Facts, A>, string>

// One more in the owner's words, kept at once
export const added = (
  current: Facts | null,
  { category, text }: FactWords,
  at: number
): FactChange<KeptFact> => {
  const facts = current ?? []
  const kept = keptOf(facts)
  return pipe(
    factText(text),
    Result.filterOrFail(
      (words) => !holds(kept, words),
      () => KNOWN
    ),
    Result.filterOrFail(
      () => kept.length < MAX_KEPT,
      () => FULL
    ),
    Result.map((words) => {
      const fact: KeptFact = {
        ...stamped(facts, at),
        category,
        text: words,
        source: 'user',
        confirmed: true,
      }
      return { next: [...facts, fact], answer: fact }
    })
  )
}

// One more of Claude's, that waits for the owner
export const proposed = (
  current: Facts | null,
  { category, text }: FactWords,
  at: number
): FactChange<Proposal> => {
  const facts = current ?? []
  const waiting = waitingOf(facts)
  return pipe(
    factText(text),
    Result.filterOrFail(
      (words) => !holds(keptOf(facts), words),
      () => KNOWN
    ),
    Result.filterOrFail(
      (words) => !holds(waiting, words),
      () => 'Cette information attend déjà d’être relue.'
    ),
    Result.filterOrFail(
      () => waiting.length < MAX_WAITING,
      () => `${MAX_WAITING} propositions attendent déjà d’être relues, c’est le plus possible.`
    ),
    Result.map((words) => {
      const fact: Proposal = {
        ...stamped(facts, at),
        category,
        text: words,
        source: 'claude',
        confirmed: false,
      }
      return { next: [...facts, fact], answer: fact }
    })
  )
}

// One in the owner's words. A proposal is then kept, from today on, Claude still its source; one kept
// already keeps its source, its day and its place
export const saved = (
  current: Facts | null,
  id: Instant,
  { category, text }: FactWords,
  at: number
): FactChange<KeptFact> => {
  const facts = current ?? []
  const others = without(facts, id)
  return Result.flatMap(found(facts, id), (fact) =>
    pipe(
      factText(text),
      Result.filterOrFail(
        (words) => !holds(keptOf(others), words),
        () => KNOWN
      ),
      Result.filterOrFail(
        () => keptOf(others).length < MAX_KEPT,
        () => FULL
      ),
      Result.map((words) => {
        const added_on = fact.confirmed ? fact.added_on : parisWall(at).day
        const kept: KeptFact = { ...fact, category, text: words, added_on, confirmed: true }
        return {
          next: fact.confirmed
            ? Arr.map(facts, (one) => (one.id === id ? kept : one))
            : [...others, kept],
          answer: kept,
        }
      })
    )
  )
}

// A proposal kept as it was read; one kept since stays as it is
export const accepted = (current: Facts | null, id: Instant, at: number): FactChange<KeptFact> =>
  pipe(
    found(current ?? [], id),
    Result.mapError(() => 'Cette proposition n’est plus disponible.'),
    Result.flatMap((fact) => saved(current, id, fact, at))
  )

// One erased for good, kept or waiting
export const erased = (current: Facts | null, id: Instant): FactChange<Fact> =>
  Result.map(found(current ?? [], id), (fact) => ({
    next: without(current ?? [], id),
    answer: fact,
  }))
