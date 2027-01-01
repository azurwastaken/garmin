import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { activity, at, DAY, dayInput, raceOn, readings, session } from '../day/testing.ts'
import type { Situation } from '../day/testing.ts'
import { dayViewOf } from '../day/view.ts'
import { addDays } from '../days.ts'
import type { Known } from '../goals/adherence.ts'
import type { Goal } from '../goals/goal.ts'
import { goalViews } from '../goals/plans.ts'
import { knownOn, methodOf, pianoGoal, playing, SING, ticksFrom } from '../goals/testing.ts'

import { eventsOf } from './events.ts'
import type { CoachEvent, CoachFacts } from './events.ts'

// What is worth a word, at the clock of a day of the week of Monday the 7th of December 2026

const MONDAY = DAY
const TUESDAY = addDays(DAY, 1)
const WEDNESDAY = addDays(DAY, 2)
const THURSDAY = addDays(DAY, 3)
const SATURDAY = addDays(DAY, 5)
const SUNDAY = addDays(DAY, 6)

interface Seen {
  readonly day?: string
  readonly goals?: ReadonlyArray<Goal>
  readonly known?: Partial<Known>
  readonly situation?: Partial<Situation>
}
const factsAt = (
  clock: string,
  { day = MONDAY, goals = [], known = {}, situation = {} }: Seen = {}
): CoachFacts => ({
  ...dayInput({ clock, ...situation }),
  at: at(clock, day),
  goals: goalViews(goals, () => knownOn(day, known)),
})
const wordOf = (event: CoachEvent) => {
  switch (event.reason) {
    case 'morning': {
      const beside = event.alone ? '' : ', beside another'
      return `morning: ${event.light}, ${event.session.name}, ${event.move_to ?? 'no day'}${beside}`
    }
    case 'priority': {
      const { action, left, rate } = event
      return `priority: ${action.text}, ${rate.done} of ${rate.due}, ${left} left`
    }
    case 'evening': {
      return `evening: ${Arr.join(event.actions, ', ')}`
    }
  }
}
const said = (clock: string, seen: Seen = {}) => Arr.map(eventsOf(factsAt(clock, seen)), wordOf)

const ILL = [{ from: DAY, kind: 'ill' as const, note: '' }]
const HURT = [{ from: DAY, kind: 'injured' as const, note: '' }]
const AWAY = [{ from: DAY, kind: 'travel' as const, note: '' }]

