// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Record as Rec, Schema } from 'effect'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import type { SessionRun } from '../../strength/strength.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

import { Device } from './device.ts'
import { replace } from './replace.ts'
import { fresh } from './run.ts'
import type { Run } from './run.ts'
import { SessionPlayer } from './session-player.ts'
import { deviceOf, exerciseOf, jsonOf, SESSION, stepOf } from './testing.ts'

// The session player on a test host: a made-up session run whole against the test's clock, the
// browser a device that keeps in memory what it is asked

const STORE = 'garmin.renfo.player'
const SOUND = 'garmin.renfo.sound'

const hostOf = (api: ReturnType<typeof apiOf>, device: ReturnType<typeof deviceOf>) =>
  Layer.mergeAll(
    api,
    device.layer,
    Router.memory({ routes: AppRoute, url: '/renfo/seance?source=home&id=test' })
  ).pipe(Layer.provideMerge(TestHost.layer()))

const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
const title = (name: string) => HtmlLocator.role('heading', { name, level: 1 })
const clock = Locator.className('player-clock')
const load = HtmlLocator.role('textbox', { name: 'Charge par main (haltères)' })
const reps = HtmlLocator.role('textbox', { name: 'Répétitions faites' })

const decodeJson = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))

// The run this browser holds, as the player wrote it
const keptIn = Effect.fnUntraced(function* (device: ReturnType<typeof deviceOf>) {
  const text = device.device.store.get(STORE)
  return text === undefined ? null : yield* decodeJson(text)
})

// A run kept at the first set of squats, started at the epoch
const atSquats: Run = { ...fresh(SESSION), started: instantOf(0), index: 1, phase: 'work' }

// The same squats with sessions before today: 10 × 10 kg the best of them
const BEFORE: SessionRun = {
  ...SESSION,
  exercises: {
    squat: exerciseOf({
      id: 'squat',
      name: 'Squat gobelet',
      best: { top_kg: 10, e1rm_kg: 13.3, seconds: null },
    }),
  },
}
const mark = Locator.className('record-last')
const status = HtmlLocator.role('status')

