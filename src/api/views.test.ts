import { layer } from '@effect/vitest'
import { Array as Arr, Effect, Latch, Layer, Option } from 'effect'
import { HttpClient, HttpClientResponse } from 'effect/http'
import { TestClock } from 'effect/testing'
import { describe, expect, test } from 'vitest'

import { calendar, dailyFile, nights, put, testLayer } from '../../test/fixtures.ts'
import { over } from '../../test/over.ts'
import { Jobs, Services } from '../app.ts'
import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'
import type { Feature } from '../features.ts'
import type { Goal } from '../goals/goal.ts'
import { Goals } from '../goals/goals.ts'
import type { GoalView } from '../goals/plans.ts'
import {
  DOSE,
  goalView,
  knownOn,
  methodOf,
  PIANO,
  pianoGoal,
  PLAY,
  playing,
  SING,
  ticksFrom,
} from '../goals/testing.ts'
import { Ingest } from '../ingest.ts'
import type { CoachFacts } from '../proactive/events.ts'
import type { Closing } from '../proactive/log.ts'
import { DEFAULT_PREFS } from '../proactive/prefs.ts'
import { Proactive } from '../proactive/proactive.ts'
import { Settings } from '../settings.ts'
import { Stats } from '../stats.ts'

import { day, dayGarminOf, goalsOver } from './views.ts'
import type { SyncRunView } from './views.ts'

// The connection as the home's day says it, from the Garmin page's own view, and what the week's
// page says of the goals

const run = (extra: Partial<SyncRunView>): SyncRunView => ({
  started_at: '2026-12-07T05:00:00.000Z',
  finished_at: '2026-12-07T05:01:00.000Z',
  ok: true,
  logged_out: false,
  account: null,
  files_written: 3,
  warnings: [],
  error: null,
  ...extra,
})

const garmin = (logged_in: boolean, runs: Array<SyncRunView>) => ({
  session: { logged_in, account: null, expires_at: null, saved_at: null, refreshable: logged_in },
  syncing: false,
  backfilling: false,
  runs,
})

const troubleOf = (logged_in: boolean, runs: Array<SyncRunView>) =>
  dayGarminOf(garmin(logged_in, runs), null).trouble

describe('the day’s Garmin', () => {
  test('needs the owner without a session, or with one Garmin refused', () => {
    expect(troubleOf(false, [])).toBe('Garmin non connecté')
    expect(troubleOf(true, [run({ ok: false, logged_out: true, error: 'refusé' })])).toBe(
      'Session Garmin refusée'
    )
  })

  test('needs nobody for a failed run among good ones: the next run retries it', () => {
    expect(troubleOf(true, [run({ ok: false, error: 'délai dépassé' }), run({})])).toBeNull()
    expect(troubleOf(true, [run({})])).toBeNull()
  })
})

const at = (instant: string) => TestClock.setTime(Date.parse(instant))
const withParts = (...features: ReadonlyArray<Feature>) =>
  Settings.use((settings) => settings.set({ theme: 'refuge', features }))
// « Lire », every day
const toRead = Effect.fnUntraced(function* (cue: string) {
  const goals = yield* Goals
  const { id } = yield* goals.create({ title: 'Lire plus', why: null, by: null, measure: null })
  return yield* goals.start(id, {
    name: 'Dix pages',
    why: null,
    actions: [{ text: 'Lire', cue, per_week: 7, check: null }],
  })
})

layer(testLayer(Services))('the evening’s check-in', (it) => {
  it.effect('has the goals of the day before past midnight, until up for good', () =>
    Effect.gen(function* () {
      // Monday the 7th at 10:00, in Paris
      yield* at('2026-12-07T09:00:00Z')
      yield* withParts('goals')
      const { id, method } = yield* toRead('au lit')
      yield* at('2026-12-07T23:30:00Z')
      const action = method?.actions[0]?.id ?? id
      yield* Goals.use((goals) => goals.tick(id, { action, day: '2026-12-07', done: true }))
      const night = yield* day
      expect(night).toMatchObject({ today: '2026-12-08', anytime: [{ state: 'now' }] })
      expect(night.check_in).toMatchObject({ day: '2026-12-07', actions: [{ state: 'done' }] })
      // Awake at 06:20 each day: at 04:30 the night is over, once a plan is followed
      yield* nights('2026-12-08')
      yield* Ingest.use((ingest) => ingest.run())
      yield* at('2026-12-08T03:30:00Z')
      expect((yield* day).check_in.day).toBe('2026-12-07')
      yield* withParts('goals', 'today')
      expect((yield* day).check_in).toMatchObject({
        day: '2026-12-08',
        actions: [{ state: 'ahead' }],
      })
    })
  )
})

