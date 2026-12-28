import { expect, layer } from '@effect/vitest'
import { Array as Arr, ConfigProvider, Effect, FileSystem, Layer, Path } from 'effect'
import { TestClock } from 'effect/testing'

import { answered, fakeClaude } from '../../test/claude.ts'
import { dataDir, put, rows, sql, testLayer } from '../../test/fixtures.ts'
import { gpxText, syntheticCourse } from '../../test/races.ts'
import { Services } from '../app.ts'
import { Assistant } from '../assistant/assistant.ts'
import { instantOf } from '../caffeine/intake.ts'
import type { Feature } from '../features.ts'
import { methodOf, PIANO, pianoGoal, PLAY, playing, ticksFrom } from '../goals/testing.ts'
import { SlugSchema } from '../races/slug.ts'
import { Settings } from '../settings.ts'

import type { SeasonEdit } from './season.ts'
import { Seasons } from './seasons.ts'

// The seasons' store over a real data/, SQLite, the races, the goals, the logbook and a fake `claude`:
// « Cap sur l’hiver » from Monday the 2nd of November 2026 to Sunday the 24th of January 2027

// 11:00 in Paris
const on = (day: string) => TestClock.setTime(Date.parse(`${day}T10:00:00.000Z`))
const TODAY = '2026-12-26'
const QUAYS = SlugSchema.make('quais-2027')
const STUDY = instantOf(Date.parse('2026-10-06T08:00:00Z'))
const NOBODY = instantOf(Date.parse('2020-01-01T00:00:00Z'))

const WINTER: SeasonEdit = {
  name: 'Cap sur l’hiver',
  from: '2026-11-02',
  to: '2027-01-24',
  focus_goals: [PIANO],
  bosses: [
    { kind: 'race', slug: QUAYS },
    { kind: 'milestone', goal: PIANO, milestone: STUDY },
  ],
  note: 'Courir léger, dormir',
}

const claude = fakeClaude(() => ({ stdout: answered({ summary: 'Une saison tenue.' }) }))
const signedIn = Assistant.layer.pipe(
  Layer.provide(claude.layer),
  Layer.provide(
    ConfigProvider.layer(
      ConfigProvider.fromUnknown({ CLAUDE_CODE_OAUTH_TOKEN: 'made-up-token', PATH: '/usr/bin' })
    )
  )
)
// Built apart from the services' own, whose assistant has no sign-in
const seasonsOver = testLayer(
  Layer.fresh(Seasons.layer.pipe(Layer.provide(signedIn))).pipe(Layer.provideMerge(Services))
)

const features = (...parts: ReadonlyArray<Feature>) =>
  Settings.use((settings) => settings.set({ theme: 'refuge', features: parts }))

const fileText = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const file = path.join(yield* dataDir, 'seasons.json')
  return (yield* fs.exists(file)) ? yield* fs.readFileString(file) : null
}).pipe(Effect.orDie)

const activity = (
  id: number,
  sport: string,
  day: string,
  { km = 8, elapsed_s = 2700 }: { readonly km?: number; readonly elapsed_s?: number } = {}
) =>
  rows(sql`INSERT INTO activities (id, sport, start_time, start_local, day, distance_m, elapsed_s)
    VALUES (${id}, ${sport}, ${`${day}T07:00:00Z`}, ${`${day}T08:00:00`}, ${day}, ${1000 * km},
      ${elapsed_s})`)

// A race of 10 km on the 3rd of January, a goal of piano with a milestone, nothing done
const world = Effect.gen(function* () {
  yield* on(TODAY)
  yield* features('game', 'goals', 'races', 'strength')
  yield* put('races/quais-2027.gpx', gpxText(syntheticCourse([[10_000, 0]]).points))
  yield* put('races/quais-2027.json', {
    name: '10 km des quais',
    date: '2027-01-03',
    elevation: { source: 'gpx' },
  })
  yield* put('goals.json', [
    pianoGoal({
      method: methodOf([playing({ from: '2026-11-02' })]),
      ticks: ticksFrom('2026-12-21', 'kkkk'),
      milestones: [{ id: STUDY, text: 'Jouer une étude', by: '2027-01-16', done: null }],
    }),
  ])
  yield* put('seasons.json', [])
  yield* rows(sql`DELETE FROM activities`)
  yield* rows(sql`DELETE FROM planned_workouts`)
})

const statesOf = Effect.map(
  Seasons.use((seasons) => seasons.view),
  ({ head }) => Arr.map(head?.bosses ?? [], ({ state }) => state)
)

