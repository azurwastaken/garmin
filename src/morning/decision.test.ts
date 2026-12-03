import { describe, expect, it } from 'vitest'

import { addDays } from '../days.ts'
import type { StrengthMove } from '../strength/lighter.ts'

import {
  type AheadDay,
  type DecisionInput,
  decide,
  nextFreeDay,
  type PainInput,
  type SessionInput,
  type SessionKind,
} from './decision.ts'

// A Monday; the week after it free unless a case says otherwise
const DAY = '2026-12-07'
const week = (kinds: Partial<Record<number, ReadonlyArray<SessionKind>>> = {}, blocked = 0) =>
  Array.from({ length: 8 }, (_, index): AheadDay => ({
    day: addDays(DAY, index + 1),
    kinds: kinds[index + 1] ?? [],
    blocked: index < blocked,
  }))

const easy: SessionInput = { name: 'Footing', sport: 'running', kind: 'easy', minutes: 40 }
const quality: SessionInput = { name: 'Seuil 3×10', sport: 'running', kind: 'quality', minutes: 60 }
const long: SessionInput = { name: 'Sortie longue', sport: 'running', kind: 'long', minutes: 110 }
const strength: SessionInput = {
  name: 'Renfo B',
  sport: 'strength_training',
  kind: 'strength',
  minutes: 45,
}

// Session B in the build phase (program.ts): Nordic curl and pogo hops are the heavy ones
const MOVES: ReadonlyArray<StrengthMove> = [
  { name: 'Gainage latéral', sets: 3, tempo: '2-1-2', regression: 'Couché', flagged: false },
  {
    name: 'Copenhagen plank (progression)',
    sets: 3,
    tempo: null,
    regression: 'Ballon',
    flagged: false,
  },
  {
    name: 'Nordic curl excentrique (progression)',
    sets: 3,
    tempo: '5-0-0',
    regression: 'Pont',
    flagged: false,
  },
  {
    name: 'Pogo hops (pliométrie, petit volume)',
    sets: 3,
    tempo: null,
    regression: 'Mollets',
    flagged: false,
  },
]

const knee = (worst: number, latest = worst): PainInput => ({
  label: 'tendon rotulien, côté droit',
  lower_limb: true,
  latest,
  worst,
})

const input = (overrides: Partial<DecisionInput>): DecisionInput => ({
  day: DAY,
  light: 'green',
  status: null,
  pains: [],
  sessions: [],
  done: 0,
  moves: MOVES,
  ahead: week(),
  ...overrides,
})

const LIGHTER =
  'Version allégée : 2 séries, sans Nordic curl excentrique ni Pogo hops (leurs régressions à la place)'