// Another server, which takes what it is sent
const sent: Array<string> = []
const reached = Latch.makeUnsafe()
const ntfy = HttpClient.make((request, url) =>
  Effect.gen(function* () {
    sent.push(url.href)
    yield* reached.open
    return HttpClientResponse.fromWeb(request, new Response(null, { status: 200 }))
  })
)
layer(testLayer(Services, Layer.succeed(HttpClient.HttpClient, ntfy)))(
  'the coach over the day',
  (it) => {
    it.effect('looks by itself, and is on the home until it is closed', () =>
      Effect.gen(function* () {
        const coach = yield* Proactive
        const said = Effect.map(day, (view) => view.coach)
        // Monday the 7th at 19:50, in Paris
        yield* at('2026-12-07T18:50:00Z')
        yield* withParts('goals')
        yield* toRead('après le dîner')
        yield* coach.save({
          ...DEFAULT_PREFS,
          mode: 'nudge',
          way: { kind: 'ntfy', address: 'https://ntfy.example/mon-coach' },
        })
        expect(yield* said).toStrictEqual([])
        yield* Effect.gen(function* () {
          yield* TestClock.adjust('15 minutes')
          yield* reached.await
        }).pipe(over(Jobs))
        expect(sent).toStrictEqual(['https://ntfy.example/'])
        expect(yield* said).toMatchObject([
          { reason: 'evening', text: 'Il te reste «\u00A0Lire\u00A0» à cocher aujourd’hui.' },
        ])
        yield* coach.close({ reason: 'evening' })
        expect(yield* said).toStrictEqual([])
      })
    )

    it.effect('is given what the home has read, without the parts that are off', () => {
      const given: Array<CoachFacts> = []
      const queue = (facts: CoachFacts) =>
        Effect.sync(() => {
          given.push(facts)
          return []
        })
      return Effect.gen(function* () {
        yield* at('2026-12-08T09:00:00Z')
        const now = { at: Date.parse('2026-12-08T09:00:00Z') }
        const morning = yield* Stats.use((stats) =>
          stats.morning('2026-12-08', { strength: false })
        )
        yield* withParts('goals')
        const { goals } = yield* day
        yield* withParts('today', 'races')
        yield* day
        expect(goals).toHaveLength(1)
        expect(given).toMatchObject([
          { ...now, morning, today_on: false, goals: [{ title: 'Lire plus' }], races: null },
          { ...now, morning, today_on: true, goals: null, races: [] },
        ])
      }).pipe(over(Layer.mock(Proactive, { queue, kept: () => Effect.succeed(null) })))
    })
  }
)

