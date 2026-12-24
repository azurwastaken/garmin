import { describe, expect, layer } from '@effect/vitest'
import { ConfigProvider, Effect, Layer, Option, Schema, Array as Arr } from 'effect'
import { TestClock } from 'effect/testing'

import { answered, fakeClaude } from '../../test/claude.ts'
import { put, rows, sql, testLayer } from '../../test/fixtures.ts'
import { Assistant } from '../assistant/assistant.ts'
import { Storage } from '../ingest.ts'
import { Statuses } from '../morning/statuses.ts'
import { Nutrition } from '../nutrition/nutrition.ts'

import type { BloodMarker } from './analysis.ts'
import { Blood } from './blood.ts'

// The blood tests' store over a fresh data/ and SQLite, the context read from the app's own data:
// the watch's sessions and the logbook's, the supplements, the illnesses. Made-up values only

const partOf = <E, R>(assistant: Layer.Layer<Assistant, E, R>) =>
  Blood.layer.pipe(
    Layer.provideMerge(Statuses.layer),
    Layer.provideMerge(Nutrition.layer),
    Layer.provideMerge(assistant),
    Layer.provideMerge(Storage)
  )

const line = (more: Partial<BloodMarker> & Pick<BloodMarker, 'name' | 'value' | 'unit'>) => ({
  marker: null,
  qualifier: null,
  low: null,
  high: null,
  ...more,
})

const ck = line({ name: 'CPK', marker: 'ck', value: 412, unit: 'UI/L', low: 30, high: 200 })
const tsh = line({ name: 'TSH', marker: 'tsh', value: 1.9, unit: 'mUI/L', low: 0.27, high: 4.2 })
const crp = line({ name: 'CRP', marker: 'crp', value: 12, unit: 'mg/L', high: 5 })

// 24 December 2026, 10:00 in Paris
const CHRISTMAS_EVE = Date.parse('2026-12-24T09:00:00Z')

const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

