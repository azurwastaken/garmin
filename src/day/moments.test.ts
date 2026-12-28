import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { InstantSchema, instantOf } from '../caffeine/intake.ts'
import type { Thing } from '../memory/thing.ts'
import { AppRoute } from '../ui/routes.ts'

import { momentsOf, nowOf } from './moments.ts'
import type { Candidate, MomentsInput } from './moments.ts'
import { DAY, activity, at } from './testing.ts'
import { dayMinute } from './words.ts'

const GOAL = InstantSchema.make('2026-12-01T08:00:00.000Z')
const WALK = InstantSchema.make('2026-12-01T08:00:00.001Z')
const SLEEP = InstantSchema.make('2026-12-01T08:00:00.002Z')

const c = (id: string, kind: Candidate['kind'], extra: Partial<Candidate> = {}): Candidate => ({
  id,
  kind,
  clock: null,
  state: 'ahead',
  open: false,
  ...extra,
})

const thingAt = (clock: string, state: Candidate['state'] = 'ahead') =>
  c(`thing ${clock}`, 'thing', { clock, state })
const bed = c('bed', 'bed', { clock: '23:10' })
const session = c('session', 'session', { open: true })
const rested = c('rested', 'session', { open: false })
const lunch = c('lunch', 'meal', { clock: '12:30', open: true })
const dinnerLater = c('dinner', 'meal', { clock: '20:00', open: false })
const late = c('late', 'thing', { state: 'late' })
const action = c('action', 'action')
const ticked = c('ticked', 'action', { state: 'done' })

// [what is on the day, the clock, the one that is now]
const NOW: ReadonlyArray<readonly [string, ReadonlyArray<Candidate>, string, string | null]> = [
  ['nothing left', [], '10:00', null],
  ['an action ticked is nothing left', [ticked], '10:00', null],
  [
    'a thing whose hour comes within 30 minutes',
    [session, thingAt('10:25')],
    '10:00',
    'thing 10:25',
  ],
  ['a thing 31 minutes away waits', [session, thingAt('10:31')], '10:00', 'session'],
  [
    'a thing whose hour passed less than two hours ago',
    [session, thingAt('08:30', 'late')],
    '10:00',
    'thing 08:30',
  ],
  [
    'a thing past by more than two hours is a late one',
    [action, thingAt('07:50', 'late')],
    '10:00',
    'thing 07:50',
  ],
  ['a thing done is never now', [session, thingAt('10:10', 'done')], '10:00', 'session'],
  ['bed from ninety minutes before', [session, bed], '21:40', 'bed'],
  ['bed not before', [bed, action], '21:30', 'action'],
  ['bed past midnight', [bed, late], '00:40', 'bed'],
  ['bed is no matter in the morning', [bed, action], '07:00', 'action'],
  ['a thing near wins over bed', [bed, thingAt('22:30')], '22:00', 'thing 22:30'],
  ['the session before the meal', [lunch, session], '12:40', 'session'],
  ['no session to start after 20:00', [session, action], '20:05', 'action'],
  ['a session the morning rests is not to do', [rested, lunch], '12:40', 'lunch'],
  ['the meal whose window it is', [late, lunch, action], '12:40', 'lunch'],
  ['a later meal is not now', [dinnerLater, action], '16:00', 'action'],
  ['a late thing before an action', [action, late], '10:00', 'late'],
  ['an action not ticked', [ticked, action], '10:00', 'action'],
]

describe('the moment that is now', () => {
  test.for(NOW)('%s', ([, candidates, clock, expected]) => {
    expect(nowOf(candidates, dayMinute(clock))).toBe(expected)
  })
})

const thing = (id: number, text: string, due: Thing['due'], done: string | null = null): Thing => ({
  id: instantOf(at('06:00', '2026-12-01') + id),
  text,
  due,
  done: done === null ? null : instantOf(at(done)),
})

const input = (clock: string, extra: Partial<MomentsInput> = {}): MomentsInput => ({
  at: at(clock),
  wake: { clock: '06:51', sleep_s: 26_460 },
  activities: [],
  sessions: [],
  meals: [],
  coffees: [],
  last_coffee: null,
  things: [],
  actions: [],
  weigh: false,
  bed: { clock: '23:10', wake: '07:10' },
  dinner_by: null,
  ...extra,
})

const brief = (moments: ReturnType<typeof momentsOf>['moments']) =>
  Arr.map(moments, (moment) => `${moment.clock ?? '–'} ${moment.title} (${moment.state})`)