// A red Monday the 7th of December with two sessions in the calendar, each advised on a day of its own
layer(testLayer(Services))('the answer to the morning’s draft', (it) => {
  const MONDAY = '2026-12-07'
  const TUESDAY = '2026-12-08'
  const RUN = { id: 11, day: MONDAY, name: 'Sortie longue', minutes: 75 }
  const LIFT = { id: 12, day: MONDAY, name: 'Renfo B', sport: 'strength_training', minutes: 35 }
  // On its new day it is another entry of the calendar
  const MOVED = { ...RUN, id: 33, day: TUESDAY }

  // The two measures of that night off their normal
  const redNight = (today: string) => {
    const night = dailyFile(today)
    return put(`connect/daily/2026/${today}.json`, {
      ...night,
      stats: { ...night.stats, restingHeartRate: 70 },
      sleep: { ...night.sleep, avgOvernightHrv: 30, restingHeartRate: 70 },
      hrv: { hrvSummary: { ...night.hrv.hrvSummary, lastNightAvg: 30 } },
    })
  }
  const ingested = Ingest.use((ingest) => ingest.run())
  const inCalendar = (...sessions: Parameters<typeof calendar>[1]) =>
    Effect.andThen(calendar('2026-12', sessions), ingested)
  const closing = (closed: Closing) => Proactive.use((coach) => coach.close(closed))
  const KEEP = closing({ reason: 'morning', keeps: RUN.id })
  // What the page closes once a move is made
  const CLOSE = closing({ reason: 'morning' })
  const turnedOff = Proactive.use((coach) => coach.save({ ...DEFAULT_PREFS, mode: 'off' }))
  const LOG = 'proactive-log.json'
  // As the version before wrote it
  const entryBefore = (closed: boolean) =>
    put(LOG, [{ at: `${MONDAY}T07:00:00.000Z`, reason: 'morning', went: { kind: 'app' }, closed }])

  // 08:00 in Paris, the coach's draft of the first one on the home
  const morningWith = (...sessions: Parameters<typeof calendar>[1]) =>
    Effect.gen(function* () {
      yield* at(`${MONDAY}T07:00:00Z`)
      yield* withParts('today')
      yield* nights(MONDAY)
      yield* redNight(MONDAY)
      yield* put(LOG, [])
      yield* inCalendar(...sessions)
      const coach = yield* Proactive
      yield* coach.save({ ...DEFAULT_PREFS, mode: 'drafts' })
      yield* coach.look
    })
  const morning = morningWith(RUN, LIFT)
  // The home: its decision, each session's line, the coach's messages
  const home = Effect.map(day, ({ anytime, brief, coach }) => ({
    decision: Arr.join(Option.getOrThrow(Arr.last(brief.lines)) as ReadonlyArray<string>, ''),
    lines: Arr.flatMap(anytime, ({ detail, kind, title }) =>
      kind === 'session' ? [`${title} · ${detail}`] : []
    ),
    coach: Arr.map(coach, ({ title }) => title),
  }))

  const NONE: ReadonlyArray<string> = []
  const ADVISED = {
    decision:
      'Repos conseillé. Tu peux reporter «\u00A0Sortie longue\u00A0» à demain et «\u00A0Renfo B\u00A0» au mercredi 9 décembre.',
    lines: [
      'Sortie longue · Report conseillé · demain',
      'Renfo B · Report conseillé · mercredi 9 décembre',
    ],
    coach: NONE,
  }
  const stays = (renfo: string) =>
    `Ta sortie longue est toujours prévue aujourd’hui. Le repos reste conseillé. Tu peux reporter «\u00A0Renfo B\u00A0» ${renfo}.`
  const KEPT = {
    decision: stays('au mercredi 9 décembre'),
    lines: ['Sortie longue · 1 h 15', 'Renfo B · Report conseillé · mercredi 9 décembre'],
    coach: NONE,
  }
  const APPLIED = {
    decision: 'Repos conseillé. Tu peux reporter «\u00A0Renfo B\u00A0» au mercredi 9 décembre.',
    lines: ['Renfo B · Report conseillé · mercredi 9 décembre'],
    coach: NONE,
  }
  const ERASED = {
    decision: 'Repos conseillé. Tu peux reporter «\u00A0Renfo B\u00A0» à demain.',
    lines: ['Renfo B · Report conseillé · demain'],
    coach: NONE,
  }
  // The calendar once the run has moved, and what the page does after
  const MOVE = inCalendar(LIFT, MOVED)
  const CONFIRM = Effect.andThen(MOVE, CLOSE)
  it.effect.each([
    {
      name: 'none yet',
      play: Effect.void,
      expected: { ...ADVISED, coach: ['Brouillon du coach'] },
    },
    { name: 'kept', play: KEEP, expected: KEPT },
    { name: 'kept from two windows', play: Effect.andThen(KEEP, KEEP), expected: KEPT },
    {
      name: 'kept, then the calendar’s order changed',
      play: Effect.andThen(KEEP, inCalendar({ ...LIFT, id: 5 }, RUN)),
      expected: {
        ...KEPT,
        decision: stays('à demain'),
        lines: ['Renfo B · Report conseillé · demain', 'Sortie longue · 1 h 15'],
      },
    },
    { name: 'kept, then the coach off', play: Effect.andThen(KEEP, turnedOff), expected: KEPT },
    { name: 'moved', play: CONFIRM, expected: APPLIED },
    { name: 'moved, the answer lost on its way', play: MOVE, expected: APPLIED },
    {
      name: 'moved in a window, then kept in another',
      play: Effect.andThen(CONFIRM, KEEP),
      expected: APPLIED,
    },
    {
      name: 'kept in a window, then moved in another',
      play: Effect.andThen(KEEP, CONFIRM),
      expected: APPLIED,
    },
    { name: 'none, and erased on Garmin', play: inCalendar(LIFT), expected: ERASED },
    {
      name: 'kept, then erased on Garmin',
      play: Effect.andThen(KEEP, inCalendar(LIFT)),
      expected: ERASED,
    },
    { name: 'none, and the coach off', play: turnedOff, expected: ADVISED },
    { name: 'open in the version before', play: entryBefore(false), expected: ADVISED },
    { name: 'closed in the version before', play: entryBefore(true), expected: ADVISED },
  ])('is of its own session: $name', ({ expected, play }) =>
    Effect.gen(function* () {
      yield* morning
      yield* play
      expect(yield* home).toStrictEqual(expected)
      // Nothing is said for it, and it is all there a quarter of an hour later
      yield* at(`${MONDAY}T07:15:00Z`)
      yield* Proactive.use((coach) => coach.look)
      expect(yield* home).toStrictEqual(expected)
    })
  )

  // Two sessions of one name, or the only one of the day: what is said of one is never the other's
  const FIRST = { ...RUN, name: 'Fractionné', minutes: 50 }
  const SECOND = { ...FIRST, id: 12, minutes: 40 }
  const SECOND_LEFT = {
    decision: 'Repos conseillé. Tu peux reporter «\u00A0Fractionné\u00A0» au jeudi 10 décembre.',
    lines: ['Fractionné · Report conseillé · jeudi 10 décembre'],
    coach: NONE,
  }
  const MOVE_FIRST = inCalendar(SECOND, { ...FIRST, id: 33, day: TUESDAY })
  it.effect.each([
    {
      name: 'none yet, two of one name',
      today: [FIRST, SECOND],
      play: Effect.void,
      expected: {
        decision:
          'Repos conseillé. Tu peux reporter «\u00A0Fractionné\u00A0» (50 min) à demain et «\u00A0Fractionné\u00A0» (40 min) au jeudi 10 décembre.',
        lines: [
          'Fractionné · Report conseillé · demain',
          'Fractionné · Report conseillé · jeudi 10 décembre',
        ],
        coach: ['Brouillon du coach'],
      },
    },
    {
      name: 'kept beside one of its name, the calendar’s order changed',
      today: [FIRST, SECOND],
      play: Effect.andThen(KEEP, inCalendar({ ...SECOND, id: 5 }, FIRST)),
      expected: {
        decision:
          'La séance «\u00A0Fractionné\u00A0» (50 min) est toujours prévue aujourd’hui. Le repos reste conseillé. Tu peux reporter «\u00A0Fractionné\u00A0» (40 min) à demain.',
        lines: ['Fractionné · Report conseillé · demain', 'Fractionné · 50 min'],
        coach: NONE,
      },
    },
    {
      name: 'moved beside one of its name',
      today: [FIRST, SECOND],
      play: Effect.andThen(MOVE_FIRST, CLOSE),
      expected: SECOND_LEFT,
    },
    {
      name: 'moved beside one of its name, then kept in another window',
      today: [FIRST, SECOND],
      play: Effect.andThen(MOVE_FIRST, KEEP),
      expected: SECOND_LEFT,
    },
    {
      name: 'moved, the only one of the day',
      today: [RUN],
      play: Effect.andThen(inCalendar(MOVED), CLOSE),
      expected: { decision: 'Repos complet aujourd’hui.', lines: NONE, coach: NONE },
    },
    {
      name: 'the draft closed, and the only one of the day still there',
      today: [RUN],
      play: CLOSE,
      expected: {
        decision: 'Repos conseillé. Tu peux reporter «\u00A0Sortie longue\u00A0» à demain.',
        lines: ['Sortie longue · Report conseillé · demain'],
        coach: NONE,
      },
    },
  ])('is of one alone: $name', ({ expected, play, today }) =>
    Effect.gen(function* () {
      yield* morningWith(...today)
      yield* play
      expect(yield* home).toStrictEqual(expected)
    })
  )

  it.effect('is the day’s own: the same session, red again the day after', () =>
    Effect.gen(function* () {
      yield* morning
      yield* KEEP
      yield* nights(TUESDAY)
      yield* redNight(MONDAY)
      yield* redNight(TUESDAY)
      yield* inCalendar({ ...RUN, day: TUESDAY })
      yield* at(`${TUESDAY}T07:00:00Z`)
      yield* Proactive.use((coach) => coach.look)
      expect(yield* home).toStrictEqual({
        decision: 'Repos conseillé. Tu peux reporter «\u00A0Sortie longue\u00A0» à demain.',
        lines: ['Sortie longue · Report conseillé · demain'],
        coach: ['Brouillon du coach'],
      })
    })
  )

  it.effect('leaves the evening’s check-in to the calendar', () =>
    Effect.gen(function* () {
      const evening = Effect.andThen(at(`${MONDAY}T19:30:00Z`), day)
      yield* morning
      expect((yield* evening).check_in.next).toBeNull()
      yield* KEEP
      const kept = yield* evening
      expect(kept.check_in.next).toBeNull()
      expect(kept.brief.lines).toStrictEqual([['Demain, repos.']])
      yield* MOVE
      expect((yield* evening).check_in.next).toMatchObject({ name: 'Sortie longue', minutes: 75 })
    })
  )
})

