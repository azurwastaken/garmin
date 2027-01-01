import { expect, layer } from '@effect/vitest'
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Option,
  Path,
  pipe,
  Schema,
  String as Str,
} from 'effect'
import { TestClock } from 'effect/testing'

import { answered, fakeClaude } from '../../test/claude.ts'
import { dataDir, put, testLayer } from '../../test/fixtures.ts'
import { Assistant } from '../assistant/assistant.ts'
import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'
import { Database } from '../db.ts'
import { Statuses } from '../morning/statuses.ts'
import { Settings } from '../settings.ts'

import { GoalsJson } from './goal.ts'
import type { Plan } from './goal.ts'
import { Goals } from './goals.ts'
import type { GoalView } from './plans.ts'
import { pianoGoal, PLAY } from './testing.ts'

// The goals' store over a temporary data/, SQLite, the status periods and a fake `claude`

// 11:00 in Paris
const AT = Date.parse('2026-12-24T10:00:00.000Z')

const planNamed = (name: string): Plan => ({
  name,
  why: 'Parce que.',
  actions: [{ text: 'Lire deux pages', cue: 'au lit', per_week: 7, check: null, dose: null }],
})
const STUDY = {
  text: 'Étudier',
  cue: 'après le café',
  per_week: 5,
  check: null,
  dose: { unit: 'min', target: 45, short: 10, step: 5 },
}
const PLANS = [planNamed('Le livre sur l’oreiller'), planNamed('Le matin'), planNamed('À deux')]

// Three ways of keeping « Étudier », as Claude answers when it is asked for them
const VARIANTS = Arr.map(['au réveil', 'après le dîner', 'dans le train'], (cue) => ({
  to: {
    text: 'Étudier',
    cue,
    per_week: 4,
    check: null,
    dose: { unit: 'min', target: 20, short: 5, step: 5 },
  },
  why: 'Tu manques de temps après le café.',
}))

const claude = fakeClaude(() => ({
  stdout: answered({ plans: PLANS, variants: VARIANTS }),
}))

const goalsOver = <E>(assistant: Layer.Layer<Assistant, E, FileSystem.FileSystem>) =>
  testLayer(
    Goals.layer.pipe(
      Layer.provideMerge(Statuses.layer),
      Layer.provideMerge(Settings.layer),
      Layer.provideMerge(assistant),
      Layer.provideMerge(Database.layer)
    )
  )

const signedIn = Assistant.layer.pipe(
  Layer.provide(claude.layer),
  Layer.provide(
    ConfigProvider.layer(
      ConfigProvider.fromUnknown({ CLAUDE_CODE_OAUTH_TOKEN: 'made-up-token', PATH: '/usr/bin' })
    )
  )
)

const encodeGoals = Schema.encodeEffect(Schema.fromJsonString(GoalsJson))

const newGoal = Effect.gen(function* () {
  yield* TestClock.setTime(AT)
  return yield* (yield* Goals).create({
    title: 'Lire vingt livres',
    why: 'je dors mieux sans écran',
    by: null,
    measure: { label: 'Livres finis', unit: 'livres', start: 0, target: 20 },
  })
})

