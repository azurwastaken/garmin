import { expect, layer } from '@effect/vitest'
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  FileSystem,
  Layer,
  Order,
  Path,
  Result,
  String as Str,
} from 'effect'
import { TestClock } from 'effect/testing'

import { answered, fakeClaude } from '../../test/claude.ts'
import { dataDir, put, rows, sql, testLayer } from '../../test/fixtures.ts'
import { Services } from '../app.ts'
import { Assistant } from '../assistant/assistant.ts'
import { instantOf } from '../caffeine/intake.ts'
import type { Feature } from '../features.ts'
import { daysIn } from '../goals/adherence.ts'
import type { Goal } from '../goals/goal.ts'
import { PIANO, pianoGoal, SING, ticksFrom } from '../goals/testing.ts'
import { Statuses } from '../morning/statuses.ts'
import { Settings } from '../settings.ts'

import type { Experiment } from './experiment.ts'
import { Experiments, experimentsView, proposeExperiments, saveExperiment } from './experiments.ts'
import { COFFEE, trialOf } from './testing.ts'

// The trials over the app's services: a temporary data/, SQLite, the goals, the status periods and a
// fake `claude`

const noon = (day: string) => TestClock.setTime(Date.parse(`${day}T11:00:00.000Z`))
const features = (...parts: ReadonlyArray<Feature>) =>
  Settings.use((settings) => settings.set({ theme: 'refuge', features: parts }))
const goals = (...all: ReadonlyArray<Goal>) => put('goals.json', all)
const trials = (...all: ReadonlyArray<Experiment>) => put('experiments.json', all)

const said = <A, E extends { readonly message: string }, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(
    Effect.result(effect),
    Result.match({ onFailure: ({ message }) => message, onSuccess: () => 'done' })
  )

// The names of what data/ holds, and the trials' file as it is
const written = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* dataDir
  const file = path.join(root, 'experiments.json')
  return {
    names: Arr.sort(yield* fs.readDirectory(root, { recursive: true }), Order.String),
    trials: (yield* fs.exists(file)) ? yield* fs.readFileString(file) : null,
  }
}).pipe(Effect.orDie)

// Nights and steps from the 1st of October to the 5th of December, one in eleven not measured
const nights = Effect.gen(function* () {
  yield* rows(sql`DELETE FROM daily`)
  yield* Effect.forEach(daysIn({ from: '2026-10-01', to: '2026-12-05' }), (day, n) =>
    rows(sql`INSERT INTO daily (day, sleep_score, sleep_s, hrv, resting_hr, steps)
      VALUES (${day}, ${n % 11 === 0 ? null : 55 + ((n * 17) % 40)}, ${22_000 + ((n * 13) % 60) * 100},
        ${40 + ((n * 7) % 25)}, ${48 + ((n * 5) % 9)}, ${n % 13 === 0 ? 0 : 5000 + ((n * 731) % 7000)})`)
  )
})

const MOVED = trialOf({
  title: 'Jouer après le déjeuner',
  intervention: 'Je joue après le déjeuner.',
  measure: { metric: 'goal_adherence', goal: PIANO },
})
const kept = (on: string) => ({ to: 'kept', on, note: null }) as const

