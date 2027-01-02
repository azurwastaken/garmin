import { assert, describe, test } from '@effect/vitest'
import { Array as Arr } from 'effect'

import type { Replacements, RunExercise, SessionRun } from '../../strength/strength.ts'

import { asRun, canReplace, offersOf, replace } from './replace.ts'
import {
  advance,
  back,
  begin,
  currentOf,
  finish,
  fresh,
  kept,
  loggedSets,
  restored,
  skip,
} from './run.ts'
import type { Run } from './run.ts'
import { exerciseOf, SESSION, stepOf } from './testing.ts'
import { whereLabel } from './words.ts'

const T0 = Date.parse('2026-03-10T18:00:00.000Z')

const lunge = exerciseOf({ id: 'lunge', name: 'Fente', per_side: true })
const press = exerciseOf({
  id: 'leg_press',
  name: 'Presse à cuisses',
  needs: 'Machine',
  advice: { equipment: 'machine', per_hand: false, step_kg: 5, kg: 60 },
})
const single = exerciseOf({ id: 'single_leg_press', name: 'Presse sur une jambe', per_side: true })
const row = exerciseOf({ id: 'row', name: 'Rowing' })

const offering = (...offers: ReadonlyArray<RunExercise>): Replacements => ({
  groups: ['Quadriceps'],
  offers,
  spared: false,
})

// Three sets of lunges a side, then two of rows
const LUNGES: SessionRun = {
  ...SESSION,
  steps: [
    ...Arr.flatMap([1, 2, 3], (set) => [
      stepOf({
        key: `lunge-0-${set}-left`,
        exercise: 'lunge',
        name: 'Fente',
        set,
        sets: 3,
        side: 'left',
        rest_s: 10,
      }),
      stepOf({
        key: `lunge-0-${set}-right`,
        exercise: 'lunge',
        name: 'Fente',
        set,
        sets: 3,
        side: 'right',
        rest_s: 90,
      }),
    ]),
    ...Arr.map([1, 2], (set) =>
      stepOf({
        key: `row-0-${set}`,
        exercise: 'row',
        name: 'Rowing',
        set,
        sets: 2,
        rest_s: set === 2 ? 0 : 60,
      })
    ),
  ],
  exercises: { lunge, row },
  replacements: { lunge: offering(press, single), row: offering(press) },
}

// The step done as asked, its rest over
const done = (session: SessionRun, run: Run): Run => {
  const applied = asRun(session, run)
  const current = currentOf(applied, run)
  assert.isDefined(current)
  const next = finish(applied, run, { ...current.entry }, T0)
  return next.phase === 'rest' ? advance(applied, next, T0) : next
}
const times = (count: number, session: SessionRun, run: Run): Run =>
  count === 0 ? run : times(count - 1, session, done(session, run))
const start = (session: SessionRun) => begin(session, fresh(session), T0)
const keys = (session: SessionRun, run: Run) =>
  Arr.map(asRun(session, run).steps, (step) => step.key)
const logged = (session: SessionRun, run: Run) =>
  Arr.map(loggedSets(asRun(session, run), run.entries), (set) => [set.exercise, set.set, set.side])