layer(goalsOver(signedIn))('Goals', (test) => {
  test.effect('follows a method from the ticks, the watch and the status periods', () =>
    Effect.gen(function* () {
      const service = yield* Goals
      const goal = yield* newGoal
      const started = yield* service.start(goal.id, {
        name: 'Lire et marcher',
        why: null,
        actions: [
          { text: 'Lire dix pages', cue: 'après le café', per_week: 7, check: null },
          {
            text: 'Marcher',
            cue: 'après le déjeuner',
            per_week: 7,
            check: { metric: 'steps', at_least: 8000 },
          },
        ],
      })
      const [reading, walking] = Arr.map(started.method?.actions ?? [], (action) => action.id)
      // Four days later: ticked the 25th, ill the 26th, a walk the 27th; the 28th is today
      yield* TestClock.setTime(Date.parse('2026-12-28T10:00:00.000Z'))
      yield* service.tick(goal.id, { action: reading ?? goal.id, day: '2026-12-25', done: true })
      yield* Statuses.use((statuses) =>
        statuses.set({ from: '2026-12-26', to: '2026-12-26', kind: 'ill', note: 'fièvre' })
      )
      const { sql } = yield* Database
      yield* sql`INSERT INTO daily (day, steps) VALUES ('2026-12-25', 0), ('2026-12-27', 9000)`
      yield* service.note(goal.id, { day: '2026-12-27', value: 1 })
      const [view] = yield* service.views
      // Its walk is read from the steps
      expect(view?.needs_body).toBe(true)
      const states = Arr.map(view?.followed?.adherence.actions ?? [], (action) =>
        Arr.map(Arr.takeRight(action.days, 5), (day) => day.state)
      )
      // The first day not counted, today open; the watch not worn the 25th; ill the 26th
      expect(states).toStrictEqual([
        ['before', 'kept', 'unknown', 'missed', 'open'],
        ['before', 'unknown', 'unknown', 'kept', 'open'],
      ])
      expect(view?.followed?.verdict).toStrictEqual({ kind: 'early' })
      expect(view?.measure?.progress).toStrictEqual({ now: 1, share: 0.05, moved: true })
      // An action read from the data is never ticked
      const refused = yield* Effect.exit(
        service.tick(goal.id, { action: walking ?? goal.id, day: '2026-12-27', done: true })
      )
      expect(Exit.isFailure(refused)).toBe(true)
    })
  )

  test.effect('says a day gone by as it still was: at 00:30, the evening before is not over', () =>
    Effect.gen(function* () {
      const service = yield* Goals
      const goal = yield* newGoal
      const started = yield* service.start(goal.id, planNamed('Dix pages'))
      // The last two days of its action
      const lastDays = (views: ReadonlyArray<GoalView>) =>
        pipe(
          Arr.filter(views, ({ id }) => id === goal.id),
          Arr.flatMap(({ followed }) => followed?.adherence.actions ?? []),
          Arr.flatMap(({ days }) => Arr.takeRight(days, 2)),
          Arr.map(({ day, state }) => `${day} ${state}`)
        )
      yield* TestClock.setTime(Date.parse('2026-12-25T23:30:00.000Z'))
      expect(lastDays(yield* service.views)).toStrictEqual(['2026-12-25 missed', '2026-12-26 open'])
      expect(lastDays(yield* service.viewsOn('2026-12-25'))).toStrictEqual([
        '2026-12-24 before',
        '2026-12-25 open',
      ])
      yield* service.tick(goal.id, {
        action: started.method?.actions[0]?.id ?? goal.id,
        day: '2026-12-25',
        done: true,
      })
      expect(lastDays(yield* service.viewsOn('2026-12-25'))).toStrictEqual([
        '2026-12-24 before',
        '2026-12-25 kept',
      ])
    })
  )

  test.effect('an injury excuses a goal once it needs the body', () =>
    Effect.gen(function* () {
      const service = yield* Goals
      const goal = yield* newGoal
      yield* service.start(goal.id, planNamed('Deux pages'))
      yield* Statuses.use((statuses) =>
        statuses.set({ from: '2026-12-27', to: '2026-12-27', kind: 'injured', note: 'cheville' })
      )
      yield* TestClock.setTime(Date.parse('2026-12-29T10:00:00.000Z'))
      const days = Effect.map(service.views, (views) =>
        Arr.flatMap(views, (view) =>
          view.id === goal.id
            ? [
                view.needs_body,
                ...Arr.map(
                  Arr.takeRight(view.followed?.adherence.actions[0]?.days ?? [], 3),
                  (day) => day.state
                ),
              ]
            : []
        )
      )
      expect(yield* days).toStrictEqual([false, 'missed', 'missed', 'open'])
      yield* service.edit(goal.id, { needs_body: true })
      expect(yield* days).toStrictEqual([true, 'unknown', 'missed', 'open'])
    })
  )

  test.effect('keeps a day’s minutes, and leaves a trip out of what a dose became', () =>
    Effect.gen(function* () {
      const service = yield* Goals
      const goal = yield* newGoal
      const { dose } = STUDY
      const study = { ...STUDY, per_week: 7 }
      expect(
        yield* Effect.exit(
          service.start(goal.id, {
            name: 'Marcher',
            why: null,
            actions: [{ ...study, check: { metric: 'steps', at_least: 8000 } }],
          })
        )
      ).toStrictEqual(
        Exit.fail(
          expect.objectContaining({
            message: 'La mesure valide cette action : elle n’a pas de durée à noter.',
          })
        )
      )
      const started = yield* service.start(goal.id, {
        name: 'Tous les jours',
        why: null,
        actions: [study],
      })
      const [action = goal.id] = Arr.map(started.method?.actions ?? [], (one) => one.id)
      // Two weeks later: nothing the first one, every day of the second, ten minutes today
      yield* TestClock.setTime(Date.parse('2027-01-08T10:00:00.000Z'))
      yield* Effect.forEach(Arr.range(1, 7), (day) =>
        service.tick(goal.id, { action, day: `2027-01-0${day}`, done: true, amount: 45 })
      )
      yield* service.tick(goal.id, { action, day: '2027-01-08', done: true, amount: 10 })
      const followed = Effect.map(
        service.views,
        (views) => Option.getOrNull(Arr.findFirst(views, (view) => view.id === goal.id))?.followed
      )
      const before = yield* followed
      expect(Arr.last(before?.adherence.actions[0]?.days ?? [])).toStrictEqual(
        Option.some({ day: '2027-01-08', state: 'saved', dose, amount: 10 })
      )
      expect(before?.nudge).toBeNull()
      yield* Statuses.use((statuses) =>
        statuses.set({ from: '2026-12-25', to: '2026-12-31', kind: 'travel', note: 'chez mamie' })
      )
      expect((yield* followed)?.nudge).toStrictEqual({
        kind: 'step',
        step: { action, way: 'up', to: 50, whole: { done: 7, due: 7 } },
      })
    })
  )

  test.effect('says what a change took the place of, and sent back it undoes it', () =>
    Effect.gen(function* () {
      const service = yield* Goals
      const goal = yield* newGoal
      const started = yield* service.start(goal.id, {
        name: 'Tous les jours',
        why: null,
        actions: [STUDY],
      })
      const [action = goal.id] = Arr.map(started.method?.actions ?? [], (one) => one.id)
      const hand = { action, day: '2026-12-24' }
      const first = yield* service.tick(goal.id, { ...hand, done: true, amount: 20 })
      expect(first.replaced).toBeNull()
      const skipped = yield* service.tick(goal.id, { ...hand, done: false, why: 'tired' })
      expect(skipped.replaced).toStrictEqual({ done: true, amount: 20 })
      expect(skipped.saved).toMatchObject({ ticks: [], skips: [{ ...hand, why: 'tired' }] })
      const back = yield* service.tick(goal.id, { ...hand, done: true, amount: 20 })
      expect(back.replaced).toStrictEqual({ done: false, why: 'tired' })
      expect(back.saved.ticks).toStrictEqual(first.saved.ticks)
      const none = yield* service.tick(goal.id, { ...hand, done: false })
      expect(none).toMatchObject({ replaced: { done: true }, saved: { ticks: [], skips: [] } })

      const noted = (value: number | null) => service.note(goal.id, { day: '2026-12-24', value })
      expect((yield* noted(3)).replaced).toBeNull()
      expect((yield* noted(4)).replaced).toBe(3)
      const gone = yield* noted(null)
      expect(gone).toMatchObject({ replaced: 4, saved: { measure: { values: [] } } })
    })
  )

  test.effect('starts the seven days of a proposal only as it was read', () =>
    Effect.gen(function* () {
      const service = yield* Goals
      // From a Monday, two sessions a week of the five, « Pas le temps » said once in each
      yield* newGoal
      yield* TestClock.setTime(Date.parse('2027-02-01T10:00:00.000Z'))
      const goal = yield* service.create({
        title: 'Le solfège',
        why: null,
        by: null,
        measure: null,
      })
      const started = yield* service.start(goal.id, {
        name: 'Après le café',
        why: null,
        actions: [STUDY],
      })
      const [action = goal.id] = Arr.map(started.method?.actions ?? [], (one) => one.id)
      yield* TestClock.setTime(Date.parse('2027-02-22T10:00:00.000Z'))
      yield* Effect.forEach(['02', '03', '09', '10', '16', '17'], (day) =>
        service.tick(goal.id, { action, day: `2027-02-${day}`, done: true, amount: 45 })
      )
      yield* Effect.forEach(['04', '11', '18'], (day) =>
        service.tick(goal.id, { action, day: `2027-02-${day}`, done: false, why: 'no_time' })
      )
      const nudge = Effect.map(
        service.views,
        (views) =>
          Option.getOrNull(Arr.findFirst(views, (view) => view.id === goal.id))?.followed?.nudge
      )
      const read = { action, lever: 'move_slot', idea: 'Essaie après le déjeuner.' }
      expect(yield* nudge).toMatchObject({
        kind: 'lever',
        lever: { kind: read.lever, idea: read.idea },
      })

      // Away until the Thursday, four days of the seven: the week is read ahead
      const trip = { from: '2027-02-22', kind: 'travel' } as const
      yield* Statuses.use((statuses) => statuses.set({ ...trip, to: '2027-02-25', note: 'Lyon' }))
      expect(yield* nudge).toMatchObject({ kind: 'lever', lever: { kind: 'use_short' } })
      yield* Statuses.use((statuses) => statuses.remove(trip))

      const before = yield* service.views
      expect(
        yield* Effect.exit(service.challenge(goal.id, { ...read, idea: 'Essaie après le dîner.' }))
      ).toStrictEqual(
        Exit.fail(
          expect.objectContaining({
            _tag: 'ChangeRefused',
            message: 'Cette proposition a changé. Relis-la avant de lancer le défi.',
          })
        )
      )
      expect(yield* service.views).toStrictEqual(before)

      // Taken up on two devices at once, it begins once
      const [[saved], refused] = yield* Effect.partition(
        Arr.replicate(read, 2),
        (asked) => service.challenge(goal.id, asked),
        { concurrency: 2 }
      )
      expect(refused).toMatchObject([{ _tag: 'ChangeRefused' }])
      expect(saved).toMatchObject({
        method: {
          actions: [{ id: action, from: '2027-02-22', cue: 'après le déjeuner', per_week: 5 }],
          former: [{ cue: 'après le café', until: '2027-02-21' }],
        },
        challenges: [{ ...read, from: '2027-02-22' }],
      })
      expect(yield* nudge).toMatchObject({
        kind: 'challenge',
        challenge: { state: 'active', until: '2027-02-28', rate: { done: 0, due: 5 }, open: 7 },
      })
    })
  )

  test.effect('refuses an action read from the meals while nutrition is off, never missed', () =>
    Effect.gen(function* () {
      const service = yield* Goals
      const settings = yield* Settings
      const before = yield* settings.get
      const goal = yield* newGoal
      const meals = {
        text: 'Noter mes repas',
        cue: 'après chaque repas',
        per_week: 7,
        check: { metric: 'meals_logged', at_least: 3 },
      } as const
      const refused = Exit.fail(
        expect.objectContaining({
          _tag: 'ChangeRefused',
          message: 'Cette action se lit dans tes repas, et la partie Nutrition est éteinte.',
        })
      )
      yield* settings.set({ ...before, features: ['goals'] })
      expect(
        yield* Effect.exit(service.start(goal.id, { name: 'Noter', why: null, actions: [meals] }))
      ).toStrictEqual(refused)
      const started = yield* service.start(goal.id, planNamed('Lire'))
      const [reading = goal.id] = Arr.map(started.method?.actions ?? [], (action) => action.id)
      expect(yield* Effect.exit(service.adapt(goal.id, reading, meals))).toStrictEqual(refused)
      // Chosen while nutrition was on, then nutrition turned off: its days say nothing
      yield* settings.set({ ...before, features: ['goals', 'nutrition'] })
      yield* service.adapt(goal.id, reading, meals)
      yield* settings.set({ ...before, features: ['goals'] })
      yield* TestClock.setTime(Date.parse('2027-01-10T10:00:00.000Z'))
      const view = Arr.findFirst(yield* service.views, (one) => one.id === goal.id)
      const days = Option.map(view, (one) =>
        Arr.map(one.followed?.adherence.actions[0]?.days ?? [], (day) => day.state)
      )
      expect(days).toStrictEqual(Option.some([...Arr.makeBy(13, () => 'unknown'), 'open']))
      expect(Option.map(view, (one) => one.followed?.verdict)).toStrictEqual(
        Option.some({ kind: 'unknown' })
      )
      yield* settings.set(before)
    })
  )

  test.effect('refuses a change to a closed goal in French, and saves nothing', () =>
    Effect.gen(function* () {
      const service = yield* Goals
      const goal = yield* newGoal
      yield* service.setState(goal.id, 'reached')
      const exit = yield* Effect.exit(service.note(goal.id, { day: '2026-12-24', value: 3 }))
      expect(exit).toStrictEqual(
        Exit.fail(
          expect.objectContaining({
            _tag: 'ChangeRefused',
            message: 'Cet objectif est terminé. Rouvre-le d’abord.',
          })
        )
      )
      const saved = Arr.findFirst(yield* service.views, (one) => one.id === goal.id)
      expect(Option.map(saved, (one) => one.measure?.values)).toStrictEqual(Option.some([]))
    })
  )

  test.effect('asks Claude for three plans with what failed, and saves none of them', () =>
    Effect.gen(function* () {
      const service = yield* Goals
      const goal = yield* newGoal
      yield* service.start(goal.id, planNamed('Un chapitre chaque soir'))
      yield* TestClock.setTime(Date.parse('2027-01-10T10:00:00.000Z'))
      yield* service.start(goal.id, planNamed('Dix pages'))
      const before = yield* service.views
      const plans = yield* service.propose(goal.id, [])
      expect(plans).toStrictEqual(PLANS)
      expect(yield* service.views).toStrictEqual(before)
      const run = Arr.last(claude.runs)
      expect(run._tag === 'Some' && Str.includes(run.value.input, 'Un chapitre chaque soir')).toBe(
        true
      )
      // The parts on say which metrics Claude may use: none of the meals while nutrition is off
      const schema = run._tag === 'Some' ? Arr.join(run.value.args, ' ') : ''
      expect(schema).toContain('bedtime')
      expect(schema).not.toContain('protein_g')
    })
  )
})

