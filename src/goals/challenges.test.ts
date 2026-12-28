import { Array as Arr, Result } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'

import { daysIn } from './adherence.ts'
import type { Known } from './adherence.ts'
import {
  challengesOf,
  comebackOf,
  rateWithin,
  startedChallenge,
  triedLately,
} from './challenges.ts'
import { inputOf } from './goal.ts'
import type { Challenge, Goal } from './goal.ts'
import type { Lever } from './levers.ts'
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

// Seven days of trying something, worked out by hand, and a rhythm found again since a change. The
// challenges are begun on Monday the 21st of December 2026, five times a week unless said

const MONDAY = '2026-12-21'
const TRIED = instantOf(Date.parse('2026-12-21T19:00:00.000Z'))

const challenge = (extra: Partial<Challenge> = {}): Challenge => ({
  id: TRIED,
  action: PLAY,
  lever: 'move_slot',
  idea: 'Essaie après le déjeuner.',
  from: MONDAY,
  ...extra,
})

const resting = (...days: ReadonlyArray<string>) => ({ resting: new Set(days) })
const away = (...days: ReadonlyArray<string>) => ({
  away: new Map(Arr.map(days, (day) => [day, 'travel'] as const)),
})

describe('a challenge', () => {
  // Beside another action, asked less often and never done
  const beside = methodOf([playing({ id: SING, per_week: 2 }), playing()])
  const all = (today: string, extra: Partial<Goal> = {}, more: Partial<Known> = {}) =>
    challengesOf({
      goal: pianoGoal({ method: beside, challenges: [challenge()], ...extra }),
      known: knownOn(today, more),
    })
  const seen = (today: string, written: string, extra: Partial<Goal> = {}, more = {}) =>
    all(today, { ticks: ticksFrom(MONDAY, written), ...extra }, more)[0]
  // The action given another moment on the challenge's first day
  const moved = methodOf([playing({ from: MONDAY, cue: 'après le déjeuner' })], {
    former: [{ ...playing(), until: '2026-12-20' }],
  })

  test('starts at none of five, its seven days to come', () => {
    expect(seen(MONDAY, '')).toStrictEqual({
      ...challenge(),
      until: '2026-12-27',
      rate: { done: 0, due: 5 },
      whole: false,
      open: 7,
      before: { done: 0, due: 5 },
      state: 'active',
    })
  })

  test('counts its days, whole or short, and those still to come', () => {
    expect(seen('2026-12-24', 'k.s')).toMatchObject({
      state: 'active',
      rate: { done: 2, due: 5 },
      open: 4,
    })
    // Out of reach, and still under way: one of five, two days left
    expect(seen('2026-12-26', 'k')).toMatchObject({
      state: 'active',
      rate: { done: 1, due: 5 },
      open: 2,
    })
    // Its last day is not over
    expect(seen('2026-12-27', 'kkkk')).toMatchObject({ state: 'active', open: 1 })
  })

  test('its first day counts, even one chosen too late in the evening', () => {
    expect(seen('2026-12-28', '.kkkk', { method: moved })).toMatchObject({
      state: 'expired',
      over: '2026-12-27',
      rate: { done: 4, due: 5 },
      open: 0,
    })
    // Spent in bed or away, it is taken off as any other
    for (const more of [resting(MONDAY), away(MONDAY)]) {
      expect(seen('2026-12-28', '.kkkk', { method: moved }, more)).toMatchObject({
        state: 'won',
        rate: { done: 4, due: 4 },
      })
    }
  })

  test('a night read is over, and one nobody measured is not asked for', () => {
    const check = { metric: 'bedtime', before: '23:00' } as const
    const bed = methodOf([playing({ per_week: 7, dose: null, check })])
    // Asleep at 23:30, thirty minutes too late
    const late = (day: string) => ({ facts: new Map([['bedtime', new Map([[day, 690]])]]) })
    const nights = (today: string, more = {}) => seen(today, '', { method: bed }, more)
    expect(nights(MONDAY, late(MONDAY))).toMatchObject({ rate: { done: 0, due: 6 }, open: 6 })
    // Nothing known of the three nights since, nor yet of the last one
    expect(nights('2026-12-24')).toMatchObject({ rate: { done: 0, due: 4 }, open: 4 })
    expect(nights('2026-12-24', late('2026-12-24'))).toMatchObject({ open: 3 })
    // Steps can still be walked today
    const walk = methodOf([playing({ dose: null, check: { metric: 'steps', at_least: 8000 } })])
    const few = { facts: new Map([['steps', new Map([[MONDAY, 3000]])]]) }
    expect(seen(MONDAY, '', { method: walk }, few)).toMatchObject({ open: 7 })
  })

  test('is won the day it has all it asked, and one more changes nothing', () => {
    const won = { state: 'won', over: '2026-12-26', rate: { done: 5, due: 5 } }
    expect(seen('2026-12-26', 'kkk.kk')).toMatchObject(won)
    expect(seen('2026-12-27', 'kkk.kkk')).toMatchObject(won)
    expect(seen('2027-02-01', 'kkk.kk')).toMatchObject(won)
  })

  test('once won, stays won whatever its last days were', () => {
    // Three times a week, done on the first three days, then four days away
    const method = methodOf([playing({ per_week: 3 })])
    const trip = away('2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27')
    for (const today of ['2026-12-23', '2026-12-26', '2026-12-28', '2026-12-30']) {
      expect(seen(today, 'kkk', { method }, trip)).toMatchObject({
        state: 'won',
        over: '2026-12-23',
        rate: { done: 3, due: 3 },
      })
    }
  })

  test('asks less of a week with days in bed, and nothing of half a week of them', () => {
    const [fourth, fifth, sixth] = ['2026-12-24', '2026-12-25', '2026-12-26'] as const
    const ill = resting(fourth, fifth, sixth)
    expect(seen(sixth, 'kk', {}, resting(fourth, fifth))).toMatchObject({
      state: 'active',
      rate: { done: 2, due: 4 },
    })
    expect(seen('2026-12-28', 'kk', {}, ill)).toMatchObject({
      state: 'expired',
      rate: { done: 2, due: 3 },
    })
    expect(seen('2026-12-27', 'kkk', {}, ill)).toMatchObject({ state: 'won', over: '2026-12-23' })
    // Four days in bed: nobody can say
    const inBed = resting('2026-12-22', '2026-12-23', fourth, fifth)
    expect(seen(fifth, 'k', {}, inBed)).toMatchObject({ state: 'active' })
    expect(seen('2026-12-27', 'k', {}, inBed)).toBeUndefined()
  })

  test('asks nothing of a day away gone by undone, unless it is about the trip', () => {
    const trip = daysIn({ from: '2026-12-23', to: '2026-12-27' })
    const [third, fourth, fifth] = trip
    expect(seen('2026-12-28', 'kk', {}, away(...trip))).toBeUndefined()
    const short = { challenges: [challenge({ lever: 'use_short' })] }
    expect(seen('2026-12-28', 'kk', short, away(...trip))).toMatchObject({
      state: 'expired',
      rate: { done: 2, due: 5 },
    })
    // Three days away of the seven, one of them done all the same: five days known, four to hold
    const three = away(third ?? '', fourth ?? '', fifth ?? '')
    expect(seen('2026-12-28', 'k..k', {}, three)).toMatchObject({
      state: 'expired',
      rate: { done: 2, due: 4 },
    })
    // Those still to come can be done
    expect(seen(MONDAY, '', {}, away(...trip))).toMatchObject({
      state: 'active',
      rate: { done: 0, due: 5 },
      open: 7,
    })
  })

  // cspell:disable
  test('counts the whole times alone once the target was brought down', () => {
    const method = methodOf([playing({ from: MONDAY, dose: { ...DOSE, target: 40 } })], {
      former: [{ ...playing(), until: '2026-12-20' }],
    })
    const ticks = [...ticksFrom('2026-12-14', 'tttt...'), ...ticksFrom(MONDAY, 'ttttt')]
    const lower = { method, ticks, challenges: [challenge({ lever: 'lower_target' })] }
    // Five times of twenty minutes, as before: nothing of what is tried. What the week before held
    // was counted another way
    expect(all('2026-12-28', lower)[0]).toMatchObject({
      state: 'expired',
      whole: true,
      rate: { done: 0, due: 5 },
      before: null,
    })
    // Today's can still be finished
    expect(all('2026-12-24', lower)[0]).toMatchObject({ state: 'active', open: 4 })
    expect(all('2026-12-28', { ...lower, ticks: ticksFrom(MONDAY, 'kktkkk') })[0]).toMatchObject({
      state: 'won',
      over: '2026-12-26',
    })
    // Ten minutes in bed or away cost no more than none
    const three = ['2026-12-23', '2026-12-24', '2026-12-25']
    for (const more of [resting(...three), away(...three)]) {
      for (const written of ['kk...k', 'kksssk']) {
        const ill = all('2026-12-28', { ...lower, ticks: ticksFrom(MONDAY, written) }, more)
        expect(ill[0]).toMatchObject({ state: 'won', rate: { done: 3, due: 3 } })
      }
    }
  })
  // cspell:enable

  test('of every day can still be won when its first one went by undone', () => {
    const daily = (written: string, today: string, more: Partial<Known> = {}) => {
      const form = playing({ from: MONDAY, per_week: 7, cue: 'après le déjeuner' })
      const former = [{ ...playing({ per_week: 7 }), until: '2026-12-20' }]
      return seen(today, written, { method: methodOf([form], { former }) }, more)
    }
    expect(daily('', MONDAY)).toMatchObject({ rate: { done: 0, due: 7 } })
    expect(daily('', '2026-12-22')).toMatchObject({ rate: { done: 0, due: 6 } })
    expect(daily('.kkkkkk', '2026-12-27')).toMatchObject({ state: 'won', over: '2026-12-27' })
    expect(daily('.kkkkk', '2026-12-28')).toMatchObject({ rate: { done: 5, due: 6 } })
    // Ill on the Tuesday besides
    expect(daily('..kkkkk', '2026-12-27', resting('2026-12-22'))).toMatchObject({ state: 'won' })
    // In bed on its first day, it asks the six after it
    expect(daily('.kkkkk', '2026-12-28', resting(MONDAY))).toMatchObject({
      rate: { done: 5, due: 6 },
    })
    // Done on its first day, it asks the seven
    expect(daily('kkkkkk', '2026-12-28')).toMatchObject({ rate: { done: 6, due: 7 } })
  })

  test('is left out once its action takes another form, unless it was won before', () => {
    // Another moment from Saturday the 26th
    const method = methodOf([playing({ from: '2026-12-26', cue: 'le soir' })], {
      former: [{ ...playing(), until: '2026-12-25' }],
    })
    expect(all('2026-12-28', { method, ticks: ticksFrom(MONDAY, 'kkkk.kk') })).toStrictEqual([])
    expect(seen('2026-12-28', 'kkkkk', { method })).toMatchObject({
      state: 'won',
      over: '2026-12-25',
    })
  })

  test('is left out once its method is replaced, unless it was won before', () => {
    const past = [{ ...methodOf(), until: '2026-12-25', ended: 'replaced' as const }]
    const method = methodOf([playing({ id: SING, from: '2026-12-26' })], { from: '2026-12-26' })
    expect(all('2026-12-28', { method, past, ticks: ticksFrom(MONDAY, 'kkkk') })).toStrictEqual([])
    expect(seen('2026-12-28', 'kkkkk', { method, past })).toMatchObject({ state: 'won' })
    // Over on the last day of the method: missed, it stays
    const older = [challenge({ from: '2026-12-19' })]
    expect(all('2026-12-28', { method, past, challenges: older })[0]).toMatchObject({
      state: 'expired',
      over: '2026-12-25',
    })
    // Begun with the next one
    const next = [challenge({ action: SING, from: '2026-12-26' })]
    expect(all('2026-12-28', { method, past, challenges: next })[0]).toMatchObject({
      state: 'active',
      open: 5,
    })
  })

  test('says what the seven days before it were, when enough of them are known', () => {
    const ticks = ticksFrom('2026-12-14', 'k.k....')
    // Under way for three days, its action moved with it: as it was asked then
    expect(all('2026-12-24', { method: moved, ticks })[0]?.before).toStrictEqual({
      done: 2,
      due: 5,
    })
    // In bed on one of the two, which counts no more: one of the six others
    expect(all(MONDAY, { ticks }, resting('2026-12-16'))[0]?.before).toStrictEqual({
      done: 1,
      due: 4,
    })
    // Four days in bed or away: too few of the seven are known, the two done among them
    const four = daysIn({ from: '2026-12-17', to: '2026-12-20' })
    expect(all(MONDAY, { ticks }, resting(...four))[0]?.before).toBeNull()
    expect(all(MONDAY, { ticks }, away(...four))[0]?.before).toBeNull()
  })

  test('the latest first, each on its own days and its own times a week', () => {
    // Four times a week from the 21st, five before
    const method = methodOf([playing({ from: MONDAY, per_week: 4 })], {
      former: [{ ...playing(), until: '2026-12-20' }],
    })
    const challenges = [challenge({ id: PIANO, from: '2026-12-07' }), challenge()]
    const ticks = [...ticksFrom('2026-12-07', 'kkkk'), ...ticksFrom(MONDAY, 'kkkk')]
    expect(
      Arr.map(all('2026-12-24', { method, challenges, ticks }), ({ id, state, rate }) => ({
        id,
        state,
        rate,
      }))
    ).toStrictEqual([
      { id: TRIED, state: 'won', rate: { done: 4, due: 4 } },
      { id: PIANO, state: 'expired', rate: { done: 4, due: 5 } },
    ])
  })
})