describe('the morning’s', () => {
  const HARD = session('Seuil 3×10', {
    kind: 'quality',
    minutes: 50,
    steps: 'warmup 15:00\n3× [interval 10:00 HR zone 4]',
  })
  const RENFO = session('Renfo A', { sport: 'strength_training', kind: 'strength', minutes: 40 })
  const EASY = session('Footing')
  const ORANGE = readings({ hrv: 31 })
  const RED = readings({ hrv: 31, resting_hr: 62 })
  const PROPOSAL = {
    strength: {
      from: 'proposal' as const,
      title: 'Renfo A',
      exercises: [],
      flags: 0,
      moves: [],
      session: 'A',
      place: null,
      min_days_apart: 2,
    },
  }
  const on = (clock: string, situation: Partial<Situation>) => said(clock, { situation })

  test.for<[string, Partial<Situation>, ReadonlyArray<string>]>([
    [
      'orange, a hard session',
      { readings: ORANGE, planned: [HARD] },
      ['morning: orange, Seuil 3×10, no day'],
    ],
    [
      'orange, strength',
      { readings: ORANGE, planned: [RENFO] },
      ['morning: orange, Renfo A, no day'],
    ],
    // Kept as planned by the morning's own decision
    ['orange, an easy run', { readings: ORANGE, planned: [EASY] }, []],
    [
      'orange, an easy run then strength',
      { readings: ORANGE, planned: [EASY, RENFO] },
      ['morning: orange, Renfo A, no day, beside another'],
    ],
    [
      'red, a hard session',
      { readings: RED, planned: [HARD] },
      [`morning: red, Seuil 3×10, ${TUESDAY}`],
    ],
    ['red, an easy run', { readings: RED, planned: [EASY] }, ['morning: red, Footing, no day']],
    // In the calendar's order, a day for each
    [
      'red, a hard session then strength',
      { readings: RED, planned: [HARD, RENFO] },
      [
        `morning: red, Seuil 3×10, ${TUESDAY}, beside another`,
        `morning: red, Renfo A, ${WEDNESDAY}, beside another`,
      ],
    ],
    [
      'red, a hard session beside the programme’s own',
      { readings: RED, planned: [HARD], morning: PROPOSAL },
      [`morning: red, Seuil 3×10, ${TUESDAY}, beside another`],
    ],
    [
      'red, a hard session once the strength is done',
      {
        readings: RED,
        planned: [RENFO, HARD],
        activities: [activity(1, '07:00', { sport: 'strength_training', minutes: 40 })],
      },
      [`morning: red, Seuil 3×10, ${TUESDAY}`],
    ],
    [
      'red, no day free for it',
      {
        readings: RED,
        planned: [HARD, ...Arr.makeBy(8, (n) => session('Footing', { day: addDays(DAY, n + 1) }))],
      },
      ['morning: red, Seuil 3×10, no day'],
    ],
    ['green', { planned: [HARD] }, []],
    ['green, an injury holding the run back', { planned: [HARD], statuses: HURT }, []],
    ['no verdict yet', { readings: readings(null), planned: [HARD] }, []],
    ['the part « Aujourd’hui » off', { readings: RED, planned: [HARD], today_on: false }, []],
    ['in bed', { readings: RED, planned: [HARD], statuses: ILL }, []],
    ['nothing planned', { readings: RED }, []],
    ['the programme’s own session, in no calendar yet', { readings: RED, morning: PROPOSAL }, []],
    [
      'its session done',
      {
        readings: RED,
        planned: [HARD],
        activities: [activity(1, '07:00', { minutes: 50, z45_minutes: 20 })],
      },
      [],
    ],
  ])('%s', ([, situation, expected]) => {
    expect(on('08:00', situation)).toStrictEqual(expected)
  })

  test('until 20:00', () => {
    const planned = { readings: RED, planned: [EASY] }
    expect(on('19:59', planned)).toStrictEqual(['morning: red, Footing, no day'])
    expect(on('20:00', planned)).toStrictEqual([])
  })

  test('never on the day of a race, whose own plan is the decision', () => {
    const with_ = (date: string) => ({ readings: RED, planned: [HARD], races: [raceOn(date)] })
    expect(on('07:34', with_(MONDAY))).toStrictEqual([])
    expect(on('07:34', with_(TUESDAY))).toHaveLength(1)
    expect(on('07:34', with_(addDays(DAY, -1)))).toHaveLength(1)
    // The part « Courses » off
    expect(on('07:34', { readings: RED, planned: [HARD], races: null })).toHaveLength(1)
  })
})

const focus = (ticks: string, extra: Partial<Goal> = {}) =>
  pianoGoal({ priority: 'focus', ticks: ticksFrom(DAY, ticks), ...extra })
const cued = (cue: string) => methodOf([playing({ cue })])
const times = (per_week: number) => methodOf([playing({ per_week })])

