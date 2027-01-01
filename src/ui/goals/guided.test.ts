import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import {
  breathOf,
  dayOf,
  foundOf,
  keptOf,
  lookedAt,
  minutesOf,
  moved,
  readingOf,
  REST,
  StageJson,
} from './guided.ts'
import type { Move, Session, Stage } from './guided.ts'

const SECOND = 1000
const MIN = 60 * SECOND
const T0 = Date.parse('2026-12-24T17:00:00.000Z')

const freshOf = (minutes: number, over: Partial<Session> = {}): Session => ({
  work: minutes * MIN,
  rest: 0,
  cycle: null,
  chime: false,
  moves: null,
  stage: StageJson.Ready(),
  ...over,
})
const FOCUS = freshOf(45, { rest: REST })

const after = (
  session: Session,
  moves: ReadonlyArray<readonly [Move, number]>,
  from: Stage = StageJson.Ready()
) => Arr.reduce(moves, from, (stage, [move, at]) => moved(session, stage, move, T0 + at))

const running = after(FOCUS, [['start', 0]])
const endedAt = (done: number, started = T0, sent: number | null = null) =>
  StageJson.Ended({ started, done, sent })

describe('the clock of a session', () => {
  test('finds in one look what a look a second finds, through the pause and to the end', () => {
    let every: Stage = running
    for (let second = 0; second <= 51 * 60; second += 1) {
      every = moved(FOCUS, every, 'look', T0 + second * SECOND)
      const once = moved(FOCUS, running, 'look', T0 + second * SECOND)
      expect(once, `${second} s`).toStrictEqual(every)
    }
    expect(every).toStrictEqual(endedAt(45 * MIN))
  })

  test('takes its pause half way, once, and never counts it as work', () => {
    const at = (minutes: number) =>
      readingOf(
        { ...FOCUS, stage: moved(FOCUS, running, 'look', T0 + minutes * MIN) },
        T0 + minutes * MIN
      )
    expect(at(22)).toStrictEqual({ part: 'work', total: 2700, left: 1380, worked: 1320 })
    // A second counts once it is whole
    expect(at(22 + 0.9 / 60)).toStrictEqual(at(22))
    expect(at(22.5)).toStrictEqual({ part: 'rest', total: 300, left: 300, worked: 1350 })
    expect(at(27)).toStrictEqual({ part: 'rest', total: 300, left: 30, worked: 1350 })
    expect(at(27.5)).toStrictEqual({ part: 'work', total: 2700, left: 1350, worked: 1350 })
    expect(at(50)).toStrictEqual({ part: 'work', total: 2700, left: 0, worked: 2700 })
    // A work as long as its pause is not over with it
    const five = freshOf(5, { rest: REST })
    expect(
      after(five, [
        ['start', 0],
        ['look', 8 * MIN],
      ])
    ).toStrictEqual(
      StageJson.Running({ started: T0, part: 'work', since: T0 + 7.5 * MIN, done: 2.5 * MIN })
    )
  })

  test('counts nothing while it is held, in the work or in the pause', () => {
    const held = after(FOCUS, [
      ['start', 0],
      ['pause', 10 * MIN],
      ['look', 60 * MIN],
    ])
    expect(held).toStrictEqual(StageJson.Paused({ started: T0, part: 'work', done: 10 * MIN }))
    const again = after(FOCUS, [['resume', 90 * MIN]], held)
    const rest = after(FOCUS, [['pause', 90 * MIN + 14 * MIN]], again)
    // 10 + 12,5 minutes, then a minute and a half of the pause
    expect(rest).toStrictEqual(StageJson.Paused({ started: T0, part: 'rest', done: 1.5 * MIN }))
    // « Reprendre » from the pause held goes on with the pause
    expect(after(FOCUS, [['resume', 200 * MIN]], rest)).toStrictEqual(
      StageJson.Running({ started: T0, part: 'rest', since: T0 + 200 * MIN, done: 1.5 * MIN })
    )
    expect(after(FOCUS, [['skip', 200 * MIN]], rest)).toStrictEqual(
      StageJson.Running({ started: T0, part: 'work', since: T0 + 200 * MIN, done: 22.5 * MIN })
    )
  })

  test('holds while it asks, and ends at what was worked', () => {
    const asked = after(FOCUS, [
      ['start', 0],
      ['ask', 7 * MIN + 18.4 * SECOND],
    ])
    expect(asked).toStrictEqual(
      StageJson.Asked({ started: T0, part: 'work', done: 438.4 * SECOND })
    )
    const ended = after(FOCUS, [['end', 30 * MIN]], asked)
    expect(ended).toStrictEqual(endedAt(438.4 * SECOND))
    expect(minutesOf(FOCUS, 438.4 * SECOND, 0)).toBe(7)
    // Asked in the pause: half the work
    expect(
      after(FOCUS, [
        ['start', 0],
        ['ask', 24 * MIN],
        ['end', 25 * MIN],
      ])
    ).toStrictEqual(endedAt(22.5 * MIN))
    expect(minutesOf(FOCUS, 22.5 * MIN, 0)).toBe(22)
  })

  test('stays where it is for a move that has no meaning there', () => {
    const ready = StageJson.Ready()
    for (const move of ['look', 'pause', 'resume', 'skip', 'ask', 'end'] as const) {
      expect(moved(FOCUS, ready, move, T0), move).toStrictEqual(ready)
    }
    const ended = endedAt(45 * MIN)
    for (const move of ['look', 'start', 'pause', 'resume', 'skip', 'ask', 'end'] as const) {
      expect(moved(FOCUS, ended, move, T0), move).toStrictEqual(ended)
    }
    expect(after(FOCUS, [['start', MIN]], running)).toStrictEqual(running)
    expect(after(FOCUS, [['resume', MIN]], running)).toStrictEqual(running)
    expect(after(FOCUS, [['skip', MIN]], running)).toStrictEqual(running)
  })

  test('goes back to its last tap when the clock is put back, and never past its work put forward', () => {
    const left = (minutes: number) => {
      const stage = moved(FOCUS, running, 'look', T0 + minutes * MIN)
      return readingOf({ ...FOCUS, stage }, T0 + minutes * MIN).left / 60
    }
    // Ten minutes in, put back by an hour: it holds there until the time catches up, then goes on
    expect(Arr.map([10, -50, -1, 0, 12], left)).toStrictEqual([35, 45, 45, 45, 33])
    // A tap meanwhile keeps what was done by the last one
    expect(after(FOCUS, [['pause', -50 * MIN]], running)).toStrictEqual(
      StageJson.Paused({ started: T0, part: 'work', done: 0 })
    )
    expect(after(FOCUS, [['look', 610 * MIN]], running)).toStrictEqual(endedAt(45 * MIN))
  })

  test('has no pause when none was asked', () => {
    const plain = freshOf(20)
    const stage = after(plain, [
      ['start', 0],
      ['look', 19 * MIN],
    ])
    expect(readingOf({ ...plain, stage }, T0 + 19 * MIN).left).toBe(60)
    expect(after(plain, [['look', 20 * MIN]], stage)).toStrictEqual(endedAt(20 * MIN))
  })

  test('gives the minutes chosen once whole, the whole ones before, none under one', () => {
    const half = freshOf(22.5)
    expect(minutesOf(half, 22.5 * MIN, 0)).toBe(22.5)
    expect(minutesOf(half, 22.4 * MIN, 0)).toBe(22)
    expect(minutesOf(half, 59_999, 20)).toBeNull()
    expect(minutesOf(half, MIN, 0)).toBe(1)
    // Over what its day holds: a tick is the day's total
    expect(minutesOf(half, 22.5 * MIN, 2.01)).toBe(24.51)
    // Never a hair under its target, which a whole session reaches
    expect(minutesOf(freshOf(8.3333), 8.3333 * MIN, 0)).toBe(8.3333)
  })
})