// The fixtures' config has no token: Claude is off
layer(testLayer(partOf(Assistant.layer)))('Blood', (test) => {
  test.effect(
    'names what distorts a value from the days before the draw: a session the logbook alone has, an illness by its days, a supplement',
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(CHRISTMAS_EVE)
        const blood = yield* Blood
        expect(yield* blood.view(null)).toBeNull()

        // A strength session only the app's logbook has, two sets, 50 minutes
        for (const idx of [0, 1]) {
          yield* rows(sql`
            INSERT INTO strength_log (session_time, idx, day, finished, source, session, title,
              exercise, name, set_no, equipment)
            VALUES ('2026-12-15T17:00:00.000Z', ${idx}, '2026-12-15', ${`2026-12-15T17:${idx === 0 ? '20' : '50'}:00.000Z`},
              'program', 'A', 'Séance A', 'squat', 'Squat', ${idx + 1}, 'barbell')`)
        }
        // A long run 6 days before, and one 9 days before that counts for nothing
        yield* rows(sql`
          INSERT INTO activities (id, sport, start_time, start_local, day, moving_s, elapsed_s)
          VALUES (1, 'running', '2026-12-12T08:00:00Z', '2026-12-12T09:00:00', '2026-12-12', 6000, 6100),
            (2, 'running', '2026-12-09T08:00:00Z', '2026-12-09T09:00:00', '2026-12-09', 9000, 9000)`)
        yield* put('status/2026-12-14.ill.json', {
          from: '2026-12-14',
          to: '2026-12-16',
          kind: 'ill',
          note: 'grippe carabinée',
        })
        yield* put('nutrition/supplements.json', {
          supplements: [
            {
              name: 'Cheveux et ongles',
              brand: 'Marque',
              unit_name: 'gélule',
              intakes: [{ moment: 'breakfast', units: 1 }],
              serving_units: 1,
              contents: [{ nutrient: 'biotin', amount: 5, unit: 'mg' }],
              every_days: 1,
              start: '2026-11-01',
            },
          ],
        })

        expect(yield* blood.save({ day: '2026-12-18', markers: [ck, tsh, crp] })).toStrictEqual({
          day: '2026-12-18',
          markers: [ck, tsh, crp],
          reading: null,
        })
        const view = yield* blood.view(null)
        const notes = (marker: string) =>
          Arr.map(
            Arr.findFirst(view?.rows ?? [], (row) => row.marker.marker === marker).pipe(
              Option.match({ onNone: () => [], onSome: (row) => row.notes })
            ),
            (note) => note.text
          )
        expect(notes('ck')).toStrictEqual([
          'Séance de renfo de 0 h 50 le 15 décembre : la musculation fait monter cette valeur jusqu’à 7 jours après.',
          'Sortie longue de 1 h 40 le 12 décembre : elle fait monter cette valeur plusieurs jours, jusqu’à 8 jours après.',
        ])
        expect(notes('crp')).toStrictEqual([
          'Maladie du 14 décembre au 16 décembre : une infection fait monter la CRP.',
        ])
        expect(notes('tsh')).toStrictEqual([
          'Tu prends Cheveux et ongles, avec de la biotine : elle fausse ce dosage. Dis-le au labo avant la prochaine prise de sang.',
        ])
        // What was noted of the illness never shows
        expect(yield* encode(view)).not.toContain('grippe')
      })
  )

  test.effect('merges a second report of a day, refuses a day to come, removes a test', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(CHRISTMAS_EVE)
      const blood = yield* Blood
      yield* blood.save({ day: '2025-11-08', markers: [tsh] })
      yield* blood.save({ day: '2026-12-01', markers: [ck, tsh] })
      const merged = yield* blood.save({
        day: '2026-12-01',
        markers: [{ ...ck, value: 300 }, crp],
      })
      expect(merged.markers).toStrictEqual([tsh, { ...ck, value: 300 }, crp])
      expect(yield* Effect.flip(blood.save({ day: '2026-12-25', markers: [crp] }))).toMatchObject({
        _tag: 'ChangeRefused',
        message: 'Un jour à venir ne se note pas.',
      })
      // The first test's day is there too: the suite shares its data/
      const days = (yield* blood.view('2025-11-08'))?.days
      expect(days).toStrictEqual(['2026-12-18', '2026-12-01', '2025-11-08'])
      yield* blood.remove('2026-12-01')
      expect((yield* blood.view('2026-12-01'))?.day).toBe('2026-12-18')
      expect(yield* Effect.flip(blood.remove('2026-12-01'))).toMatchObject({
        message: 'Pas de bilan ce jour-là.',
      })
      // Without the subscription's token, a reading says how to do without it
      expect(yield* Effect.flip(blood.explain('2025-11-08'))).toMatchObject({
        _tag: 'AssistantError',
        message: expect.stringMatching(/^Pour lire ici, Health a besoin de ton abonnement Claude/u),
      })
    })
  )
})

const reading = {
  summary: 'La CRP dépasse ses bornes.',
  points: [{ title: 'La CRP', text: 'Une maladie récente la fait monter.' }],
  questions: ['Faut-il la refaire dans un mois ?'],
}
const claude = fakeClaude(() => ({ stdout: answered(reading) }))
const withClaude = Assistant.layer.pipe(
  Layer.provide(claude.layer),
  Layer.provide(
    ConfigProvider.layer(
      ConfigProvider.fromUnknown({ CLAUDE_CODE_OAUTH_TOKEN: 'made-up-token', PATH: '/bin' })
    )
  )
)

describe('Blood with Claude', () => {
  layer(testLayer(partOf(withClaude)))((test) => {
    test.effect('keeps the reading beside its test, dated, and sends no file', () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(CHRISTMAS_EVE)
        const blood = yield* Blood
        yield* blood.save({ day: '2026-12-18', markers: [crp] })
        expect(yield* blood.explain('2026-12-18')).toStrictEqual({
          day: '2026-12-18',
          markers: [crp],
          reading: { at: '2026-12-24T09:00:00.000Z', ...reading },
        })
        expect((yield* blood.view(null))?.reading?.summary).toBe('La CRP dépasse ses bornes.')
        expect(claude.runs[0]?.input).toContain(
          'CRP : 12 mg/L ; borne haute 5 ; au-dessus des bornes'
        )
        expect(claude.runs[0]?.input).not.toContain('"type":"document"')
        // A report saved again drops the reading of its day
        yield* blood.save({ day: '2026-12-18', markers: [{ ...crp, value: 9 }] })
        expect((yield* blood.view(null))?.reading).toBeNull()
        expect(yield* Effect.flip(blood.explain('2026-12-17'))).toMatchObject({
          message: 'Pas de bilan ce jour-là.',
        })
      })
    )
  })
})