describe('the goal’s in front', () => {
  test.for<[string, string, string, Goal, ReadonlyArray<string>]>([
    ['Tuesday, one missed: six days left for five', TUESDAY, '11:00', focus('.'), []],
    ['Wednesday, two missed, the coffee’s moment not over', WEDNESDAY, '10:59', focus('..'), []],
    ['Wednesday', WEDNESDAY, '11:00', focus('..'), ['priority: Jouer, 0 of 5, 5 left']],
    ['Thursday, three missed: lost', THURSDAY, '11:00', focus('...'), []],
    ['Saturday', SATURDAY, '11:00', focus('kk.k.'), ['priority: Jouer, 3 of 5, 2 left']],
    ['Sunday', SUNDAY, '11:00', focus('kk.k.k'), ['priority: Jouer, 4 of 5, 1 left']],
    ['Sunday, done', SUNDAY, '11:00', focus('kk.k.kk'), []],
    [
      'seven a week: lost at its first miss',
      TUESDAY,
      '11:00',
      focus('.', { method: times(7) }),
      [],
    ],
    ['seven a week, none missed', TUESDAY, '11:00', focus('k', { method: times(7) }), []],
    [
      'six a week, one missed',
      TUESDAY,
      '11:00',
      focus('.', { method: times(6) }),
      ['priority: Jouer, 0 of 6, 6 left'],
    ],
    [
      'once a week, on the last day',
      SUNDAY,
      '11:00',
      focus('......', { method: times(1) }),
      ['priority: Jouer, 0 of 1, 1 left'],
    ],
    ['a clock said', SATURDAY, '20:30', focus('kk.k.', { method: cued('à 21 h') }), []],
    ['only kept going', SATURDAY, '11:00', focus('kk.k.', { priority: 'maintain' }), []],
    ['in no order', SATURDAY, '11:00', pianoGoal({ ticks: ticksFrom(DAY, 'kk.k.') }), []],
    ['closed', SATURDAY, '11:00', focus('kk.k.', { state: { kind: 'dropped', on: SATURDAY } }), []],
  ])('%s', ([, day, clock, goal, expected]) => {
    expect(said(clock, { day, goals: [goal] })).toStrictEqual(expected)
  })

  test('too little of a dose does not save the day', () => {
    const ticks = [...ticksFrom(DAY, 'kk.k.'), { action: playing().id, day: SATURDAY, amount: 5 }]
    const goals = [focus('', { ticks })]
    expect(said('11:00', { day: SATURDAY, goals })).toStrictEqual([
      'priority: Jouer, 3 of 5, 2 left',
    ])
  })

  test('asks less of a week begun in bed, nothing of one hardly known', () => {
    const after = (count: number, ticks: string) =>
      said('11:00', {
        day: SATURDAY,
        goals: [focus(ticks)],
        known: { resting: new Set(Arr.makeBy(count, (n) => addDays(DAY, n))) },
      })
    expect(after(3, '....k')).toStrictEqual(['priority: Jouer, 1 of 3, 2 left'])
    expect(after(4, '.....')).toStrictEqual([])
  })

  test('is the first’s, as created, of what is ticked by hand', () => {
    const read = pianoGoal({
      id: SING,
      title: 'Lire',
      priority: 'focus',
      method: methodOf([playing({ id: SING, text: 'Lire' })]),
      ticks: Arr.map(ticksFrom(DAY, 'kk.k.'), (tick) => ({ ...tick, action: SING })),
    })
    const on = (goals: ReadonlyArray<Goal>) => said('11:00', { day: SATURDAY, goals })
    expect(on([focus('kk.k.'), read])).toStrictEqual(['priority: Jouer, 3 of 5, 2 left'])
    expect(on([focus('kkkkk'), read])).toStrictEqual(['priority: Lire, 3 of 5, 2 left'])
    expect(
      eventsOf(factsAt('11:00', { day: SATURDAY, goals: [focus('kkkkk'), read] }))
    ).toMatchObject([{ goal: SING }])
    const steps = playing({ check: { metric: 'steps', at_least: 8000 }, dose: null })
    const facts = new Map([
      ['steps', new Map(Arr.makeBy(5, (n) => [addDays(DAY, n), 100]))],
    ] as const)
    expect(
      said('11:00', {
        day: SATURDAY,
        goals: [focus('', { method: methodOf([{ ...steps, per_week: 2 }]) })],
        known: { facts },
      })
    ).toStrictEqual([])
  })
})

describe('the evening’s', () => {
  const PAGES = instantOf(Date.parse('2026-10-05T08:00:00.009Z'))
  // « Jouer » after the coffee, « Chanter » after dinner; « Lire dix pages » as said
  const three = (cue: string, extra: Partial<Goal> = {}) => [
    pianoGoal({
      method: methodOf([
        playing(),
        playing({ id: SING, text: 'Chanter', dose: null, cue: 'après le dîner' }),
      ]),
      ...extra,
    }),
    pianoGoal({
      id: PAGES,
      title: 'Lire',
      method: methodOf([playing({ id: PAGES, text: 'Lire dix pages', dose: null, cue })]),
    }),
  ]
  const ALL = ['evening: Jouer, Chanter, Lire dix pages']

  test('from 20:00, while something is left', () => {
    expect(said('19:59', { goals: [pianoGoal()] })).toStrictEqual([])
    expect(said('20:00', { goals: [pianoGoal()] })).toStrictEqual(['evening: Jouer'])
    expect(said('20:00', { goals: [pianoGoal({ ticks: ticksFrom(DAY, 'k') })] })).toStrictEqual([])
    const held = pianoGoal({ ticks: ticksFrom(DAY, 'kkkkk') })
    expect(said('20:00', { day: SATURDAY, goals: [held] })).toStrictEqual([])
  })

  test('is set off by one whose moment is over, and says all that is left', () => {
    expect(said('20:00', { goals: [pianoGoal({ method: cued('à 21 h') })] })).toStrictEqual([])
    expect(said('21:00', { goals: [pianoGoal({ method: cued('à 21 h') })] })).toHaveLength(1)
    expect(said('20:10', { goals: three('à 22 h') })).toStrictEqual(ALL)
    expect(said('21:55', { goals: three('à 22 h') })).toStrictEqual(ALL)
  })

  test('is not set off by what a hurt body is not asked, which it still counts', () => {
    const hurt = (clock: string, cue: string) =>
      said(clock, {
        goals: three(cue, { needs_body: true }),
        situation: { statuses: HURT },
      })
    expect(hurt('21:55', 'à 22 h')).toStrictEqual([])
    expect(hurt('22:00', 'à 22 h')).toStrictEqual(ALL)
    expect(hurt('20:10', 'après le dîner')).toStrictEqual(ALL)
    // Nor is the goal's, in front
    const goals = [focus('kk.k.', { needs_body: true })]
    const on = (statuses: Situation['statuses'] = []) =>
      said('11:00', { day: SATURDAY, goals, situation: { statuses } })
    expect(on()).toHaveLength(1)
    expect(on(HURT)).toStrictEqual([])
  })

  test('nor said in bed, nor of a goal closed', () => {
    const goals = [pianoGoal()]
    expect(said('20:00', { goals, situation: { statuses: ILL } })).toStrictEqual([])
    // A trip silences nothing
    expect(said('20:00', { goals, situation: { statuses: AWAY } })).toHaveLength(1)
    const closed = pianoGoal({ state: { kind: 'dropped', on: DAY } })
    expect(said('20:00', { goals: [closed] })).toStrictEqual([])
    expect(eventsOf({ ...factsAt('20:00'), goals: null })).toStrictEqual([])
  })

  test('comes after the goal’s, both true', () => {
    expect(said('20:00', { day: SATURDAY, goals: [focus('kk.k.')] })).toStrictEqual([
      'priority: Jouer, 3 of 5, 2 left',
      'evening: Jouer',
    ])
  })
})

