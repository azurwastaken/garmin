import { describe, it as test } from '@effect/vitest'
import { Effect } from 'effect'
import { RpcClientError } from 'effect/rpc'
import { Command, Component } from 'effect/ui'
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'

import { Refused } from '../../api/rpcs.ts'

import { MoveForm, MoveWorkout } from './move-form.ts'

// « Déplacer » alone, through its view: a day picked, the watch's calendar named before anything
// leaves, then the move asked once; its refusal beside it. The page's test runs it over the API.

const props = {
  schedule: 4012,
  name: 'Seuil 3 × 10 min',
  from: '2026-12-19',
  days: ['2026-12-17', '2026-12-18', '2026-12-20', '2026-12-24'],
}

const silent = { onSuccess: () => Component.noop, onFailure: () => Component.noop }
const moving = (to: string) =>
  MoveWorkout.make({ schedule_id: 4012, name: 'Seuil 3 × 10 min', from: '2026-12-19', to }).pipe(
    Command.match(silent)
  )

const day = HtmlLocator.role('combobox', { name: 'Nouveau jour', hidden: true })
const ask = (name: string) => HtmlLocator.role('button', { name, hidden: true })
const confirm = HtmlLocator.role('button', { name: 'Confirmer', hidden: true })
const alert = HtmlLocator.role('alert', { hidden: true })
const warning = Locator.text('Ça change le calendrier de ta montre', { exact: false })

describe('MoveForm', () => {
  test.effect('names the watch’s calendar before the move, then asks it once', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(MoveForm, props)
      s.expect(ask('Déplacer au jeudi 17'))
        .toExist()
        .expect(warning)
        .toBeAbsent()
        .submit(day)
        .expectNone()
        .expect(warning)
        .toHaveText(
          '« Seuil 3 × 10 min » passe au jeudi 17 décembre. Ça change le calendrier de ta montre, elle le reçoit à sa prochaine synchro.'
        )
        .click(confirm)
        .expectExact(moving('2026-12-17'))
        .expect(ask('Déplacement…'))
        .toBeDisabled()
        .expect(ask('Annuler'))
        .toBeDisabled()
        .resolve(MoveWorkout, undefined)
        .expect(warning)
        .toBeAbsent()
    })
  )

  test.effect('moves to the day picked, and goes back on « Annuler »', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(MoveForm, props)
      s.change(day, '2026-12-24')
        .expect(ask('Déplacer au jeudi 24'))
        .toExist()
        .submit(day)
        .click(ask('Annuler'))
        .expectNone()
        .expect(warning)
        .toBeAbsent()
        .submit(day)
        .click(confirm)
        .expectExact(moving('2026-12-24'))
        .resolve(MoveWorkout, undefined)
    })
  )

  test.effect('shows a refusal beside it', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(MoveForm, props)
      s.change(day, '2026-12-20')
        .submit(day)
        .click(confirm)
        .fail(
          MoveWorkout,
          new Refused({
            status: 400,
            message: 'Le dimanche 20 décembre a déjà une séance. Choisis un autre jour.',
          })
        )
        .expect(alert)
        .toHaveText('Le dimanche 20 décembre a déjà une séance. Choisis un autre jour.')
        .expect(ask('Déplacer au dimanche 20'))
        .toBeDisabled(false)
    })
  )

  test.effect('says to look at the week first when no answer came back', () =>
    Effect.gen(function* () {
      const cut = new RpcClientError.RpcClientError({
        reason: new RpcClientError.RpcClientDefect({ message: 'Failed to fetch', cause: null }),
      })
      const s = yield* HtmlScene.make(MoveForm, props)
      s.submit(day)
        .click(confirm)
        .fail(MoveWorkout, cut)
        .expect(alert)
        .toHaveText(
          'Le serveur ne répond pas. Regarde la semaine avant de recommencer, la séance a pu bouger.'
        )
    })
  )
})