layer(testLayer(Services))('the figures of a trial', (test) => {
  test.effect('are the averages SQLite itself gives, an illness left out', () =>
    Effect.gen(function* () {
      yield* nights
      yield* Statuses.use((statuses) =>
        statuses.set({ kind: 'ill', from: '2026-11-02', to: '2026-11-03', note: 'grippe' })
      )
      // An injury leaves none of its days out
      yield* Statuses.use((statuses) =>
        statuses.set({ kind: 'injured', from: '2026-11-20', to: '2026-11-21', note: 'cheville' })
      )
      // The last night is on this morning's row
      yield* noon('2026-11-30')
      const metrics = ['sleep_score', 'sleep_h', 'hrv', 'resting_hr', 'steps'] as const
      yield* trials(
        ...Arr.map(metrics, (metric, n) =>
          trialOf({ id: instantOf(Date.parse(COFFEE) + n), measure: { metric } })
        )
      )
      const before = yield* written
      const view = yield* experimentsView
      expect(yield* written).toStrictEqual(before)

      // The nights on the morning after each day, the steps on the day
      const [was] = yield* rows(sql`SELECT
        round(avg(sleep_score), 1) AS sleep_score, count(sleep_score) AS scores,
        round(avg(sleep_s) / 60) AS sleep_h, round(avg(hrv), 1) AS hrv,
        round(avg(resting_hr), 1) AS resting_hr
        FROM daily WHERE day BETWEEN '2026-10-20' AND '2026-11-16'
          AND day NOT IN ('2026-11-03', '2026-11-04')`)
      const [is] = yield* rows(sql`SELECT
        round(avg(sleep_score), 1) AS sleep_score, count(sleep_score) AS scores,
        round(avg(sleep_s) / 60) AS sleep_h, round(avg(hrv), 1) AS hrv,
        round(avg(resting_hr), 1) AS resting_hr
        FROM daily WHERE day BETWEEN '2026-11-17' AND '2026-11-30'`)
      const [walked] = yield* rows(sql`SELECT
        round(avg(steps) FILTER (WHERE day BETWEEN '2026-10-19' AND '2026-11-15'
          AND day NOT IN ('2026-11-02', '2026-11-03'))) AS was,
        round(avg(steps) FILTER (WHERE day BETWEEN '2026-11-16' AND '2026-11-29')) AS now
        FROM daily WHERE steps > 0`)
      const compared = Arr.map(view.experiments, ({ state }) =>
        state.kind === 'over' && state.result.kind === 'compared' ? state.result : null
      )
      expect(Arr.map(compared, (one) => [one?.before, one?.during])).toStrictEqual([
        [was?.sleep_score, is?.sleep_score],
        [was?.sleep_h, is?.sleep_h],
        [was?.hrv, is?.hrv],
        [was?.resting_hr, is?.resting_hr],
        [walked?.was, walked?.now],
      ])
      expect(compared[0]?.measured).toStrictEqual({ before: was?.scores, during: is?.scores })
      expect(compared[0]?.ill).toStrictEqual({ before: 2, during: 0 })
    })
  )
})

