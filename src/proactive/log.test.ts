import { it } from '@effect/vitest'
import { Array as Arr, Effect, Option, Random, Record as Rec, pipe } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { at, DAY, dayInput, readings, session } from '../day/testing.ts'
import type { Situation } from '../day/testing.ts'
import { addDays, mondayOf, parisWall } from '../days.ts'
import type { Goal } from '../goals/goal.ts'
import { goalViews } from '../goals/plans.ts'
import { knownOn, methodOf, pianoGoal, playing, PLAY, SING, ticksFrom } from '../goals/testing.ts'
import type { MorningInputs } from '../morning/morning.ts'

import { eventsOf } from './events.ts'
import type { CoachEvent, Reason } from './events.ts'
import { claimed, closed, dueOf, keptOf, lastFailure, queueOf, settled, speaks } from './log.ts'
import type { CoachLog, Went } from './log.ts'
import { DEFAULT_PREFS } from './prefs.ts'
import type { CoachPrefs } from './prefs.ts'

// What may be said, look after look over one log

const PREFS: CoachPrefs = { ...DEFAULT_PREFS, mode: 'nudge' }
const MONDAY = DAY
const TUESDAY = addDays(DAY, 1)
const SATURDAY = addDays(DAY, 5)

const viewsOn = (day: string, goals: ReadonlyArray<Goal>) => goalViews(goals, () => knownOn(day))
const eventsAt = (
  instant: number,
  goals: ReadonlyArray<Goal>,
  situation: Partial<Situation> = {}
) =>
  eventsOf({
    ...dayInput({ clock: '12:00', ...situation }),
    at: instant,
    goals: viewsOn(parisWall(instant).day, goals),
  })

// Said now, and the log after it
const saying = (
  log: CoachLog,
  events: ReadonlyArray<CoachEvent>,
  { prefs, instant }: { readonly prefs: CoachPrefs; readonly instant: number }
) =>
  Option.match(dueOf(events, { prefs, log, at: instant }), {
    onNone: (): readonly [CoachLog, CoachEvent | null] => [log, null],
    onSome: (event): readonly [CoachLog, CoachEvent | null] => [
      claimed(log, event, { at: instantOf(instant), went: { kind: 'app' } }),
      event,
    ],
  })

interface Look {
  readonly clock: string
  readonly day?: string
  readonly goals?: ReadonlyArray<Goal>
  readonly situation?: Partial<Situation>
  readonly prefs?: CoachPrefs
}
const wordOf = (event: CoachEvent | null) => {
  if (event === null) {
    return '-'
  }
  return event.reason === 'evening' ? `evening: ${Arr.join(event.actions, ', ')}` : event.reason
}
const EMPTY: CoachLog = []
// Looks one after the other, each with what is true then
const looked = (looks: ReadonlyArray<Look>, day = SATURDAY) =>
  Arr.mapAccum(looks, EMPTY, (log, look) => {
    const { clock, goals = [], situation = {}, prefs = PREFS } = look
    const instant = at(clock, look.day ?? day)
    const [next, event] = saying(log, eventsAt(instant, goals, situation), { prefs, instant })
    return [next, `${clock} ${wordOf(event)}`]
  })
const said = (looks: ReadonlyArray<Look>, day = SATURDAY) => looked(looks, day)[1]

// « Étudier » in front at three of five this Saturday, « Lire » asked too; `today`: done since
const study = (cue: string, today = '') =>
  pianoGoal({
    priority: 'focus',
    method: methodOf([playing({ text: 'Étudier', cue })]),
    ticks: ticksFrom(DAY, `kk.k.${today}`),
  })
const read = (cue: string, week = '.....', extra: Partial<Goal> = {}) =>
  pianoGoal({
    id: SING,
    title: 'Lire plus',
    method: methodOf([playing({ id: SING, text: 'Lire', dose: null, cue })]),
    ticks: Arr.map(ticksFrom(DAY, week), (tick) => ({ ...tick, action: SING })),
    ...extra,
  })
const RED = {
  readings: readings({ hrv: 31, resting_hr: 62 }),
  planned: [session('Seuil', { kind: 'quality', minutes: 50 })],
}