describe('a session kept', () => {
  const kept = (stage: Stage) => keptOf({ ...FOCUS, stage })
  // The first day its action can be noted for
  const SINCE = '2026-11-16'

  test('is found held where the clock had led it', () => {
    const at = (stage: Stage, minutes: number) =>
      foundOf(kept(stage), SINCE, T0 + minutes * MIN)?.stage
    expect(at(running, 10)).toStrictEqual(
      StageJson.Paused({ started: T0, part: 'work', done: 10 * MIN })
    )
    expect(at(running, 24)).toStrictEqual(
      StageJson.Paused({ started: T0, part: 'rest', done: 1.5 * MIN })
    )
    expect(at(running, 180)).toStrictEqual(endedAt(45 * MIN))
    const asked = { started: T0, part: 'work', done: 3 * MIN } as const
    expect(at(StageJson.Asked(asked), 1)).toStrictEqual(StageJson.Paused(asked))
  })

  test('is not kept before it begins, nor found in what does not read', () => {
    expect(keptOf(FOCUS)).toBeNull()
    for (const text of [null, '', '{}', '12', '{"started":1}']) {
      expect(foundOf(text, SINCE, T0)).toBeNull()
    }
  })

  test('goes on until the end of its night, then only gives its minutes to its own day', () => {
    // 23:50 in Paris, held at 23:58
    const started = Date.parse('2026-12-24T22:50:00.000Z')
    const held = StageJson.Paused({ started, part: 'work', done: 8 * MIN })
    const at = (iso: string) => foundOf(kept(held), SINCE, Date.parse(iso))?.stage
    expect(at('2026-12-25T03:59:00.000Z')?._tag).toBe('Paused')
    const over = at('2026-12-25T04:00:00.000Z')
    expect(over).toStrictEqual(endedAt(8 * MIN, started))
    expect(dayOf({ started })).toBe('2026-12-24')
    // A tap says the same as a page loaded: taken up before five, over after
    const taken = (iso: string) => moved(FOCUS, held, 'resume', Date.parse(iso))
    expect(taken('2026-12-25T03:59:00.000Z')._tag).toBe('Running')
    expect(taken('2026-12-25T07:00:00.000Z')).toStrictEqual(over)
    // The second night is not the first
    expect(at('2026-12-26T01:00:00.000Z')?._tag).toBe('Ended')
    // Held in its pause: the first half of its work, never what the pause had run
    const resting = kept(StageJson.Paused({ started, part: 'rest', done: MIN }))
    expect(foundOf(resting, SINCE, Date.parse('2026-12-25T04:00:00.000Z'))?.stage).toStrictEqual(
      endedAt(22.5 * MIN, started)
    )
    // Over before its night ended, it stays as it was, with the total it was sent with
    const sent = endedAt(20 * MIN, started, 20)
    expect(foundOf(kept(sent), SINCE, Date.parse('2026-12-25T07:00:00.000Z'))?.stage).toStrictEqual(
      sent
    )
  })

  test('is not found once its day is out of reach: its action begun again since, or a fortnight gone by', () => {
    const over = (since: string, iso: string) =>
      foundOf(kept(endedAt(20 * MIN)), since, Date.parse(iso))
    // Changed the morning after; one that began on that very day still has it
    expect(over('2026-12-25', '2026-12-25T08:00:00.000Z')).toBeNull()
    expect(over('2026-12-24', '2026-12-25T08:00:00.000Z')).not.toBeNull()
    // The goals tell fourteen days: the 24th until the 6th at midnight in Paris
    expect(over(SINCE, '2027-01-06T22:59:00.000Z')).not.toBeNull()
    expect(over(SINCE, '2027-01-06T23:01:00.000Z')).toBeNull()
  })

  test('is not found once over with nothing to note: under a minute, or a breathing', () => {
    const over = (done: number, sent: number | null = null, since: string | null = SINCE) =>
      foundOf(kept(endedAt(done, T0, sent)), since, T0 + 60 * MIN)
    expect(over(50 * SECOND)).toBeNull()
    expect(over(MIN)).not.toBeNull()
    // A minute typed by hand, sent and not answered
    expect(over(50 * SECOND, 1)).not.toBeNull()
    // Of no action
    expect(over(2 * MIN, null, null)).toBeNull()
    const held = StageJson.Paused({ started: T0, part: 'work', done: MIN })
    expect(foundOf(kept(held), null, T0 + 60 * MIN)?.stage).toStrictEqual(held)
  })
})