layer(goalsOver(signedIn))('the hard days', (test) => {
  test.effect('are those after a short night, and those of a long session', () =>
    Effect.gen(function* () {
      // Of the 56 days to the 23rd of December, none of the first eight held: four after a night of six
      // hours, four with a run of eighty minutes. Then 28 of the 48 others
      const days = Arr.makeBy(56, (n) => addDays('2026-10-29', n))
      const held = [...Arr.take(Arr.drop(days, 8), 25), '2026-12-17', '2026-12-19', '2026-12-21']
      const goal = pianoGoal({ ticks: Arr.map(held, (day) => ({ action: PLAY, day })) })
      yield* put('goals.json', yield* encodeGoals([goal]))
      const { sql } = yield* Database
      yield* Effect.forEach(
        days,
        (day, n) => sql`INSERT INTO daily (day, sleep_s) VALUES (${day}, ${n < 4 ? 21600 : 28800})`
      )
      yield* Effect.forEach(
        Arr.take(Arr.drop(days, 4), 4),
        (day, n) => sql`INSERT INTO activities
          (id, sport, start_time, start_local, day, moving_s, elapsed_s)
          VALUES (${n + 1}, 'running', ${`${day}T07:00:00Z`}, ${`${day}T08:00:00`}, ${day}, 4800, 4800)`
      )
      yield* TestClock.setTime(AT)
      const [view] = yield* (yield* Goals).views
      expect(view?.followed?.nudge).toMatchObject({ lever: { kind: 'auto_short' } })
    })
  )
})

