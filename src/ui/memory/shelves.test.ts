import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../../caffeine/intake.ts'
import type { Thing } from '../../memory/thing.ts'

import { SETTLE_MS, shelvesOf } from './shelves.ts'

// The memory's shelves on Thursday 24 December 2026, 10:00 in Paris

const AT = Date.parse('2026-12-24T09:00:00.000Z')

// Each its own id, by the order they are made
let made = 0
const thingOf = (text: string, due: Thing['due'], done: number | null = null): Thing => ({
  id: instantOf(Date.parse('2026-12-20T08:00:00.000Z') + (made += 1)),
  text,
  due,
  done: done === null ? null : instantOf(done),
})

const titles = (things: ReadonlyArray<Thing>, at = AT) =>
  Arr.map(shelvesOf(things, at).shelves, ({ key, things: on }) => [
    key,
    Arr.map(on, ({ text }) => text),
  ])

describe('shelvesOf', () => {
  test('puts each thing on the shelf of when it matters, empty shelves left out', () => {
    expect(
      titles([
        thingOf('garage', { day: '2026-12-23', clock: '10:00' }),
        thingOf('piles', { day: '2026-12-24', clock: '20:00' }),
        thingOf('pain du matin', { day: '2026-12-24', clock: '08:00' }),
        thingOf('cadeau', { day: '2026-12-25', clock: null }),
        thingOf('dentiste', { day: '2026-12-30', clock: '14:00' }),
        thingOf('impôts', { day: '2026-12-31', clock: null }),
        thingOf('le filtre P1000', null),
      ])
    ).toStrictEqual([
      ['late', ['garage', 'pain du matin']],
      ['today', ['piles']],
      ['tomorrow', ['cadeau']],
      ['week', ['dentiste']],
      ['later', ['impôts']],
      ['undated', ['le filtre P1000']],
    ])
  })

  test('keeps a thing ticked a moment ago on its shelf, then puts it with the done ones', () => {
    const ticked = thingOf('piles', { day: '2026-12-24', clock: '20:00' }, AT - 1000)
    expect(titles([ticked])).toStrictEqual([['today', ['piles']]])
    expect(shelvesOf([ticked], AT).shelves[0]?.things[0]?.done).toBe(ticked.done)
    expect(shelvesOf([ticked], AT).done).toStrictEqual([])
    const later = AT - 1000 + SETTLE_MS
    expect(titles([ticked], later)).toStrictEqual([])
    expect(shelvesOf([ticked], later).done).toStrictEqual([ticked])
  })
})
