import { assert, it as test } from '@effect/vitest'
import { Effect, HashMap, Layer, Ref } from 'effect'
import { Router } from 'effect/ui'

import { over } from '../../test/over.ts'

import { Visits } from './leave.ts'
import { AppRoute } from './routes.ts'

// What is opened where one is, as one goes back and forth. A form that is done, left each way one may leave it, is
// played through the whole app in sub-page.test.ts

const FORM = '/nutrition/phase'
const at = (url: string) =>
  Visits.layer.pipe(Layer.provideMerge(Router.memory({ routes: AppRoute, url })))

// To a page, until it shows
const shows = Effect.gen(function* () {
  const { here, shown } = yield* Visits
  yield* Ref.set(shown, yield* here)
})
const goTo = (url: string) =>
  Effect.gen(function* () {
    yield* (yield* Router.Router).navigate(url)
    yield* shows
  })

test.effect('come back to before another page shows, it is the one that was never left', () =>
  Effect.gen(function* () {
    const router = yield* Router.Router
    const { here, shown } = yield* Visits
    const form = yield* Ref.get(shown)
    yield* router.navigate('/activities')
    assert.notStrictEqual(yield* here, form)
    yield* router.back
    assert.strictEqual(yield* here, form)
  }).pipe(over(at(FORM)))
)

// As on a page whose form is one of its states: what is sent is answered though its form is left
test.effect('left and opened again, it is another, of which a late answer says nothing', () =>
  Effect.gen(function* () {
    const router = yield* Router.Router
    const { here, done } = yield* Visits
    const form = yield* here
    yield* goTo('/activities')
    yield* router.back
    yield* shows
    const again = yield* here
    assert.notStrictEqual(again, form)
    yield* Ref.update(done, HashMap.set(form, '/nutrition'))
    yield* goTo('/activities')
    yield* router.back
    assert.isFalse(HashMap.has(yield* Ref.get(done), yield* here))
  }).pipe(over(at(FORM)))
)

// The form at the second entry, done once another page shows, then come back to
const doneSince = Effect.gen(function* () {
  const { here, done } = yield* Visits
  yield* goTo(FORM)
  const form = yield* here
  yield* goTo('/activities')
  yield* Ref.update(done, HashMap.set(form, '/nutrition'))
  yield* (yield* Router.Router).back
  return form
})

test.effect('left and done since, it is found by Back', () =>
  Effect.gen(function* () {
    const { here } = yield* Visits
    const form = yield* doneSince
    assert.strictEqual(yield* here, form)
  }).pipe(over(at('/')))
)

test.effect.each([
  { by: 'another page', url: '/activities' },
  { by: 'a place in the page before', url: '/#plan' },
])('left and done since, it is found no more once its entry is taken by $by', ({ url }) =>
  Effect.gen(function* () {
    const router = yield* Router.Router
    const { here } = yield* Visits
    const form = yield* doneSince
    // A link of the page before, come back to, adds its entry there
    yield* router.back
    yield* shows
    yield* router.navigate(url)
    assert.strictEqual(router.location().index, 1)
    assert.notStrictEqual(yield* here, form)
  }).pipe(over(at('/')))
)