describe('SessionPlayer', () => {
  test.effect('opens on the session’s overview, nothing started', () => {
    const device = deviceOf()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: SESSION })
      yield* play.expect(title('Séance A')).toExist()
      yield* play.expect(Locator.className('kicker')).toHaveText('Phase 1 · force')
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText('1 exercice, environ 12 minutes, échauffement et étirements guidés compris.')
      yield* play
        .expect(Locator.className('place'))
        .toHaveText('Mieux à la salle. Les charges y sont.')
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Version maison' }))
        .toHaveAttribute('href', '/renfo/seance?variant=maison')
      yield* play
        .expect(HtmlLocator.role('listitem'))
        .toHaveText(/^Squat gobelet2 × 10 · 10 kg par main · haltèresGarde 10 kg/u)
      yield* play.expect(button('Commencer')).toExist()
      assert.isNull(yield* keptIn(device))
      assert.isFalse(device.device.awake)
    }).pipe(over(hostOf(apiOf({}), device)))
  })

  test.effect('runs a session whole and writes it in the logbook', () => {
    const device = deviceOf()
    const saved: Array<unknown> = []
    const api = apiOf({
      StrengthSave: (log) =>
        Effect.sync(() => {
          saved.push(log)
        }),
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: SESSION })

      // The warm-up drill counts down by itself, three beeps before its end
      yield* play.click(button('Commencer'))
      yield* play.expect(title('Montées sur pointes')).toExist()
      yield* play.expect(Locator.className('player-block')).toHaveText('Échauffement')
      yield* play.expect(Locator.className('player-target')).toHaveText('30 s')
      yield* play.expect(clock).toHaveText('0:30')
      yield* play.expect(Locator.className('player-where')).toHaveText('Échauffement · 0:00')
      assert.strictEqual(device.device.unlocked, 1)
      assert.isTrue(device.device.awake)
      assert.deepInclude(yield* keptIn(device), { phase: 'work', index: 0, clockFrom: 0 })

      yield* TestClock.adjust('20 seconds')
      yield* play.expect(clock).toHaveText('0:10')
      assert.deepStrictEqual(device.device.beeps, [])
      yield* TestClock.adjust('10 seconds')
      assert.deepStrictEqual(device.device.beeps, [660, 660, 660, 990])
      assert.deepStrictEqual(device.device.buzzes, [[300]])

      // Its rest, the first set under it
      yield* play.expect(title('Repos')).toExist()
      yield* play.expect(clock).toHaveText('0:05')
      yield* play
        .expect(Locator.className('player-next'))
        .toHaveText(/Squat gobeletSérie 1 sur 2 · 10 répétitions · 10 kg par main · haltères$/u)
      yield* play.click(button('+15 s'))
      yield* play.expect(clock).toHaveText('0:20')
      yield* play.click(button('Passer le repos'))

      // The first set: two kilos more than advised, and easy
      yield* play.expect(title('Squat gobelet')).toExist()
      yield* play.expect(Locator.className('player-block')).toHaveText('Série 1 sur 2')
      yield* play.expect(Locator.className('player-target')).toHaveText('10 répétitions')
      yield* play.expect(load).toHaveValue('10')
      yield* play.expect(reps).toHaveValue('10')
      yield* play.type(load, '9,')
      yield* play.expect(load).toHaveValue('9,')
      yield* play.type(load, '10')
      yield* play.click(button('Charge par main (haltères) : plus 2'))
      yield* play.expect(load).toHaveValue('12')
      yield* play.click(button('Facile'))
      yield* play.expect(button('Facile')).toHaveAttribute('aria-pressed', 'true')
      yield* TestClock.adjust('40 seconds')
      yield* play.expect(Locator.className('player-where')).toHaveText('Exercice 1 sur 1 · 1:10')
      yield* play.click(button('Série faite'))

      // A minute's rest: the next set's load moved with how this one went
      yield* play.expect(clock).toHaveText('1:00')
      yield* play
        .expect(Locator.className('player-next'))
        .toHaveText(/Série 2 sur 2 · 10 répétitions · 14 kg par main · haltères$/u)
      assert.deepInclude(yield* keptIn(device), { phase: 'rest', index: 1, restEnds: 130_000 })
      yield* TestClock.adjust('1 minute')
      assert.deepStrictEqual(device.device.beeps, [660, 660, 660, 990, 660, 660, 660, 990])
      assert.deepStrictEqual(device.device.buzzes, [[300], [200, 100, 200]])

      // The second set, two reps short
      yield* play.expect(Locator.className('player-block')).toHaveText('Série 2 sur 2')
      yield* play.expect(load).toHaveValue('14')
      yield* play.type(reps, '8')
      yield* play.click(button('Série faite'))

      // The summary, then the logbook
      yield* play.expect(Locator.className('kicker')).toHaveText('Terminé')
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText('2 séries notées. Plus lourd en squat gobelet.')
      yield* play
        .expect(Locator.className('player-totals'))
        .toHaveText('Durée2:10Séries2Volume232kg')
      yield* play
        .expect(HtmlLocator.role('listitem'))
        .toHaveText('Squat gobelet10 à 12 kg, 8 à 14 kgPlus lourd')
      // A first time: no session before to hold it against
      yield* play.expect(Locator.className('record-final')).toBeAbsent()
      assert.isFalse(device.device.awake)
      yield* play.type(
        HtmlLocator.role('textbox', { name: 'Une note (comment c’était, une gêne…)' }),
        ' Genou tranquille. '
      )
      yield* play.click(button('Enregistrer la séance'))
      yield* play
        .expect(HtmlLocator.role('status'))
        .toHaveText('Séance enregistrée dans le carnet.')
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Retour au renfo' }))
        .toHaveAttribute('href', '/renfo')
      yield* play.expect(button('Enregistrer la séance')).toBeAbsent()

      const set = {
        exercise: 'squat',
        name: 'Squat gobelet',
        side: null,
        seconds: null,
        target_reps: 10,
        target_seconds: null,
        target_kg: 10,
        equipment: 'dumbbell',
      }
      assert.deepStrictEqual(saved, [
        {
          time: '1970-01-01T00:00:00.000Z',
          finished: '1970-01-01T00:02:10.000Z',
          source: 'program',
          session: 'A',
          title: 'Séance A',
          variant: 'gym',
          sets: [
            { ...set, set: 1, reps: 10, weight_kg: 12, effort: 'easy' },
            { ...set, set: 2, reps: 8, weight_kg: 14, effort: null },
          ],
          note: 'Genou tranquille.',
        },
      ])
      // In the logbook, no longer in this browser
      assert.isNull(yield* keptIn(device))
    }).pipe(over(hostOf(api, device)))
  })

  test.effect('keeps the session when the logbook refuses it', () => {
    const device = deviceOf({ store: { [STORE]: jsonOf(atSquats) } })
    let refuse = true
    const api = apiOf({
      StrengthSave: () =>
        refuse
          ? Effect.fail(new Refused({ status: 500, message: 'Le carnet est en lecture seule.' }))
          : Effect.void,
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: SESSION })
      yield* play.click(button('Série faite'))
      yield* play.click(button('Finir'))
      yield* play.click(button('Enregistrer la séance'))
      yield* play.expect(Locator.className('error')).toHaveText('Le carnet est en lecture seule.')
      assert.deepInclude(yield* keptIn(device), { phase: 'done' })

      refuse = false
      yield* play.click(button('Enregistrer la séance'))
      yield* play.expect(Locator.className('error')).toBeAbsent()
      yield* play
        .expect(HtmlLocator.role('status'))
        .toHaveText('Séance enregistrée dans le carnet.')
      assert.isNull(yield* keptIn(device))
    }).pipe(over(hostOf(api, device)))
  })

  test.effect('comes back where this browser left it, the sound as it was', () => {
    const device = deviceOf({
      store: {
        [STORE]: jsonOf({
          ...atSquats,
          entries: { 'squat-0-1': { reps: 9, kg: 12, seconds: null, effort: 'hard' } },
          kg: { squat: 12 },
        }),
        [SOUND]: 'off',
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: SESSION })
      yield* play.expect(title('Squat gobelet')).toExist()
      yield* play.expect(load).toHaveValue('12')
      yield* play.expect(reps).toHaveValue('9')
      yield* play.expect(button('Dur')).toHaveAttribute('aria-pressed', 'true')
      yield* play.expect(button('Son')).toHaveAttribute('aria-pressed', 'false')
      assert.isTrue(device.device.awake)

      // Cut, a clock's end still vibrates
      yield* play.click(button('Série faite'))
      yield* TestClock.adjust('1 minute')
      yield* play.expect(Locator.className('player-block')).toHaveText('Série 2 sur 2')
      assert.deepStrictEqual(device.device.beeps, [])
      assert.deepStrictEqual(device.device.buzzes, [[200, 100, 200]])

      yield* play.click(button('Son'))
      yield* play.expect(button('Son')).toHaveAttribute('aria-pressed', 'true')
      assert.isFalse(device.device.store.has(SOUND))
      yield* play.click(button('Son'))
      assert.strictEqual(device.device.store.get(SOUND), 'off')
    }).pipe(over(hostOf(apiOf({}), device)))
  })

  test.effect('leaves aside what another session kept', () => {
    const device = deviceOf({
      store: { [STORE]: jsonOf({ ...atSquats, key: 'program/B/gym' }) },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: SESSION })
      yield* play.expect(button('Commencer')).toExist()
      // The other session's run stays until this one starts
      assert.deepInclude(yield* keptIn(device), { key: 'program/B/gym' })
      yield* play.click(button('Commencer'))
      assert.deepInclude(yield* keptIn(device), { key: 'program/A/gym', index: 0 })
    }).pipe(over(hostOf(apiOf({}), device)))
  })

  test.effect('moves between steps: skipped, back, ended early and taken up again', () => {
    const device = deviceOf({ store: { [STORE]: jsonOf(atSquats) } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: SESSION })
      yield* play.expect(Locator.className('player-where')).toHaveText(/^Exercice 1 sur 1/u)
      yield* play.click(button('Passer'))
      yield* play.expect(Locator.className('player-block')).toHaveText('Série 2 sur 2')

      // Ended with nothing done: nothing to write
      yield* play.click(button('Finir'))
      yield* play.expect(Locator.className('kicker')).toHaveText('Terminé')
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText('Aucune série notée, rien à enregistrer.')
      yield* play.expect(button('Enregistrer la séance')).toBeDisabled()
      yield* play.expect(Locator.text('Volume')).toBeAbsent()

      yield* play.click(button('Revenir à la séance'))
      yield* play.expect(Locator.className('player-block')).toHaveText('Série 2 sur 2')
      yield* play.click(button('Précédent'))
      yield* play.expect(Locator.className('player-block')).toHaveText('Série 1 sur 2')

      // A set is typed; a second tap on how it felt takes it back
      yield* play.type(load, '12,5')
      yield* play.click(button('Juste'))
      yield* play.expect(button('Juste')).toHaveAttribute('aria-pressed', 'true')
      yield* play.click(button('Juste'))
      yield* play.expect(button('Juste')).toHaveAttribute('aria-pressed', 'false')
      yield* play.click(button('Répétitions faites : moins 1'))
      yield* play.expect(reps).toHaveValue('9')
      assert.deepInclude(yield* keptIn(device), {
        entries: { 'squat-0-1': { reps: 9, kg: 12.5, seconds: null, effort: null, typed: true } },
      })
    }).pipe(over(hostOf(apiOf({}), device)))
  })

  test.effect('starts a hold’s clock on a tap, and ends it early with its seconds', () => {
    const hold: SessionRun = {
      ...SESSION,
      steps: [
        stepOf({
          key: 'plank-0-1',
          exercise: 'plank',
          name: 'Gainage',
          reps: null,
          seconds: 45,
          rest_s: 20,
        }),
        ...SESSION.steps.slice(1),
      ],
      exercises: {
        ...SESSION.exercises,
        plank: exerciseOf({
          id: 'plank',
          name: 'Gainage',
          advice: { equipment: 'bodyweight', per_hand: false, step_kg: null, kg: null, reps: null },
        }),
      },
    }
    const device = deviceOf()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: hold })
      yield* play.click(button('Commencer'))
      yield* play.expect(clock).toHaveText('0:45')
      yield* play.expect(button('Série faite')).toBeAbsent()
      yield* play.expect(HtmlLocator.role('textbox')).toBeAbsent()

      // The clock waits for its tap
      yield* TestClock.adjust('10 seconds')
      yield* play.expect(clock).toHaveText('0:45')
      yield* play.click(button('Démarrer 45 s'))
      yield* TestClock.adjust('31 seconds')
      yield* play.expect(clock).toHaveText('0:14')
      yield* play.click(button('Terminer'))
      yield* play.expect(title('Repos')).toExist()
      yield* play.expect(clock).toHaveText('0:20')
      assert.deepInclude(yield* keptIn(device), {
        entries: { 'plank-0-1': { reps: null, kg: null, seconds: 31, effort: null } },
      })
    }).pipe(over(hostOf(apiOf({}), device)))
  })

  test.effect('says a record during the rest after its set, and what it beats', () => {
    const device = deviceOf()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: BEFORE })
      yield* play.click(button('Commencer'))
      // There from the first step, empty: a screen reader says what comes into it
      yield* play.expect(status).toHaveText('')
      const region = play.root.get(status)
      yield* TestClock.adjust('30 seconds')
      yield* play.expect(title('Repos')).toExist()
      yield* play.expect(mark).toBeAbsent()
      yield* play.click(button('Passer le repos'))

      yield* play.type(load, '12')
      yield* play.expect(status).toHaveText('')
      yield* play.click(button('Série faite'))
      yield* play
        .expect(mark)
        .toHaveText('Série 1 · 10 × 12 kgRecordCharge par main · 12 kg · avant 10 kg')
      yield* play
        .expect(status)
        .toHaveText('Squat gobelet, série 1, record de charge par main : 12 kg, avant 10 kg.')
      assert.strictEqual(play.root.get(status), region)

      // Gone at the next step
      yield* TestClock.adjust('1 minute')
      yield* play.expect(Locator.className('player-block')).toHaveText('Série 2 sur 2')
      yield* play.expect(mark).toBeAbsent()
      yield* play.expect(status).toHaveText('')

      // The load put right: no record any more
      yield* play.click(button('Précédent'))
      yield* play.type(load, '10')
      yield* play.click(button('Série faite'))
      yield* play.expect(title('Repos')).toExist()
      yield* play.expect(mark).toBeAbsent()
      yield* play.expect(status).toHaveText('')
      assert.strictEqual(play.root.get(status), region)
    }).pipe(over(hostOf(apiOf({}), device)))
  })

  // Reloaded during the rest that follows a record, the overview's first line became the region
  // that speaks, and what came into it was said again
  test.effect('never makes the region that speaks out of a line that was there', () => {
    const kept = deviceOf({
      store: {
        [STORE]: jsonOf({
          ...atSquats,
          phase: 'rest',
          restEnds: 60_000,
          entries: { 'squat-0-1': { reps: 10, kg: 12, seconds: null, effort: null } },
        }),
      },
    })
    // A storage that answers after the overview was drawn
    const layer = Layer.effect(
      Device,
      Effect.map(Device, (device) => ({
        ...device,
        read: (key: string) => Effect.delay(device.read(key), '1 second'),
      }))
    ).pipe(Layer.provide(kept.layer))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: BEFORE })
      const line = play.root.get(Locator.className('lead'))
      yield* TestClock.adjust('5 seconds')
      yield* play.expect(status).toHaveText(/record de charge par main/u)
      assert.notStrictEqual(play.root.get(status), line)
    }).pipe(over(hostOf(apiOf({}), { ...kept, layer })))
  })

  test.effect('lists the records at the end, one an exercise, told there alone', () => {
    const lunge = exerciseOf({ id: 'lunge', name: 'Fente' })
    const session: SessionRun = {
      ...BEFORE,
      steps: [
        ...BEFORE.steps,
        stepOf({ key: 'lunge-1-1', exercise: 'lunge', name: 'Fente', rest_s: 0 }),
      ],
      exercises: { ...BEFORE.exercises, lunge },
    }
    const set = { reps: 10, kg: 12, seconds: null, effort: null }
    const device = deviceOf({
      store: {
        [STORE]: jsonOf({
          ...atSquats,
          index: 3,
          entries: { 'squat-0-1': set, 'squat-0-2': { ...set, kg: 14 }, 'lunge-1-1': set },
        }),
      },
    })
    const lines = Locator.className('player-done')
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session })
      yield* play.click(button('Série faite'))
      yield* play
        .expect(Locator.className('record-final'))
        .toHaveText('1 recordSquat gobeletCharge par main · avant 10 kg14 kg')
      yield* play.expect(HtmlLocator.role('heading', { name: '1 record', level: 2 })).toExist()
      // The lunge, a first time, is heavier than planned without being a record
      yield* play
        .expect(lines)
        .toHaveText('Squat gobelet10 à 12 kg, 10 à 14 kgFente10 à 12 kgPlus lourd')
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText('3 séries notées. Plus lourd en fente.')
    }).pipe(over(hostOf(apiOf({}), device)))
  })

  test.effect('counts an exercise done a side at a time by its sets', () => {
    const lunge = exerciseOf({ id: 'lunge', name: 'Fente', per_side: true })
    const sides = Arr.flatMap([1, 2, 3], (set) =>
      Arr.map(['left', 'right'] as const, (side) =>
        stepOf({
          key: `lunge-0-${set}-${side}`,
          exercise: 'lunge',
          name: 'Fente',
          set,
          sets: 3,
          side,
        })
      )
    )
    const session: SessionRun = { ...SESSION, steps: sides, exercises: { lunge } }
    const set = { reps: 10, kg: 10, seconds: null, effort: null }
    const device = deviceOf({
      store: {
        [STORE]: jsonOf({
          ...atSquats,
          index: 5,
          phase: 'done',
          entries: Rec.fromEntries(Arr.map(sides, ({ key }) => [key, set] as const)),
        }),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session })
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText('3 séries notées. Mêmes charges que prévu.')
      yield* play.expect(Locator.className('player-totals')).toHaveText(/Séries3Volume600kg$/u)
      yield* play
        .expect(Locator.className('player-done'))
        .toHaveText('Fente3 × 10 à 10 kg par côté')
    }).pipe(over(hostOf(apiOf({}), device)))
  })

  test.effect('lists nothing at the end of a session without a record', () => {
    const device = deviceOf({ store: { [STORE]: jsonOf(atSquats) } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: BEFORE })
      yield* play.click(button('Série faite'))
      yield* play.expect(mark).toBeAbsent()
      yield* play.click(button('Finir'))
      yield* play.expect(Locator.className('lead')).toHaveText(/^1 série notée/u)
      yield* play.expect(Locator.className('record-final')).toBeAbsent()
    }).pipe(over(hostOf(apiOf({}), device)))
  })

  test.effect('asks before a session under way is erased', () => {
    const device = deviceOf({ confirm: false })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: SESSION })
      yield* play.click(button('Commencer'))
      yield* play.click(button('Recommencer la séance'))
      assert.deepStrictEqual(device.device.questions, ['Effacer cette séance et recommencer ?'])
      // Refused: the session goes on
      yield* play.expect(title('Montées sur pointes')).toExist()
      assert.deepInclude(yield* keptIn(device), { phase: 'work' })
    }).pipe(over(hostOf(apiOf({}), device)))
  })

  test.effect('asks once before leaving a session under way, then lets it go', () => {
    const device = deviceOf({ confirm: true })
    const history = Router.memoryHistory('/renfo/seance?source=home&id=test')
    const host = Layer.mergeAll(
      apiOf({}),
      device.layer,
      Router.memory({ routes: AppRoute, history })
    ).pipe(Layer.provideMerge(TestHost.layer()))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: SESSION })
      const router = yield* Router.Router
      // Not started: the way is free
      assert.strictEqual(yield* router.push(AppRoute.Body()), 'navigated')
      yield* router.back
      yield* play.click(button('Commencer'))
      assert.strictEqual(yield* router.push(AppRoute.Strength()), 'blocked')
      yield* play.expect(title('Montées sur pointes')).toExist()
      assert.deepStrictEqual(device.device.questions, [
        'Quitter la séance ? Tu la reprendras ici où tu l’as laissée.',
      ])
      assert.strictEqual(history.entries().at(-1), '/renfo')
      assert.deepInclude(yield* keptIn(device), { phase: 'work' })
    }).pipe(over(host))
  })

  test.effect('erases a session and starts over once confirmed', () => {
    const device = deviceOf({ confirm: true })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: SESSION })
      yield* play.click(button('Commencer'))
      yield* play.click(button('Finir'))
      yield* play.click(button('Abandonner'))
      assert.deepStrictEqual(device.device.questions, ['Effacer cette séance et recommencer ?'])
      yield* play.expect(button('Commencer')).toExist()
      assert.isNull(yield* keptIn(device))
      assert.isFalse(device.device.awake)
    }).pipe(over(hostOf(apiOf({}), device)))
  })

  // Taken up again or given up meanwhile, what came next would go with the answer
  test.effect('waits for its save before it goes on or is given up', () => {
    const device = deviceOf({ store: { [STORE]: jsonOf(atSquats) } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: SESSION })
      yield* play.click(button('Série faite'))
      yield* play.click(button('Finir'))
      yield* play.expect(button('Revenir à la séance')).toBeDisabled(false)
      yield* play.expect(button('Abandonner')).toBeDisabled(false)
      yield* play.click(button('Enregistrer la séance'))
      yield* play.expect(button('Revenir à la séance')).toBeDisabled()
      yield* play.expect(button('Abandonner')).toBeDisabled()
    }).pipe(over(hostOf(apiOf({ StrengthSave: () => Effect.never }), device)))
  })

  test.effect('shows what hurts and how the exercise went last time', () => {
    const squat = exerciseOf({
      id: 'squat',
      name: 'Squat gobelet',
      flag: {
        exercise_id: 'squat',
        exercise: 'Squat gobelet',
        structures: [
          { structure: 'Genou gauche', role: 'primary', pain: 6, day: '2026-03-09' },
          { structure: 'Cuisse gauche', role: 'secondary', pain: 4, day: '2026-03-09' },
        ],
        threshold: 4,
        regression: 'Squat sur chaise, sans charge.',
      },
      advice: { last: { day: '2026-03-08', summary: '2 × 10 à 10 kg', old: false } },
    })
    const device = deviceOf({ store: { [STORE]: jsonOf(atSquats) } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, {
        session: { ...SESSION, exercises: { squat } },
      })
      yield* play
        .expect(Locator.className('renfo-soft'))
        .toHaveText(
          'Version douce, tu as noté une douleur à 6 sur 10. Squat sur chaise, sans charge. Pendant l’exercice, arrête-toi si la douleur dépasse 4 sur 10.'
        )
      yield* play.expect(Locator.text('Dernière fois : 2 × 10 à 10 kg')).toExist()
      yield* play
        .expect(Locator.className('player-more'))
        .toHaveText(
          'La charge, plus facile, plus durLa charge. Garde 10 kg jusqu’à 10 répétitions à chaque série.Plus facile. Sans charge.Plus dur. Sur une jambe.Muscles. Quadriceps, fessiers'
        )
    }).pipe(over(hostOf(apiOf({}), device)))
  })

  test.effect.each([
    {
      tempo: '3-0-1',
      target: '10 répétitions',
      words: '3 s pour descendre, 0 s en bas, 1 s pour remonter',
    },
    // No words for it: its own figures stay
    { tempo: '3-0-X', target: '10 répétitions · tempo 3-\u20600-\u2060X', words: null },
  ])('says the tempo of a set once: $tempo', ({ tempo, target, words }) => {
    const device = deviceOf({ store: { [STORE]: jsonOf(atSquats) } })
    const steps = Arr.map(SESSION.steps, (step) => ({ ...step, tempo }))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: { ...SESSION, steps } })
      yield* play.expect(Locator.className('player-target')).toHaveText(target)
      const said = play.expect(Locator.className('player-tempo'))
      yield* words === null ? said.toBeAbsent() : said.toHaveText(words)
    }).pipe(over(hostOf(apiOf({}), device)))
  })

  test.effect('gives the day of a load too old to go by, and how to choose again', () => {
    const squat = exerciseOf({
      id: 'squat',
      name: 'Squat gobelet',
      advice: {
        kg: null,
        why: 'Choisis une charge que tu pourrais soulever 12 fois.',
        last: { day: '2025-03-12', summary: '3 × 10 à 12 kg', old: true },
      },
    })
    const device = deviceOf({ store: { [STORE]: jsonOf(atSquats) } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, {
        session: { ...SESSION, exercises: { squat } },
      })
      yield* play
        .expect(Locator.className('player-old'))
        .toHaveText(
          'Dernière fois · 12 mars 2025Choisis une charge que tu pourrais soulever 12 fois.'
        )
      // Neither what was lifted then, nor the same words again in the fold
      yield* play.expect(Locator.text('12 kg', { exact: false })).toBeAbsent()
      yield* play
        .expect(Locator.className('player-more'))
        .toHaveText(
          'Plus facile, plus dur, musclesPlus facile. Sans charge.Plus dur. Sur une jambe.Muscles. Quadriceps, fessiers'
        )
    }).pipe(over(hostOf(apiOf({}), device)))
  })

  test.effect('names no load in the fold of a set without one', () => {
    const squat = exerciseOf({ id: 'squat', name: 'Squat gobelet', advice: { step_kg: null } })
    const device = deviceOf({ store: { [STORE]: jsonOf(atSquats) } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, {
        session: { ...SESSION, exercises: { squat } },
      })
      yield* play
        .expect(Locator.className('player-more'))
        .toHaveText(
          'Plus facile, plus dur, musclesPlus facile. Sans charge.Plus dur. Sur une jambe.Muscles. Quadriceps, fessiers'
        )
    }).pipe(over(hostOf(apiOf({}), device)))
  })

  test.effect('writes a machine’s settings from the set it is used for', () => {
    const press = exerciseOf({
      id: 'press',
      name: 'Presse à cuisses',
      machine: { note: 'Siège 4', step_kg: null },
      advice: { equipment: 'machine', per_hand: false, step_kg: 5, kg: 60 },
    })
    const session: SessionRun = {
      ...SESSION,
      steps: [stepOf({ key: 'press-0-1', exercise: 'press', name: 'Presse à cuisses' })],
      exercises: { press },
    }
    const device = deviceOf()
    const written: Array<unknown> = []
    let refuse = true
    const api = apiOf({
      StrengthMachine: (settings) =>
        Effect.suspend(() => {
          written.push(settings)
          return refuse ? Effect.fail(new Refused({ status: 500, message: 'Non.' })) : Effect.void
        }),
    })
    // The settings are folded under their summary: read and typed as they are
    const folded = (role: 'textbox' | 'button' | 'status', name?: string) =>
      HtmlLocator.role(role, { ...(name === undefined ? {} : { name }), hidden: true })
    const settings = folded('textbox', 'Ce que tu règles (siège, dossier, goupille…)')
    const answer = Locator.inside(Locator.className('machine'), folded('status'))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session })
      yield* play.click(button('Commencer'))
      yield* play.expect(Locator.text('Réglages : Siège 4')).toExist()
      yield* play.expect(settings).toHaveValue('Siège 4')
      yield* play.expect(folded('textbox', 'Pas de charge de cette machine')).toHaveValue('5')

      yield* play.type(settings, 'Siège 5, goupille au 7')
      yield* play.click(folded('button', 'Pas de charge de cette machine : plus 0,5'))
      yield* play.click(folded('button', 'Enregistrer les réglages'))
      yield* play.expect(answer).toHaveText('Pas enregistré, réessaie.')

      refuse = false
      yield* play.click(folded('button', 'Enregistrer les réglages'))
      yield* play.expect(answer).toHaveText('Enregistré.')
      const sent = { exercise: 'press', note: 'Siège 5, goupille au 7', step_kg: 5.5 }
      assert.deepStrictEqual(written, [sent, sent])
    }).pipe(over(hostOf(api, device)))
  })
})

