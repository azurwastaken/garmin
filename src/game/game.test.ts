import { expect, layer } from '@effect/vitest'
import { Array as Arr, Effect, FileSystem, Order, Path } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, test as plain } from 'vitest'

import { dataDir, put, rows, sql, testLayer } from '../../test/fixtures.ts'
import { Services } from '../app.ts'
import { addDays } from '../days.ts'
import type { Feature } from '../features.ts'
import { knownOn, methodOf, pianoGoal, PLAY, playing, ticksFrom } from '../goals/testing.ts'
import { Statuses } from '../morning/statuses.ts'
import { dailyWeighIns } from '../nutrition/trend.ts'
import { Settings } from '../settings.ts'

import { game, gameOf } from './game.ts'
import type { GameReads, GameView } from './game.ts'

// The whole view, on made-up days up to Thursday the 24th of December 2026

const TODAY = '2026-12-24'

const daysFrom = (first: string, count: number) =>
  Arr.map(Arr.range(1, count), (nth) => addDays(first, nth - 1))
const nothing: GameReads = {
  today: TODAY,
  sports: [],
  sessions: [],
  vo2max: null,
  slept: false,
  facts: new Map(),
  goals: null,
  strength: null,
}
const strength = {
  target: 2,
  days: [],
  progressions: [],
  weighIns: dailyWeighIns([]),
  off: new Set<string>(),
}
const levels = ({ pillars }: GameView) => Arr.map(pillars, ({ label, level }) => [label, level])
const idsOf = ({ feats }: GameView) => Arr.map(feats, ({ id }) => id)
const earnedIn = ({ feats }: GameView) =>
  Arr.flatMap(feats, (feat) => (feat.state === 'earned' ? [[feat.id, feat.on]] : []))

describe('the view', () => {
  plain(
    'is each domain at the first level, with no feat to look at, while the parts are off',
    () => {
      const view = gameOf(nothing)
      expect(levels(view)).toStrictEqual([
        ['Endurance', 1],
        ['Récupération', 1],
      ])
      expect(view.records).toStrictEqual({ goals: [], lifts: [] })
      expect(view.feats).toStrictEqual([])
    }
  )

  plain('takes the domain and the feats of each part on, before their first day too', () => {
    expect(idsOf(gameOf({ ...nothing, goals: [] }))).toStrictEqual([
      'first_boss',
      'habit_anchored',
      'comeback',
      'hours_100',
    ])
    const view = gameOf({ ...nothing, strength })
    expect(levels(view)).toStrictEqual([
      ['Endurance', 1],
      ['Renfo', 1],
      ['Récupération', 1],
    ])
    expect(idsOf(view)).toStrictEqual(['strength_15bw', 'strength_block_8w'])
  })

  plain('counts the aerobic sports alone for endurance', () => {
    const lasting = (sport: string) => ({
      sport,
      day: '2026-12-20',
      minutes: 60,
      km: null,
      z45_minutes: 0,
      calories: null,
    })
    const enduranceOf = (sports: ReadonlyArray<string>, sessions = sports) =>
      gameOf({ ...nothing, sports, sessions: Arr.map(sessions, lasting) }).pillars[0]
    const all = ['running', 'road_biking', 'walking', 'strength_training', 'yoga', 'breathwork']
    expect(enduranceOf(all)?.metrics[0]?.value).toBe('3 h')
    // Never an outing yet, whatever else was done; then none for three months
    expect(enduranceOf(['yoga'])?.gate).toBe('Une première sortie lancera ton suivi.')
    expect(enduranceOf(['yoga', 'running'], [])?.gate).toContain('Encore 5 h d’endurance')
  })

  plain('gives a level and its records to an open goal, its feats to any', () => {
    const ticks = ticksFrom('2026-11-23', 'kkkkk.. kkkkk.. kkkkk.. kkkkk..')
    const read = (goal: Parameters<typeof pianoGoal>[0]) => ({
      goal: pianoGoal({ ticks, ...goal }),
      known: knownOn(TODAY),
    })
    const reached = { state: { kind: 'reached' as const, on: TODAY } }
    const seen = (goal: Parameters<typeof pianoGoal>[0]) => {
      const view = gameOf({ ...nothing, goals: [read(goal)] })
      return {
        levels: levels(view),
        records: view.records.goals.length,
        habit: Arr.flatMap(view.feats, (feat) =>
          feat.id === 'habit_anchored' && feat.state === 'earned' ? [feat.on] : []
        ),
      }
    }
    const body = [
      ['Endurance', 1],
      ['Récupération', 1],
    ]
    expect(seen({})).toStrictEqual({
      levels: [['Apprendre le piano', 2], ...body],
      records: 1,
      habit: ['2026-12-20'],
    })
    // One of the body climbs with its domains
    expect(seen({ needs_body: true })).toStrictEqual({
      levels: body,
      records: 1,
      habit: ['2026-12-20'],
    })
    expect(seen(reached)).toStrictEqual({ levels: body, records: 0, habit: ['2026-12-20'] })
  })
})