describe('a look at the clock', () => {
  // Second by second, what each one comes to
  const told = (fresh: Session, seconds: number) => {
    const passed: Array<readonly [number, string]> = []
    let session: Session = { ...fresh, stage: after(fresh, [['start', 0]]) }
    for (let second = 1; second <= seconds; second += 1) {
      const look = lookedAt(session, T0 + (second - 1) * SECOND, T0 + second * SECOND)
      session = look.session
      if (look.passed !== null) {
        passed.push([second, look.passed])
      }
    }
    return passed
  }

  test('says once each step it comes to: a part, a phase of the breath, the end', () => {
    expect(told(FOCUS, 51 * 60)).toStrictEqual([
      [22.5 * 60, 'part'],
      [27.5 * 60, 'part'],
      [50 * 60, 'end'],
    ])
    expect(told(freshOf(0.25, { cycle: 5 }), 20)).toStrictEqual([
      [5, 'phase'],
      [10, 'phase'],
      [15, 'end'],
    ])
  })
})

describe('the breath', () => {
  const words = (cycle: 4 | 5, seconds: number) =>
    Arr.makeBy(seconds, (second) => breathOf(cycle, second))

  test('goes through its phases, the circle whole when the lungs are', () => {
    const box = words(4, 16)
    expect(Arr.map(box, ({ word }) => word)).toStrictEqual([
      ...Arr.replicate('Inspire', 4),
      ...Arr.replicate('Bloque', 4),
      ...Arr.replicate('Expire', 4),
      ...Arr.replicate('Bloque', 4),
    ])
    expect(Arr.map(box, ({ left }) => left)).toStrictEqual([
      4, 3, 2, 1, 4, 3, 2, 1, 4, 3, 2, 1, 4, 3, 2, 1,
    ])
    expect(Arr.map(box, ({ size }) => size)).toStrictEqual([
      0.25, 0.5, 0.75, 1, 1, 1, 1, 1, 0.75, 0.5, 0.25, 0, 0, 0, 0, 0,
    ])
    expect(breathOf(4, 16)).toStrictEqual(breathOf(4, 0))
    const even = words(5, 10)
    expect(even[4]).toStrictEqual({ word: 'Inspire', left: 1, size: 1 })
    expect(even[5]).toStrictEqual({ word: 'Expire', left: 5, size: 0.8 })
  })
})