describe('replace', () => {
  test('keeps the sets done and does the others with the other exercise, both sides at once', () => {
    const run = replace(LUNGES, times(2, LUNGES, start(LUNGES)), press)
    assert.deepStrictEqual(keys(LUNGES, run), [
      'lunge-0-1-left',
      'lunge-0-1-right',
      'leg_press-0-2',
      'leg_press-0-3',
      'row-0-1',
      'row-0-2',
    ])
    const steps = asRun(LUNGES, run).steps
    assert.deepStrictEqual([steps[2]?.rest_s, steps[2]?.reps, steps[2]?.side], [90, 10, null])
    const over = times(4, LUNGES, run)
    assert.strictEqual(over.phase, 'done')
    assert.deepStrictEqual(logged(LUNGES, over), [
      ['lunge', 1, 'left'],
      ['lunge', 1, 'right'],
      ['leg_press', 2, null],
      ['leg_press', 3, null],
      ['row', 1, null],
      ['row', 2, null],
    ])
  })

  test('after a left side done, the right one alone', () => {
    const run = times(3, LUNGES, start(LUNGES))
    assert.deepStrictEqual(keys(LUNGES, replace(LUNGES, run, single)).slice(2, 6), [
      'lunge-0-2-left',
      'single_leg_press-0-2-right',
      'single_leg_press-0-3-left',
      'single_leg_press-0-3-right',
    ])
    assert.deepStrictEqual(keys(LUNGES, replace(LUNGES, run, press)).slice(2, 5), [
      'lunge-0-2-left',
      'leg_press-0-2',
      'leg_press-0-3',
    ])
  })

  test('a left side done, then both sides at once, then the first again: the session asked for', () => {
    const run = times(3, LUNGES, start(LUNGES))
    const pressed = replace(LUNGES, run, press)
    const back = replace(asRun(LUNGES, pressed), pressed, lunge)
    assert.deepStrictEqual(asRun(LUNGES, back).steps, LUNGES.steps)
    assert.strictEqual(currentOf(asRun(LUNGES, back), back)?.step.key, 'lunge-0-2-right')
    assert.deepStrictEqual(
      Arr.filter(logged(LUNGES, times(5, LUNGES, back)), ([exercise]) => exercise === 'lunge'),
      Arr.flatMap([1, 2, 3], (set) => [
        ['lunge', set, 'left'],
        ['lunge', set, 'right'],
      ])
    )
  })

  test('whatever was taken in between, the session is the last one’s, no side twice', () => {
    const choices = [lunge, press, single]
    // Each of the first steps done, or passed
    const begun = Arr.flatMap([0, 1, 2, 3, 4, 5], (count) =>
      Arr.map([0, 1, 2, 3, 4, 5], (passed) =>
        Arr.reduce(
          Arr.makeBy(count, (index) => index),
          start(LUNGES),
          (run, index) => (index === passed ? skip(LUNGES, run) : done(LUNGES, run))
        )
      )
    )
    for (const run of begun) {
      for (const by of choices) {
        const straight = keys(LUNGES, replace(LUNGES, run, by))
        assert.deepStrictEqual(Arr.dedupe(straight), straight)
        for (const one of choices) {
          const first = replace(LUNGES, run, one)
          const then = replace(asRun(LUNGES, first), first, by)
          assert.deepStrictEqual(keys(LUNGES, then), straight, `${one.id}, then ${by.id}`)
        }
      }
    }
  })

  test('takes the first exercise back, and another after it', () => {
    const run = times(2, LUNGES, start(LUNGES))
    const pressed = replace(LUNGES, run, press)
    assert.deepStrictEqual(
      Arr.map(offersOf(asRun(LUNGES, pressed), pressed).offers, ({ id }) => id),
      ['lunge', 'single_leg_press']
    )
    assert.deepStrictEqual(
      keys(LUNGES, replace(asRun(LUNGES, pressed), pressed, lunge)),
      keys(LUNGES, run)
    )
  })

  test('put back, its steps are those the session asked for, whole', () => {
    const session: SessionRun = {
      ...LUNGES,
      steps: Arr.map(LUNGES.steps, (step) => ({ ...step, tempo: '3-0-3' })),
    }
    const other = replace(session, fresh(session), press)
    const swapped = asRun(session, other)
    assert.deepStrictEqual(
      Arr.map(Arr.take(swapped.steps, 3), ({ exercise, side, stands_for, tempo }) => [
        exercise,
        side,
        stands_for,
        tempo,
      ]),
      Arr.map([1, 2, 3], () => ['leg_press', null, 'lunge', null])
    )
    assert.deepStrictEqual(asRun(session, replace(swapped, other, lunge)).steps, session.steps)
  })
  test('offers no exercise the session does elsewhere', () => {
    const pressed = times(2, LUNGES, replace(LUNGES, times(2, LUNGES, start(LUNGES)), press))
    assert.deepStrictEqual(offersOf(asRun(LUNGES, pressed), pressed).offers, [])
  })

  test('starts from the replacement’s own load', () => {
    const run = replace(LUNGES, start(LUNGES), press)
    assert.strictEqual(currentOf(asRun(LUNGES, run), run)?.entry.kg, 60)
  })

  test('counts as the exercise it stands for', () => {
    const run = replace(LUNGES, times(2, LUNGES, start(LUNGES)), press)
    assert.strictEqual(whereLabel(asRun(LUNGES, run).steps, run.index), 'Exercice 1 sur 2')
  })

  test('is still there after a reload, its machine as read last', () => {
    const run = replace(LUNGES, times(2, LUNGES, start(LUNGES)), press)
    const again = restored(kept(run), LUNGES)
    assert.deepStrictEqual(again, run)
    const noted = { ...press, machine: { note: 'Siège 4', step_kg: 7 } }
    const read = asRun(
      { ...LUNGES, replacements: { ...LUNGES.replacements, lunge: offering(noted) } },
      again
    )
    assert.strictEqual(read.exercises['leg_press']?.machine?.step_kg, 7)
    // No longer offered: as it was taken
    assert.strictEqual(
      asRun({ ...LUNGES, replacements: {} }, again).exercises['leg_press']?.name,
      'Presse à cuisses'
    )
  })

  test('a set already done, a clock running or a softer version take no other exercise', () => {
    const run = times(2, LUNGES, start(LUNGES))
    assert.isTrue(canReplace(LUNGES, run))
    assert.isFalse(canReplace(LUNGES, back(run)))
    assert.isFalse(canReplace(LUNGES, { ...run, clockFrom: T0 }))
    const soft = {
      ...LUNGES,
      exercises: {
        ...LUNGES.exercises,
        lunge: { ...lunge, swap: { regression: 'Sans charge.', why: 'pain' as const } },
      },
    }
    assert.isFalse(canReplace(soft, run))
  })

  test('goes round after round in a circuit', () => {
    const CIRCUIT: SessionRun = {
      ...LUNGES,
      steps: Arr.flatMap([1, 2], (round) => [
        stepOf({
          key: `squat-${round}-${round}`,
          exercise: 'squat',
          name: 'Squat',
          set: round,
          sets: 2,
          round,
        }),
        stepOf({
          key: `row-${round}-${round}`,
          exercise: 'row',
          name: 'Rowing',
          set: round,
          sets: 2,
          round,
        }),
      ]),
      exercises: { squat: exerciseOf({ id: 'squat', name: 'Squat' }), row },
      replacements: { squat: offering(single) },
    }
    const run = replace(CIRCUIT, start(CIRCUIT), single)
    assert.deepStrictEqual(keys(CIRCUIT, run), [
      'single_leg_press-1-1-left',
      'single_leg_press-1-1-right',
      'row-1-1',
      'single_leg_press-2-2-left',
      'single_leg_press-2-2-right',
      'row-2-2',
    ])
  })
})