describe('what was tried lately', () => {
  const lately = (today: string, extra: Partial<Goal>, more: Partial<Known> = {}) => {
    const challenges = [challenge()]
    const known = knownOn(today, more)
    return Arr.map(
      triedLately(challengesOf({ goal: pianoGoal({ challenges, ...extra }), known }), today),
      ({ lever }) => lever
    )
  }

  test('what is tried now, then for four weeks after it is over', () => {
    expect(lately('2026-12-23', {})).toStrictEqual(['move_slot'])
    // Over on Sunday the 27th
    expect(lately('2027-01-24', {})).toStrictEqual(['move_slot'])
    expect(lately('2027-01-25', {})).toStrictEqual([])
    // Won on the Friday, two days before
    const ticks = ticksFrom(MONDAY, 'kkkkk')
    expect(lately('2027-01-22', { ticks })).toStrictEqual(['move_slot'])
    expect(lately('2027-01-23', { ticks })).toStrictEqual([])
  })

  test('nothing of a week spent in bed', () => {
    const inBed = resting(...daysIn({ from: '2026-12-22', to: '2026-12-25' }))
    expect(lately('2026-12-28', {}, inBed)).toStrictEqual([])
  })
})

describe('a proposal accepted', () => {
  // Thursday the 24th of December, eight in the evening in Paris
  const AT = Date.parse('2026-12-24T19:00:00.000Z')
  const TODAY = '2026-12-24'
  const other = pianoGoal({ id: SING, title: 'Lire vingt livres', priority: 'focus' })
  const lever = (extra: Partial<Lever> = {}): Lever => ({
    kind: 'move_slot',
    action: PLAY,
    fact: 'Trois fois en 28 jours, tu as manqué de temps.',
    idea: 'Essaie après le déjeuner.',
    line: 'Garde 45 minutes, cinq fois cette semaine.',
    change: { of: 'action', to: { ...inputOf(playing()), cue: 'après le déjeuner' } },
    ...extra,
  })
  const started = (one: Lever, goals: ReadonlyArray<Goal> = [pianoGoal(), other]) =>
    startedChallenge(goals, PIANO, one, AT)

  test('changes the action as it said, and starts its seven days', () => {
    const { next, answer } = Result.getOrThrow(started(lever()))
    const begun = { id: instantOf(AT), action: PLAY, lever: 'move_slot', from: TODAY }
    expect(answer.challenges).toStrictEqual([{ ...begun, idea: 'Essaie après le déjeuner.' }])
    expect(answer.method).toStrictEqual(
      methodOf([playing({ from: TODAY, cue: 'après le déjeuner' })], {
        former: [{ ...playing(), until: '2026-12-23' }],
      })
    )
    expect(next).toStrictEqual([answer, other])
  })

  test('changes nothing else when there is nothing to change', () => {
    const { answer } = Result.getOrThrow(started(lever({ kind: 'use_short', change: null })))
    expect(answer.method).toStrictEqual(methodOf())
    expect(answer.challenges).toHaveLength(1)
  })

  test('keeps the other goal going, and tries it on this one', () => {
    const narrow = lever({
      kind: 'narrow_focus',
      change: { of: 'goal', id: SING, priority: 'maintain' },
    })
    const { next, answer } = Result.getOrThrow(started(narrow))
    expect(next).toStrictEqual([answer, { ...other, priority: 'maintain' }])
    expect(answer).toMatchObject({ id: PIANO, challenges: [{ lever: 'narrow_focus' }] })
    expect(answer.priority).toBeUndefined()
    // Gone since
    expect(Result.isFailure(started(narrow, [pianoGoal()]))).toBe(true)
  })

  test('beside the ones before it, with an id of its own', () => {
    const older = challenge({ id: instantOf(AT), from: '2026-11-02' })
    const { answer } = Result.getOrThrow(started(lever(), [pianoGoal({ challenges: [older] })]))
    expect(Arr.map(answer.challenges ?? [], ({ id }) => id)).toStrictEqual([
      instantOf(AT),
      instantOf(AT + 1),
    ])
  })
})