layer(testLayer(Services))('the trials', (test) => {
  test.effect('a file that does not read refuses a trial, and is left as it was', () =>
    Effect.gen(function* () {
      yield* noon('2026-11-16')
      yield* put('experiments.json', '{ not json')
      const refusal =
        'Le fichier experiments.json ne se lit pas : rien n’y est écrit tant qu’il n’est pas réparé.'
      expect(yield* said(experimentsView)).toBe(refusal)
      expect(yield* said(saveExperiment(trialOf()))).toBe(refusal)
      expect((yield* written).trials).toBe('{ not json')
    })
  )

  test.effect('of two trials saved at once for the same days, keep one', () =>
    Effect.gen(function* () {
      yield* noon('2026-11-16')
      yield* trials()
      const { id: _, decision: __, ...input } = trialOf()
      const saved = yield* Effect.all([said(saveExperiment(input)), said(saveExperiment(input))], {
        concurrency: 'unbounded',
      })
      expect(Arr.sort(saved, Order.String)).toStrictEqual([
        'Essaie un seul changement à la fois. «\u00A0Le dernier café avant 14 h\u00A0» dure jusqu’au 29 novembre.',
        'done',
      ])
      const view = yield* experimentsView
      expect(Arr.map(view.experiments, ({ state }) => state.kind)).toStrictEqual(['running'])
      expect([view.today, view.next_day]).toStrictEqual(['2026-11-16', '2026-11-30'])
      const [one] = view.experiments
      yield* Experiments.use((service) =>
        service.decide(one?.id ?? COFFEE, { to: 'dropped', note: null })
      )
      // Saved and dropped the same day: nothing is left of it
      expect(yield* experimentsView).toMatchObject({ experiments: [], next_day: '2026-11-16' })
    })
  )

  test.effect('leave for the next one the day after them all', () =>
    Effect.gen(function* () {
      yield* noon('2026-11-16')
      // Saved last, it comes first
      yield* trials(trialOf({ id: SING, from: '2027-01-04' }), trialOf())
      expect((yield* experimentsView).next_day).toBe('2027-01-18')
      yield* noon('2027-02-01')
      expect((yield* experimentsView).next_day).toBe('2027-02-01')
      // One dropped on the 20th leaves it the 20th
      yield* noon('2026-11-20')
      yield* trials(trialOf({ decision: { to: 'dropped', on: '2026-11-20', note: null } }))
      expect((yield* experimentsView).next_day).toBe('2026-11-20')
    })
  )

  test.effect('are judged by a goal open with a method, and still by it once it is closed', () =>
    Effect.gen(function* () {
      yield* noon('2026-11-16')
      yield* trials()
      yield* features('goals')
      yield* goals(
        pianoGoal(),
        pianoGoal({ id: SING, title: 'Chanter', state: { kind: 'reached', on: '2026-11-01' } }),
        pianoGoal({ id: COFFEE, title: 'Lire', method: null })
      )
      expect((yield* experimentsView).goals).toStrictEqual([
        { id: PIANO, title: 'Apprendre le piano' },
      ])
      const by = (goal: typeof PIANO) =>
        said(saveExperiment({ ...MOVED, measure: { metric: 'goal_volume', goal } }))
      const refusal = 'Choisis un objectif ouvert, avec une méthode en cours.'
      expect([yield* by(SING), yield* by(COFFEE), yield* by(PIANO)]).toStrictEqual([
        refusal,
        refusal,
        'done',
      ])
      yield* noon('2026-11-20')
      yield* goals(pianoGoal({ state: { kind: 'reached', on: '2026-11-19' } }))
      const view = yield* experimentsView
      expect(view.goals).toStrictEqual([])
      expect(view.experiments[0]?.goal_title).toBe('Apprendre le piano')
    })
  )

  test.effect('keep their figures while the goals are off, and offer none of them', () =>
    Effect.gen(function* () {
      yield* noon('2026-11-30')
      // Three days of seven, then six
      yield* goals(
        pianoGoal({
          ticks: ticksFrom('2026-10-19', 'kkk.... kkk.... kkk.... kkk.... kkkkkk. kkkkkk.'),
        })
      )
      yield* trials({ ...MOVED, decision: kept('2026-11-30') })
      yield* features('goals')
      const on = yield* experimentsView
      yield* features()
      const off = yield* experimentsView
      expect(on.experiments[0]?.state).toMatchObject({
        result: { kind: 'compared', before: 60, during: 100, says: 'keep' },
      })
      expect(off.experiments[0]?.state).toStrictEqual(on.experiments[0]?.state)
      expect(on.experiments[0]?.move?.to.cue).toBe('après le déjeuner')
      expect(off.experiments[0]?.move).toBeNull()
      expect([on.goals.length, off.goals.length]).toStrictEqual([1, 0])
      expect(off.leaves).toStrictEqual(['tes données de sommeil', 'tes essais'])
      expect(yield* said(saveExperiment({ ...MOVED, from: '2026-11-30' }))).toBe(
        'Choisis un objectif ouvert, avec une méthode en cours.'
      )
    })
  )

  test.effect('offer to move an action the day the change is kept, and never after', () =>
    Effect.gen(function* () {
      yield* features('goals')
      yield* goals(pianoGoal())
      const moves = Effect.map(experimentsView, ({ experiments }) =>
        Arr.map(experiments, ({ move }) => move?.to.cue ?? null)
      )
      const later = trialOf({
        id: SING,
        intervention: 'Je joue après le dîner.',
        measure: MOVED.measure,
        from: '2026-12-29',
        decision: kept('2027-01-12'),
      })
      yield* trials({ ...MOVED, decision: { ...kept('2026-11-30'), to: 'dropped' } })
      yield* noon('2026-11-30')
      expect(yield* moves).toStrictEqual([null])
      yield* trials({ ...MOVED, decision: kept('2026-11-30') }, later)
      expect(yield* moves).toStrictEqual(['après le déjeuner', null])
      yield* noon('2026-12-01')
      expect(yield* moves).toStrictEqual([null, null])
      yield* noon('2027-01-12')
      expect(yield* moves).toStrictEqual([null, 'après le dîner'])
      yield* noon('2027-02-01')
      expect(yield* moves).toStrictEqual([null, null])
    })
  )

  test.effect('ask nothing of Claude without its sign-in', () =>
    Effect.gen(function* () {
      yield* nights
      yield* trials()
      yield* noon('2026-12-01')
      expect((yield* experimentsView).assistant).toBe(false)
      expect(yield* Effect.flip(proposeExperiments)).toMatchObject({ code: 'off' })
    })
  )
})