layer(goalsOver(signedIn))('the variants of an action', (test) => {
  test.effect('are asked of Claude for it alone, and none of them is saved', () =>
    Effect.gen(function* () {
      const service = yield* Goals
      const goal = yield* newGoal
      const started = yield* service.start(goal.id, {
        name: 'Tous les jours',
        why: null,
        actions: [STUDY],
      })
      const [action = goal.id] = Arr.map(started.method?.actions ?? [], (one) => one.id)
      const before = yield* service.views
      expect(yield* service.vary(goal.id, action, [])).toStrictEqual(VARIANTS)
      expect(yield* service.views).toStrictEqual(before)
      const run = Arr.last(claude.runs)
      expect(run._tag === 'Some' && Str.includes(run.value.input, 'après le café')).toBe(true)
      // None of the meals' metrics while nutrition is off
      const schema = run._tag === 'Some' ? Arr.join(run.value.args, ' ') : ''
      expect(schema).toContain('bedtime')
      expect(schema).not.toContain('protein_g')
      expect(yield* Effect.exit(service.vary(goal.id, instantOf(0), []))).toStrictEqual(
        Exit.fail(
          expect.objectContaining({ message: 'Cette action n’est plus dans la méthode suivie.' })
        )
      )
    })
  )
})

layer(goalsOver(Assistant.layer.pipe(Layer.provide(claude.layer))))(
  'Goals without Claude',
  (test) => {
    test.effect('says how to do without the subscription', () =>
      Effect.gen(function* () {
        const goal = yield* newGoal
        const exit = yield* Effect.exit((yield* Goals).propose(goal.id, []))
        expect(exit).toStrictEqual(
          Exit.fail(expect.objectContaining({ _tag: 'AssistantError', code: 'off' }))
        )
      })
    )

    // Last: the file it breaks stays broken
    test.effect('never writes over a file that does not read', () =>
      Effect.gen(function* () {
        yield* put('goals.json', '{ not json')
        const exit = yield* Effect.exit(newGoal)
        expect(Exit.isFailure(exit) && Str.includes(String(exit.cause), 'Unreadable')).toBe(true)
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        expect(yield* fs.readFileString(path.join(yield* dataDir, 'goals.json'))).toBe('{ not json')
      })
    )
  }
)