const features = (...on: ReadonlyArray<Feature>) =>
  Settings.use((settings) => settings.set({ theme: 'refuge', features: on }))

// Every file under data/, with what it holds
const written = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* dataDir
  const names = Arr.sort(yield* fs.readDirectory(root, { recursive: true }), Order.String)
  return yield* Effect.forEach(names, (name) =>
    Effect.map(
      Effect.option(fs.readFileString(path.join(root, name))),
      (text) => [name, text] as const
    )
  )
})

layer(testLayer(Services))('the page’s read', (test) => {
  test.effect('takes the days of each reading from the database, and writes nothing', () =>
    Effect.gen(function* () {
      // 11:00 in Paris
      yield* TestClock.setTime(Date.parse('2026-12-24T10:00:00.000Z'))
      const session = (id: number, sport: string, day: string, minutes: number) =>
        rows(sql`INSERT INTO activities (id, sport, start_time, start_local, day, moving_s)
          VALUES (${id}, ${sport}, ${`${day}T07:00:00Z`}, ${`${day}T08:00:00`}, ${day},
            ${60 * minutes})`)
      yield* Effect.forEach(daysFrom('2026-09-25', 47), (day, index) =>
        session(index + 1, 'running', day, 60)
      )
      yield* session(100, 'yoga', '2026-12-20', 60)
      // Two lifts on the watch at 80 kg, one of them missed, and the last weigh-in before them
      yield* session(200, 'strength_training', '2026-12-01', 50)
      yield* Effect.forEach(
        [
          { reps: 6, kg: 100 },
          { reps: 0, kg: 140 },
        ],
        ({ reps, kg }, idx) =>
          rows(sql`INSERT INTO strength_sets
          (activity_id, idx, category, exercise_name, reps, weight_kg, source)
          VALUES (200, ${idx}, 'DEADLIFT', 'ROMANIAN_DEADLIFT', ${reps}, ${kg}, 'fit')`)
      )
      // A heavier one noted in the logbook, its day on the watch too: one session
      yield* session(201, 'strength_training', '2026-12-08', 50)
      yield* rows(sql`INSERT INTO strength_log (session_time, idx, day, finished, source, session,
          title, exercise, name, set_no, reps, weight_kg, equipment)
        VALUES ('2026-12-08T07:00:00.000Z', 0, '2026-12-08', '2026-12-08T07:50:00.000Z', 'program',
          'A', 'Séance A', 'romanian_deadlift', 'Soulevé de terre roumain', 1, 1, 110, 'barbell')`)
      yield* rows(sql`INSERT INTO body (time, day, weight_kg)
        VALUES ('2026-11-30T06:00:00Z', '2026-11-30', 80), ('2026-12-23T06:00:00Z', '2026-12-23', 90),
          ('2026-11-10T06:00:00Z', '2026-11-10', 90)`)
      yield* rows(sql`INSERT INTO daily (day, vo2max, sleep_s, steps)
        VALUES ('2026-09-25', 60, NULL, NULL), ('2026-11-26', 52, 28800, 9000),
          ('2026-11-27', 47, 25200, 9000), ('2026-12-24', NULL, 25199, 100)`)
      yield* put('goals.json', [
        pianoGoal({ ticks: ticksFrom('2026-12-21', 'kk', PLAY), milestones: [] }),
      ])
      yield* features('game', 'goals', 'strength')
      const before = yield* written

      const view = yield* game
      expect(yield* written).toStrictEqual(before)
      expect(view.today).toBe(TODAY)
      expect(
        Arr.map(view.pillars, ({ label, level, metrics }) => [
          label,
          level,
          ...Arr.map(metrics, ({ value }) => value),
        ])
      ).toStrictEqual([
        ['Apprendre le piano', 1, '1 h 30'],
        ['Endurance', 6, '46 h', '7', '47'],
        ['Renfo', 1, '2', '1,5'],
        ['Récupération', 1, '1', '1'],
      ])
      expect(view.records.lifts).toStrictEqual([
        {
          key: 'DEADLIFT/ROMANIAN_DEADLIFT',
          name: 'Soulevé de terre roumain',
          top_kg: 110,
          e1rm_kg: 120,
        },
      ])
      expect(earnedIn(view)).toStrictEqual([['strength_15bw', '2026-12-01']])

      // A goal read from the meals keeps its days while nutrition is off, and the domains say nothing
      const noted = playing({
        dose: null,
        per_week: 1,
        check: { metric: 'meals_logged', at_least: 1 },
      })
      yield* put('goals.json', [pianoGoal({ method: methodOf([noted]) })])
      yield* Effect.forEach(
        Arr.map(Arr.range(0, 3), (week) => addDays('2026-11-25', 7 * week)),
        (day) =>
          rows(sql`INSERT INTO meals (time, day, kind)
            VALUES (${`${day}T11:00:00Z`}, ${day}, 'lunch')`)
      )
      const fed = yield* game
      expect(earnedIn(fed)).toContainEqual(['habit_anchored', '2026-12-20'])
      expect(fed.pillars[0]?.metrics[0]?.value).toBe('4')
      expect(
        Arr.flatMap(fed.pillars, ({ metrics }) => Arr.map(metrics, ({ label }) => label))
      ).not.toContain('Repas notés')

      // Six nights a week, four on time of the six measured in the last one: closed on the Sunday nobody
      // measured, it has what it would have open
      yield* Effect.forEach(daysFrom('2026-11-23', 27), (day) =>
        rows(sql`INSERT OR REPLACE INTO daily (day, sleep_s)
          VALUES (${day}, ${day < '2026-12-18' ? 28800 : 21600})`)
      )
      const slept = playing({ dose: null, per_week: 6, check: { metric: 'sleep_h', at_least: 7 } })
      const state = { kind: 'reached' as const, on: '2026-12-20' }
      yield* put('goals.json', [pianoGoal({ method: methodOf([slept]), state })])
      expect(earnedIn(yield* game)).toContainEqual(['habit_anchored', '2026-12-20'])

      // The parts off are not read: a goals' file nobody can read stops nothing
      yield* put('goals.json', '{')
      const refused = yield* Effect.flip(game)
      expect(refused._tag).toBe('Unreadable')
      yield* features('game')
      const alone = yield* game
      expect(Arr.map(alone.pillars, ({ label }) => label)).toStrictEqual([
        'Endurance',
        'Récupération',
      ])
      expect(alone.feats).toStrictEqual([])

      // In bed until Wednesday the 28th of October, a first session on the Thursday, hurt then away for
      // three days of the next two weeks, one session each, then two a week: eight weeks, the first asked
      // its share of the days that came before the session too
      yield* rows(sql`DELETE FROM activities`)
      const weeks = Arr.makeBy(8, (week) => addDays('2026-10-26', 7 * week))
      yield* Effect.forEach(
        Arr.zip(['ill', 'injured', 'holiday'] as const, weeks),
        ([kind, from]) =>
          Statuses.use((statuses) =>
            statuses.set({ kind, from, to: addDays(from, 2), note: 'Au repos' })
          )
      )
      const trained = [
        ...Arr.map(Arr.take(weeks, 3), (monday) => addDays(monday, 3)),
        ...Arr.flatMap(Arr.drop(weeks, 3), (monday) => [monday, addDays(monday, 2)]),
      ]
      yield* Effect.forEach(trained, (day, index) =>
        session(300 + index, 'strength_training', day, 50)
      )
      yield* features('game', 'strength')
      expect(earnedIn(yield* game)).toContainEqual(['strength_block_8w', '2026-12-20'])

      // On a Sunday, the first of the 13 weeks begins on the day before the 90 days: its run counts for
      // that week alone, its VO₂ max for nothing
      yield* TestClock.setTime(Date.parse('2026-12-27T10:00:00.000Z'))
      yield* session(400, 'running', '2026-09-28', 60)
      yield* rows(sql`DELETE FROM daily`)
      yield* rows(sql`INSERT INTO daily (day, vo2max) VALUES ('2026-09-28', 60)`)
      const sunday = yield* game
      expect(Arr.map(sunday.pillars[0]?.metrics ?? [], ({ value }) => value)).toStrictEqual([
        '0 min',
        '1',
      ])
      // Its days are known, and none of its nights ever was
      expect(sunday.pillars[2]?.gate).toBe('Tes premières nuits apparaîtront ici.')
    })
  )
})