describe('a day’s looks', () => {
  const three = { ...PREFS, max_per_day: 3 as const }

  test('says one thing at a time, none twice, none past the ceiling', () => {
    const goals = [study('après le café'), read('après le dîner')]
    const looks: ReadonlyArray<Look> = Arr.map(
      ['07:19', '07:34', '07:49', '11:04', '11:19', '20:04'],
      (clock) => ({ clock, goals, situation: RED })
    )
    expect(said(looks)).toStrictEqual([
      '07:19 -',
      '07:34 morning',
      '07:49 -',
      '11:04 priority',
      '11:19 -',
      '20:04 -',
    ])
    const raised = said(Arr.map(looks, (look) => ({ ...look, prefs: three })))
    expect(Arr.last(raised)).toStrictEqual(Option.some('20:04 evening: Étudier, Lire'))
    const one = { ...PREFS, max_per_day: 1 as const }
    expect(said(Arr.map(looks, (look) => ({ ...look, prefs: one })))).toStrictEqual([
      '07:19 -',
      '07:34 morning',
      '07:49 -',
      '11:04 -',
      '11:19 -',
      '20:04 -',
    ])
    // Off, or a ceiling of none
    for (const prefs of [
      { ...PREFS, mode: 'off' as const },
      { ...PREFS, max_per_day: 0 as const },
    ]) {
      expect(said([{ clock: '07:34', situation: RED, prefs }])).toStrictEqual(['07:34 -'])
    }
  })

  test('does not name at 20:19 the only action it named at 20:04', () => {
    const alone = [study('après le dîner')]
    expect(
      said([
        { clock: '20:04', goals: alone },
        { clock: '20:19', goals: alone },
        { clock: '21:49', goals: alone },
      ])
    ).toStrictEqual(['20:04 priority', '20:19 -', '21:49 -'])
    // Another one is left too, its own moment over or not
    for (const cue of ['après le dîner', 'à 22 h']) {
      const goals = [study('après le dîner'), read(cue)]
      expect(
        said([
          { clock: '20:04', goals },
          { clock: '20:19', goals },
          { clock: '20:34', goals },
        ])
      ).toStrictEqual(['20:04 priority', '20:19 evening: Étudier, Lire', '20:34 -'])
    }
  })

  test('does not name it at 20:04 either when it did within the hour', () => {
    const front = study('après le déjeuner')
    // In front since 19:40 only
    const before = { ...front, priority: 'maintain' as const }
    expect(
      said([
        { clock: '19:34', goals: [before] },
        { clock: '19:49', goals: [front] },
        { clock: '20:04', goals: [front] },
        { clock: '20:19', goals: [front] },
      ])
    ).toStrictEqual(['19:34 -', '19:49 priority', '20:04 -', '20:19 -'])
    const first = (clock: string) =>
      said([
        { clock, goals: [front] },
        { clock: '20:04', goals: [front] },
      ])
    expect(first('19:04')).toStrictEqual(['19:04 priority', '20:04 -'])
    expect(first('18:49')).toStrictEqual(['18:49 priority', '20:04 evening: Étudier'])
  })

  test('says in the evening what was said in the morning, or of another action', () => {
    const alone = [study('après le café')]
    expect(
      said([
        { clock: '11:04', goals: alone },
        { clock: '20:04', goals: alone },
      ])
    ).toStrictEqual(['11:04 priority', '20:04 evening: Étudier'])
    // Ticked since, and « Lire » now the one at risk
    const lire = read('après le dîner', 'kk.k.', { priority: 'focus' })
    expect(
      said([
        { clock: '11:04', goals: [study('après le café'), lire] },
        { clock: '20:04', goals: [study('après le café', 'k'), lire] },
      ])
    ).toStrictEqual(['11:04 priority', '20:04 evening: Lire'])
    // The goal's just now, ticked since: another one alone is left
    const other = read('après le dîner')
    expect(
      said([
        { clock: '20:04', goals: [study('après le dîner'), other] },
        { clock: '20:19', goals: [study('après le dîner', 'k'), other] },
      ])
    ).toStrictEqual(['20:04 priority', '20:19 evening: Lire'])
  })

  test('has nothing to catch up on after a stop', () => {
    const goals = [pianoGoal()]
    expect(said([{ clock: '21:55', goals }], MONDAY)).toStrictEqual(['21:55 evening: Jouer'])
    expect(
      said([
        { clock: '22:05', day: MONDAY, goals },
        { clock: '07:35', day: TUESDAY, goals },
      ])
    ).toStrictEqual(['22:05 -', '07:35 -'])
  })

  test('does not say it again once turned off and on', () => {
    const off = { ...PREFS, mode: 'off' as const }
    expect(
      said(
        [
          { clock: '08:00', situation: RED },
          { clock: '12:00', situation: RED, prefs: off },
          { clock: '19:00', situation: RED },
        ],
        MONDAY
      )
    ).toStrictEqual(['08:00 morning', '12:00 -', '19:00 -'])
  })
})