describe('the goals over a week', () => {
  const ID = instantOf(Date.parse('2026-12-01T08:00:00.000Z'))
  // An open goal of one action ticked by hand, as of `today`; from `moved` on, at another moment
  const ticked = (
    perWeek: number,
    today: string,
    days: ReadonlyArray<string>,
    { from = '2026-12-01', moved = null }: { from?: string; moved?: string | null } = {}
  ) => {
    const action = {
      id: ID,
      from,
      text: 'Lire dix pages',
      cue: 'après le café',
      per_week: perWeek,
      check: null,
    }
    return goalView(
      {
        id: ID,
        title: 'Lire plus',
        why: null,
        by: null,
        state: { kind: 'open' },
        measure: null,
        method: {
          name: 'Dix pages',
          why: null,
          from,
          actions: [moved === null ? action : { ...action, from: moved, cue: 'au lit' }],
          former: moved === null ? [] : [{ ...action, until: addDays(moved, -1) }],
        },
        past: [],
        ticks: Arr.map(days, (day) => ({ action: ID, day: `2026-12-${day}` })),
      },
      { today, facts: new Map(), resting: new Set(), away: new Map(), hard: new Map() }
    )
  }
  const SUNDAY = '2026-12-27'
  const WEEK = '2026-12-21'

  test('count what each action asks a week, not every day it was left', () => {
    // Three a week, kept three: the four other days were never asked
    const thrice = ticked(3, SUNDAY, ['21', '23', '25'])
    expect(goalsOver([thrice], WEEK, SUNDAY)).toMatchObject({ done: 3, due: 3 })
    // Every day asked, kept twice, this Sunday still open
    const daily = ticked(7, SUNDAY, ['22', '24'])
    expect(goalsOver([thrice, daily], WEEK, SUNDAY)).toMatchObject({ done: 5, due: 10 })
    // A goal closed asks nothing more
    const closed: GoalView = { ...daily, state: { kind: 'dropped', on: SUNDAY } }
    expect(goalsOver([thrice, closed], WEEK, SUNDAY)).toMatchObject({ done: 3, due: 3 })
  })

  test('ask the whole week from its Monday, the days to come still open', () => {
    // Three kept the week before are not this one's
    const thrice = ticked(3, '2026-12-23', ['18', '19', '20', '21'])
    expect(goalsOver([thrice], WEEK, '2026-12-23')).toMatchObject({ done: 1, due: 3 })
  })

  test('say the week before, and nothing of one older nor to come', () => {
    const today = '2026-12-23'
    const thrice = ticked(3, today, ['07', '09', '11', '14', '16', '20', '21'])
    expect(goalsOver([thrice], '2026-12-14', today)).toMatchObject({ done: 3, due: 3 })
    expect(goalsOver([thrice], '2026-12-07', today)).toMatchObject({ done: 0, due: 0 })
    expect(goalsOver([thrice], '2026-12-28', today)).toMatchObject({ done: 0, due: 0 })
  })

  test('go on over an action adapted in the middle of a week', () => {
    // Monday and Tuesday kept, moved to the evening on Wednesday, kept on Friday
    const moved = ticked(3, SUNDAY, ['21', '22', '25'], { moved: '2026-12-23' })
    expect(goalsOver([moved], WEEK, SUNDAY)).toMatchObject({ done: 3, due: 3 })
  })

  test('never ask less than was done', () => {
    // Begun on Saturday, three a week: two days ask for one time, both kept are due
    const begun = ticked(3, SUNDAY, ['26', '27'], { from: '2026-12-26' })
    expect(goalsOver([begun], WEEK, SUNDAY)).toMatchObject({ done: 2, due: 2 })
  })

  // The piano as of Thursday 24 December, whose time lacked on three days it was not played
  const THURSDAY = '2026-12-24'
  const LAST = '2026-12-14'
  const piano = (extra: Partial<Goal> = {}) =>
    goalView(
      pianoGoal({
        ticks: ticksFrom('2026-11-23', 'k.k.k.. k.k.k.. k.k.k.. k.k.s.. k.s'),
        skips: Arr.map(['2026-12-01', '2026-12-12', '2026-12-19'], (day) => ({
          action: PLAY,
          day,
          why: 'no_time' as const,
        })),
        ...extra,
      }),
      knownOn(THURSDAY)
    )

  test('give this week what a goal needs, one in front first, never one only kept going', () => {
    expect(goalsOver([piano()], WEEK, THURSDAY).lever).toStrictEqual({
      goal: PIANO,
      title: 'Apprendre le piano',
      fact: 'Trois fois en 28 jours, tu as manqué de temps.',
      idea: 'Essaie après le déjeuner.',
    })
    const front = piano({ title: 'Jouer une valse', priority: 'focus' })
    expect(goalsOver([piano(), front], WEEK, THURSDAY).lever?.title).toBe('Jouer une valse')
    const kept = piano({ priority: 'maintain' })
    expect(goalsOver([kept], WEEK, THURSDAY).lever).toBeNull()
    expect(goalsOver([kept, piano()], WEEK, THURSDAY).lever?.title).toBe('Apprendre le piano')
    // What is worth trying today says nothing of another week
    expect(goalsOver([piano()], LAST, THURSDAY).lever).toBeNull()
  })

  test('give what to try on the Sunday of a lost week, though its card asks why first', () => {
    const lost = goalView(
      pianoGoal({
        ticks: ticksFrom('2026-11-23', 'k.k.k.. k.k.k.. k.k.k.. k.k.s.. k.s....'),
        skips: Arr.map(['2026-12-01', '2026-12-12', '2026-12-19'], (day) => ({
          action: PLAY,
          day,
          why: 'no_time' as const,
        })),
      }),
      knownOn('2026-12-27')
    )
    expect(lost.followed?.nudge?.kind).toBe('ask')
    expect(goalsOver([lost], WEEK, '2026-12-27').lever?.idea).toBe('Essaie après le déjeuner.')
  })

  test('give nothing that holds for the days of a trip alone: the change is for next week', () => {
    const away = new Map(Arr.makeBy(7, (n) => [addDays(WEEK, n), 'holiday'] as const))
    const gone = goalView(pianoGoal(), knownOn(THURSDAY, { away }))
    expect(gone.followed?.nudge).toMatchObject({ kind: 'lever', lever: { kind: 'use_short' } })
    expect(goalsOver([gone], WEEK, THURSDAY).lever).toBeNull()
  })

  test('give nothing more to a goal already trying something', () => {
    // Not what the time it lacked would have it try, which still holds
    const challenge = {
      id: instantOf(Date.parse('2026-12-22T19:00:00.000Z')),
      action: PLAY,
      lever: 'define_next_step',
      idea: 'Écris ta prochaine étape.',
      from: '2026-12-22',
    }
    const trying = piano({ priority: 'focus', challenges: [challenge] })
    expect(trying.followed?.nudge?.kind).toBe('challenge')
    expect(goalsOver([trying], WEEK, THURSDAY).lever).toBeNull()
    // The next one's, and that goal to open
    expect(goalsOver([trying, piano({ id: SING })], WEEK, THURSDAY).lever?.goal).toBe(SING)
  })

  test('give nothing more beside a rhythm found again', () => {
    // Four weeks at two of five, then two of five short ones since its moment changed
    const found = piano({
      method: methodOf([playing({ from: '2026-12-07', cue: 'après le déjeuner' })], {
        former: [{ ...playing(), until: '2026-12-06' }],
      }),
      ticks: [
        ...ticksFrom('2026-11-09', 'k.k.... k.k.... k.k.... k.k....'),
        ...ticksFrom('2026-12-07', 'sssss.. sssss.. sss'),
      ],
      skips: [],
    })
    expect(found.followed?.nudge?.kind).toBe('comeback')
    expect(found.followed?.lever?.kind).toBe('lower_target')
    expect(goalsOver([found], WEEK, THURSDAY).lever).toBeNull()
  })

  test('count what was done of a dose, this week and the last', () => {
    const jouer = (amount: number, done: number) => [
      { name: 'Jouer', amount, dose: DOSE, rate: { done, due: 5 } },
    ]
    expect(goalsOver([piano()], WEEK, THURSDAY).figures).toStrictEqual(jouer(55, 2))
    expect(goalsOver([piano()], LAST, THURSDAY).figures).toStrictEqual(jouer(100, 3))
    expect(goalsOver([piano()], '2026-12-07', THURSDAY).figures).toStrictEqual([])
  })

  test('never add up minutes and pages', () => {
    // 45 minutes on Monday and on Tuesday, ten pages since Wednesday
    const pages = { unit: 'pages', target: 10, short: 2, step: 1 }
    const turned = piano({
      method: methodOf([playing({ from: '2026-12-23', dose: pages })], {
        former: [{ ...playing(), until: '2026-12-22' }],
      }),
      ticks: ticksFrom(WEEK, 'kkk'),
    })
    expect(goalsOver([turned], WEEK, THURSDAY).figures).toMatchObject([{ amount: 10 }])
  })

  test('count two doses at most, of the goals in front first', () => {
    const doing = (text: string, extra: Partial<Goal> = {}) =>
      piano({ method: methodOf([playing({ text })]), ...extra })
    const plain = piano({ method: methodOf([playing({ text: 'Écouter', dose: null })]) })
    const all = [
      doing('Chanter', { priority: 'maintain' }),
      plain,
      doing('Lire'),
      doing('Jouer', { priority: 'focus' }),
    ]
    const { figures } = goalsOver(all, WEEK, THURSDAY)
    expect(Arr.map(figures, ({ name }) => name)).toStrictEqual(['Jouer', 'Lire'])
    // Each action of a goal has its own
    const two = piano({ method: methodOf([playing(), playing({ id: SING, text: 'Chanter' })]) })
    expect(goalsOver([two], WEEK, THURSDAY).figures).toMatchObject([
      { name: 'Jouer' },
      { name: 'Chanter' },
    ])
  })

  test('count nothing of a dose a whole week in bed asked nothing of', () => {
    const inBed = new Set(Arr.makeBy(7, (n) => addDays(LAST, n)))
    const still = goalView(pianoGoal(), knownOn(THURSDAY, { resting: inBed }))
    expect(goalsOver([still], LAST, THURSDAY)).toMatchObject({ done: 0, due: 0, figures: [] })
  })
})
