import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'

import { daysIn, judgedOf } from './adherence.ts'
import type { Judged, Known } from './adherence.ts'
import type { Action, Dose, Goal, Method, SkipReason } from './goal.ts'
import { causesOf, cueOver, frontOf, leverOf, momentOf, skipAskOf } from './levers.ts'
import type { Front, Lever } from './levers.ts'
import {
  DOSE,
  knownOn,
  methodOf,
  PIANO,
  pianoGoal,
  PLAY,
  playing,
  SING,
  ticksFrom,
} from './testing.ts'

// What to try when an action slips, worked out by hand: when the question comes, what a cue says of
// its moment, what the goals in front ask, and the first of the six rules that holds

const THURSDAY = '2026-12-24'
const SUNDAY = '2026-12-27'

const judged = (goal: Goal, known: Known): Judged => {
  const found = judgedOf(goal, known)
  if (found === null) {
    throw new Error('a goal without a method')
  }
  return found
}

describe('why it slipped', () => {
  const asked = (extra: Partial<Goal>, known = knownOn(SUNDAY)) =>
    skipAskOf(judged(pianoGoal(extra), known))
  // Monday, Wednesday and Friday of the week from the 21st: three of five, one day left
  const three = ticksFrom('2026-12-21', 'k.k.k.')
  const singing = (perWeek: number) =>
    playing({ id: SING, text: 'Chanter', per_week: perWeek, dose: null })

  test('is asked once the days left are too few, of the last day missed', () => {
    expect(asked({ ticks: three })).toStrictEqual({ action: PLAY, day: '2026-12-26' })
    expect(asked({ ticks: ticksFrom('2026-12-21', 'kkk.k.') })).toBeNull()
    // The same three on the Saturday: two days left for two times
    expect(asked({ ticks: three }, knownOn('2026-12-26'))).toBeNull()
  })

  test.for([
    ['answered on the Monday, done since', '2026-12-21', 'tired', null],
    ['let go by', '2026-12-26', null, null],
    ['answered the week before', '2026-12-19', 'tired', '2026-12-26'],
  ] as const)('once a week: %s', ([, day, why, expected]) => {
    const skips = [{ action: PLAY, day, why }]
    expect(asked({ ticks: three, skips })?.day ?? null).toBe(expected)
  })

  test('once a week for the goal: said of its other action, or of one gone with its method', () => {
    const skips = [{ action: SING, day: '2026-12-22', why: 'tired' as const }]
    const both = methodOf([playing(), singing(1)])
    expect(asked({ method: both, ticks: three, skips })).toBeNull()
    expect(asked({ ticks: three, skips })).toBeNull()
  })

  test('of the action furthest from what its week asks, the first when equal', () => {
    const both = (perWeek: number) => methodOf([singing(perWeek), playing()])
    // On the Saturday, two of five and two days left; nothing yet of the two times a week
    const ticks = ticksFrom('2026-12-21', 'k.k..')
    expect(asked({ method: both(2), ticks }, knownOn('2026-12-26'))).toStrictEqual({
      action: PLAY,
      day: '2026-12-25',
    })
    expect(asked({ method: both(3), ticks }, knownOn('2026-12-26'))?.action).toBe(SING)
    // On the Sunday, two of the five out of reach, against one of the two: more times, a lower share
    expect(asked({ method: both(2), ticks })?.action).toBe(PLAY)
  })

  test('never of the days before the present run, which take no answer', () => {
    // Nothing until Wednesday, then another moment chosen on the Thursday
    const method = methodOf([playing({ from: THURSDAY, cue: 'au réveil' })], {
      former: [{ ...playing(), until: '2026-12-23' }],
    })
    expect(asked({ method }, knownOn(THURSDAY))).toBeNull()
    expect(asked({ method }, knownOn('2026-12-26'))).toStrictEqual({
      action: PLAY,
      day: '2026-12-25',
    })
    // Its target alone changed that day: the run goes on
    const lower = playing({ from: THURSDAY, dose: { ...DOSE, target: 40 } })
    const sameRun = methodOf([lower], { former: [{ ...playing(), until: '2026-12-23' }] })
    expect(asked({ method: sameRun }, knownOn(THURSDAY))?.day).toBe('2026-12-23')
  })

  test('only of a week the app judges, half of its days known at least', () => {
    // In bed for four days, then for three: three days left to judge it by, then four
    const bed = ['2026-12-21', '2026-12-22', '2026-12-23', THURSDAY]
    expect(asked({}, knownOn(SUNDAY, { resting: new Set(bed) }))).toBeNull()
    expect(asked({}, knownOn(SUNDAY, { resting: new Set(Arr.take(bed, 3)) }))).toStrictEqual({
      action: PLAY,
      day: '2026-12-26',
    })
    // In bed on the last two days: of the one before them
    const late = new Set(['2026-12-25', '2026-12-26'])
    expect(asked({}, knownOn(SUNDAY, { resting: late }))?.day).toBe(THURSDAY)
    // Begun on the Thursday evening
    const young = methodOf([playing({ from: THURSDAY })], { from: THURSDAY })
    expect(asked({ method: young })).toBeNull()
  })

  test('nothing of a week a trip cost, whose reason is known', () => {
    const away = (...days: ReadonlyArray<string>): Known =>
      knownOn(SUNDAY, { away: new Map(Arr.map(days, (day) => [day, 'travel'])) })
    expect(asked({ ticks: three }, away('2026-12-26'))).toBeNull()
    // Even one day of it, let go by the week
    expect(asked({ ticks: three }, away('2026-12-22'))).toBeNull()
    // Done on the one, the other not over yet
    expect(asked({ ticks: three }, away('2026-12-23', SUNDAY))).not.toBeNull()
    // Home on the Wednesday, and another moment from that day on
    const method = methodOf([playing({ from: '2026-12-23', cue: 'au réveil' })], {
      former: [{ ...playing(), until: '2026-12-22' }],
    })
    const ticks = ticksFrom('2026-12-23', 'kk')
    expect(asked({ method, ticks }, away('2026-12-21', '2026-12-22'))).toBeNull()
  })

  test('of a day with nothing noted: an answer would erase what is', () => {
    // Three whole times, then five minutes on the Saturday, which save nothing
    const noted = (...days: ReadonlyArray<string>) => [
      ...ticksFrom('2026-12-21', 'k.kk'),
      ...Arr.map(days, (day) => ({ action: PLAY, day, amount: 5 })),
    ]
    expect(asked({ ticks: noted('2026-12-26') })).toStrictEqual({ action: PLAY, day: '2026-12-25' })
    const none = noted('2026-12-22', '2026-12-25', '2026-12-26')
    expect(asked({ ticks: none })).toBeNull()
    // The next action, as far behind, is asked about in its place
    expect(asked({ method: methodOf([playing(), singing(2)]), ticks: none })).toStrictEqual({
      action: SING,
      day: '2026-12-26',
    })
  })

  test('nothing of an action the data read, nor of one asked once a week', () => {
    const steps = playing({ check: { metric: 'steps', at_least: 8000 }, dose: null })
    const facts = new Map([
      ['steps', new Map(Arr.makeBy(6, (n) => [addDays('2026-12-21', n), 100]))],
    ] as const)
    expect(asked({ method: methodOf([steps]) }, knownOn(SUNDAY, { facts }))).toBeNull()
    expect(asked({ method: methodOf([singing(1)]) })).toBeNull()
  })
})

