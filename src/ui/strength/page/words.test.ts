import { assert, describe, test } from '@effect/vitest'
import { Array as Arr } from 'effect'

import type { Progression } from '../../../strength/history.ts'
import type { WeekProposal } from '../../../strength/strength.ts'

import {
  changeWords,
  flagWords,
  leadOf,
  nextWords,
  progressOf,
  spokenDay,
  stripOf,
  typographic,
  weekWords,
} from './words.ts'

// Saturday 26 December 2026
const TODAY = '2026-12-26'

describe('spokenDay', () => {
  test('says the days around today, the weekday within the week, else the date', () => {
    assert.strictEqual(spokenDay('2026-12-26', TODAY), 'aujourd’hui')
    assert.strictEqual(spokenDay('2026-12-27', TODAY), 'demain')
    assert.strictEqual(spokenDay('2026-12-25', TODAY), 'hier')
    assert.strictEqual(spokenDay('2026-12-31', TODAY), 'jeudi')
    assert.strictEqual(spokenDay('2027-01-02', TODAY), 'samedi 2 janvier')
    assert.strictEqual(spokenDay('2026-12-20', TODAY), 'dimanche 20 décembre')
  })
})

describe('the lead', () => {
  const next = { day: '2026-12-31', title: 'Renfo A - jeu 31/12', session: 'A' }

  test('names the next session, by its name when the programme has it', () => {
    assert.strictEqual(nextWords(next, 'Lourd et lent', TODAY), 'Séance A jeudi, lourd et lent.')
    assert.strictEqual(
      nextWords({ ...next, session: null }, null, TODAY),
      'Renfo A - jeu 31/12, jeudi.'
    )
    assert.strictEqual(nextWords(null, null, TODAY), 'Rien de prévu ces deux semaines.')
  })

  test('counts the week against its target', () => {
    assert.strictEqual(weekWords(2, 2), 'Ta semaine est faite, 2 séances sur 2.')
    assert.strictEqual(weekWords(3, 2), 'Ta semaine est faite, 3 séances sur 2.')
    assert.strictEqual(weekWords(0, 2), 'Pas encore de séance cette semaine, l’objectif est de 2.')
    assert.strictEqual(weekWords(1, 2), '1 séance faite sur 2 cette semaine.')
    assert.strictEqual(weekWords(2, 3), '2 séances faites sur 3 cette semaine.')
    assert.isNull(weekWords(0, 0))
  })

  test('says what the pains lighten, one or several', () => {
    assert.isNull(flagWords(0))
    assert.strictEqual(flagWords(1), 'Un exercice passe à sa version douce, à cause d’une douleur.')
    assert.strictEqual(
      flagWords(2),
      '2 exercices passent à leur version douce, à cause d’une douleur.'
    )
  })

  test('joins them, and says the rest out of a phase', () => {
    const options = {
      inPhase: true,
      next,
      name: 'Lourd et lent',
      today: TODAY,
      done: 1,
      target: 2,
      flags: 0,
    }
    assert.strictEqual(
      leadOf(options),
      'Séance A jeudi, lourd et lent. 1 séance faite sur 2 cette semaine.'
    )
    assert.strictEqual(
      leadOf({ ...options, inPhase: false }),
      'Semaine de récupération, pas de renfo prévu. Une séance à la maison reste possible.'
    )
  })
})

describe('stripOf', () => {
  const plan = {} as WeekProposal['sessions'][number]['plan']
  const proposal = (
    sessions: ReadonlyArray<{ day: string; session: string }>,
    already: ReadonlyArray<string>
  ) =>
    ({
      week: '2026-12-21',
      variant: 'gym',
      placement: { week: '2026-12-21', already, slots: [], missing: 0, rejected: [] },
      sessions: Arr.map(sessions, ({ day, session }) => ({
        day,
        session,
        reason: '',
        warning: null,
        plan,
        pain: [],
        workout: {} as WeekProposal['sessions'][number]['workout'],
      })),
    }) satisfies WeekProposal

  test('marks the days done, on the watch, proposed, and today', () => {
    const days = stripOf(
      proposal([{ day: '2026-12-27', session: 'B' }], ['2026-12-21', '2026-12-26']),
      [{ day: '2026-12-26', name: 'Renfo A', session: 'A' }],
      TODAY
    )
    assert.deepStrictEqual(
      Arr.map(days, (day) => [day.day, day.state, day.session, day.today]),
      [
        ['2026-12-21', 'done', null, false],
        ['2026-12-22', 'none', null, false],
        ['2026-12-23', 'none', null, false],
        ['2026-12-24', 'none', null, false],
        ['2026-12-25', 'none', null, false],
        ['2026-12-26', 'watch', 'A', true],
        ['2026-12-27', 'proposed', 'B', false],
      ]
    )
  })

  test('takes a strength session today, with none on the calendar, as done', () => {
    const days = stripOf(proposal([], ['2026-12-26']), [], TODAY)
    assert.strictEqual(days[5]?.state, 'done')
  })
})

describe('progressOf', () => {
  const point = (change: Partial<Progression['points'][number]>) => ({
    day: '2026-12-01',
    activity_id: 1,
    sets: 3,
    reps: 30,
    top_kg: null,
    e1rm_kg: null,
    volume_kg: 0,
    seconds: 0,
    ...change,
  })
  const of = (points: Progression['points']) => progressOf({ key: 'k', name: 'n', points })

  test('follows the estimated 1RM where there is a load', () => {
    const progress = of([
      point({ e1rm_kg: 15 }),
      point({ e1rm_kg: null }),
      point({ e1rm_kg: 17.25 }),
    ])
    assert.deepStrictEqual(progress, { unit: 'kg', values: [15, 17.25], last: 17.25, change: 2.25 })
    assert.strictEqual(changeWords(progress), '+2,3\u00A0kg')
  })

  test('else the seconds held, else the reps', () => {
    assert.strictEqual(of([point({ seconds: 30 }), point({ seconds: 45 })]).unit, 's')
    const reps = of([point({ reps: 30 }), point({ reps: 24 })])
    assert.strictEqual(reps.unit, 'reps')
    assert.strictEqual(changeWords(reps), '−6\u00A0reps')
  })

  test('has no change with one reading, and says a flat one', () => {
    const one = of([point({ e1rm_kg: 20 })])
    assert.isNull(one.change)
    assert.isNull(changeWords(one))
    assert.strictEqual(changeWords(of([point({ seconds: 30 }), point({ seconds: 30 })])), 'stable')
  })

  test('writes a catalog name with the typographic apostrophe', () => {
    assert.strictEqual(
      // The catalog's straight apostrophe, escaped
      typographic('tendon d\u0027Achille, côté gauche'),
      'tendon d’Achille, côté gauche'
    )
    assert.strictEqual(typographic('Mollets'), 'Mollets')
  })
})