describe('the app’s queue', () => {
  const goals = [pianoGoal()]
  const [log] = looked([{ clock: '20:04', goals }], MONDAY)
  const reasonsAt = (clock: string, left: ReadonlyArray<Goal>, now = log, prefs = PREFS) => {
    const instant = at(clock, MONDAY)
    return Arr.map(
      queueOf(eventsAt(instant, left), { prefs, log: now, at: instant }),
      ({ reason }) => reason
    )
  }

  test('has what was said today, while it holds', () => {
    expect(reasonsAt('20:04', goals, [])).toStrictEqual([])
    expect(reasonsAt('20:19', goals)).toStrictEqual(['evening'])
    // Ticked, then taken back
    expect(reasonsAt('20:19', [pianoGoal({ ticks: ticksFrom(DAY, 'k') })])).toStrictEqual([])
    expect(reasonsAt('20:34', goals)).toStrictEqual(['evening'])
  })

  test('has nothing of what holds and was not said', () => {
    const left = [study('après le dîner'), read('après le dîner')]
    const [one] = looked([{ clock: '20:04', goals: left }])
    const instant = at('20:05', SATURDAY)
    const events = eventsAt(instant, left)
    const reasons = Arr.map(({ reason }: CoachEvent) => reason)
    expect(reasons(events)).toStrictEqual(['priority', 'evening'])
    expect(reasons(queueOf(events, { prefs: PREFS, log: one, at: instant }))).toStrictEqual([
      'priority',
    ])
  })

  test('has nothing of a message closed, in the quiet hours, or once off', () => {
    expect(reasonsAt('20:19', goals, closed(log, { reason: 'evening' }))).toStrictEqual([])
    expect(reasonsAt('20:19', goals, closed(log, { reason: 'morning' }))).toStrictEqual(['evening'])
    expect(reasonsAt('22:00', goals)).toStrictEqual([])
    expect(reasonsAt('20:19', goals, log, { ...PREFS, mode: 'off' })).toStrictEqual([])
    expect(reasonsAt('20:19', goals, log, { ...PREFS, max_per_day: 0 })).toStrictEqual([])
  })

  test('has nothing of the day before', () => {
    const instant = at('20:04', TUESDAY)
    const events = eventsAt(instant, goals)
    expect(events).toHaveLength(1)
    expect(queueOf(events, { prefs: PREFS, log, at: instant })).toStrictEqual([])
  })
})

