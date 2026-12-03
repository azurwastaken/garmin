import { describe, expect, it } from 'vitest'

import { heavyKind, lighterSession, lightSearch, regressedOf } from './lighter.ts'
import { DEFAULT_PROGRAM, sessionPlan } from './program.ts'

const movesOf = (id: string, day: string, flagged: ReadonlyArray<string> = []) =>
  (sessionPlan(DEFAULT_PROGRAM, id, day, 'gym')?.exercises ?? []).map(
    ({ id, name, sets, tempo, regression }) => ({
      id,
      name,
      sets,
      tempo,
      regression,
      flagged: flagged.includes(name),
    })
  )

describe('heavyKind', () => {
  it("reads the eccentric work from the tempo's lowering, the plyometric from the name", () => {
    expect(heavyKind({ name: 'Fente bulgare', tempo: '3-0-3' })).toBeNull()
    expect(heavyKind({ name: 'Fente bulgare', tempo: '4-0-2' })).toBe('eccentric')
    expect(heavyKind({ name: 'Step-down lent (excentrique)', tempo: null })).toBe('eccentric')
    expect(heavyKind({ name: 'Pogo hops (pliométrie, petit volume)', tempo: null })).toBe(
      'plyometric'
    )
    expect(heavyKind({ name: 'Dead bug', tempo: '2-1-2' })).toBeNull()
  })
})

describe('lighterSession', () => {
  it('halves the sets of session B and swaps its Nordic curl and pogo hops (build phase)', () => {
    const lighter = lighterSession(movesOf('B', '2026-12-14'))
    expect(lighter.swapped.map((swap) => [swap.name, swap.why])).toEqual([
      ['Nordic curl excentrique (progression)', 'eccentric'],
      ['Pogo hops (pliométrie, petit volume)', 'plyometric'],
    ])
    expect(lighter.swapped[0]?.regression).toBe('Pont ischios sur talons (pieds loin), 3 × 10.')
    expect(lighter.sets.map((kept) => kept.sets)).toEqual([2, 2, 2, 2])
  })

  it('swaps session A’s step-down, and an exercise the pain rule flags', () => {
    const moves = movesOf('A', '2026-12-14', ['Soulevé de terre roumain'])
    const lighter = lighterSession(moves)
    expect(lighter.swapped.map((swap) => [swap.name, swap.why])).toEqual([
      ['Step-down lent (excentrique)', 'eccentric'],
      ['Soulevé de terre roumain', 'pain'],
    ])
    // 4 sets halved to 2, 3 to 2 (rounded as the taper rounds), never under 1
    expect(lighter.sets).toContainEqual(expect.objectContaining({ name: 'Fente bulgare', sets: 2 }))
    const single = {
      id: 'dead_bug',
      name: 'Dead bug',
      sets: 1,
      tempo: null,
      regression: '–',
      flagged: false,
    }
    expect(lighterSession([single]).sets).toEqual([{ id: 'dead_bug', name: 'Dead bug', sets: 1 }])
  })
})

describe('the lightened session in the player’s link', () => {
  it('names the exercises to regress, and reads them back', () => {
    const lighter = lighterSession(movesOf('A', '2026-12-14', ['Soulevé de terre roumain']))
    const search = lightSearch(lighter.swapped.map((swap) => swap.id))
    expect(search).toEqual({ light: true, regress: 'step_down,romanian_deadlift' })
    expect(regressedOf(search)).toEqual(['step_down', 'romanian_deadlift'])
    // Nothing to swap: lighter all the same
    expect(lightSearch([])).toEqual({ light: true })
    expect(regressedOf({ light: true })).toEqual([])
    // Not lightened, or a list that is not ids
    expect(regressedOf({})).toBeNull()
    expect(regressedOf({ light: true, regress: '../x,' })).toEqual([])
  })
})