layer(seasonsOver)('Seasons', (test) => {
  test.effect('starts with none, and keeps one with its tests and what it asks of them', () =>
    Effect.gen(function* () {
      yield* world
      const seasons = yield* Seasons
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      yield* fs.remove(path.join(yield* dataDir, 'seasons.json'))
      const empty = yield* seasons.view
      expect({ ...empty, choices: null }).toStrictEqual({
        today: TODAY,
        head: null,
        ahead: [],
        past: [],
        choices: null,
      })
      expect(Arr.map(empty.choices.goals ?? [], ({ ref }) => ref)).toStrictEqual([PIANO])
      expect(Arr.map(empty.choices.races ?? [], ({ ref }) => ref)).toStrictEqual([
        { kind: 'race', slug: QUAYS },
      ])
      expect(Arr.map(empty.choices.milestones ?? [], ({ day }) => day)).toStrictEqual([
        '2027-01-16',
      ])
      expect(yield* seasons.tag).toBeNull()

      // A run before the season, one in it, one today and planned today, two to come, a ride planned
      yield* activity(1, 'running', '2026-11-01')
      yield* activity(2, 'trail_running', '2026-11-02')
      yield* activity(3, 'running', TODAY)
      yield* activity(4, 'cycling', '2026-12-24')
      yield* Effect.forEach(
        [
          ['running', TODAY],
          ['running', '2026-12-30'],
          ['running', '2027-01-02'],
          ['running', '2026-12-25'],
          ['cycling', '2026-12-29'],
        ],
        ([sport, day], id) =>
          rows(sql`INSERT INTO planned_workouts (id, day, name, sport)
            VALUES (${id}, ${day}, 'Séance', ${sport})`)
      )
      const saved = yield* seasons.save(null, WINTER)
      expect(saved).toStrictEqual({
        ...WINTER,
        id: instantOf(Date.parse(`${TODAY}T10:00:00.000Z`)),
        review: null,
      })
      const { head } = yield* seasons.view
      expect(head?.season).toStrictEqual(saved)
      expect(head?.time).toStrictEqual({ weeks: 12, state: 'active', week: 8, left: 29 })
      expect(head?.focus).toStrictEqual(['Apprendre le piano'])
      expect(
        Arr.map(head?.bosses ?? [], (boss) => (boss.state === 'missing' ? null : boss.prep))
      ).toStrictEqual([
        { state: 'counted', unit: 'runs', done: 2, asked: 4 },
        // Four times 45 minutes, out of five times a week over the eleven weeks to the 16th of January
        { state: 'counted', unit: 'minutes', done: 180, asked: 2443 },
      ])
      expect(yield* seasons.tag).toStrictEqual({
        name: 'Cap sur l’hiver',
        week: 8,
        weeks: 12,
        goals: [PIANO],
      })
      // A goal it no longer has in front is named no more
      yield* seasons.save(saved.id, { focus_goals: [] })
      expect((yield* seasons.view).head?.focus).toStrictEqual([])
    })
  )

  test.effect('changes what is said and no more, and takes a season away', () =>
    Effect.gen(function* () {
      yield* world
      const seasons = yield* Seasons
      const { id } = yield* seasons.save(null, WINTER)
      const renamed = yield* seasons.save(id, { name: 'L’hiver au calme' })
      expect(renamed).toStrictEqual({ ...WINTER, id, name: 'L’hiver au calme', review: null })
      const before = yield* fileText
      const early = yield* Effect.flip(seasons.save(id, { review: 'Bravo.' }))
      expect(early.message).toBe('Le bilan s’écrit une fois la saison terminée.')
      const unknown = yield* Effect.flip(seasons.save(id, { focus_goals: [NOBODY] }))
      expect(unknown.message).toBe('Un des objectifs choisis n’est plus disponible.')
      const gone = yield* Effect.flip(seasons.remove(NOBODY))
      expect(gone.message).toBe('Cette saison n’existe plus.')
      expect(yield* fileText).toBe(before)
      expect(yield* seasons.remove(id)).toStrictEqual(renamed)
      expect((yield* seasons.view).head).toBeNull()
    })
  )

  test.effect('reads the tests again at each call: a watch synced late wins the race', () =>
    Effect.gen(function* () {
      yield* world
      const seasons = yield* Seasons
      yield* seasons.save(null, WINTER)
      expect(yield* statesOf).toStrictEqual(['ahead', 'ahead'])
      yield* on('2027-01-04')
      expect(yield* statesOf).toStrictEqual(['missed', 'ahead'])
      // The warm-up, then the race itself: 10 km in 49 min 38
      yield* activity(1, 'running', '2027-01-03', { km: 2.1, elapsed_s: 800 })
      expect(yield* statesOf).toStrictEqual(['missed', 'ahead'])
      yield* activity(2, 'running', '2027-01-03', { km: 9.9, elapsed_s: 2978 })
      const { head } = yield* seasons.view
      expect(head?.bosses[0]).toMatchObject({ state: 'defeated', on: '2027-01-03', time_s: 2978 })
      // Its season starts after it: it was run before, and stands
      yield* seasons.save(head?.season.id ?? null, { from: '2027-01-04', to: '2027-03-28' })
      expect((yield* seasons.view).head?.bosses[0]).toMatchObject({
        state: 'defeated',
        time_s: 2978,
        prep: null,
      })
    })
  )

  test.effect('hides what a part that is off has in it, and takes nothing away', () =>
    Effect.gen(function* () {
      yield* world
      const seasons = yield* Seasons
      const { id } = yield* seasons.save(null, WINTER)
      yield* features('game', 'goals')
      expect(yield* statesOf).toStrictEqual(['ahead'])
      yield* features('game')
      const { head, choices } = yield* seasons.view
      expect({ focus: head?.focus, bosses: head?.bosses, choices }).toStrictEqual({
        focus: [],
        bosses: [],
        choices: { goals: null, races: null, milestones: null },
      })
      // Saved again as the form gives it back: what is hidden stays
      const kept = yield* seasons.save(id, { ...WINTER, name: 'L’hiver' })
      expect(kept.bosses).toStrictEqual(WINTER.bosses)
      expect(kept.focus_goals).toStrictEqual([PIANO])
      // Nothing of a part that is off is read, nor asked for on a goal's card once « Progression » is
      yield* put('goals.json', '{')
      expect((yield* seasons.view).head?.season.name).toBe('L’hiver')
      expect((yield* seasons.tag)?.name).toBe('L’hiver')
      yield* features('goals')
      expect(yield* seasons.tag).toBeNull()
    })
  )

  test.effect('names no season on a card before its first day, nor after its last', () =>
    Effect.gen(function* () {
      yield* world
      const seasons = yield* Seasons
      yield* seasons.save(null, { ...WINTER, from: '2026-12-27', to: '2027-01-24' })
      expect(yield* seasons.tag).toBeNull()
      yield* on('2026-12-27')
      expect((yield* seasons.tag)?.week).toBe(1)
      yield* on('2027-01-24')
      expect((yield* seasons.tag)?.week).toBe(5)
      yield* on('2027-01-25')
      expect(yield* seasons.tag).toBeNull()
    })
  )

  test.effect(
    'leaves a file that does not read as it was, and the goals’ cards without a line',
    () =>
      Effect.gen(function* () {
        yield* world
        const seasons = yield* Seasons
        yield* put('seasons.json', '[{"id": "broken"')
        const refused = yield* Effect.all([
          Effect.flip(seasons.view),
          Effect.flip(seasons.report(NOBODY)),
          Effect.flip(seasons.save(null, WINTER)),
        ])
        expect(Arr.map(refused, ({ _tag }) => _tag)).toStrictEqual(Arr.replicate('Unreadable', 3))
        expect(yield* seasons.tag).toBeNull()
        expect(yield* fileText).toBe('[{"id": "broken"')
      })
  )

  test.effect('tells a season once it is over, and keeps what one writes of it', () =>
    Effect.gen(function* () {
      yield* world
      const seasons = yield* Seasons
      yield* activity(1, 'running', '2027-01-03', { km: 10, elapsed_s: 2978 })
      yield* activity(2, 'strength_training', '2026-10-20')
      yield* activity(3, 'strength_training', '2026-12-01')
      yield* Effect.forEach(
        [
          { id: 2, kg: 80 },
          { id: 3, kg: 90 },
        ],
        ({ id, kg }) =>
          rows(sql`INSERT INTO strength_sets
            (activity_id, idx, category, exercise_name, reps, weight_kg, source)
            VALUES (${id}, 0, 'DEADLIFT', 'ROMANIAN_DEADLIFT', 6, ${kg}, 'fit')`)
      )
      const { id } = yield* seasons.save(null, WINTER)
      yield* on('2027-01-24')
      expect(yield* seasons.report(id)).toBeNull()
      yield* on('2027-01-25')
      expect(yield* seasons.report(NOBODY)).toBeNull()
      const report = yield* seasons.report(id)
      expect(report?.focus).toStrictEqual(['Apprendre le piano'])
      expect(Arr.map(report?.bosses ?? [], ({ state }) => state)).toStrictEqual([
        'defeated',
        'missed',
      ])
      expect(report?.records).toStrictEqual([
        { kind: 'lift', title: 'Soulevé de terre roumain', kg: 90 },
      ])
      yield* features('game', 'goals', 'races')
      expect((yield* seasons.report(id))?.records).toStrictEqual([])

      const reviewed = yield* seasons.save(id, { review: 'Une bonne saison.' })
      expect(reviewed).toStrictEqual({
        ...WINTER,
        id,
        review: { written_on: '2027-01-25', summary: 'Une bonne saison.' },
      })
    })
  )

  test.effect('asks Claude for a draft with the season’s figures alone, and saves nothing', () =>
    Effect.gen(function* () {
      yield* world
      const seasons = yield* Seasons
      const { id } = yield* seasons.save(null, WINTER)
      const early = yield* Effect.flip(seasons.draft(id))
      expect(early.message).toBe('Pas de saison terminée à cette adresse.')
      expect(claude.runs).toHaveLength(0)
      yield* on('2027-01-25')
      const before = yield* fileText
      expect(yield* seasons.draft(id)).toBe('Une saison tenue.')
      expect(yield* fileText).toBe(before)
      const [run] = claude.runs
      expect(claude.runs).toHaveLength(1)
      expect(run?.input).toContain('10 km des quais')
      expect(run?.input).toContain('Apprendre le piano')
      for (const kept of [id, PIANO, STUDY, PLAY, QUAYS, 'Courir léger, dormir']) {
        expect(run?.input).not.toContain(kept)
      }
    })
  )
})