describe('the decision table', () => {
  // light × planned kind × pains × status → action, rule, the line
  const table: ReadonlyArray<readonly [string, Partial<DecisionInput>, string, string, string]> = [
    ['green, easy', { sessions: [easy] }, 'do', 'plan', 'Fais la séance prévue'],
    ['green, quality', { sessions: [quality] }, 'do', 'plan', 'Fais la séance prévue'],
    ['green, long', { sessions: [long] }, 'do', 'plan', 'Fais la séance prévue'],
    ['green, strength', { sessions: [strength] }, 'do', 'plan', 'Fais la séance prévue'],
    ['orange, easy', { light: 'orange', sessions: [easy] }, 'do', 'plan', 'Fais la séance prévue'],
    [
      'orange, quality',
      { light: 'orange', sessions: [quality] },
      'swap_easy',
      'held-hard',
      "Remplace par 30' facile",
    ],
    [
      'orange, long',
      { light: 'orange', sessions: [long] },
      'swap_easy',
      'held-hard',
      "Remplace par 30' facile",
    ],
    [
      'orange, a quality session shorter than the swap',
      { light: 'orange', sessions: [{ ...quality, minutes: 20 }] },
      'swap_easy',
      'held-hard',
      "Remplace par 20' facile",
    ],
    [
      'orange, strength',
      { light: 'orange', sessions: [strength] },
      'lighten',
      'held-strength',
      LIGHTER,
    ],
    [
      'orange, a strength entry that is not the programme’s',
      { light: 'orange', sessions: [strength], moves: [] },
      'lighten',
      'held-strength',
      'Version allégée : moitié des séries, sans excentrique ni sauts',
    ],
    [
      'no verdict (missing night), quality',
      { light: null, sessions: [quality] },
      'swap_easy',
      'held-hard',
      "Remplace par 30' facile",
    ],
    ['no verdict, easy', { light: null, sessions: [easy] }, 'do', 'plan', 'Fais la séance prévue'],
    [
      'red, quality',
      { light: 'red', sessions: [quality] },
      'rest',
      'red',
      'Repos, décale à demain',
    ],
    [
      'red, strength',
      { light: 'red', sessions: [strength] },
      'rest',
      'red',
      'Repos, décale à demain',
    ],
    [
      'red, easy',
      { light: 'red', sessions: [easy] },
      'rest',
      'red',
      'Repos : saute cette séance facile',
    ],
    [
      'red, tomorrow taken: the day after',
      { light: 'red', sessions: [long], ahead: week({ 1: ['easy'] }) },
      'rest',
      'red',
      'Repos, décale à mercredi 9 décembre',
    ],
    [
      'red, no free day in the week',
      {
        light: 'red',
        sessions: [long],
        ahead: week({
          1: ['easy'],
          2: ['easy'],
          3: ['easy'],
          4: ['easy'],
          5: ['easy'],
          6: ['easy'],
          7: ['easy'],
        }),
      },
      'rest',
      'red',
      'Repos : pas de jour libre sûr cette semaine, saute-la',
    ],
    [
      'ill on a green night',
      {
        status: { kind: 'ill', from: DAY, to: addDays(DAY, 2) },
        sessions: [quality],
        ahead: week({}, 2),
      },
      'rest',
      'ill',
      'Repos, décale à jeudi 10 décembre',
    ],
    [
      'ill, the status ending today: the session moves to tomorrow',
      { status: { kind: 'ill', from: addDays(DAY, -2), to: DAY }, sessions: [quality] },
      'rest',
      'ill',
      'Repos, décale à demain',
    ],
    [
      'ill until further notice',
      { status: { kind: 'ill', from: DAY }, sessions: [long], ahead: week({}, 8) },
      'rest',
      'ill',
      'Repos, décale-la une fois guéri',
    ],
    [
      'injured, a run',
      { status: { kind: 'injured', from: DAY }, sessions: [easy] },
      'rest',
      'injured-run',
      "Pas de course aujourd'hui : repos",
    ],
    [
      'injured, strength',
      { status: { kind: 'injured', from: DAY }, sessions: [strength] },
      'lighten',
      'injured-strength',
      LIGHTER,
    ],
    [
      'travel changes nothing',
      { status: { kind: 'travel', from: DAY }, sessions: [quality] },
      'do',
      'plan',
      'Fais la séance prévue',
    ],
    [
      'green, quality, knee 4/10 this week',
      { pains: [knee(4, 2)], sessions: [quality] },
      'swap_easy',
      'pain-cap',
      "Remplace par 30' facile",
    ],
    [
      'green, long, knee 3/10',
      { pains: [knee(3)], sessions: [long] },
      'swap_easy',
      'pain-cap',
      "Remplace par 30' facile",
    ],
    [
      'green, easy, knee 3/10',
      { pains: [knee(3)], sessions: [easy] },
      'do',
      'pain-easy',
      'Fais la séance prévue en facile, arrête si la douleur dépasse 3/10',
    ],
    [
      'green, easy, knee 6/10 on its latest report',
      { pains: [knee(6)], sessions: [easy] },
      'rest',
      'pain-stop',
      "Pas de course aujourd'hui : repos",
    ],
    [
      'green, quality, knee down to 2/10 from 6',
      { pains: [knee(6, 2)], sessions: [quality] },
      'swap_easy',
      'pain-cap',
      "Remplace par 30' facile",
    ],
    [
      'green, quality, a low-back pain does not cap running',
      {
        pains: [{ label: 'lombaires', lower_limb: false, latest: 6, worst: 6 }],
        sessions: [quality],
      },
      'do',
      'plan',
      'Fais la séance prévue',
    ],
    [
      'green, strength, knee 6/10: the pain rule regresses it',
      { pains: [knee(6)], sessions: [strength] },
      'do',
      'plan',
      'Fais la séance prévue',
    ],
    [
      'green, a bike session with a knee pain',
      { pains: [knee(4)], sessions: [{ ...quality, sport: 'cycling' }] },
      'do',
      'plan',
      'Fais la séance prévue',
    ],
  ]

  it.each(table)('%s', (_, overrides, action, rule, text) => {
    const decision = decide(input(overrides))
    expect(decision.sessions.map((session) => [session.action, session.rule])).toEqual([
      [action, rule],
    ])
    expect(decision).toMatchObject({ action, text })
  })

  it('says why: the status, the light, the pain', () => {
    expect(
      decide(
        input({ status: { kind: 'ill', from: DAY, to: addDays(DAY, 1) }, sessions: [quality] })
      ).why
    ).toEqual(["malade depuis le lundi 7 décembre jusqu'au mardi 8 décembre : pas d'entraînement"])
    expect(
      decide(input({ status: { kind: 'injured', from: DAY, to: DAY }, sessions: [quality] })).why
    ).toEqual(['blessure déclarée le lundi 7 décembre : pas de course'])
    expect(decide(input({ light: 'orange', sessions: [quality] })).why).toEqual([
      "jour orange : pas d'intensité (« Seuil 3×10 », séance de qualité)",
    ])
    expect(decide(input({ light: null, sessions: [strength] })).why).toEqual([
      'pas de verdict ce matin, prudence : renfo allégé, sans excentrique ni pliométrie',
    ])
    expect(decide(input({ pains: [knee(4, 2)], sessions: [quality] })).why).toEqual([
      'tendon rotulien, côté droit à 4/10 sur 7 jours : course plafonnée en facile',
    ])
    expect(decide(input({ sessions: [quality] })).why).toEqual([])
  })

  it('names the day a moved session goes to', () => {
    expect(decide(input({ light: 'red', sessions: [quality] })).sessions[0]?.move_to).toBe(
      addDays(DAY, 1)
    )
    expect(decide(input({ light: 'orange', sessions: [quality] })).sessions[0]?.move_to).toBeNull()
  })
})