describe('a goal over some days', () => {
  // Twelve weeks, from Monday the 2nd of November to Sunday the 24th of January, read the day after
  const span = { from: '2026-11-02', to: '2027-01-24' }
  const OVER = '2027-01-25'
  // The times held in each week, from its Monday on
  const held = (counts: ReadonlyArray<number>, first = span.from, action = PLAY): Goal['ticks'] =>
    Arr.flatMap(counts, (count, week) =>
      Arr.flatMap(daysIn({ from: first, to: addDays(first, 6) }), (day, index) =>
        index < count ? [{ action, day: addDays(day, 7 * week) }] : []
      )
    )
  const fives = Arr.replicate(5, 12)
  const over = (goal: Partial<Goal>, more: Partial<Known> = {}, days = span) =>
    rateWithin({ goal: pianoGoal(goal), known: knownOn(OVER, more) }, days)

  test('is seven days after seven, no week making up for another, whenever it is read', () => {
    const ticks = held([5, 4, 4, 5, 3, 4, 5, 4, 3, 4, 4, 3])
    expect(over({ ticks })).toStrictEqual({ done: 48, due: 60 })
    expect(over({ ticks }, { today: '2028-01-25' })).toStrictEqual({ done: 48, due: 60 })
    expect(over({ ticks: held([7, 3]) })).toStrictEqual({ done: 8, due: 60 })
    expect(over({ method: null })).toStrictEqual({ done: 0, due: 0 })
  })

  test('asks nothing of a week away', () => {
    const week = daysIn({ from: '2026-12-21', to: '2026-12-27' })
    const ticks = held([5, 5, 5, 5, 5, 5, 5, 0, 5, 5, 5, 5])
    expect(over({ ticks }, away(...week))).toStrictEqual({ done: 55, due: 55 })
  })

  test('begins with the goal, and ends with it', () => {
    const from = '2026-11-16'
    const begun = { method: methodOf([playing({ from })], { from }), ticks: held(fives, from) }
    expect(over(begun)).toStrictEqual({ done: 50, due: 50 })
    const state = { kind: 'reached' as const, on: '2027-01-10' }
    expect(over({ ticks: held(Arr.take(fives, 10)), state })).toStrictEqual({ done: 50, due: 50 })
    // Closed since, it was open then
    const later = { kind: 'dropped' as const, on: '2027-02-01' }
    expect(over({ ticks: held(fives), state: later })).toStrictEqual({ done: 60, due: 60 })
  })

  test('the days left are a row of their own', () => {
    const thirty = { from: span.from, to: '2026-12-01' }
    expect(over({ ticks: held([5, 5, 5, 5, 2]) }, {}, thirty)).toStrictEqual({ done: 22, due: 22 })
    expect(over({ ticks: held([5, 5, 5, 5]) }, {}, thirty)).toStrictEqual({ done: 20, due: 21 })
  })

  test('method after method, each from its first day to its last', () => {
    // Replaced on Thursday the 17th of December: six weeks and three days, five weeks and four days
    const [until, from] = ['2026-12-16', '2026-12-17']
    const past = [{ ...methodOf(), until, ended: 'replaced' as const }]
    const method = methodOf([playing({ id: SING, from })], { from })
    const ticks = Arr.map(held(fives), (tick) =>
      tick.day < from ? tick : { ...tick, action: SING }
    )
    expect(over({ past, method, ticks })).toStrictEqual({ done: 60, due: 61 })
  })

  test('all the actions of a method together', () => {
    const method = methodOf([playing({ per_week: 7 }), playing({ id: SING })])
    const ticks = [...held(Arr.replicate(7, 12)), ...held(fives, span.from, SING)]
    expect(over({ method, ticks })).toStrictEqual({ done: 144, due: 144 })
  })
})

