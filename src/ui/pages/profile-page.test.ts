// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, String as Str } from 'effect'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { Feature } from '../../features.ts'
import type { Facts } from '../../profile/fact.ts'
import { App } from '../app.ts'
import { KEPT, MAT, OFFICE, profileTrackerOf } from '../memory/profile-testing.ts'
import { AT as MEMORY_AT } from '../memory/testing.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

// « À mon sujet » in the app on a test host

const LIST = '/memoire/profil'

const appAt = (
  url: string,
  facts: Facts,
  options: {
    readonly features?: ReadonlyArray<Feature>
    readonly calls?: Parameters<typeof apiOf>[0]
  } = {}
) => {
  const features = options.features ?? ['memory', 'goals']
  const tracker = profileTrackerOf(facts, { features })
  return {
    tracker,
    layer: Layer.mergeAll(
      Router.memory({ routes: AppRoute, url }),
      apiOf({
        Settings: () => Effect.succeed({ theme: 'paper' as const, features }),
        Memory: () => Effect.succeed({ at: MEMORY_AT, things: [] }),
        ...tracker.calls,
        ...options.calls,
      })
    ).pipe(Layer.provideMerge(TestHost.layer())),
  }
}
const open = HtmlPlay.make(App, Router.props(AppRoute))

const main = Locator.tag('main')
const lead = Locator.className('lead')
const link = (name: string) => HtmlLocator.role('link', { name })
const inMain = (locator: Locator.Locator) => Locator.inside(main, locator)
const heading = (name: string) => HtmlLocator.role('heading', { name })
const alert = HtmlLocator.role('alert')
const sheet = Locator.className('profile-sheet')
// By its title, how many it holds written after
const fold = (title: string) =>
  Locator.make(`the fold « ${title} »`, (root) =>
    Arr.filter(Locator.all(root, Locator.className('dose-fold')), (node) =>
      Str.startsWith(title)(Locator.textOf(node))
    )
  )

describe('À mon sujet', () => {
  test.effect('says what is kept by category, the first one open, the latest first', () =>
    Effect.gen(function* () {
      const play = yield* open
      yield* play.expect(lead).toHaveText('Voici ce que le coach peut utiliser pour te répondre.')
      assert.strictEqual(play.root.head().title, 'À mon sujet · Health')
      yield* play
        .expect(main)
        .toHaveText(
          /Mémoire.*Rappels.*À mon sujet.*Par thème.*Ajouter.*Emploi du temps.*2.*Je travaille au bureau le mardi\..*Moi · 12 nov\..*Je réserve le vendredi matin pour étudier\..*Moi · 6 nov\..*Matériel.*1.*Alimentation.*1.*Claude · confirmé · 28 oct\..*Objectifs.*1.*Moi · 10 oct\. 2025.*Ce que le coach utilise.*adapter les réponses et les objectifs\. Tu peux/su
        )
      yield* play.expect(link(`Modifier «\u00A0${OFFICE.text}\u00A0»`)).toExist()
      // In a category that is closed
      yield* play.expect(link(`Modifier «\u00A0${MAT.text}\u00A0»`)).toBeAbsent()
      yield* play.expect(sheet).toBeAbsent()
      // Lit in the menus as « Mémoire », and in the tabs
      yield* play.expect(inMain(link('À mon sujet'))).toHaveAttribute('aria-current', 'page')
      yield* play
        .expect(Locator.inside(Locator.className('strip'), link('Mémoire')))
        .toHaveAttribute('aria-current', 'true')
    }).pipe(over(appAt(LIST, KEPT).layer))
  )

  test.effect('opens and closes a category, the others left as they are', () =>
    Effect.gen(function* () {
      const play = yield* open
      const mat = link(`Modifier «\u00A0${MAT.text}\u00A0»`)
      const office = link(`Modifier «\u00A0${OFFICE.text}\u00A0»`)
      yield* play.fire(fold('Matériel'), 'toggle', { open: true })
      yield* play.expect(mat).toExist()
      yield* play.expect(office).toExist()
      yield* play.fire(fold('Emploi du temps'), 'toggle', { open: false })
      yield* play.expect(office).toBeAbsent()
      yield* play.expect(mat).toExist()
    }).pipe(over(appAt(LIST, KEPT).layer))
  )

  test.effect('without anything', () =>
    Effect.gen(function* () {
      const play = yield* open.pipe(over(appAt(LIST, []).layer))
      yield* play.expect(lead).toHaveText('Que veux-tu que le coach garde en tête ?')
      yield* play
        .expect(main)
        .toHaveText(
          /À mon sujet.*Rien en mémoire pour l’instant.*Tu peux préciser tes horaires, le matériel que tu as chez toi ou ce qui t’aide à tenir une habitude\..*Ajouter une information/su
        )
    }).pipe(Effect.scoped)
  )

  test.effect('is the memory part’s, and names the goals only while they are on', () =>
    Effect.gen(function* () {
      const off = yield* open.pipe(over(appAt(LIST, KEPT, { features: ['goals'] }).layer))
      yield* off.expect(heading('Par thème')).toBeAbsent()
      const alone = yield* open.pipe(over(appAt(LIST, KEPT, { features: ['memory'] }).layer))
      yield* alone.expect(main).toHaveText(/peuvent servir à adapter les réponses\. Tu peux/su)
    }).pipe(Effect.scoped)
  )

  test.effect('says that it does not load, under its title and its tabs', () => {
    const Profile = () => Effect.fail(new Refused({ status: 500, message: 'Indisponible.' }))
    return Effect.gen(function* () {
      const play = yield* open
      yield* play.expect(alert).toHaveText('Ce que le coach sait de toi ne se charge pas.')
      yield* play.expect(heading('Mémoire')).toExist()
      yield* play.expect(inMain(link('Rappels'))).toHaveAttribute('href', '/memoire')
      yield* play.expect(inMain(link('À mon sujet'))).toHaveAttribute('aria-current', 'page')
    }).pipe(over(appAt(LIST, KEPT, { calls: { Profile } }).layer))
  })
})
