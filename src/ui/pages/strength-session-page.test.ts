// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Option, Schema } from 'effect'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import type { RunExercise, SessionRun } from '../../strength/strength.ts'
import { AppRoute } from '../routes.ts'
import { fresh, Run } from '../strength/run.ts'
import { deviceOf, exerciseOf, SESSION } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import { StrengthSessionPage } from './strength-session-page.ts'

// The /renfo/seance page on a test host, over a made-up session

const STORE = 'garmin.renfo.player'

// A run as this browser kept it: at work on the second set
const UNDER_WAY = Option.getOrThrow(
  Schema.encodeOption(Schema.fromJsonString(Run))({
    ...fresh(SESSION),
    started: instantOf(0),
    index: 2,
    phase: 'work',
  })
)

const hostOf = (calls: Parameters<typeof apiOf>[0], device = deviceOf()) =>
  Layer.mergeAll(
    apiOf(calls),
    device.layer,
    Router.memory({ routes: AppRoute, url: '/renfo/seance?source=program&id=A&variant=gym' })
  ).pipe(Layer.provideMerge(TestHost.layer()))

const route = AppRoute.StrengthSession({ search: { source: 'program', id: 'A', variant: 'gym' } })
const button = (name: string) => HtmlLocator.role('button', { name })

// The session as the logbook makes it: the best of its squats so far, the load it asks
const squatOf = (top_kg: number, kg: number): SessionRun => ({
  ...SESSION,
  exercises: {
    squat: exerciseOf({
      id: 'squat',
      name: 'Squat gobelet',
      advice: { kg },
      best: { top_kg, e1rm_kg: null, seconds: null },
    }),
  },
})