// A red Monday with two sessions, each advised on a day of its own, by the calendar's ids
describe('the morning’s message', () => {
  const RUN = { ...session('Sortie longue', { kind: 'long', minutes: 75 }), id: 11 }
  const LIFT = {
    ...session('Renfo B', { sport: 'strength_training', kind: 'strength', minutes: 35 }),
    id: 12,
  }
  const DRAFTS: CoachPrefs = { ...PREFS, mode: 'drafts' }
  const INSTANT = at('07:34', MONDAY)
  const eventsOn = (planned: MorningInputs['planned'], instant = INSTANT) =>
    eventsAt(instant, [], { readings: RED.readings, morning: { planned } })
  const [log] = saying([], eventsOn([RUN, LIFT]), { prefs: DRAFTS, instant: INSTANT })
  // The sessions its messages are of, with these in the calendar
  const shown = (planned: MorningInputs['planned'], now = log, instant = INSTANT) =>
    Arr.map(
      queueOf(eventsOn(planned, instant), { prefs: DRAFTS, log: now, at: instant }),
      (event) => (event.reason === 'morning' ? event.session.id : event.reason)
    )
  // Moved, it is another entry of the calendar
  const MOVED = { ...RUN, id: 33, day: TUESDAY }
  const NAMESAKE = { ...RUN, id: 13 }

  test('is of the first session alone, and says none of the second once that one has its answer', () => {
    const entry = { at: instantOf(INSTANT), reason: 'morning', session: 11, went: { kind: 'app' } }
    expect(log).toStrictEqual([{ ...entry, closed: false }])
    const instant = at('07:49', MONDAY)
    for (const [now, planned] of [
      [log, [RUN, LIFT]],
      [closed(log, { reason: 'morning', keeps: 11 }), [RUN, LIFT]],
      [closed(log, { reason: 'morning' }), [LIFT, MOVED]],
      [log, [LIFT]],
    ] as const) {
      const events = eventsOn(planned, instant)
      expect(events).not.toStrictEqual([])
      expect(saying(now, events, { prefs: DRAFTS, instant })).toStrictEqual([now, null])
    }
  })

  test.for<[string, ReadonlyArray<number>, Parameters<typeof shown>]>([
    ['as it was said', [11], [[RUN, LIFT]]],
    ['the calendar’s order changed', [11], [[LIFT, RUN]]],
    ['moved, the answer lost on its way', [], [[LIFT, MOVED]]],
    ['erased on Garmin', [], [[LIFT]]],
    ['the other one gone', [11], [[RUN]]],
    ['another of its name before it', [11], [[NAMESAKE, RUN]]],
    ['moved, another of its name left', [], [[NAMESAKE, MOVED]]],
    [
      'written by the version before',
      [],
      [[RUN, LIFT], Arr.map(log, ({ session: _, ...entry }) => entry)],
    ],
    ['the next day', [], [[RUN, LIFT], log, at('08:00', TUESDAY)]],
  ])('stays with its session: %s', ([, names, given]) => {
    expect(shown(...given)).toStrictEqual(names)
  })

  const KEPT = closed(log, { reason: 'morning', keeps: 11 })
  test.for<[string, CoachLog, number | null, number?]>([
    ['before an answer', log, null],
    ['once the draft was declined', KEPT, 11],
    ['declined from two windows', closed(KEPT, { reason: 'morning', keeps: 11 }), 11],
    ['in the evening, and in the quiet hours', KEPT, 11, at('22:30', MONDAY)],
    ['the next day', KEPT, null, at('00:00', TUESDAY)],
    // Followed, or a reminder, which proposes nothing
    ['closed without an answer', closed(log, { reason: 'morning' }), null],
    ['moved from another window since', closed(KEPT, { reason: 'morning' }), null],
    [
      'written by the version before',
      closed(
        Arr.map(log, ({ session: _, ...entry }) => entry),
        { reason: 'morning', keeps: 11 }
      ),
      null,
    ],
  ])('keeps its session today: %s', ([, now, id, instant = INSTANT]) => {
    expect(keptOf({ log: now, at: instant })).toBe(id)
  })

  // Left open since the day before, a window still holds the draft of that day's session
  test('takes no answer of another session’s', () => {
    expect(closed(log, { reason: 'morning', keeps: 7 })).toStrictEqual(log)
    expect(shown([RUN, LIFT], KEPT)).toStrictEqual([])
  })
})

describe('what is kept', () => {
  const APP: Went = { kind: 'app' }
  const entry = (day: string, reason: Reason, went: Went = APP) => ({
    at: instantOf(at('20:04', day)),
    reason,
    went,
    closed: false,
  })

  test('is seven days, the older ones taken away when one is added', () => {
    const old = [entry(TUESDAY, 'evening'), entry(addDays(MONDAY, 2), 'morning')]
    const added = entry(addDays(MONDAY, 8), 'evening')
    const event = { reason: 'evening', day: addDays(MONDAY, 8), actions: ['Jouer'] } as const
    expect(claimed(old, event, added)).toStrictEqual([old[1], added])
  })

  test('is how each one went, in its own entry', () => {
    const first = entry(MONDAY, 'evening', { kind: 'sending' })
    const second = entry(TUESDAY, 'evening', { kind: 'sending' })
    const went = { kind: 'failed', status: 403 } as const
    expect(settled([first, second], { at: second.at, went })).toStrictEqual([
      first,
      { ...second, went },
    ])
  })

  test('says of the last message alone that it did not get through', () => {
    const refused = entry(MONDAY, 'morning', { kind: 'failed', status: 403 })
    const silent = entry(TUESDAY, 'morning', { kind: 'failed', status: null })
    expect(lastFailure([])).toBeNull()
    expect(lastFailure([refused])).toStrictEqual({ at: refused.at, status: 403 })
    expect(lastFailure([refused, silent])).toStrictEqual({ at: silent.at, status: null })
    expect(lastFailure([refused, entry(TUESDAY, 'morning', { kind: 'accepted' })])).toBeNull()
  })
})