describe('the moment a cue names', () => {
  test.for([
    ['après le café', 'morning'],
    ['après le café du matin', 'morning'],
    ['dès le réveil', 'morning'],
    ['après le petit-déjeuner', 'morning'],
    ['après le petit dej', 'morning'],
    ['à 7 h 30', 'morning'],
    ['à 10 h 59', 'morning'],
    ['à 11 h', 'noon'],
    ['après le café de midi', 'noon'],
    ['après le café du petit-déjeuner', 'morning'],
    ['après le café du déjeuner', 'noon'],
    ['après le café du dîner', 'evening'],
    ['après le déjeuner', 'noon'],
    ['à la pause de 14 h', 'noon'],
    ['à 16 h 59', 'noon'],
    ['entre le déjeuner et le dîner', 'noon'],
    ['après la sieste', 'noon'],
    ['Après le dîner', 'evening'],
    ['au coucher', 'evening'],
    ['au lever', 'morning'],
    ['dès que je suis au lit', 'evening'],
    ['le soir', 'evening'],
    ['à 17 h', 'evening'],
    ['à la fin de la séance', null],
    ['quand je pose mes clés', null],
  ] as const)('%s: %s', ([cue, expected]) => {
    expect(momentOf(cue)).toBe(expected)
  })

  test.for([
    ['après le café', '11:00'],
    ['à 8h', '11:00'],
    ['après le déjeuner', '17:00'],
    ['à midi', '17:00'],
    ['à 11 h 30', '17:00'],
    ['à 14h', '17:00'],
    ['après le dîner', '20:00'],
    ['au coucher', '20:00'],
    ['le soir', '20:00'],
    // Never before the clock it says
    ['à 21 h', '21:00'],
    ['à 22h30', '22:30'],
    // It names none: the day is its own
    ['quand je pose mes clés', '20:00'],
  ] as const)('%s: over at %s', ([cue, expected]) => {
    expect(cueOver(cue)).toBe(expected)
  })
})