describe('a rhythm found again', () => {
  // A change on Thursday the 10th of December: the four weeks before it from the 12th of November, two
  // since, to Wednesday the 23rd
  const CHANGED = '2026-12-10'
  const TODAY = '2026-12-23'
  const BEFORE = 'kk..... kk.k... kk..... kk.....'
  const since = [challenge({ from: CHANGED })]
  const comeback = (written: string, extra: Partial<Goal> = {}, more: Partial<Known> = {}) =>
    comebackOf({
      goal: pianoGoal({
        challenges: since,
        ticks: ticksFrom('2026-11-12', written),
        ...extra,
      }),
      known: knownOn(TODAY, more),
    })
  const found = {
    since: CHANGED,
    on: '2026-12-23',
    before: { done: 9, due: 20 },
    weeks: [
      { done: 4, due: 5 },
      { done: 4, due: 5 },
    ],
  }

  test('two weeks in a row at 80 %, after four under half', () => {
    expect(comeback(`${BEFORE} kkkk... kkkk...`)).toStrictEqual(found)
    // Eight of ten over the two, but three of five in the second
    expect(comeback(`${BEFORE} kkkkk.. kkk....`)).toBeNull()
    // Nor while the second runs: four days of it done, today the fifth
    expect(comeback(`${BEFORE} kkkk... kkkk`, {}, { today: '2026-12-21' })).toBeNull()
    // Four times a week, 75 % is not enough
    const four = { method: methodOf([playing({ per_week: 4 })]) }
    const low = 'k...... kk..... kk..... kk.....'
    expect(comeback(`${low} kkkk... kkkk...`, four)).toMatchObject({ since: CHANGED })
    expect(comeback(`${low} kkk.... kkk....`, four)).toBeNull()
    // Ten of twenty is half
    expect(comeback('kk..... kk.k... kk.k... kk..... kkkk... kkkk...')).toBeNull()
  })

  test('since any change: another form, another method; none, nothing was found again', () => {
    const written = `${BEFORE} kkkk... kkkk...`
    const adapted = methodOf([playing({ from: CHANGED, cue: 'le soir' })], {
      former: [{ ...playing(), until: '2026-12-09' }],
    })
    expect(comeback(written, { challenges: [], method: adapted })).toStrictEqual(found)
    const other = {
      challenges: [],
      method: methodOf([playing({ id: SING, from: CHANGED })], { from: CHANGED }),
      ticks: [...ticksFrom('2026-11-12', BEFORE), ...ticksFrom(CHANGED, 'kkkk... kkkk...', SING)],
    }
    const until = '2026-12-09'
    const replaced = [{ ...methodOf(), until, ended: 'replaced' as const }]
    expect(comeback('', { ...other, past: replaced })).toStrictEqual(found)
    // Opened again after some time closed, the same method goes on
    const closed = [{ ...methodOf(), until, ended: 'closed' as const }]
    expect(comeback('', { ...other, past: closed })).toBeNull()
    expect(comeback(written, { challenges: [] })).toBeNull()
  })

  test('weeks nobody can tell are passed over, before and since', () => {
    const inBed = (from: string, days: number) =>
      resting(...Arr.makeBy(days, (n) => addDays(from, n)))
    // One in bed then a good one are not two in a row, whatever was done in bed; one between two good
    // ones breaks nothing
    expect(comeback(`${BEFORE} kkkk... kkkk...`, {}, inBed(CHANGED, 7))).toBeNull()
    const earlier = '2026-12-03'
    const three = {
      challenges: [challenge({ from: earlier })],
      ticks: ticksFrom('2026-11-05', `${BEFORE} kkkk... ....... kkkk...`),
    }
    expect(comeback('', three)).toBeNull()
    expect(comeback('', three, inBed(CHANGED, 7))).toMatchObject({ since: earlier, on: TODAY })
    // Two of the four before are enough, one is not
    const good = 'kkkk... kkkk...'
    expect(
      comeback(`....... ....... kk..... kk..... ${good}`, {}, inBed('2026-11-12', 14))?.before
    ).toStrictEqual({ done: 4, due: 10 })
    expect(
      comeback(`....... ....... ....... kk..... ${good}`, {}, inBed('2026-11-12', 21))
    ).toBeNull()
  })

  test('the day of the change is one of its first week, under what was asked that morning', () => {
    // Four times a week, nothing on the day another cue was chosen
    const method = methodOf([playing({ per_week: 4, from: CHANGED, cue: 'le soir' })], {
      former: [{ ...playing({ per_week: 4 }), until: '2026-12-09' }],
    })
    const low = 'k...... k...... k...... k......'
    const four = { done: 4, due: 4 }
    expect(comeback(`${low} .kkk... kkkk...`, { challenges: [], method })).toBeNull()
    expect(comeback(`${low} .kkkk.. kkkk...`, { challenges: [], method })).toMatchObject({
      weeks: [four, four],
    })
  })

  test('a week cut by another method and short of it tells nothing, before a change either', () => {
    // Replaced on Monday the 7th, in the week to the 9th
    const from = '2026-12-07'
    const until = '2026-12-06'
    const past = [{ ...methodOf([playing({ id: SING })]), until, ended: 'replaced' as const }]
    const ticks = [
      ...ticksFrom('2026-11-12', 'kk..... kk..... kk..... kkk....', SING),
      ...ticksFrom('2026-12-08', 'kk kkkk... kkkk...'),
    ]
    const method = methodOf([playing({ from })], { from })
    expect(comeback('', { past, method, ticks })?.before).toStrictEqual({ done: 6, due: 15 })
    // Three times of five every week, those of the week it was replaced on a Tuesday too: never lost
    const steady = {
      challenges: [challenge({ from: '2026-12-07' })],
      past: [{ ...methodOf([playing({ id: SING })]), until: '2026-11-16', ended: 'replaced' }],
      method: methodOf([playing({ from: '2026-11-17' })], { from: '2026-11-17' }),
      ticks: [
        ...ticksFrom('2026-10-05', 'kkk.... kkk.... kkk.... kkk.... kkk.... kkk....', SING),
        ...ticksFrom('2026-11-17', 'kkk... kkk.... kkk.... kkkk... kkkk...'),
      ],
    } as const
    expect(comeback('', steady)).toBeNull()
  })

  test('the weeks before are read as those after, one the goal was closed in from four days on', () => {
    // Begun on Monday the 2nd of November, once a week; opened again on the 16th, with a challenge
    const [began, from] = ['2026-11-02', '2026-11-16']
    const opened = (until: string) =>
      comeback('', {
        challenges: [challenge({ from })],
        past: [
          { ...methodOf([playing({ from: began })], { from: began }), until, ended: 'closed' },
        ],
        method: methodOf([playing({ id: SING, from })], { from }),
        ticks: [
          ...ticksFrom(began, 'k...... k......'),
          ...ticksFrom(from, 'kkkk... kkkk...', SING),
        ],
      })
    const found = { since: from, on: '2026-11-29' }
    expect(opened('2026-11-15')).toMatchObject({ ...found, before: { done: 2, due: 10 } })
    // Four days of the second, three times due; three say too little, and one week alone tells nothing
    expect(opened('2026-11-12')).toMatchObject({ ...found, before: { done: 2, due: 8 } })
    expect(opened('2026-11-11')).toBeNull()
  })

  test('the first two in a row that hold, of the latest change that tells', () => {
    const first = '2026-11-26'
    const challenges = [challenge({ from: first })]
    // Two weeks before it, then good, bad, good, good
    const written = 'kk..... kk..... kkkk... kk..... kkkk... kkkk...'
    expect(comeback(written, { challenges })).toMatchObject({ since: first, on: TODAY })
    // Begun on the 10th: the weeks before it held ten of twenty, which tells nothing
    expect(comeback(written, { challenges: [...challenges, ...since] })?.since).toBe(first)
    // Begun on the 3rd: eight of twenty, the first of these weeks without a day done
    const later = [...challenges, challenge({ from: '2026-12-03' }), ...since]
    expect(comeback(written, { challenges: later })).toMatchObject({
      since: '2026-12-03',
      before: { done: 8, due: 20 },
    })
  })

  test('not over weeks the goal was closed for', () => {
    // A week held, closed on its last day; two weeks later, one held again
    const [until, from] = ['2026-11-25', '2026-12-10']
    const goal = {
      challenges: [challenge({ from: '2026-11-19' })],
      past: [{ ...methodOf([playing({ from: '2026-10-05' })]), until, ended: 'closed' as const }],
      method: methodOf([playing({ id: SING, from })], { from }),
      ticks: [...ticksFrom('2026-10-22', `${BEFORE} kkkk...`), ...ticksFrom(from, 'kkkk...', SING)],
    }
    expect(comeback('', goal)).toBeNull()
    // Held once more, those are two
    const twice = [...goal.ticks, ...ticksFrom('2026-12-17', 'kkkk...', SING)]
    expect(comeback('', { ...goal, ticks: twice })).toMatchObject({ on: TODAY })
  })

  test('all the actions of the goal together', () => {
    const method = methodOf([playing(), playing({ id: SING, per_week: 2, dose: null })])
    const ticks = [
      ...ticksFrom('2026-11-12', `${BEFORE} kkkk... kkkkk..`),
      // Never before, both times since
      ...ticksFrom(CHANGED, 'k.k.... k.k....', SING),
    ]
    expect(comeback('', { method, ticks })).toMatchObject({
      before: { done: 9, due: 28 },
      weeks: [
        { done: 6, due: 7 },
        { done: 7, due: 7 },
      ],
    })
  })
})