describe('a day without a session to decide', () => {
  it.each([
    ['green', {}, 'rest', 'Rien de prévu : repos, ou une sortie libre facile'],
    ['orange', { light: 'orange' }, 'rest', "Rien de prévu : repos, ou 30' facile au plus"],
    ['no verdict', { light: null }, 'rest', "Rien de prévu : repos, ou 30' facile au plus"],
    [
      'a knee at 3/10',
      { pains: [knee(3)] },
      'rest',
      "Rien de prévu : repos, ou 30' facile au plus",
    ],
    ['a knee at 6/10', { pains: [knee(6)] }, 'rest', 'Rien de prévu : repos, pas de course'],
    ['red', { light: 'red' }, 'rest', "Repos complet aujourd'hui"],
    ['ill', { status: { kind: 'ill', from: DAY } }, 'rest', "Repos complet aujourd'hui"],
    [
      'the session done already',
      { done: 1 },
      'do',
      'Séance du jour faite : place à la récupération',
    ],
  ] as const)('%s', (_, overrides, action, text) => {
    expect(decide(input(overrides as Partial<DecisionInput>))).toMatchObject({
      action,
      text,
      sessions: [],
    })
  })
})

describe('two sessions in a day', () => {
  it('takes the heavier action, and says each when they differ', () => {
    const decision = decide(input({ light: 'orange', sessions: [easy, strength] }))
    expect(decision.action).toBe('lighten')
    expect(decision.text).toBe(
      `Footing : fais la séance prévue · Renfo B : ${LIGHTER.charAt(0).toLowerCase()}${LIGHTER.slice(1)}`
    )
  })

  it('says it once when they agree', () => {
    expect(decide(input({ sessions: [easy, strength] })).text).toBe('Fais les séances prévues')
    expect(decide(input({ light: 'red', sessions: [quality, strength] })).text).toBe(
      'Repos, décale à demain'
    )
  })
})

describe('nextFreeDay', () => {
  it('skips a day with a session, a day an illness covers, and the eve of a hard day', () => {
    expect(nextFreeDay(week())).toBe(addDays(DAY, 1))
    expect(nextFreeDay(week({ 1: ['strength'] }))).toBe(addDays(DAY, 2))
    expect(nextFreeDay(week({}, 3))).toBe(addDays(DAY, 4))
    // Wednesday free, but Thursday's long run: Friday after it
    expect(nextFreeDay(week({ 1: ['easy'], 3: ['long'], 4: ['easy'] }))).toBe(addDays(DAY, 5))
    // Only within the week: the 8th day says what follows the 7th
    expect(
      nextFreeDay(
        week({
          1: ['easy'],
          2: ['easy'],
          3: ['easy'],
          4: ['easy'],
          5: ['easy'],
          6: ['easy'],
          7: ['easy'],
        })
      )
    ).toBeNull()
  })
})