describe('what the goals in front ask', () => {
  const LIST = instantOf(Date.parse('2026-10-06T08:00:00.000Z'))
  const READ = instantOf(Date.parse('2026-10-06T08:00:00.001Z'))
  // 45 minutes twice a week, beside the piano's five times: 5 h 15 in all
  const reading = (extra: Partial<Goal> = {}, action: Partial<Action> = {}): Goal =>
    pianoGoal({
      id: LIST,
      title: 'Lire vingt livres',
      priority: 'focus',
      method: methodOf([playing({ id: READ, text: 'Lire', per_week: 2, ...action })]),
      ...extra,
    })
  const piano = (extra: Partial<Goal> = {}) => pianoGoal({ priority: 'focus', ...extra })
  const front = (goals: ReadonlyArray<Goal>, known = knownOn('2026-12-21')) =>
    frontOf(Arr.map(goals, (goal) => judged(goal, known)))
  // Four times in each of the last four weeks, 3 h: two at the piano and two of reading, then three and one
  const played = ticksFrom('2026-11-23', 'k.k.... k.k.k.. k.k.k.. k.k.k..')
  const read = ticksFrom('2026-11-23', '.k.k... .k..... .k..... .k.....', READ)

  test('more than they were ever given in one of the last four weeks, says the one that slips', () => {
    expect(front([piano({ ticks: played }), reading({ ticks: read })])).toStrictEqual({
      on: PIANO,
      other: { id: LIST, title: 'Lire vingt livres' },
      planned: 315,
      best: 180,
    })
  })

  test('nothing when a week held it all, counting every amount', () => {
    const full = ticksFrom('2026-12-07', 'kkkkk..')
    const twice = ticksFrom('2026-12-07', '.k.k...', READ)
    // From its Monday, whatever day it is
    for (const today of ['2026-12-21', THURSDAY]) {
      const goals = [piano({ ticks: full }), reading({ ticks: twice })]
      expect(front(goals, knownOn(today))).toBeNull()
    }
  })

  test('nothing when a week of the method before held it all', () => {
    const from = '2026-12-07'
    const past: Goal['past'] = [
      { ...methodOf([playing({ id: SING })]), until: '2026-12-06', ended: 'replaced' },
    ]
    const since = { method: methodOf([playing({ from })], { from }), past }
    expect(front([piano(since), reading()])).toMatchObject({ planned: 315, best: 0 })
    // Seven times of it the week before: 5 h 15
    const ticks = ticksFrom('2026-11-30', 'kkkkkkk', SING)
    expect(front([piano({ ...since, ticks }), reading()])).toBeNull()
  })

  test('nothing of weeks that could not hold them all', () => {
    // The second one begun on Wednesday the 16th: no full week yet
    const late = methodOf([playing({ id: READ, per_week: 2, from: '2026-12-16' })], {
      from: '2026-12-16',
    })
    expect(front([piano({ ticks: played }), reading({ method: late })])).toBeNull()
    // A dose given on the 16th to an older action: its minutes before are not known
    const plain = methodOf([playing({ id: READ, per_week: 2, from: '2026-12-16' })], {
      former: [{ ...playing({ id: READ, per_week: 2, dose: null }), until: '2026-12-15' }],
    })
    expect(front([piano({ ticks: played }), reading({ method: plain })])).toBeNull()
    // Held for three weeks, 5 h 15 each; then a target raised on Monday the 21st, and no reading
    const held = ticksFrom('2026-11-23', 'kkkkk.. kkkkk.. kkkkk.. kkkkk..')
    const twice = ticksFrom('2026-11-23', 'k.k.... k.k.... k.k....', READ)
    const raised = methodOf([playing({ from: '2026-12-21', dose: { ...DOSE, target: 50 } })], {
      former: [{ ...playing(), until: '2026-12-20' }],
    })
    const all = [piano({ ticks: held, method: raised }), reading({ ticks: twice })]
    expect(front(all)).toBeNull()
    // A whole week on it, and it can be said
    expect(front(all, knownOn('2026-12-28'))).toMatchObject({ planned: 340 })
    // A day ill in each of three weeks and a day away in the last, then the first of them whole: the
    // piano, held three times of four at home, says it
    const lost = (...ill: ReadonlyArray<string>) =>
      knownOn('2026-12-21', {
        resting: new Set(ill),
        away: new Map([['2026-12-15', 'travel']]),
      })
    const both = [piano({ ticks: played }), reading({ ticks: read })]
    expect(front(both, lost('2026-11-24', '2026-12-01', '2026-12-08'))).toBeNull()
    expect(front(both, lost('2026-12-01', '2026-12-08'))).toMatchObject({ on: PIANO })
  })

  test('of every action that asks minutes, and of no other', () => {
    // Beside the piano, singing in the morning since Wednesday the 16th
    const both = (dose: Dose | null) => {
      const singing = playing({ id: SING, from: '2026-12-16', dose })
      const former = [{ ...playing({ id: SING, cue: 'le soir', dose }), until: '2026-12-15' }]
      const method = methodOf([playing(), singing], { former })
      return front([piano({ ticks: played, method }), reading({ ticks: read })])
    }
    expect(both(null)).toMatchObject({ planned: 315, best: 180 })
    expect(both(DOSE)).toBeNull()
  })

  test('only of two goals in front, open, that ask minutes', () => {
    const slow = piano({ ticks: played })
    expect(front([slow])).toBeNull()
    expect(front([slow, reading({ priority: 'maintain' })])).toBeNull()
    expect(front([slow, reading({ state: { kind: 'dropped', on: '2026-12-20' } })])).toBeNull()
    const pages = { unit: 'pages', target: 10, short: 2, step: 2 }
    expect(front([slow, reading({}, { dose: pages })])).toBeNull()
  })

  test('the first of those that slip says it, of the other', () => {
    const steady = piano({ ticks: ticksFrom('2026-11-23', 'kkkkk.. kkkkk.. kkkkk.. kkkkk..') })
    expect(front([steady, reading()])).toMatchObject({ on: LIST, other: { id: PIANO } })
    expect(front([reading(), piano()])).toMatchObject({ on: LIST, other: { id: PIANO } })
    // Three of five in a week with three days away: held at home, where the other was not
    const trip = daysIn({ from: '2026-12-18', to: '2026-12-20' })
    const away = new Map(Arr.map(trip, (day) => [day, 'travel'] as const))
    const held = piano({ ticks: ticksFrom('2026-11-23', 'kkkk... kkkk... kkkk... kkk....') })
    expect(front([held, reading()], knownOn('2026-12-21', { away }))).toMatchObject({ on: LIST })
  })
})

