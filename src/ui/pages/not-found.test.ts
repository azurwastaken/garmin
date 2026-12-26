// @vitest-environment happy-dom
import { describe, it as test } from '@effect/vitest'
import { Effect, Schema } from 'effect'
import { Html } from 'effect/ui/html'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'

import { NotFound } from './not-found.ts'

// An address that leads nowhere: what it is, and the two ways back

const Lost = Html.component({
  name: 'Lost',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({ init: () => ({}), update: ($) => $.model, view: (h) => NotFound(h) })

describe('NotFound', () => {
  test.effect('says the page is not there, and leads home or to the settings', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Lost, {})
      yield* play.expect(HtmlLocator.role('heading', { name: 'Page introuvable' })).toExist()
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Retour à l’accueil' }))
        .toHaveAttribute('href', '/')
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Réglages' }))
        .toHaveAttribute('href', '/settings')
    }).pipe(over(TestHost.layer()))
  )
})