describe('StrengthSessionPage', () => {
  test.effect('waits for its session, under its title and the way back', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(StrengthSessionPage, { route })
      assert.strictEqual(play.root.head().title, 'Séance de renfo')
      yield* play.expect(Locator.tag('main')).toHaveAttribute('class', 'seance-page')
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Renfo' }))
        .toHaveAttribute('href', '/renfo')
      yield* play
        .expect(Locator.inside(Locator.className('skeleton'), Locator.text('Chargement…')))
        .toExist()
    }).pipe(over(hostOf({ StrengthRun: () => Effect.never })))
  )

  test.effect('says so when the session does not load', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(StrengthSessionPage, { route })
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('La séance ne se charge pas.')
      yield* play.expect(button('Commencer')).toBeAbsent()
    }).pipe(
      over(
        hostOf({
          StrengthRun: () => Effect.fail(new Refused({ status: 500, message: 'Illisible.' })),
        })
      )
    )
  )

  test.effect('says so when there is no session of that name', () => {
    const asked: Array<unknown> = []
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(StrengthSessionPage, {
        route: AppRoute.StrengthSession({ search: { source: 'home', id: 'Z', variant: 'maison' } }),
      })
      yield* play.expect(HtmlLocator.role('heading', { name: 'Séance introuvable' })).toExist()
      yield* play
        .expect(Locator.inside(Locator.className('empty'), Locator.tag('p')))
        .toHaveText('Pas de séance de ce nom, ou aucune phase du programme ne la prévoit.')
      yield* play.expect(button('Commencer')).toBeAbsent()
      assert.deepStrictEqual(asked, [{ source: 'home', id: 'Z', variant: 'maison' }])
    }).pipe(
      over(
        hostOf({
          StrengthRun: (search) =>
            Effect.sync(() => {
              asked.push(search)
              return null
            }),
        })
      )
    )
  })

  test.effect('runs the session its address names', () => {
    const asked: Array<unknown> = []
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(StrengthSessionPage, { route })
      yield* play.expect(HtmlLocator.role('heading', { name: 'Séance A', level: 1 })).toExist()
      assert.deepStrictEqual(asked, [{ source: 'program', id: 'A', variant: 'gym' }])
      yield* play.click(button('Commencer'))
      yield* play
        .expect(HtmlLocator.role('heading', { name: 'Montées sur pointes', level: 1 }))
        .toExist()
    }).pipe(
      over(
        hostOf({
          StrengthRun: (search) =>
            Effect.sync(() => {
              asked.push(search)
              return SESSION
            }),
        })
      )
    )
  })

  test.effect('reads the session again once it is in the logbook, the summary kept', () => {
    const device = deviceOf({ store: { [STORE]: UNDER_WAY } })
    // What the logbook says after this session: its loads to come, and its own set among the bests
    // when it is saved on a later day than it began
    const [first, next] = [squatOf(8, 10), squatOf(10, 12)]
    const records = Locator.className('record-final')
    const asked: Array<number | null | undefined> = []
    let reads = 0
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(StrengthSessionPage, { route })
      yield* play.expect(Locator.className('player-block')).toHaveText('Série 2 sur 2')
      yield* play.click(button('Série faite'))
      yield* play.expect(records).toHaveText(/^1 record/u)
      // Written, its answer lost on the way: the session read again counts its sets already
      yield* play.click(button('Enregistrer la séance'))
      yield* play.expect(Locator.className('error')).toHaveText('Réponse perdue.')
      yield* play.click(button('Enregistrer la séance'))
      yield* play
        .expect(HtmlLocator.role('status'))
        .toHaveText('Séance enregistrée dans le carnet.')
      yield* play.expect(Locator.className('player-totals')).toHaveText(/Séries1/u)
      yield* play.expect(records).toHaveText(/^1 record/u)
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText('1 série notée. Mêmes charges que prévu.')
      // What was asked that day both times, never what the next session will ask
      assert.deepStrictEqual(asked, [10, 10])
      assert.strictEqual(reads, 3)
      assert.isFalse(device.device.store.has(STORE))
    }).pipe(
      over(
        hostOf(
          {
            StrengthRun: () =>
              Effect.sync(() => {
                reads += 1
                return reads === 1 ? first : next
              }),
            StrengthSave: ({ sets }) =>
              Effect.suspend(() => {
                asked.push(sets[0]?.target_kg)
                return asked.length === 1
                  ? Effect.fail(new Refused({ status: 500, message: 'Réponse perdue.' }))
                  : Effect.void
              }),
          },
          device
        )
      )
    )
  })

  test.effect(
    'holds a run begun again against the session read since, not the abandoned one',
    () => {
      const device = deviceOf({ store: { [STORE]: UNDER_WAY } })
      let reads = 0
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(StrengthSessionPage, { route })
        yield* play.click(button('Série faite'))
        yield* play.click(button('Enregistrer la séance'))
        yield* play.expect(Locator.className('error')).toHaveText('Non.')
        yield* play.click(button('Abandonner'))
        yield* play.click(button('Commencer'))
        yield* play.click(button('Passer'))
        yield* play.click(button('Série faite'))
        yield* play.click(button('Finir'))
        yield* play
          .expect(Locator.className('record-final'))
          .toHaveText('1 recordSquat gobeletCharge par main · avant 10 kg12 kg')
      }).pipe(
        over(
          hostOf(
            {
              StrengthRun: () =>
                Effect.sync(() => {
                  reads += 1
                  return reads === 1 ? squatOf(8, 10) : squatOf(10, 12)
                }),
              StrengthSave: () => Effect.fail(new Refused({ status: 500, message: 'Non.' })),
            },
            device
          )
        )
      )
    }
  )

  test.effect('goes on, its answer lost, by the session it was saved as', () => {
    const device = deviceOf({ store: { [STORE]: UNDER_WAY } })
    // Two holds on a machine, for so many seconds each
    const holdsOf = (seconds: number, known: Partial<RunExercise>): SessionRun => ({
      ...SESSION,
      steps: Arr.map(SESSION.steps, (step) => ({ ...step, reps: null, seconds: 45 })),
      exercises: {
        squat: exerciseOf({
          id: 'squat',
          name: 'Presse tenue',
          advice: { equipment: 'machine', reps: null, seconds },
          ...known,
        }),
      },
    })
    let reads = 0
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(StrengthSessionPage, { route })
      yield* play.click(button('Démarrer 45 s'))
      yield* TestClock.adjust('30 seconds')
      yield* play.click(button('Terminer'))
      yield* play.click(button('Enregistrer la séance'))
      yield* play.expect(Locator.className('error')).toHaveText('Réponse perdue.')
      // Read again, it has this very hold for a best and asks more; the settings were written since
      assert.strictEqual(reads, 2)
      yield* play.click(button('Revenir à la séance'))
      yield* play.expect(Locator.text('Réglages : Siège 4')).toExist()
      yield* play.click(button('Précédent'))
      yield* play.click(button('Démarrer 45 s'))
      yield* TestClock.adjust('5 seconds')
      yield* play.expect(HtmlLocator.role('timer')).toHaveText('0:40')
      yield* TestClock.adjust('40 seconds')
      yield* play.expect(Locator.className('player-next')).toHaveText(/45 s/u)
      yield* play.expect(Locator.className('record-last')).toBeAbsent()
    }).pipe(
      over(
        hostOf(
          {
            StrengthRun: () =>
              Effect.sync(() => {
                reads += 1
                return reads === 1
                  ? holdsOf(45, {})
                  : holdsOf(55, {
                      best: { top_kg: null, e1rm_kg: null, seconds: 30 },
                      machine: { note: 'Siège 4', step_kg: null },
                    })
              }),
            StrengthSave: () =>
              Effect.fail(new Refused({ status: 500, message: 'Réponse perdue.' })),
          },
          device
        )
      )
    )
  })

  test.effect('keeps a run on the screen when its session is not read again', () => {
    const device = deviceOf({ store: { [STORE]: UNDER_WAY } })
    let reads = 0
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(StrengthSessionPage, { route })
      yield* play.click(button('Série faite'))
      yield* play.click(button('Enregistrer la séance'))
      yield* play
        .expect(HtmlLocator.role('status'))
        .toHaveText('Séance enregistrée dans le carnet.')
      assert.strictEqual(reads, 2)
      yield* play.expect(HtmlLocator.role('alert')).toBeAbsent()
    }).pipe(
      over(
        hostOf(
          {
            StrengthRun: () =>
              Effect.suspend(() => {
                reads += 1
                return reads === 1
                  ? Effect.succeed(SESSION)
                  : Effect.fail(new Refused({ status: 500, message: 'Illisible.' }))
              }),
            StrengthSave: () => Effect.void,
          },
          device
        )
      )
    )
  })

  test.effect('hydrates the overview the server rendered', () =>
    Effect.gen(function* () {
      const result = yield* ssr(StrengthSessionPage, { route })
      // The server knows nothing of this browser's storage: every visitor gets the overview
      assert.include(result.html, 'Séance A')
      assert.include(result.html, 'Commencer')
      assert.include(result.html, '<div class="studio-stage studio-wait"></div>')
      assert.include(result.adopted, '/StrengthSessionPage/SessionPlayer[program/A/gym]')
      assert.include(
        result.adopted,
        '/StrengthSessionPage/SessionPlayer[program/A/gym]/Move3D[squat]'
      )
      yield* TestHost.settle
      assert.include(result.container.textContent, 'Commencer')
    }).pipe(over(hostOf({ StrengthRun: () => Effect.succeed(SESSION) })))
  )
})
