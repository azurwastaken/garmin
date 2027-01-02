import { it } from '@effect/vitest'
import { Array as Arr, Effect, Option, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { catalogueOf } from './catalogue.ts'
import { keptOf, logsOf, namesOf, planOf, readHevy } from './hevy.ts'
import { DEFAULT_PROGRAM } from './program.ts'

// A made-up export, its columns as Hevy writes them
const HEADER =
  '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"'
const row = (
  title: string,
  start: string,
  end: string,
  exercise: string,
  rest: {
    type?: string
    kg?: string
    reps?: string
    km?: string
    s?: string
    rpe?: string
    superset?: string
  }
) =>
  `"${title}","${start}","${end}","","${exercise}",${rest.superset ?? ''},"",0,"${rest.type ?? 'normal'}",${rest.kg ?? ''},${rest.reps ?? ''},${rest.km ?? ''},${rest.s ?? ''},${rest.rpe ?? ''}`
const file = (...rows: ReadonlyArray<string>) => Arr.join([HEADER, ...rows], '\n')

const EVENING = ['Haut', '4 Nov 2026, 18:30', '4 Nov 2026, 19:20'] as const
const catalogue = catalogueOf(DEFAULT_PROGRAM)

const refusal = (text: string) =>
  readHevy(text).pipe(
    Effect.flip,
    Effect.map((error) => error.message)
  )

describe('Hevy’s export', () => {
  it.effect('is read a session a start and a title, its warm-ups and its runs left out', () =>
    Effect.gen(function* () {
      const sessions = yield* readHevy(
        file(
          row(...EVENING, 'Bench Press (Barbell)', { type: 'warmup', kg: '20', reps: '10' }),
          row(...EVENING, 'Bench Press (Barbell)', { kg: '60', reps: '8', rpe: '7' }),
          row(...EVENING, 'Bench Press (Barbell)', {
            kg: '60',
            reps: '8',
            rpe: '8.5',
            superset: '0',
          }),
          row(...EVENING, 'Bench Press (Barbell)', { type: 'failure', kg: '62.5', reps: '6' }),
          row(...EVENING, 'Bench Press (Barbell)', { type: 'dropset', kg: '40', reps: '12' }),
          row(...EVENING, 'Pull Up (Assisted)', { kg: '20', reps: '8' }),
          row(...EVENING, 'Plank', { s: '45' }),
          row(...EVENING, 'Treadmill', { km: '3', s: '1200' }),
          row('Course', '2 Nov 2026, 07:00', '2 Nov 2026, 07:30', 'Treadmill', { s: '1800' })
        )
      )
      expect(
        Arr.map(sessions, ({ time, finished, day, title, sets }) => [
          time,
          finished,
          day,
          title,
          sets.length,
        ])
      ).toStrictEqual([
        ['2026-11-02T06:00:00.000Z', '2026-11-02T06:30:00.000Z', '2026-11-02', 'Course', 0],
        ['2026-11-04T17:30:00.000Z', '2026-11-04T18:20:00.000Z', '2026-11-04', 'Haut', 6],
      ])
      expect(
        Arr.map(sessions[1]?.sets ?? [], (set) => [
          set.name,
          set.reps,
          set.weight_kg,
          set.seconds,
          set.effort,
        ])
      ).toStrictEqual([
        ['Bench Press (Barbell)', 8, 60, null, 'easy'],
        ['Bench Press (Barbell)', 8, 60, null, 'right'],
        ['Bench Press (Barbell)', 6, 62.5, null, 'hard'],
        ['Bench Press (Barbell)', 12, 40, null, null],
        ['Pull Up (Assisted)', 8, null, null, null],
        ['Plank', null, null, 45, null],
      ])
    })
  )

  it.effect('says its time in the words of the phone, on Paris’s clock', () =>
    Effect.gen(function* () {
      const times = yield* Effect.forEach(
        [
          '23 Oct 2026, 13:56',
          '20 janv. 2025, 12:00',
          '1 févr. 2025, 08:05',
          '15 août 2025, 19:00',
          'Oct 23, 2026, 1:56\u202FPM',
          'Oct 23, 2026, 12:05 AM',
          '2026-10-23 13:56:00',
          // The night the clocks skip 2:30
          '29 Mar 2026, 02:30',
        ],
        (start) =>
          Effect.map(readHevy(file(row('x', start, '', 'Plank', { s: '30' }))), ([one]) => [
            one?.day,
            one?.time,
          ])
      )
      expect(times).toStrictEqual([
        ['2026-10-23', '2026-10-23T11:56:00.000Z'],
        ['2025-01-20', '2025-01-20T11:00:00.000Z'],
        ['2025-02-01', '2025-02-01T07:05:00.000Z'],
        ['2025-08-15', '2025-08-15T17:00:00.000Z'],
        ['2026-10-23', '2026-10-23T11:56:00.000Z'],
        ['2026-10-23', '2026-10-22T22:05:00.000Z'],
        ['2026-10-23', '2026-10-23T11:56:00.000Z'],
        ['2026-03-29', '2026-03-29T01:30:00.000Z'],
      ])
    })
  )

  it.effect('is refused whole without its columns, or with a day that does not read', () =>
    Effect.gen(function* () {
      const columns =
        'Les colonnes attendues sont absentes. Vérifie que le fichier est un export Hevy.'
      expect(yield* refusal('')).toBe(columns)
      expect(yield* refusal('Date;Exercice\n2026-01-01;Squat')).toBe(columns)
      expect(yield* refusal('PK\u0003\u0004"')).toBe(columns)
      const good = row(...EVENING, 'Plank', { s: '45' })
      expect(
        yield* refusal(file(good, row('x', '30 févr. 2026, 10:00', '', 'Plank', { s: '45' })))
      ).toBe('Une date du fichier ne se lit pas : « 30 févr. 2026, 10:00 ».')
      expect(yield* refusal(`${file(good)}\n"Haut`)).toBe(
        'Ce fichier ne se lit pas jusqu’au bout. Exporte-le de nouveau depuis Hevy.'
      )
      // Its columns alone: cut there, or an account without a session, nothing says which
      for (const empty of [HEADER, `${HEADER}\n`]) {
        expect(yield* refusal(empty)).toBe(
          'Ce fichier ne contient aucune séance. Vérifie ton export Hevy.'
        )
      }
    })
  )

  it.effect('is refused when it is cut, wherever but in its last cell', () =>
    Effect.gen(function* () {
      const good =
        '"Haut","4 Nov 2026, 18:30","4 Nov 2026, 19:20","","Bench Press (Barbell)",,"",0,"normal",60,10,,,'
      const cut = (at: string) =>
        file(good, Str.slice(0, Option.getOrThrow(Str.indexOf(at)(good)) + at.length)(good))
      for (const at of ['"normal",60,1', '"normal",6', '60,10', '"Haut"', '"Ha']) {
        expect(yield* refusal(cut(at)), at).toBe(
          'Ce fichier ne se lit pas jusqu’au bout. Exporte-le de nouveau depuis Hevy.'
        )
      }
      expect((yield* readHevy(file(good, good)))[0]?.sets.length).toBe(2)
      // Another app's, its rows uneven: its columns are what is said
      expect(yield* refusal('a,b,c\n1,2\n1,2,3,4')).toBe(
        'Les colonnes attendues sont absentes. Vérifie que le fichier est un export Hevy.'
      )
    })
  )

  it.effect('is counted whole: to add, on days noted, without a set, to come', () =>
    Effect.gen(function* () {
      const sessions = yield* readHevy(
        file(
          row('Haut', '2 Nov 2026, 18:30', '2 Nov 2026, 19:20', 'Plank', { s: '45' }),
          row('Noté', '4 Nov 2026, 18:30', '4 Nov 2026, 19:20', 'Plank', { s: '45' }),
          row('Noté aussi', '4 Nov 2026, 20:30', '4 Nov 2026, 21:20', 'Plank', { s: '45' }),
          row('Course', '5 Nov 2026, 07:00', '5 Nov 2026, 07:30', 'Treadmill', { s: '1800' }),
          row('Demain', '7 Nov 2026, 18:30', '7 Nov 2026, 19:20', 'Plank', { s: '45' })
        )
      )
      const plan = planOf(sessions, {
        noted: new Set(['2026-11-04']),
        now: Date.parse('2026-11-06T20:00:00Z'),
      })
      expect([
        Arr.map(plan.add, ({ title }) => title),
        Arr.map(plan.aside, ({ title }) => title),
        plan.left,
      ]).toStrictEqual([['Haut'], ['Noté', 'Noté aussi'], { unset: 1, ahead: 1 }])
    })
  )

  it.effect('keeps thirty sets of an exercise, four hundred in all', () =>
    Effect.gen(function* () {
      const many = (name: string, sets: number) =>
        Arr.makeBy(sets, () => row(...EVENING, name, { kg: '20', reps: '8' }))
      const setsOf = (...rows: ReadonlyArray<string>) =>
        Effect.map(
          readHevy(file(...rows)),
          (sessions) => logsOf(sessions, new Map())[0]?.sets ?? []
        )
      expect((yield* setsOf(...many('Plank', 31), ...many('Goblet Squat', 2))).length).toBe(32)
      const all = yield* setsOf(...Arr.flatMap(Arr.range(1, 14), (n) => many(`Mouvement ${n}`, 30)))
      expect(all.length).toBe(400)
    })
  )

  it.effect('in pounds is kept in kilos', () =>
    Effect.gen(function* () {
      const [session] = yield* readHevy(
        Str.replace(
          'weight_kg',
          'weight_lbs'
        )(file(row(...EVENING, 'Squat (Barbell)', { kg: '225', reps: '5' })))
      )
      expect(session?.sets[0]?.weight_kg).toBe(102.06)
    })
  )

  it.effect(
    'ties a name whose words and equipment are the catalogue’s, and asks for the others',
    () =>
      Effect.gen(function* () {
        const sessions = yield* readHevy(
          file(
            row(...EVENING, 'Bench Press (Barbell)', { kg: '60', reps: '8' }),
            row(...EVENING, 'Romanian Deadlift (Barbell)', { kg: '60', reps: '8' }),
            row(...EVENING, 'Goblet Squat', { kg: '16', reps: '8' }),
            row(...EVENING, 'Goblet Squat', { kg: '16', reps: '8' }),
            row(...EVENING, 'Mon tirage maison', { reps: '8' })
          )
        )
        const { tied, unsure } = namesOf(sessions, catalogue)
        expect(Arr.map([...tied], ([name, known]) => [name, known.id])).toStrictEqual([
          ['Bench Press (Barbell)', 'barbell_bench_press'],
          ['Romanian Deadlift (Barbell)', 'romanian_deadlift'],
        ])
        expect(
          Arr.map(unsure, ({ name, sets, among }) => [
            name,
            sets,
            Arr.map(among.slice(0, 2), (known) => known.id),
          ])
        ).toStrictEqual([
          ['Goblet Squat', 2, ['dumbbell_goblet_squat', 'kettlebell_goblet_squat']],
          ['Mon tirage maison', 1, expect.any(Array)],
        ])
      })
  )

  it.effect('asks for a name that says no equipment once a set of it has a load', () =>
    Effect.gen(function* () {
      const tiedOf = (name: string, kg?: string) =>
        Effect.map(
          readHevy(file(row(...EVENING, name, { ...(kg === undefined ? {} : { kg }), reps: '8' }))),
          (sessions) => {
            const { tied, unsure } = namesOf(sessions, catalogue)
            return [tied.get(name)?.id ?? null, unsure[0]?.guess?.id ?? null]
          }
        )
      expect(yield* tiedOf('Bulgarian Split Squat')).toStrictEqual(['split_squat_maison', null])
      expect((yield* tiedOf('Bulgarian Split Squat', '16'))[0]).toBeNull()
      // The one exercise of these words, its load unsaid, is proposed; of two, neither
      expect(yield* tiedOf('Triceps Rope Pushdown', '20')).toStrictEqual([
        null,
        'cable_rope_pushdown',
      ])
      expect(yield* tiedOf('Front Squat', '60')).toStrictEqual([null, null])
      // The one proposed is the first of its list, before the same one without a load
      const loaded = namesOf(
        yield* readHevy(file(row(...EVENING, 'Sit Up', { kg: '10', reps: '8' }))),
        catalogue
      )
      expect(Arr.map(loaded.unsure[0]?.among.slice(0, 2) ?? [], ({ id }) => id)).toStrictEqual([
        'dumbbell_situp',
        'sit_up',
      ])
      // « (Weighted) » says it: the body's weight and more
      expect(yield* tiedOf('Pull Up (Weighted)', '10')).toStrictEqual(['pull_ups', null])
      expect((yield* tiedOf('Squat (Band)', '10'))[0]).not.toBe('bodyweight_squat')
      // MoveKit's plain row is the underhand one
      expect((yield* tiedOf('Bent Over Row (Barbell)', '60'))[0]).toBe(
        'barbell_bent_over_row_overhand'
      )
    })
  )

  test('keeps what was said of a name while its own list has it, and asks for the others again', () => {
    const asked = (name: string, ...ids: ReadonlyArray<string>) => ({
      name,
      sets: 1,
      guess: catalogue.get(ids[0] ?? '') ?? null,
      among: Arr.flatMap(ids, (id) => Arr.fromNullishOr(catalogue.get(id))),
    })
    expect(
      keptOf(
        [
          asked('offert', 'chin_ups', 'pull_ups'),
          asked('offert ailleurs', 'chin_ups'),
          asked('disparu', 'chin_ups'),
          asked('sous un autre id', 'split_squat_maison'),
          asked('gardé', 'chin_ups'),
          asked('jamais demandé', 'pull_ups'),
        ],
        {
          offert: 'pull_ups',
          'offert ailleurs': 'pull_ups',
          disparu: 'tirage_disparu',
          'sous un autre id': 'chair_split_squat',
          gardé: null,
          'plus demandé': 'pull_ups',
        },
        catalogue
      )
    ).toStrictEqual({
      chosen: { offert: 'pull_ups', 'sous un autre id': 'split_squat_maison', gardé: null },
      lost: ['offert ailleurs', 'disparu'],
    })
  })

  it.effect('goes to the days without a session, two in one minute an instant apart', () =>
    Effect.gen(function* () {
      const sessions = yield* readHevy(
        file(
          row(...EVENING, 'Goblet Squat', { kg: '16', reps: '8' }),
          row(...EVENING, 'Plank', { s: '45' }),
          row(...EVENING, 'Goblet Squat', { kg: '18', reps: '6' }),
          row('Gainage', EVENING[1], EVENING[2], 'Plank', { s: '60' }),
          row('Noté', '6 Nov 2026, 18:30', '6 Nov 2026, 19:20', 'Plank', { s: '60' })
        )
      )
      const now = Date.parse('2026-11-06T20:00:00Z')
      const plan = planOf(sessions, { noted: new Set(['2026-11-06']), now })
      expect([plan.add.length, Arr.map(plan.aside, ({ day }) => day), plan.left]).toStrictEqual([
        2,
        ['2026-11-06'],
        { unset: 0, ahead: 0 },
      ])
      const logs = logsOf(plan.add, new Map())
      expect(
        Arr.map(logs, (log) => [
          log.time,
          log.source,
          log.title,
          Arr.map(log.sets, (set) => [set.exercise, set.set, set.equipment]),
        ])
      ).toStrictEqual([
        [
          '2026-11-04T17:30:00.000Z',
          'hevy',
          'Haut',
          [
            ['hevy_goblet_squat', 1, 'bodyweight'],
            ['hevy_plank', 1, 'bodyweight'],
            ['hevy_goblet_squat', 2, 'bodyweight'],
          ],
        ],
        ['2026-11-04T17:30:00.001Z', 'hevy', 'Gainage', [['hevy_plank', 1, 'bodyweight']]],
      ])
    })
  )
})