const IDEA = {
  title: 'Jouer après le déjeuner',
  intervention: 'Je joue après le déjeuner.',
  hypothesis: 'Est-ce que je jouerai plus souvent ?',
  days: 14,
} as const
const claude = fakeClaude(() => ({
  stdout: answered({ ideas: Arr.map([1, 6, 2], (measure) => ({ ...IDEA, measure })) }),
}))
const withClaude = Assistant.layer.pipe(
  Layer.provide(claude.layer),
  Layer.provide(
    ConfigProvider.layer(
      ConfigProvider.fromUnknown({ CLAUDE_CODE_OAUTH_TOKEN: 'made-up-token', PATH: '/usr/bin' })
    )
  )
)

layer(testLayer(Layer.mergeAll(Services, withClaude)))('three ideas', (test) => {
  test.effect('are not asked for while nothing was measured', () =>
    Effect.gen(function* () {
      yield* noon('2026-12-01')
      expect((yield* experimentsView).assistant).toBe(true)
      expect(yield* said(proposeExperiments)).toBe(
        'Il manque des mesures pour comparer les deux périodes.'
      )
      expect(claude.runs).toHaveLength(0)
    })
  )

  test.effect('come each with its measure, and are not saved', () =>
    Effect.gen(function* () {
      yield* noon('2026-12-01')
      yield* nights
      yield* features('goals', 'caffeine')
      yield* goals(pianoGoal())
      const before = yield* written
      const ideas = yield* proposeExperiments
      expect(Arr.map(ideas, ({ measure }) => measure)).toStrictEqual([
        { metric: 'sleep_score' },
        { metric: 'goal_adherence', goal: PIANO },
        { metric: 'sleep_h' },
      ])
      expect(yield* written).toStrictEqual(before)
      expect(before.trials).toBeNull()
      const sent = Arr.map(claude.runs, ({ input }) => input)
      expect(sent).toHaveLength(1)
      expect(Arr.every(sent, Str.includes('après le café'))).toBe(true)
      expect(Arr.every(sent, Str.includes('nights_with_much'))).toBe(true)
    })
  )

  test.effect('are asked without the parts that are off', () =>
    Effect.gen(function* () {
      yield* noon('2026-12-01')
      yield* features()
      expect(yield* Effect.flip(proposeExperiments)).toMatchObject({ _tag: 'AssistantError' })
      const sent = Arr.join(
        Arr.map(Arr.takeRight(claude.runs, 1), ({ input }) => input),
        ''
      )
      expect(sent).toContain('sleep_score')
      expect(sent).not.toContain('piano')
      expect(sent).not.toContain('nights_with_much')
    })
  )
})
