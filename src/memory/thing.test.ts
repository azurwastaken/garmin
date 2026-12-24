import { Array as Arr, Order, Record as Rec, Result, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'

import type { Due } from './due.ts'
import { boardOf, changed, forgotten, matching, remembered } from './thing.ts'
import type { Board, Thing, ThingEdit } from './thing.ts'

// The memory of RULES.md: a line a thing, its limits, the changes and the lists

// Thursday 2026-12-24 at 10:00 in Paris
const AT = Date.parse('2026-12-24T10:00:00+01:00')
const ID = instantOf(Date.parse('2026-12-20T08:00:00.000Z'))

const thingOf = (extra: Partial<Thing> = {}): Thing => ({
  id: ID,
  text: 'Acheter des piles',
  due: null,
  done: null,
  ...extra,
})

const succeeded = <A>(result: Result.Result<A, string>) => {
  if (Result.isFailure(result)) {
    throw new Error(result.failure)
  }
  return result.success
}

describe('remembered', () => {
  test('keeps a line a thing, its words trimmed, each dated by what it says', () => {
    const { next, answer } = succeeded(
      remembered([thingOf()], '  Dentiste mardi 14h  \n\n\nAcheter des piles\r\nrappeler le 5', AT)
    )
    expect(Arr.map(answer, ({ text, due, done }) => ({ text, due, done }))).toStrictEqual([
      { text: 'Dentiste mardi 14h', due: { day: '2026-12-29', clock: '14:00' }, done: null },
      { text: 'Acheter des piles', due: null, done: null },
      { text: 'rappeler le 5', due: { day: '2027-01-05', clock: null }, done: null },
    ])
    expect(next).toStrictEqual([thingOf(), ...answer])
    // A free instant each, none the one already there
    expect(new Set(Arr.map(next, (thing) => thing.id)).size).toBe(4)
  })

  const lines = (count: number) =>
    Arr.join(
      Arr.makeBy(count, (i) => `chose ${i + 1}`),
      '\n'
    )

  test.for([
    ['an empty box', '', 'Rien à garder : la boîte est vide.'],
    ['blank lines only', '  \n\t\n ', 'Rien à garder : la boîte est vide.'],
    ['51 lines', lines(51), '50 lignes au plus à la fois : il y en a 51.'],
    // Said by its number in the box, blank lines counted
    [
      'a line of 2,001 characters',
      `une\n\n${Str.repeat('a', 2001)}\ndeux`,
      'La ligne 3 dépasse 2\u202F000 caractères : rien n’est gardé. Coupe-la en deux.',
    ],
  ] as const)('refuses %s, and keeps nothing', ([, text, refusal]) => {
    expect(remembered([thingOf()], text, AT)).toStrictEqual(Result.fail(refusal))
  })

  test.for([
    ['50 lines', `${lines(50)}\n\n`, 50],
    ['a line of 2,000 characters', Str.repeat('a', 2000), 1],
  ] as const)('keeps %s', ([, text, count]) => {
    expect(succeeded(remembered(null, text, AT)).answer).toHaveLength(count)
  })

  test('reads a line with a long blank at once', () => {
    const { answer } = succeeded(remembered(null, `demain${Str.repeat(1900)(' ')}x mardi`, AT))
    expect(Arr.map(answer, (thing) => thing.due)).toStrictEqual([
      { day: '2026-12-25', clock: null },
    ])
  })
})

describe('changed', () => {
  const DONE = instantOf(Date.parse('2026-12-22T18:00:00.000Z'))
  const DUE: Due = { day: '2026-12-29', clock: '14:00' }

  test.for<[string, ThingEdit, Thing, Thing]>([
    ['its words', { text: '  Piles AA  ' }, thingOf(), thingOf({ text: 'Piles AA' })],
    ['its date', { due: DUE }, thingOf(), thingOf({ due: DUE })],
    ['no date', { due: null }, thingOf({ due: DUE }), thingOf()],
    ['done', { done: true }, thingOf(), thingOf({ done: instantOf(AT) })],
    [
      'done again, at its first time',
      { done: true },
      thingOf({ done: DONE }),
      thingOf({ done: DONE }),
    ],
    ['not done', { done: false }, thingOf({ done: DONE }), thingOf()],
  ] as const)('changes %s', ([, edit, before, expected]) => {
    const { next, answer } = succeeded(changed([before], ID, edit, AT))
    expect(answer).toStrictEqual(expected)
    expect(next).toStrictEqual([expected])
  })

  test.for([
    ['empty words', ID, { text: '  ' }, 'Écris la chose, ou oublie-la.'],
    ['words too long', ID, { text: Str.repeat('a', 2001) }, '2\u202F000 caractères au plus.'],
    ['a thing gone', instantOf(0), { done: true }, 'Cette chose n’est plus dans ta mémoire.'],
  ] as const)('refuses %s', ([, id, edit, refusal]) => {
    expect(changed([thingOf()], id, edit, AT)).toStrictEqual(Result.fail(refusal))
  })
})

describe('forgotten', () => {
  const other = thingOf({ id: instantOf(1), text: 'Dentiste' })

  test('forgets those named that are there, and answers them', () => {
    expect(forgotten([thingOf(), other], [ID, instantOf(2)])).toStrictEqual(
      Result.succeed({ next: [other], answer: [thingOf()] })
    )
  })

  test('refuses when none of them is there', () => {
    expect(forgotten([other], [ID])).toStrictEqual(
      Result.fail('Cette chose n’est plus dans ta mémoire.')
    )
  })
})

describe('boardOf', () => {
  // Every date, clock and state crossed: each thing in exactly one list
  const DAYS = { yesterday: '2026-12-23', today: '2026-12-24', tomorrow: '2026-12-25' }
  const CLOCKS = { none: null, past: '09:59', now: '10:00', later: '18:00' }
  const placeOf = (day: keyof typeof DAYS, clock: keyof typeof CLOCKS): keyof Board => {
    if (day === 'yesterday' || (day === 'today' && clock === 'past')) {
      return 'late'
    }
    return day === 'today' ? 'today' : 'later'
  }
  const cases = Arr.flatMap(Rec.keys(DAYS), (day) =>
    Arr.flatMap(Rec.keys(CLOCKS), (clock) => [
      { due: { day: DAYS[day], clock: CLOCKS[clock] }, done: false, place: placeOf(day, clock) },
      { due: { day: DAYS[day], clock: CLOCKS[clock] }, done: true, place: 'done' as const },
    ])
  )
  const all = [
    ...cases,
    { due: null, done: false, place: 'undated' as const },
    { due: null, done: true, place: 'done' as const },
  ]
  const things = Arr.map(all, ({ due, done }, index) =>
    thingOf({
      id: instantOf(index),
      text: `chose ${index}`,
      due,
      done: done ? instantOf(AT - index) : null,
    })
  )

  test.for(Arr.map(all, (one, index) => ({ ...one, thing: things[index] })))(
    'puts $due with done $done in $place, and nowhere else',
    ({ thing, place }) => {
      const board = boardOf(things, AT)
      const holding = Arr.filter(Rec.keys(board), (list) =>
        Arr.some(board[list], (other) => other.id === thing?.id)
      )
      expect(holding).toStrictEqual([place])
    }
  )

  test('sorts the dated by date, what has no clock first that day; the undated and the done newest first', () => {
    const board = boardOf(things, AT)
    const dues = (list: keyof Board) =>
      Arr.map(board[list], (thing) => `${thing.due?.day} ${thing.due?.clock}`)
    expect(dues('late')).toStrictEqual([
      '2026-12-23 null',
      '2026-12-23 09:59',
      '2026-12-23 10:00',
      '2026-12-23 18:00',
      '2026-12-24 09:59',
    ])
    expect(dues('today')).toStrictEqual(['2026-12-24 null', '2026-12-24 10:00', '2026-12-24 18:00'])
    expect(board.later).toHaveLength(4)
    const doneAt = Arr.map(board.done, (thing) => thing.done ?? '')
    expect(doneAt).toStrictEqual(Arr.sort(doneAt, Order.flip(Order.String)))
  })
})

describe('matching', () => {
  const things = [
    thingOf({ id: instantOf(1), text: 'Renouveler l’ordonnance du Dr Lévy' }),
    thingOf({ id: instantOf(2), text: 'Code du portail : 4512' }),
    thingOf({ id: instantOf(3), text: 'Curry au citron' }),
    thingOf({ id: instantOf(4), text: 'Rappeler ma sœur pour le cœur de bœuf' }),
  ]

  test.for([
    [
      '',
      [
        'Renouveler l’ordonnance du Dr Lévy',
        'Code du portail : 4512',
        'Curry au citron',
        'Rappeler ma sœur pour le cœur de bœuf',
      ],
    ],
    ['levy', ['Renouveler l’ordonnance du Dr Lévy']],
    ['ORDONNANCE lévy', ['Renouveler l’ordonnance du Dr Lévy']],
    ['du', ['Renouveler l’ordonnance du Dr Lévy', 'Code du portail : 4512']],
    ['portail lévy', []],
    ['4512', ['Code du portail : 4512']],
    // « œ » is « oe », as it is typed without the ligature
    ['cœur', ['Rappeler ma sœur pour le cœur de bœuf']],
    ['coeur soeur', ['Rappeler ma sœur pour le cœur de bœuf']],
    ['BOEUF', ['Rappeler ma sœur pour le cœur de bœuf']],
  ] as const)('finds « %s » in every word', ([query, expected]) => {
    expect(Arr.map(matching(things, query), (thing) => thing.text)).toStrictEqual(expected)
  })
})