// The clocks go from 02:00 to 03:00 on the 28th of March 2027, from 03:00 back to 02:00 on the 31st of
// October
describe('the two nights the clocks change', () => {
  const short = { ...PREFS, quiet_to: '02:30' }

  test.for([
    ['2027-03-28T00:59:00Z', '01:59', false, false],
    ['2027-03-28T01:00:00Z', '03:00', false, true],
    ['2027-03-28T05:29:00Z', '07:29', false, true],
    ['2027-03-28T05:30:00Z', '07:30', true, true],
    ['2027-10-31T00:30:00Z', '02:30', false, true],
    ['2027-10-31T01:00:00Z', '02:00', false, false],
    ['2027-10-31T01:30:00Z', '02:30', false, true],
    ['2027-10-31T06:29:00Z', '07:29', false, true],
    ['2027-10-31T06:30:00Z', '07:30', true, true],
  ] as const)('%s is %s in Paris', ([instant, clock, untilHalfSeven, untilHalfTwo]) => {
    const now = Date.parse(instant)
    expect(parisWall(now).clock).toBe(clock)
    expect(speaks(PREFS, now)).toBe(untilHalfSeven)
    expect(speaks(short, now)).toBe(untilHalfTwo)
  })

  // Four weeks around each of them, a look every quarter of an hour, one in ten lost
  const QUARTER = 900_000
  const LOOKS = 28 * 96

  interface Played {
    readonly ticks: Goal['ticks']
    // Read again once a tick is added or the day changes
    readonly read: { readonly key: string; readonly goals: ReturnType<typeof viewsOn> }
    readonly log: CoachLog
    readonly seen: ReadonlyArray<{
      readonly day: string
      readonly clock: string
      readonly event: CoachEvent | null
      readonly left: number
    }>
  }

  it.effect.each([
    { from: '2027-03-15', cue: 'à 21 h', priority: 'maintain' as const },
    { from: '2027-03-15', cue: 'après le dîner', priority: 'focus' as const },
    { from: '2027-10-18', cue: 'à 21 h', priority: 'maintain' as const },
    { from: '2027-10-18', cue: 'après le dîner', priority: 'focus' as const },
  ])('four weeks from $from, « Lire » $cue', ({ from, cue, priority }) =>
    Effect.gen(function* () {
      const start = at('00:00', from)
      const input = dayInput({ clock: '12:00' })
      const { seen } = yield* Effect.reduce(
        Arr.range(0, LOOKS - 1),
        (): Played => ({ ticks: [], read: { key: '', goals: [] }, log: [], seen: [] }),
        (now, index) =>
          Effect.gen(function* () {
            const instant = start + index * QUARTER
            const { day, clock } = parisWall(instant)
            const [plays, reads, lost] = yield* Effect.all([Random.next, Random.next, Random.next])
            const ticks = [
              ...now.ticks,
              ...(plays < 0.008 ? [{ action: PLAY, day }] : []),
              ...(reads < 0.008 ? [{ action: SING, day }] : []),
            ]
            if (lost < 0.1 || clock < '07:00') {
              return { ...now, ticks }
            }
            const key = `${day} ${ticks.length}`
            const goals =
              now.read.key === key
                ? now.read.goals
                : viewsOn(day, [
                    pianoGoal({ priority: 'focus', ticks }),
                    read(cue, '', { priority, ticks }),
                  ])
            const events = eventsOf({ ...input, at: instant, goals })
            const [log, event] = saying(now.log, events, { prefs: PREFS, instant })
            // From the ticks alone: fewer than five days of the week, and not today
            const left = Arr.filter([PLAY, SING], (action) => {
              const days = pipe(
                Arr.filter(ticks, (one) => one.action === action && one.day >= mondayOf(day)),
                Arr.map((one) => one.day),
                Arr.dedupe
              )
              const isLate = action !== SING || cue !== 'à 21 h' || clock >= '21:00'
              return days.length < 5 && !Arr.contains(days, day) && isLate
            }).length
            return {
              ticks,
              read: { key, goals },
              log,
              seen: [...now.seen, { day, clock, event, left }],
            }
          })
      )
      const all = Arr.flatMap(seen, ({ event, ...rest }) =>
        event === null ? [] : [{ ...rest, reason: event.reason }]
      )
      expect(Arr.filter(all, ({ clock }) => clock < '07:30' || clock >= '22:00')).toStrictEqual([])
      const days = Rec.values(Arr.groupBy(all, ({ day }) => day))
      // Something is said on most of them
      expect(days.length).toBeGreaterThan(14)
      for (const one of days) {
        expect(one.length).toBeLessThanOrEqual(2)
        expect(Arr.dedupe(Arr.map(one, ({ reason }) => reason))).toHaveLength(one.length)
      }
      // In the evening something left is said since 20:00, unless two went that day
      const silent = Arr.filter(seen, ({ day, clock, left }) => {
        const today = Arr.filter(all, (one) => one.day === day && one.clock <= clock)
        const isTold = today.length === 2 || Arr.some(today, (one) => one.clock >= '20:00')
        return clock >= '20:00' && clock < '22:00' && left > 0 && !isTold
      })
      expect(silent).toStrictEqual([])
    }).pipe(Random.withSeed(`${from} ${cue}`))
  )
})