describe('what to try', () => {
  // Three of five a week since the 23rd of November, the last seven days too
  const THREE = ticksFrom('2026-11-23', 'k.k.k.. k.k.k.. k.k.k.. k.k.k.. k.k')
  // Missed days of it, a Tuesday and two Saturdays
  const MISSED = ['2026-12-01', '2026-12-12', '2026-12-19'] as const
  const said = (why: SkipReason | null, ...days: ReadonlyArray<string>): Goal['skips'] & object =>
    Arr.map(days, (day) => ({ action: PLAY, day, why }))
  const lever = (
    extra: Partial<Goal>,
    known = knownOn(THURSDAY),
    front: Front | null = null,
    tried: Parameters<typeof leverOf>[2] = []
  ) => leverOf(judged(pianoGoal(extra), known), front, tried)
  const words = (found: Lever | null) => found && [found.kind, found.fact, found.idea, found.line]
  const changed = (action: Partial<Action>) => {
    const { id: _id, from: _from, ...input } = playing(action)
    return { of: 'action', to: input }
  }

  describe('the same cause three times', () => {
    test('no time: another moment, the first it never had', () => {
      // The moment of the action beside it is not its own
      const method = methodOf([playing(), playing({ id: SING, cue: 'après le déjeuner' })])
      const found = lever({ method, ticks: THREE, skips: said('no_time', ...MISSED) })
      expect(words(found)).toStrictEqual([
        'move_slot',
        'Trois fois en 28 jours, tu as manqué de temps.',
        'Essaie après le déjeuner.',
        'Garde 45 minutes, cinq fois cette semaine.',
      ])
      expect(found).toMatchObject({ action: PLAY, change: changed({ cue: 'après le déjeuner' }) })
    })

    test('not twice, nor once one of the days was done after all, nor when let go by', () => {
      const twice = said('no_time', ...Arr.take(MISSED, 2))
      const other = said('forgot', '2026-12-03', '2026-12-05')
      expect(lever({ ticks: THREE, skips: [...twice, ...other] })).toBeNull()
      // Whole or short, nor of today, which is not over
      for (const amount of [45, 10]) {
        const late = [...THREE, { action: PLAY, day: MISSED[1], amount }]
        expect(lever({ ticks: late, skips: said('no_time', ...MISSED) })).toBeNull()
      }
      expect(lever({ ticks: THREE, skips: [...twice, ...said('no_time', THURSDAY)] })).toBeNull()
      expect(lever({ ticks: THREE, skips: said(null, ...MISSED) })).toBeNull()
      // The 26th of November is the first of the 28 days
      const skips = said('no_time', '2026-11-25', '2026-11-26')
      const counted = causesOf(judged(pianoGoal({ skips }), knownOn(THURSDAY)), playing())
      expect(counted).toStrictEqual([{ why: 'no_time', times: 1 }])
    })

    test('said of a trip, it says nothing of the days at home', () => {
      const trip = (...days: ReadonlyArray<string>) =>
        knownOn(THURSDAY, { away: new Map(Arr.map(days, (day) => [day, 'travel'])) })
      const skips = said('no_time', ...MISSED)
      expect(lever({ ticks: THREE, skips }, trip(...MISSED))).toBeNull()
      expect(lever({ ticks: THREE, skips }, trip(MISSED[1]))).toBeNull()
    })

    test('said of an older form, it says nothing of this one', () => {
      const skips = said('no_time', ...MISSED)
      // Another dose goes on with the one before; another moment begins again, its first day undone
      const forms = [
        playing({ from: '2026-12-13', dose: { ...DOSE, target: 40 } }),
        playing({ from: MISSED[1], cue: 'après le dîner' }),
      ]
      for (const now of forms) {
        const former = [{ ...playing(), until: addDays(now.from, -1) }]
        const goal = { method: methodOf([now], { former }), ticks: THREE, skips }
        expect(lever(goal)).toBeNull()
        expect(causesOf(judged(pianoGoal(goal), knownOn(THURSDAY)), now)).toStrictEqual([
          { why: 'no_time', times: 1 },
        ])
      }
    })

    test('no time again: the next moment, then a time less a week', () => {
      const from = '2026-11-28'
      const skips = said('no_time', ...MISSED)
      const had = (...cues: ReadonlyArray<string>): Method['former'] =>
        Arr.map(cues, (cue, index) => ({
          ...playing({ cue, from: addDays('2026-10-05', 7 * index) }),
          until: addDays('2026-10-11', 7 * index),
        }))
      const at = (cue: string, ...before: ReadonlyArray<string>) =>
        lever({
          method: methodOf([playing({ cue, from })], { former: had(...before) }),
          ticks: THREE,
          skips,
        })
      expect(at('après le déjeuner')?.idea).toBe('Essaie après le dîner.')
      expect(at('après le dîner', 'après le déjeuner')?.idea).toBe(
        'Essaie après le petit-déjeuner.'
      )
      expect(at('le soir')?.idea).toBe('Essaie après le déjeuner.')
      // Every moment had already, or one nobody can read
      const less = ['Essaie quatre fois par semaine.', 'Garde 45 minutes après le dîner.']
      const all = at('après le dîner', 'après le café', 'après le déjeuner')
      expect(Arr.drop(words(all) ?? [], 2)).toStrictEqual(less)
      expect(all?.change).toStrictEqual(changed({ cue: 'après le dîner', per_week: 4 }))
      expect(at('à la fin du cours')?.idea).toBe('Essaie quatre fois par semaine.')
    })

    test('too long: a step less, or a time less when there is none', () => {
      const skips = said('too_long', ...MISSED)
      const found = lever({ ticks: THREE, skips })
      expect(words(found)).toStrictEqual([
        'cut_dose',
        'En 28 jours, trois séances t’ont paru trop longues.',
        'Essaie 40 minutes.',
        'Après le café, cinq fois cette semaine.',
      ])
      expect(found?.change).toStrictEqual(changed({ dose: { ...DOSE, target: 40 } }))
      const low = playing({ dose: { ...DOSE, target: 15 } })
      const less = lever({ method: methodOf([low]), ticks: THREE, skips })
      expect(less?.idea).toBe('Essaie quatre fois par semaine.')
      // Once a week already: nothing to take away
      const once = playing({ per_week: 1, dose: null })
      expect(lever({ method: methodOf([once]), skips })).toBeNull()
    })

    test('forgotten, unclear: nothing changes but how it is prepared', () => {
      expect(words(lever({ ticks: THREE, skips: said('forgot', ...MISSED) }))).toStrictEqual([
        'anchor_cue',
        'En 28 jours, tu as oublié trois séances.',
        'Prépare tout la veille, bien en vue.',
        'Ton repère reste «\u00A0après le café\u00A0».',
      ])
      const found = lever({ ticks: THREE, skips: said('unclear', ...MISSED) })
      expect(words(found)).toStrictEqual([
        'define_next_step',
        'Trois fois en 28 jours, tu ne savais pas par où commencer.',
        'Note le premier pas à faire.',
        'Choisis-le à la fin de la séance d’avant.',
      ])
      expect(found?.change).toBeNull()
    })

    test('tired: the morning in place of an evening, else the days without a long run', () => {
      const skips = said('tired', ...MISSED)
      const evening = playing({ cue: 'après le dîner' })
      const found = lever({ method: methodOf([evening]), ticks: THREE, skips })
      expect(words(found)).toStrictEqual([
        'avoid_heavy_days',
        'Trois fois en 28 jours, la fatigue a pris le dessus.',
        'Essaie le matin, les jours sans sortie longue.',
        'Garde 45 minutes, cinq fois cette semaine.',
      ])
      expect(found?.change).toStrictEqual(changed({ cue: 'le matin' }))
      const back = methodOf([{ ...evening, from: '2026-11-20' }], {
        former: [{ ...playing(), until: '2026-11-19' }],
      })
      const noon = methodOf([playing({ cue: 'après le déjeuner' })])
      for (const method of [methodOf(), noon, back]) {
        const kept = lever({ method, ticks: THREE, skips })
        expect(kept?.idea).toBe('Choisis les jours sans sortie longue.')
        expect(kept?.change).toBeNull()
      }
    })

    test('the most said first, then in the order they are offered', () => {
      const four = ['2026-12-03', '2026-12-05', '2026-12-08', '2026-12-10']
      const found = (often: SkipReason, less: SkipReason, days = four) =>
        lever({ ticks: THREE, skips: [...said(less, ...MISSED), ...said(often, ...days)] })
      expect(found('forgot', 'no_time')?.fact).toBe('En 28 jours, tu as oublié quatre séances.')
      expect(found('no_time', 'forgot')?.fact).toBe(
        'Quatre fois en 28 jours, tu as manqué de temps.'
      )
      expect(found('forgot', 'no_time', Arr.take(four, 3))?.kind).toBe('anchor_cue')
    })

    test('of an action without a dose, in times', () => {
      const plain = methodOf([playing({ dose: null })])
      const found = (why: SkipReason) =>
        words(lever({ method: plain, ticks: THREE, skips: said(why, ...MISSED) }))
      expect(Arr.drop(found('no_time') ?? [], 2)).toStrictEqual([
        'Essaie après le déjeuner.',
        'Toujours cinq fois cette semaine.',
      ])
      expect(found('forgot')?.[1]).toBe('En 28 jours, tu as oublié trois fois.')
      expect(Arr.drop(found('too_long') ?? [], 1)).toStrictEqual([
        'Trois fois en 28 jours, c’était trop long.',
        'Essaie quatre fois par semaine.',
        'Toujours après le café.',
      ])
      expect(found('unclear')?.[3]).toBe('Choisis-le dès la fois d’avant.')
    })
  })

  // cspell:disable
  describe('held but short', () => {
    // The two weeks to the 23rd of December
    const since = (written: string) => ticksFrom('2026-12-10', written)

    test('a step less, though the times are held', () => {
      // Beside a weaker one, which has no dose
      const method = methodOf([playing(), playing({ id: SING, per_week: 2, dose: null })])
      const found = lever({ method, ticks: since('tttt... tttt...') })
      expect(words(found)).toStrictEqual([
        'lower_target',
        'Tu as tenu 8 séances sur 10 et fait 2 h 40 sur 7 h 30.',
        'Essaie 40 minutes après le café.',
        'Garde cinq séances par semaine.',
      ])
      expect(found?.change).toStrictEqual(changed({ dose: { ...DOSE, target: 40 } }))
      expect(lever({ ticks: since('kkss... kkss...') })?.kind).toBe('lower_target')
    })

    test('in the unit of its dose, in hours from sixty minutes', () => {
      const short = (dose: Partial<Dose>) =>
        lever({
          method: methodOf([playing({ dose: { ...DOSE, ...dose } })]),
          ticks: since('tttt... tttt...'),
        })
      expect(words(short({ unit: 'pages' }))).toStrictEqual([
        'lower_target',
        'Tu as tenu 8 fois sur 10 et fait 160 pages sur 450 pages.',
        'Essaie 40 pages après le café.',
        'Garde cinq fois par semaine.',
      ])
      expect(short({ target: 75 })?.idea).toBe('Essaie 1 h 10 après le café.')
    })

    test('not from 55 % of the minutes, nor under 70 % of the times', () => {
      // Five whole and two short: 245 minutes of 450; a third short one makes them 255
      expect(lever({ ticks: since('kkks... kks....') })?.kind).toBe('lower_target')
      expect(lever({ ticks: since('kkks... kkss...') })).toBeNull()
      expect(lever({ ticks: since('sss.... sss....') })).toBeNull()
      // Four of six, 67 %
      const method = methodOf([playing({ per_week: 3 })])
      expect(lever({ method, ticks: since('ss..... ss.....') })).toBeNull()
    })

    test('nothing of a week away or in bed, nor of a form under two weeks old, nor at its floor', () => {
      const week = Arr.makeBy(7, (n) => addDays('2026-12-10', n))
      const away = new Map(Arr.map(week, (day) => [day, 'travel'] as const))
      const ticks = since('sssss.. kkkk...')
      expect(lever({ ticks }, knownOn(THURSDAY, { away }))).toBeNull()
      // Short all the same while in bed, then three whole ones: 3 of 5, and 60 % of the minutes
      const ill = knownOn(THURSDAY, { resting: new Set(week) })
      expect(lever({ ticks: since('sssss.. kkk....') }, ill)).toBeNull()
      // Four times a week, ill from the 13th to the 19th: two times of four, not two of two
      const four = { method: methodOf([playing({ per_week: 4 })]), ticks: since('............kk') }
      const between = daysIn({ from: '2026-12-13', to: '2026-12-19' })
      expect(lever(four, knownOn(THURSDAY, { resting: new Set(between) }))).toBeNull()
      // Three whole ones while away, then six short: what was done away is left out of both
      const three = new Map(Arr.take([...away], 3))
      const back = lever({ ticks: since('kkktt.. tttt...') }, knownOn(THURSDAY, { away: three }))
      expect(back?.fact).toBe('Tu as tenu 6 séances sur 8 et fait 2 h sur 6 h.')
      const young = methodOf([playing({ from: '2026-12-11' })], {
        former: [{ ...playing({ dose: { ...DOSE, target: 50 } }), until: '2026-12-10' }],
      })
      expect(lever({ method: young, ticks: since('tttt... tttt...') })).toBeNull()
      const low = methodOf([playing({ dose: { unit: 'min', target: 45, short: 10, step: 40 } })])
      expect(lever({ method: low, ticks: since('tttt... tttt...') })).toBeNull()
    })
  })
  // cspell:enable

  test('away for most of the week from today: the short version, for an action that has one', () => {
    const away = (way: 'holiday' | 'travel', ...days: ReadonlyArray<string>) =>
      knownOn(THURSDAY, { away: new Map(Arr.map(days, (day) => [day, way])) })
    const until = (last: string) => daysIn({ from: '2026-12-22', to: last })
    const skips = said('no_time', ...MISSED)
    // Four days of the seven, today's included
    expect(words(lever({ ticks: THREE, skips }, away('travel', ...until(SUNDAY))))).toStrictEqual([
      'use_short',
      'Tu es en déplacement cette semaine.',
      'Essaie les séances de 10 minutes.',
      'Elles comptent pour la régularité. La cible reste à 45 minutes.',
    ])
    expect(lever({ ticks: THREE }, away('holiday', ...until('2026-12-31')))?.fact).toBe(
      'Tu es en vacances cette semaine.'
    )
    const pages = methodOf([playing({ dose: { ...DOSE, unit: 'pages' } })])
    const read = lever({ method: pages, ticks: THREE }, away('travel', ...until(SUNDAY)))
    expect(Arr.drop(words(read) ?? [], 2)).toStrictEqual([
      'Essaie la version courte, 10 pages.',
      'Elle compte pour la régularité. La cible reste à 45 pages.',
    ])
    // Back home, or nearly; not gone yet; without a short version
    expect(lever({ ticks: THREE }, away('travel', ...until('2026-12-23')))).toBeNull()
    expect(lever({ ticks: THREE }, away('travel', ...until('2026-12-26'), '2026-12-31'))).toBeNull()
    expect(
      lever({ ticks: THREE }, away('travel', ...until('2026-12-26'), '2026-12-30'))?.kind
    ).toBe('use_short')
    const ahead = daysIn({ from: '2026-12-25', to: '2026-12-31' })
    expect(lever({ ticks: THREE }, away('travel', ...ahead))).toBeNull()
    const plain = methodOf([playing({ dose: null })])
    expect(lever({ method: plain, ticks: THREE }, away('travel', ...until(SUNDAY)))).toBeNull()
  })

  test('too much asked: the other goal kept going', () => {
    const other = { id: SING, title: 'Lire vingt livres' }
    const front: Front = { on: PIANO, other, planned: 420, best: 300 }
    const found = lever({ ticks: THREE }, knownOn(THURSDAY), front)
    expect(words(found)).toStrictEqual([
      'narrow_focus',
      'Tu prévois 7 h par semaine. Ton maximum sur les quatre dernières est de 5 h.',
      'Passe «\u00A0Lire vingt livres\u00A0» en entretien.',
      'Garde juste le minimum pour laisser du temps à celui-ci.',
    ])
    expect(found?.change).toStrictEqual({ of: 'goal', id: SING, priority: 'maintain' })
    // Said by another goal
    expect(lever({ ticks: THREE }, knownOn(THURSDAY), { ...front, on: SING })).toBeNull()
    // Of the action that slips at home too: the weakest was done four days of five there, the other
    // twice on the trip and once at home
    const trip = daysIn({ from: '2026-12-20', to: '2026-12-21' })
    const away = new Map(Arr.map(trip, (day) => [day, 'travel'] as const))
    const method = methodOf([playing({ per_week: 7 }), playing({ id: SING })])
    const ticks = [...ticksFrom('2026-12-17', 'kkk..k.'), ...ticksFrom('2026-12-17', 'k..kk', SING)]
    expect(lever({ method, ticks }, knownOn(THURSDAY, { away }), front)).toMatchObject({
      kind: 'narrow_focus',
      action: SING,
    })
    // That other action is enough for the goal to be the one that says it
    const goals = [
      pianoGoal({ method, ticks, priority: 'focus' }),
      pianoGoal({ ...other, priority: 'focus' }),
    ]
    const both = Arr.map(goals, (goal) => judged(goal, knownOn(THURSDAY, { away })))
    expect(frontOf(both)).toMatchObject({ on: PIANO, other })
  })

  const milestones = [{ id: PLAY, text: 'La première page', by: '2027-02-01', done: null }]
  test('no next step, on a goal with milestones under 60 %', () => {
    // Two of five over the last seven days, half of the four weeks
    const ticks = ticksFrom('2026-11-23', 'k.k.k.. k.k.k.. k.k.k.. k.k.k.. ..k')
    expect(words(lever({ ticks, milestones }))).toStrictEqual([
      'define_next_step',
      'Tu as tenu 2 séances sur 5 ces sept derniers jours. La prochaine étape reste à définir.',
      'Choisis un premier pas précis.',
      'Note-le dans «\u00A0Prochaine étape\u00A0».',
    ])
    expect(lever({ ticks, milestones, next_step: 'Les huit premières mesures' })).toBeNull()
    expect(lever({ ticks })).toBeNull()
    expect(lever({ ticks: THREE, milestones })).toBeNull()
    // One of these three in bed: two of four at home
    const ill = knownOn(THURSDAY, { resting: new Set(['2026-12-21']) })
    expect(lever({ ticks: THREE, milestones }, ill)?.kind).toBe('define_next_step')
    // Four of seven, 57 %
    const method = methodOf([playing({ per_week: 7 })])
    const four = ticksFrom('2026-11-26', 'kkkk... kkkk... kkkk... kkkk...')
    expect(lever({ method, ticks: four, milestones })?.kind).toBe('define_next_step')
    // Once of two, beside four of five: five of seven for the goal
    const both = methodOf([playing(), playing({ id: SING, per_week: 2, dose: null })])
    const held = ticksFrom('2026-11-23', 'kkkkk.. kkkkk.. kkkkk.. kkkkk.. k.k')
    const all = [...held, { action: SING, day: '2026-12-18' }]
    expect(lever({ method: both, ticks: all, milestones })).toMatchObject({
      kind: 'define_next_step',
      action: SING,
    })
  })

  describe('fewer sessions on hard days', () => {
    // The 56 days to the 23rd of December, from Thursday the 29th of October: the first 17 of them
    // hard; four sessions on those, twenty-three on the others, two of them in the last seven days
    const FIRST = '2026-10-29'
    const HARD = 17
    const days = Arr.makeBy(56, (n) => addDays(FIRST, n))
    const onHard = Arr.take(days, 4)
    const onOthers = [...Arr.take(Arr.drop(days, HARD), 21), addDays(FIRST, 50), addDays(FIRST, 52)]
    const ticks = Arr.map([...onHard, ...onOthers], (day) => ({ action: PLAY, day }))
    const hardUntil = (count: number, known: ReadonlyArray<string> = days) =>
      new Map(Arr.map(known, (day, index) => [day, index < count] as const))
    const hard = hardUntil(HARD)

    test('the short version comes first on them', () => {
      // Today, after a short night, is none of them
      const known = knownOn(THURSDAY, { hard: new Map([...hard, [THURSDAY, true]]) })
      const found = lever({ ticks }, known)
      expect(words(found)).toStrictEqual([
        'auto_short',
        'Sur 56 jours, tu as tenu 4 séances sur 12 les jours de nuit courte ou de grosse séance de sport, et 23 sur 28 les autres jours.',
        'Commence par 10 minutes les jours difficiles.',
        'La version courte passe en premier. Ta cible reste à 45 minutes.',
      ])
      expect(found?.change).toBeNull()
      // Four of five over the last seven days: the method holds
      const more = Arr.map([51, 53], (n) => ({ action: PLAY, day: addDays(FIRST, n) }))
      expect(lever({ ticks: [...ticks, ...more] }, knownOn(THURSDAY, { hard }))).toBeNull()
      // Two of five over the last seven days: the next step comes before
      expect(lever({ ticks, milestones }, knownOn(THURSDAY, { hard }))?.kind).toBe(
        'define_next_step'
      )
    })

    test('from eight days of a kind, thirty points apart', () => {
      // Three of the last seven days, the other sessions from the first day of each kind
      const last = Arr.map([49, 51, 53], (n) => addDays(FIRST, n))
      const kindOf = (count: number, onThem: number, on: number) => {
        const others = Arr.take(Arr.drop(days, count), on - last.length)
        const done = [...Arr.take(days, onThem), ...others, ...last]
        const known = knownOn(THURSDAY, { hard: hardUntil(count) })
        return lever({ ticks: Arr.map(done, (day) => ({ action: PLAY, day })) }, known)?.kind
      }
      expect(kindOf(8, 0, 28)).toBe('auto_short')
      expect(kindOf(7, 0, 28)).toBeUndefined()
      // Eight days that were not hard, then seven
      expect(kindOf(48, 6, 3)).toBe('auto_short')
      expect(kindOf(49, 6, 3)).toBeUndefined()
      // 5 of 10 and 24 of 30, then 6 of 12 and 22 of 28
      expect(kindOf(14, 5, 24)).toBe('auto_short')
      expect(kindOf(17, 6, 22)).toBeUndefined()
      // 4 of 11 and 19 of 29: 36 and 66 once rounded
      expect(kindOf(15, 4, 19)).toBe('auto_short')
    })

    test('over the last 56 days, of the present run alone', () => {
      // Eight weeks more at three of five, none of their days hard
      const later = Arr.makeBy(56, (n) => [addDays(THURSDAY, n), false] as const)
      const since = ticksFrom(THURSDAY, Arr.join(Arr.replicate('kkk....', 8), ' '))
      const known = knownOn('2027-02-18', { hard: new Map([...hard, ...later]) })
      expect(lever({ ticks: [...ticks, ...since] }, known)).toBeNull()
      // The same days, another moment since the 11th of December
      const all = [...ticks, { action: PLAY, day: '2026-12-11' }]
      const changed = (before: Partial<Action>) => {
        const former = [{ ...playing(before), until: '2026-12-10' }]
        const method = methodOf([playing({ from: '2026-12-11' })], { former })
        return lever({ ticks: all, method }, knownOn(THURSDAY, { hard }))
      }
      expect(changed({ cue: 'au réveil' })).toBeNull()
      // Its target alone raised that day: the run goes on
      expect(changed({ dose: { ...DOSE, target: 40 } })?.kind).toBe('auto_short')
    })

    test('not under 56 days known, nor without a short version', () => {
      const under = (known: Known) => lever({ ticks }, known)
      expect(under(knownOn(THURSDAY, { hard: hardUntil(HARD, Arr.drop(days, 1)) }))).toBeNull()
      // A day in bed or away, done or not, says nothing
      for (const day of [addDays(FIRST, 1), addDays(FIRST, 5)]) {
        expect(under(knownOn(THURSDAY, { hard, resting: new Set([day]) }))).toBeNull()
        expect(under(knownOn(THURSDAY, { hard, away: new Map([[day, 'travel']]) }))).toBeNull()
      }
      // Begun on the first of them: gone by undone, that day is not one
      const method = methodOf([playing({ from: FIRST })], { from: FIRST })
      const begun = (noted: Goal['ticks']) =>
        lever({ method, ticks: noted }, knownOn(THURSDAY, { hard }))
      expect(begun(ticks)?.kind).toBe('auto_short')
      expect(begun(Arr.drop(ticks, 1))).toBeNull()
      const plain = methodOf([playing({ dose: null })])
      expect(lever({ method: plain, ticks }, knownOn(THURSDAY, { hard }))).toBeNull()
    })

    test('not when hard days hold as well, or better', () => {
      const every = Arr.map(days, (day) => [day, false] as const)
      const better = new Map([...every, ...Arr.map(onOthers, (day) => [day, true] as const)])
      expect(lever({ ticks }, knownOn(THURSDAY, { hard: better }))).toBeNull()
    })
  })

  describe('on which action, and when', () => {
    const singing = playing({ id: SING, text: 'Chanter', per_week: 2, dose: null })

    // cspell:disable
    test('in the order of the table, when several hold', () => {
      const other = { id: SING, title: 'Lire vingt livres' }
      const front: Front = { on: PIANO, other, planned: 420, best: 300 }
      const kindOf = (written: string, skips: Goal['skips'] & object = []) => {
        const ticks = ticksFrom('2026-11-26', written)
        return lever({ ticks, milestones, skips }, knownOn(THURSDAY), front)?.kind
      }
      // Seven of ten at twenty minutes, three of five the last week
      const short = '....... ....... tttt... ttt....'
      const skips = said('no_time', '2026-12-14', '2026-12-15', '2026-12-16')
      expect(kindOf(short, skips)).toBe('move_slot')
      expect(kindOf(short)).toBe('lower_target')
      expect(kindOf('kk..... kk..... kk..... kk.....')).toBe('narrow_focus')
    })
    // cspell:enable

    test('the first rule that holds, whichever action it is of', () => {
      // Nothing of the second action: it is the weakest, nobody said why, and it has no next step
      const method = methodOf([playing(), singing])
      const skips = said('no_time', ...MISSED)
      const found = lever({ method, ticks: THREE, skips, milestones })
      expect(found).toMatchObject({ kind: 'move_slot', action: PLAY })
    })

    test('for the same rule, the weakest action first', () => {
      // Over the last seven days: one of five against one of two. Over four weeks it held, the other not
      const method = methodOf([singing, playing()])
      const mine = ticksFrom('2026-11-26', 'kkkkk.. kkkkk.. kkkkk.. k')
      const ticks = [...mine, { action: SING, day: '2026-12-17' }]
      const missed = said('no_time', '2026-12-18', '2026-12-19', '2026-12-20')
      const skips = [...missed, ...Arr.map(missed, (skip) => ({ ...skip, action: SING }))]
      expect(lever({ method, ticks, skips })).toMatchObject({ kind: 'move_slot', action: PLAY })
    })

    test('never of one that holds, nor of a goal that does', () => {
      const every = ticksFrom('2026-11-23', 'kkkkk.. kkkkk.. kkkkk.. kkkk... kkk')
      const skips = said('no_time', '2026-11-28', '2026-12-05', '2026-12-12')
      expect(lever({ ticks: every, skips })).toBeNull()
      const method = methodOf([playing(), singing])
      expect(lever({ method, ticks: every, skips })).toBeNull()
      // Three of four does not hold
      const four = methodOf([playing({ per_week: 4 })])
      expect(lever({ method: four, ticks: THREE, skips })?.kind).toBe('move_slot')
      // Five of the six of two actions hold: nothing of the one not done, nor on the first day of a trip
      const once = methodOf([playing(), { ...singing, per_week: 1 }])
      const all = ticksFrom('2026-11-23', 'kkkkk.. kkkkk.. kkkkk.. kkkkk.. kkk')
      const none = Arr.map(skips, (skip) => ({ ...skip, action: SING }))
      const gone = daysIn({ from: THURSDAY, to: SUNDAY })
      const away = new Map(Arr.map(gone, (day) => [day, 'travel'] as const))
      expect(lever({ method: once, ticks: all, skips: none, milestones })).toBeNull()
      expect(lever({ method: once, ticks: all }, knownOn(THURSDAY, { away }))).toBeNull()
    })

    test('nothing in the first week, without data, or when it is followed without a result', () => {
      const skips = said('no_time', '2026-12-19', '2026-12-20', '2026-12-22')
      const young = methodOf([playing({ from: '2026-12-18' })], { from: '2026-12-18' })
      expect(lever({ method: young, skips })).toBeNull()
      // Held but short, beside an action begun on the Monday
      const beside = methodOf([playing(), playing({ id: SING, from: '2026-12-21' })])
      const short = ticksFrom('2026-12-10', 'tttt... tttt...')
      expect(lever({ method: beside, ticks: short })).toBeNull()
      const measure = { label: 'Morceaux', unit: '', start: 0, target: 5 }
      const stuck = { measure: { ...measure, values: [{ day: '2026-12-20', value: 0 }] } }
      const ticks = ticksFrom('2026-11-23', 'tttt... tttt... tttt... tttt... ttt')
      expect(lever({ ticks })?.kind).toBe('lower_target')
      expect(lever({ ticks, ...stuck })).toBeNull()
    })

    test('nor what was tried on it lately: the next one', () => {
      const skips = [
        ...said('no_time', ...MISSED),
        ...said('forgot', '2026-12-03', '2026-12-05', '2026-12-08'),
      ]
      const after = (...tried: Parameters<typeof leverOf>[2]) =>
        lever({ ticks: THREE, skips }, knownOn(THURSDAY), null, tried)?.kind
      expect(after()).toBe('anchor_cue')
      expect(after({ action: PLAY, lever: 'anchor_cue' })).toBe('move_slot')
      expect(after({ action: SING, lever: 'anchor_cue' })).toBe('anchor_cue')
      expect(
        after({ action: PLAY, lever: 'anchor_cue' }, { action: PLAY, lever: 'move_slot' })
      ).toBeUndefined()
    })
  })
})