describe('the moments', () => {
  test('puts the day in order, the hour past midnight after the evening', () => {
    const { moments, anytime } = momentsOf(
      input('13:05', {
        activities: [activity(7, '07:30', { name: 'Footing', minutes: 45, elapsed_minutes: 48 })],
        meals: [{ meal: 'breakfast', clock: '08:15', kcal: 320, protein_g: 17 }],
        coffees: [{ time: instantOf(at('08:20')), clock: '08:20', kind: 'filter', mg: 95 }],
        last_coffee: '14:10',
        bed: { clock: '00:15', wake: '07:15' },
      })
    )
    expect(brief(moments)).toStrictEqual([
      '06:51 Réveil (done)',
      '07:30 Footing (done)',
      '08:15 Petit-déjeuner (done)',
      '08:20 Café (done)',
      '12:30 Déjeuner (now)',
      '14:10 Dernier café (ahead)',
      '00:15 Dormir (ahead)',
    ])
    expect(anytime).toStrictEqual([])
    expect(moments[1]).toMatchObject({
      id: 'activity:7',
      kind: 'activity',
      minutes: 48,
      place: 'sport',
      sport: 'running',
      detail: '45 min, 8,2 km',
      href: '/activities/7',
      tick: null,
    })
    expect(moments[2]).toMatchObject({ detail: '320 kcal, 17 g de protéines', place: 'meals' })
    expect(moments[3]).toMatchObject({ id: `coffee:${instantOf(at('08:20'))}`, detail: '95 mg' })
    expect(moments[6]).toMatchObject({ detail: 'lever à 07:15', place: 'health' })
    expect(moments[0]).toMatchObject({ detail: '7 h 21 de sommeil', place: 'health' })
  })

  test('keeps a wake and a run before 05:00 first, at their hour, as the band does', () => {
    const { moments } = momentsOf(
      input('10:00', {
        wake: { clock: '04:30', sleep_s: 21_600 },
        activities: [activity(7, '04:45', { name: 'Footing' })],
        meals: [{ meal: 'breakfast', clock: '08:10', kcal: 320, protein_g: 17 }],
      })
    )
    expect(brief(moments)).toStrictEqual([
      '04:30 Réveil (done)',
      '04:45 Footing (done)',
      '08:10 Petit-déjeuner (done)',
      '12:30 Déjeuner (ahead)',
      '23:10 Dormir (ahead)',
    ])
  })

  test('asks for the next main meal, never a snack, none at night or once a later one is noted', () => {
    const titles = (clock: string, meals: MomentsInput['meals'] = []) =>
      Arr.map(
        Arr.filter(momentsOf(input(clock, { meals })).moments, (moment) => moment.kind === 'meal'),
        (moment) => `${moment.title} ${moment.detail ?? ''} ${moment.state}`
      )
    expect(titles('07:00')).toStrictEqual(['Petit-déjeuner À noter now'])
    expect(titles('16:00')).toStrictEqual(['Dîner À noter ahead'])
    expect(titles('23:30')).toStrictEqual([])
    expect(
      titles('09:00', [{ meal: 'lunch', clock: '08:50', kcal: 500, protein_g: 30 }])
    ).toStrictEqual(['Déjeuner 500 kcal, 30 g de protéines done', 'Dîner À noter ahead'])
    expect(titles('09:00', null)).toStrictEqual([])
  })

  test('keeps the things of the day, the late ones first in anytime, the done ones ticked', () => {
    const { moments, anytime } = momentsOf(
      input('10:00', {
        bed: null,
        meals: null,
        things: [
          thing(1, 'Rappeler le garage', { day: DAY, clock: '09:00' }),
          thing(2, 'Payer la cantine', { day: '2026-12-05', clock: null }),
          thing(3, 'Acheter du pain', { day: DAY, clock: null }),
          thing(4, 'Poster la lettre', { day: DAY, clock: '08:00' }, '08:05'),
          thing(5, 'Dentiste', { day: '2026-12-09', clock: '10:00' }),
          thing(6, 'Lire', null),
        ],
        actions: [
          {
            goal: GOAL,
            action: WALK,
            text: 'Marcher 20 min',
            detail: 'après le déjeuner',
            done: false,
            by_hand: true,
            dose: null,
          },
          {
            goal: GOAL,
            action: SLEEP,
            text: 'Dormir 7 h',
            detail: 'le soir',
            done: true,
            by_hand: false,
            dose: null,
          },
        ],
        sessions: [
          {
            id: '1',
            name: 'Footing 45’',
            sport: 'running',
            minutes: 45,
            decided: 'Fais la séance prévue',
            href: null,
            rest: false,
          },
        ],
        weigh: true,
      })
    )
    expect(brief(moments)).toStrictEqual([
      '06:51 Réveil (done)',
      '08:00 Poster la lettre (done)',
      '09:00 Rappeler le garage (now)',
    ])
    expect(brief(anytime)).toStrictEqual([
      '– Payer la cantine (late)',
      '– Footing 45’ (ahead)',
      '– Acheter du pain (ahead)',
      '– Marcher 20 min (ahead)',
      '– Dormir 7 h (done)',
      '– Se peser (ahead)',
    ])
    expect(moments[2]?.tick).toStrictEqual({ of: 'thing', id: thing(1, '', null).id })
    expect(anytime[3]).toMatchObject({
      id: `action:${GOAL}:${WALK}`,
      detail: 'après le déjeuner',
      place: 'ahead',
      href: AppRoute.Goals.href({ search: { goal: GOAL } }),
      tick: { of: 'action', goal: GOAL, action: WALK, dose: null },
    })
    expect(anytime[4]?.tick).toBeNull()
    expect(anytime[1]).toMatchObject({ minutes: 45, sport: 'running', place: 'sport' })
  })

  test('marks a session left after 20:00 missed, and keeps one moment now at most', () => {
    const day = momentsOf(
      input('20:30', {
        sessions: [
          {
            id: '1',
            name: 'Footing 45’',
            sport: 'running',
            minutes: 45,
            decided: 'Fais la séance prévue',
            href: null,
            rest: false,
          },
        ],
      })
    )
    const all = [...day.moments, ...day.anytime]
    expect(Arr.filter(all, (moment) => moment.state === 'now')).toHaveLength(1)
    expect(day.anytime[0]?.state).toBe('missed')
  })

  test('from 18:00, a session that is not now is not done; one that is now stays now', () => {
    const footing = {
      id: '1',
      name: 'Footing 45’',
      sport: 'running',
      minutes: 45,
      decided: 'Fais la séance prévue',
      href: null,
      rest: false,
    }
    const chicken = {
      id: instantOf(at('06:00', '2026-12-01')),
      text: 'Sortir le poulet',
      due: { day: DAY, clock: '19:00' },
      done: null,
    }
    expect(momentsOf(input('18:30', { sessions: [footing] })).anytime[0]?.state).toBe('now')
    expect(
      momentsOf(input('18:30', { sessions: [footing], things: [chicken] })).anytime[0]?.state
    ).toBe('missed')
    expect(
      momentsOf(
        input('17:30', {
          sessions: [footing],
          things: [{ ...chicken, due: { day: DAY, clock: '17:45' } }],
        })
      ).anytime[0]?.state
    ).toBe('ahead')
    // A session the morning rests is not one missed
    expect(
      momentsOf(input('18:30', { sessions: [{ ...footing, rest: true }] })).anytime[0]?.state
    ).toBe('ahead')
  })

  test('with two sessions left, the second waits for the first, then both are not done', () => {
    const one = {
      id: '1',
      name: 'Footing 45’',
      sport: 'running',
      minutes: 45,
      decided: null,
      href: null,
      rest: false,
    }
    const states = (clock: string) =>
      Arr.map(
        momentsOf(input(clock, { sessions: [one, { ...one, id: '2', name: 'Renfo A' }] })).anytime,
        (moment) => moment.state
      )
    expect(states('18:30')).toStrictEqual(['now', 'ahead'])
    expect(states('20:30')).toStrictEqual(['missed', 'missed'])
  })

  test('puts the dinner still to note at the sleep plan’s hour when it is before the usual one', () => {
    const dinner = (dinner_by: string | null) =>
      Arr.findFirst(
        momentsOf(input('17:00', { dinner_by })).moments,
        (moment) => moment.id === 'meal:dinner'
      )
    expect(dinner('19:15')).toMatchObject({
      value: { clock: '19:15', detail: 'À finir avant, pour bien dormir' },
    })
    expect(dinner('21:10')).toMatchObject({ value: { clock: '20:00', detail: 'À noter' } })
    expect(dinner(null)).toMatchObject({ value: { clock: '20:00', detail: 'À noter' } })
  })

  test('says an activity of an hour and more in hours, as the brief does', () => {
    const { moments } = momentsOf(
      input('20:00', { activities: [activity(1, '12:15', { minutes: 124, km: 61 })] })
    )
    expect(moments[1]).toMatchObject({ id: 'activity:1', detail: '2 h 04, 61 km' })
  })

  test('keeps the session of the day that begins ahead after midnight', () => {
    const footing = {
      id: '1',
      name: 'Footing 45’',
      sport: 'running',
      minutes: 45,
      decided: 'Fais la séance prévue',
      href: null,
      rest: false,
    }
    expect(momentsOf(input('00:30', { sessions: [footing] })).anytime[0]?.state).toBe('ahead')
    expect(momentsOf(input('23:30', { sessions: [footing] })).anytime[0]?.state).toBe('missed')
  })

  test('gives the same ids from one read to the next', () => {
    const one = momentsOf(input('09:00', { activities: [activity(3, '07:00')] }))
    const two = momentsOf(input('09:20', { activities: [activity(3, '07:00')] }))
    expect(Arr.map(one.moments, (moment) => moment.id)).toStrictEqual(
      Arr.map(two.moments, (moment) => moment.id)
    )
  })
})
