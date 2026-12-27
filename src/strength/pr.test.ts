import { assert, describe, test } from '@effect/vitest'

import { bestOf, bestRecords, prOf, recordsOf } from './pr.ts'

// Sets as the logbook has them: a lift counted in repetitions, a hold in seconds
const lift = (reps: number | null, weight_kg: number | null) => ({ reps, weight_kg, seconds: null })
const hold = (seconds: number) => ({ reps: null, weight_kg: null, seconds })
const of = <Set>(exercise: string, set: Set) => ({ exercise, ...set })

const load = (value: number, before: number) => ({ measure: 'top_kg' as const, value, before })
const strength = (value: number, before: number) => ({ measure: 'e1rm_kg' as const, value, before })
const held = (value: number, before: number) => ({ measure: 'seconds' as const, value, before })

describe('bestOf', () => {
  test('keeps the greatest of each measure over the sessions', () => {
    assert.deepStrictEqual(
      bestOf([{ sets: [lift(5, 80), lift(10, 70)] }, { sets: [lift(8, 75), hold(40)] }]),
      { top_kg: 80, e1rm_kg: 95, seconds: 40 }
    )
  })

  test('is null without a session', () => {
    assert.isNull(bestOf([]))
  })

  test('counts neither a lift missed nor a load of 0 kg', () => {
    assert.deepStrictEqual(bestOf([{ sets: [lift(0, 90), lift(12, 0), hold(0)] }]), {
      top_kg: null,
      e1rm_kg: null,
      seconds: null,
    })
  })

  // The watch times every set, the ones it counts in repetitions too
  test('takes the seconds of a hold only', () => {
    assert.deepStrictEqual(bestOf([{ sets: [{ reps: 10, weight_kg: 12, seconds: 48 }] }]), {
      top_kg: 12,
      e1rm_kg: 16,
      seconds: null,
    })
  })
})

describe('prOf', () => {
  const before = bestOf([{ sets: [lift(5, 80), hold(60)] }])

  test.for([
    { what: 'a load above the best is a record of load', set: lift(5, 82.5), is: load(82.5, 80) },
    {
      what: 'the same load for more repetitions is one of strength',
      set: lift(6, 80),
      is: strength(96, 93.3),
    },
    { what: 'a hold longer is one of seconds', set: hold(70), is: held(70, 60) },
    {
      what: 'the load wins over the strength it brings',
      set: lift(12, 85),
      is: load(85, 80),
    },
    { what: 'past 12 repetitions no strength is read', set: lift(13, 80), is: null },
    { what: 'an equal set is nothing', set: lift(5, 80), is: null },
    { what: 'an equal hold is nothing', set: hold(60), is: null },
    { what: 'a lift missed is nothing', set: lift(0, 100), is: null },
    { what: 'a lift whose repetitions were left out is nothing', set: lift(null, 100), is: null },
  ])('$what', ({ set, is }) => {
    assert.deepStrictEqual(prOf(before, [set]), is)
  })

  test('says nothing of a first time', () => {
    assert.isNull(prOf(null, [lift(5, 200)]))
  })

  test('says nothing of a measure no session had: a first load, a first hold', () => {
    const bodyweight = bestOf([{ sets: [lift(12, null), lift(12, 0)] }])
    assert.isNull(prOf(bodyweight, [lift(12, 8)]))
    assert.isNull(prOf(bodyweight, [hold(30)]))
  })
})

describe('recordsOf', () => {
  const press = { best: bestOf([{ sets: [lift(6, 77.5)] }]) }

  test('holds a set against the best and the sets already done', () => {
    assert.deepStrictEqual(
      recordsOf(
        [
          of('press', lift(6, 77.5)),
          of('press', lift(6, 80)),
          of('press', lift(6, 80)),
          of('press', lift(7, 80)),
          of('press', lift(4, 82.5)),
        ],
        { press }
      ),
      [null, load(80, 77.5), null, strength(98.7, 96), load(82.5, 80)]
    )
  })

  test('is said for one side, the other equal', () => {
    assert.deepStrictEqual(
      recordsOf(
        [
          of('press', { ...lift(6, 80), side: 'left' }),
          of('press', { ...lift(6, 80), side: 'right' }),
        ],
        { press }
      ),
      [load(80, 77.5), null]
    )
  })

  test('holds each exercise of a circuit against its own', () => {
    const plank = { best: bestOf([{ sets: [hold(60)] }]) }
    assert.deepStrictEqual(
      recordsOf(
        [
          of('press', lift(6, 80)),
          of('plank', hold(65)),
          of('squat', lift(6, 100)),
          of('press', lift(6, 80)),
          of('plank', hold(70)),
        ],
        { press, plank, squat: { best: null } }
      ),
      [load(80, 77.5), held(65, 60), null, null, held(70, 65)]
    )
  })

  test('keeps a first load a first to the session’s last set', () => {
    const bridge = { best: bestOf([{ sets: [lift(12, null)] }]) }
    assert.deepStrictEqual(
      recordsOf([of('bridge', lift(12, 8)), of('bridge', lift(12, 10))], { bridge }),
      [null, null]
    )
  })
})

describe('bestRecords', () => {
  test('keeps one record an exercise, against the best before the session', () => {
    const exercises = {
      press: { name: 'Presse à cuisses', best: bestOf([{ sets: [lift(6, 77.5)] }]) },
      deadlift: { name: 'Soulevé de terre', best: bestOf([{ sets: [lift(5, 80)] }]) },
      plank: { name: 'Planche', best: bestOf([{ sets: [hold(60)] }]) },
      row: { name: 'Tirage', best: bestOf([{ sets: [lift(8, 40)] }]) },
      squat: { name: 'Squat', best: null },
    }
    const { press, deadlift, plank } = exercises
    assert.deepStrictEqual(
      bestRecords(
        [
          of('press', lift(6, 80)),
          of('press', lift(6, 82.5)),
          of('row', lift(8, 40)),
          of('squat', lift(8, 60)),
          of('deadlift', lift(6, 80)),
          of('plank', hold(70)),
          of('deadlift', lift(7, 80)),
        ],
        exercises
      ),
      [
        { exercise: press, record: load(82.5, 77.5) },
        { exercise: deadlift, record: strength(98.7, 93.3) },
        { exercise: plank, record: held(70, 60) },
      ]
    )
  })
})
