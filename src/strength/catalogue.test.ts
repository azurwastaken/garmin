import { assert, describe, test } from '@effect/vitest'
import { Array as Arr, Record as Rec, String as Str } from 'effect'

import { catalogueOf, isSame, movementsOf, replacementsOf } from './catalogue.ts'
import type { Known } from './catalogue.ts'
import { runId } from './dose.ts'
import { HOME_SESSIONS } from './home.ts'
import { groupOf } from './muscles.ts'
import type { MuscleGroup } from './muscles.ts'
import { DEFAULT_PROGRAM, sessionPlan } from './program.ts'
import type { Variant } from './program.ts'
import { MODEL_MUSCLES_AND_TENDONS } from './structures.ts'
import { WITH_BENCH_PRESS } from './testing.ts'

const catalogue = catalogueOf(DEFAULT_PROGRAM)
const movements = movementsOf(catalogue)
const known = (id: string): Known => {
  const found = catalogue.get(id)
  assert.isDefined(found, id)
  return found
}
const offered = (
  id: string,
  at: Variant,
  more: {
    readonly beside?: ReadonlyArray<string>
    readonly painful?: ReadonlyArray<MuscleGroup>
    readonly done?: ReadonlyArray<string>
  } = {}
) =>
  replacementsOf(known(id), {
    known: movements,
    at,
    beside: new Set(Arr.map(more.beside ?? [], known)),
    painful: new Set(more.painful),
    done: new Set(Arr.map(more.done ?? [], known)),
  })
const planned = (session: string, variant: Variant) =>
  Arr.map(sessionPlan(DEFAULT_PROGRAM, session, '2026-12-28', variant)?.exercises ?? [], runId)

describe('the muscles', () => {
  test('every structure of the model has its group but the small ones of the foot, the hand, the face', () => {
    const without = Arr.filter(MODEL_MUSCLES_AND_TENDONS, (id) => groupOf(id) === null)
    assert.strictEqual(without.length, 104)
    const named = Arr.dedupe(Arr.map(without, Str.replace(/_[lr]$/u, '')))
    assert.strictEqual(named.length, 52)
    // The thigh's biceps and the neck's muscles are not the arm's nor the back's
    assert.deepStrictEqual(
      Arr.map(
        ['long_head_of_biceps_femoris_l', 'longissimus_capitis_l', 'flexor_hallucis_longus_l'],
        groupOf
      ),
      ['hamstrings', 'neck', 'calves']
    )
  })
})

describe('the catalogue', () => {
  test('has each movement once, a second id giving the same one', () => {
    assert.strictEqual(catalogue.size, 617)
    assert.strictEqual(movements.size, 593)
    const all = [...movements]
    for (const [at, one] of all.entries()) {
      for (const other of all.slice(at + 1)) {
        assert.isFalse(
          isSame(one, other) && one.equipment === other.equipment,
          `${one.id} ${other.id}`
        )
      }
    }
    assert.strictEqual(known('chair_split_squat'), known('split_squat_maison'))
  })
  test('gives the app’s exercise under MoveKit’s id too, from the day a programme takes it in', () => {
    const after = catalogueOf(WITH_BENCH_PRESS)
    const bench = after.get('developpe_couche')
    assert.isDefined(bench)
    assert.strictEqual(after.get('barbell_bench_press'), bench)
    assert.strictEqual(bench.key, known('barbell_bench_press').key)
    assert.strictEqual(movementsOf(after).size, movements.size)
    // What a programme holds takes no id of the library away
    const without = catalogueOf({ ...DEFAULT_PROGRAM, exercises: [] })
    for (const each of [catalogue, after]) {
      assert.deepStrictEqual(
        Arr.filter([...without.keys()], (id) => !each.has(id)),
        []
      )
    }
  })
  test('has the programme’s own, with the load of the phase that gives one', () => {
    assert.deepStrictEqual(
      Arr.flatMap(DEFAULT_PROGRAM.exercises, ({ id }) => (catalogue.has(id) ? [] : [id])),
      []
    )
    for (const id of ['step_down', 'side_plank_abduction', 'single_leg_bridge']) {
      assert.notStrictEqual(known(id).equipment, 'bodyweight', id)
    }
  })
  test('takes a side at a time what is done on one leg or with one arm', () => {
    const whole = Arr.flatMap([...movements], ({ id, name, one_side }) =>
      !one_side && /sur une jambe|à un bras|unilatéral/iu.test(name) ? [id] : []
    )
    assert.deepStrictEqual(whole, [])
    // MoveKit's flag leaves them out, its steps do not: « finish the set on one side before switching »
    for (const id of [
      'bayesian_curl',
      'bodyweight_hip_abduction',
      'cable_hip_abduction',
      'cable_supinating_row',
      'eccentric_calf_lowers',
      'fire_hydrants',
      'quadruped_bent_knee_hip_extension',
      'slider_adductor_slide',
      'standing_cable_hip_abduction',
    ]) {
      assert.isTrue(known(id).one_side, id)
    }
  })
  test('gives one history to one movement: two of them on one key are the programme’s own two', () => {
    const keyed = Arr.flatMap([...movements], ({ id, key }) => (key === null ? [] : [{ id, key }]))
    const twice = Arr.flatMap(Rec.values(Arr.groupBy(keyed, ({ key }) => key)), (same) =>
      same.length > 1 ? [Arr.map(same, ({ id }) => id)] : []
    )
    assert.deepStrictEqual(twice, [['side_plank_abduction', 'side_plank_abduction_maison']])
  })
})