// Every way to fill the days gone by of a week, at one to seven times a week, seen on each day of it
const WEEKS = Arr.flatMap(Arr.range(1, 7), (per) =>
  Arr.flatMap(Arr.range(0, 6), (gone) =>
    Arr.makeBy(2 ** gone, (nth) => {
      const kept = Arr.makeBy(gone, (n) => Math.floor(nth / 2 ** n) % 2 === 1)
      return { per, gone, done: Arr.filter(kept, (one) => one).length, kept }
    })
  )
)

describe('every week there can be', () => {
  const PAGES = instantOf(Date.parse('2026-10-05T08:00:00.009Z'))
  const goalsOf = ({ per, kept }: (typeof WEEKS)[number]) => [
    focus(
      Arr.join(
        Arr.map(kept, (one) => (one ? 'k' : '.')),
        ''
      ),
      {
        method: times(per),
        needs_body: true,
      }
    ),
    pianoGoal({
      id: PAGES,
      title: 'Lire',
      method: methodOf([playing({ id: PAGES, text: 'Lire', dose: null, cue: 'à 22 h' })]),
    }),
  ]

  test('is at risk when a day went by undone and each day left is needed', () => {
    const wrong = Arr.filter(WEEKS, (week) => {
      const { per, gone, done } = week
      const isAtRisk = done < per && gone > done && done + 7 - gone === per
      const events = eventsOf(factsAt('12:00', { day: addDays(DAY, gone), goals: goalsOf(week) }))
      return Arr.some(events, ({ reason }) => reason === 'priority') !== isAtRisk
    })
    expect(WEEKS).toHaveLength(889)
    expect(wrong).toStrictEqual([])
  })

  test.for([
    { name: 'well', statuses: [] },
    { name: 'hurt', statuses: HURT },
  ])('is said in the evening as the check-in has it: $name', ({ statuses }) => {
    const wrong = Arr.filter(WEEKS, (week) => {
      const day = addDays(DAY, week.gone)
      const goals = goalViews(goalsOf(week), () => knownOn(day))
      const input = { ...dayInput({ clock: '20:10', statuses }), at: at('20:10', day), goals }
      const { check_in } = dayViewOf({ ...input, evening: { day, goals } })
      const left = Arr.flatMap(check_in.actions, ({ title, state }) =>
        state === 'done' ? [] : [title]
      )
      const evening = Arr.filter(eventsOf(input), ({ reason }) => reason === 'evening')
      // « Lire » is for 22:00: « Jouer » alone sets it off
      const expected = Arr.contains(left, 'Jouer') && statuses.length === 0 ? [left] : []
      return (
        Arr.join(Arr.map(evening, wordOf), '|') !==
        Arr.join(
          Arr.map(expected, (all) => `evening: ${Arr.join(all, ', ')}`),
          '|'
        )
      )
    })
    expect(wrong).toStrictEqual([])
  })
})