// Three sets of a row at the pulley, and what can stand in for it when it is taken
const DUMBBELL = exerciseOf({
  id: 'dumbbell_row',
  name: 'Tirage avec haltères',
  regression: null,
  harder: null,
  demo: { key: null, move: null, note: null, search: '' },
  video: 'https://www.movekit.com/exercises/dumbbell-row',
  advice: { kg: 16 },
})
const row = (set: number) =>
  stepOf({ key: `row-0-${set}`, exercise: 'row', name: 'Tirage horizontal', set, sets: 3 })
const ROW: SessionRun = {
  ...SESSION,
  steps: [row(1), row(2), row(3)],
  exercises: { row: exerciseOf({ id: 'row', name: 'Tirage horizontal', needs: 'Poulie' }) },
  replacements: {
    row: {
      groups: ['Dos'],
      offers: [DUMBBELL],
      spared: false,
    },
  },
}
const atRow: Run = { ...fresh(ROW), started: instantOf(0), phase: 'work' }

describe('An exercise done in the place of another, in the player', () => {
  test.effect('takes the sets left, one at a time, then the one asked for again', () => {
    const device = deviceOf({ store: { [STORE]: jsonOf(atRow) } })
    const saved: Array<unknown> = []
    const api = apiOf({
      StrengthSave: ({ sets }) =>
        Effect.sync(() => {
          saved.push(...Arr.map(sets, ({ exercise, set, weight_kg }) => [exercise, set, weight_kg]))
        }),
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: ROW })
      yield* play.click(button('Série faite'))
      yield* play.click(button('Passer le repos'))

      yield* play.click(button('Machine prise ?'))
      yield* play.expect(title('Machine prise ?')).toBeFocused()
      yield* play.expect(Locator.className('lead')).toHaveText('Tirage horizontal')
      yield* play.expect(Locator.className('kicker')).toHaveText('Dos · Même groupe musculaire')
      yield* play.expect(HtmlLocator.role('heading', { name: 'Remplacer cet exercice' })).toExist()
      yield* play.expect(button('Série faite')).toBeAbsent()
      yield* play.click(button('Garder cet exercice'))
      yield* play.expect(button('Machine prise ?')).toBeFocused()

      yield* play.click(button('Machine prise ?'))
      yield* play.click(button('Tirage avec haltères Deux haltères'))
      yield* play.expect(title('Tirage avec haltères')).toBeFocused()
      yield* play.expect(status).toHaveText('Remplacé pour cette séance.')
      yield* play.expect(Locator.className('player-block')).toHaveText('Série 2 sur 3')
      yield* play.expect(load).toHaveValue('16')
      // Its film is MoveKit's, and so are its words
      yield* play
        .expect(
          HtmlLocator.role('link', { name: 'Voir la vidéo chez MoveKit : Tirage avec haltères' })
        )
        .toHaveAttribute('href', 'https://www.movekit.com/exercises/dumbbell-row')
      yield* play.expect(Locator.text('Plus facile.')).toBeAbsent()
      yield* play.expect(HtmlLocator.role('link', { name: 'MoveKit', hidden: true })).toExist()
      yield* play.click(button('Série faite'))
      yield* play.click(button('Passer le repos'))

      // The one the session asked for is offered again
      yield* play.click(button('Machine prise ?'))
      yield* play.click(button('Tirage horizontal Poulie'))
      yield* play.expect(title('Tirage horizontal')).toBeFocused()
      yield* play.expect(status).toHaveText('')
      yield* play.expect(Locator.className('player-block')).toHaveText('Série 3 sur 3')
      yield* play.click(button('Série faite'))
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText(/^Trois séries notées|^3 séries notées/u)
      yield* play.click(button('Enregistrer la séance'))
      assert.deepStrictEqual(saved, [
        ['row', 1, 10],
        ['dumbbell_row', 2, 16],
        ['row', 3, 10],
      ])
    }).pipe(over(hostOf(api, device)))
  })

  test.effect('closes its list with the session it was opened in', () => {
    const device = deviceOf({ store: { [STORE]: jsonOf(atRow) }, confirm: true })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: ROW })
      yield* play.click(button('Machine prise ?'))
      yield* play.click(button('Recommencer la séance'))
      yield* play.click(button('Commencer'))
      yield* play.expect(title('Tirage horizontal')).toExist()
      yield* play.expect(button('Série faite')).toExist()
    }).pipe(over(hostOf(apiOf({}), device)))
  })

  test.effect('comes back from this browser with the exercise it was done with', () => {
    const device = deviceOf({ store: { [STORE]: jsonOf(replace(ROW, atRow, DUMBBELL)) } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session: ROW })
      yield* play.expect(title('Tirage avec haltères')).toExist()
      yield* play.expect(load).toHaveValue('16')
    }).pipe(over(hostOf(apiOf({}), device)))
  })

  test.effect.each([
    { spared: false, said: 'Aucun autre exercice compatible avec ton matériel.' },
    { spared: true, said: 'Les autres exercices chargent une zone douloureuse.' },
  ])('says why there is nothing else at home ($spared)', ({ spared, said }) => {
    const device = deviceOf({ store: { [STORE]: jsonOf({ ...atRow, key: 'program/A/maison' }) } })
    const session: SessionRun = {
      ...ROW,
      variant: 'maison',
      replacements: { row: { groups: ['Dos', 'Biceps'], offers: [], spared } },
    }
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SessionPlayer, { session })
      yield* play.click(button('Remplacer l’exercice'))
      yield* play.expect(title('Remplacer l’exercice')).toBeFocused()
      yield* play
        .expect(Locator.className('kicker'))
        .toHaveText('Dos, Biceps · Mêmes groupes musculaires')
      yield* play
        .expect(HtmlLocator.role('heading', { name: 'Choisis un autre exercice' }))
        .toExist()
      yield* play.expect(Locator.className('gym-note')).toHaveText(said)
      yield* play.expect(button('Garder cet exercice')).toExist()
    }).pipe(over(hostOf(apiOf({}), device)))
  })
})