describe('what stands in for an exercise', () => {
  test('breaks no rule, over every movement, here and there', () => {
    for (const taken of movements) {
      const painful = taken.worked.second.slice(0, 1)
      for (const at of ['gym', 'maison'] as const) {
        const { offers } = offered(taken.id, at, { painful })
        assert.isAtMost(offers.length, 5)
        for (const other of offers) {
          const works = [...other.worked.main, ...other.worked.second]
          const say = `${taken.id} ${at} ${other.id}`
          assert.isFalse(isSame(taken, other), say)
          assert.strictEqual(other.held, taken.held, say)
          assert.isTrue(
            Arr.every(taken.worked.main, (group) => works.includes(group)),
            say
          )
          assert.isTrue(
            Arr.some(other.worked.main, (group) => taken.worked.main.includes(group)),
            say
          )
          assert.isFalse(
            Arr.some(works, (group) => painful.includes(group)),
            say
          )
          assert.isTrue(other.places.includes(at), say)
          assert.isTrue(
            !other.pattern.includes('plyometric') || taken.pattern.includes('plyometric'),
            say
          )
        }
      }
    }
  })
  test('offers at home nothing the programme does another way there', () => {
    const ids = (id: string) => Arr.map(offered(id, 'maison').offers, (other) => other.id)
    // Not « Nordic curl excentrique », whose ankles are held: the bridge on the chair stands for it
    assert.deepStrictEqual(ids('nordic_curl_maison'), ['towel_slide_leg_curl'])
    // The dead bug is done there as it is
    assert.include(ids('pallof_press_maison'), 'dead_bug')
  })
  test('offers at home what the floor, a chair, a wall and a towel allow, whatever the programme', () => {
    const more =
      /partenaire|chevilles (?:main)?tenues|\bbancs?\b|caisson|\bbarres?\b|haltère|kettlebell|élastique|poulie|machine|sangles|\brack\b|poteau/iu
    const asking = Arr.flatMap(
      [DEFAULT_PROGRAM, { ...DEFAULT_PROGRAM, exercises: [] }],
      (program) => {
        const all = movementsOf(catalogueOf(program))
        const offers = Arr.flatMap([...all], (taken) =>
          Arr.fromIterable(
            replacementsOf(taken, {
              known: all,
              at: 'maison',
              beside: new Set(),
              painful: new Set(),
              done: new Set(),
            }).offers
          )
        )
        return Arr.flatMap(Arr.dedupe(offers), ({ id, name, how }) =>
          more.test(`${name} ${how}`) ? [id] : []
        )
      }
    )
    assert.deepStrictEqual(asking, [])
  })
  test('leaves eleven movements without one at the gym, six of the home’s own there', () => {
    const bare = Arr.filter([...movements], ({ id }) => offered(id, 'gym').offers.length === 0)
    assert.strictEqual(bare.length, 11)
    const home = [
      ...Arr.map(DEFAULT_PROGRAM.sessions, ({ id }) => planned(id, 'maison')),
      ...Arr.map(HOME_SESSIONS, ({ exercises }) => Arr.map(exercises, ({ id }) => id)),
    ]
    const places = Arr.flatMap(home, (ids) =>
      Arr.filter(ids, (id) => offered(id, 'maison', { beside: ids }).offers.length === 0)
    )
    assert.strictEqual(places.length, 9)
    assert.strictEqual(new Set(Arr.map(places, known)).size, 6)
  })
  test('comes first as the plan says', () => {
    const offers = Arr.flatMap(DEFAULT_PROGRAM.sessions, ({ id }) => {
      const beside = planned(id, 'gym')
      return Arr.map(beside, (each) => [each, offered(each, 'gym', { beside }).offers] as const)
    })
    const said = new Map(
      Arr.map(offers, ([id, [first, ...others]]) => [
        id,
        first === undefined ? null : [first.name, first.needs, 1 + others.length],
      ])
    )
    assert.deepStrictEqual(said.get('split_squat'), [
      'Fente bulgare à la barre guidée (pied arrière sur banc)',
      'Machine',
      5,
    ])
    assert.deepStrictEqual(said.get('romanian_deadlift'), [
      'Soulevé de terre roumain à la kettlebell',
      'Une kettlebell',
      5,
    ])
    assert.deepStrictEqual(said.get('calf_raise_straight'), [
      'Élévation des talons à la barre guidée',
      'Machine',
      3,
    ])
    assert.deepStrictEqual(said.get('pallof_press'), [
      'Flexion latérale du buste aux haltères',
      'Deux haltères',
      5,
    ])
    assert.isNull(said.get('copenhagen_plank'))
    assert.isNull(said.get('pogo_hops'))
  })
  test('spares what hurts, and says it', () => {
    const well = offered('split_squat', 'gym')
    const hurt = offered('split_squat', 'gym', { painful: ['quadriceps'] })
    assert.isFalse(well.spared)
    assert.deepStrictEqual(hurt, { offers: [], spared: true })
  })
  test('puts first what the user has done, among those of the same pattern', () => {
    const [, second] = offered('romanian_deadlift', 'gym').offers
    assert.isDefined(second)
    assert.strictEqual(
      offered('romanian_deadlift', 'gym', { done: [second.id] }).offers[0]?.id,
      second.id
    )
  })
})
