// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Result } from 'effect'
import { RpcClientError } from 'effect/rpc'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { remembered } from '../../memory/thing.ts'
import type { Things } from '../../memory/thing.ts'
import { AT, BATTERIES, DENTIST, memoryTrackerOf, THINGS } from '../memory/testing.ts'
import { apiOf } from '../testing.ts'

import { MemoryPage } from './memory-page.ts'

// The /memoire page on a test host, its writes answered by the core's own functions

const page = (things: Things = THINGS, calls: Parameters<typeof apiOf>[0] = {}) => {
  const tracker = memoryTrackerOf(things)
  return {
    tracker,
    layer: apiOf({ ...tracker.calls, ...calls }).pipe(Layer.provideMerge(TestHost.layer())),
  }
}

const box = HtmlLocator.label('À retenir')
const keep = HtmlLocator.role('button', { name: 'Garder' })
const button = (name: string) => HtmlLocator.role('button', { name })
const heading = (name: string) => HtmlLocator.role('heading', { name, level: 2 })
const text = (part: string) => Locator.text(part, { exact: false })
const alert = HtmlLocator.role('alert')
const said = Locator.className('memory-said')
// A field of a thing's « Modifier », folded: the browser opens it by itself, the test host does
// not
const editing = (thing: string, role: 'textbox' | 'button', name: string) =>
  Locator.inside(
    HtmlLocator.role('group', { name: `Modifier : ${thing}`, hidden: true }),
    HtmlLocator.role(role, { name, hidden: true })
  )
const dated = (thing: string, name: 'Jour' | 'Heure') =>
  Locator.inside(
    HtmlLocator.role('group', { name: `Modifier : ${thing}`, hidden: true }),
    HtmlLocator.label(name)
  )
// An answer the server holds back a second
const later = <A, E>(answer: Effect.Effect<A, E>) => Effect.delay(answer, '1 second')

describe('MemoryPage', () => {
  test.effect('lists what is late, due today, to come, undated and done, in that order', () => {
    const { layer } = page()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      assert.strictEqual(play.root.head().title, 'Mémoire')
      yield* play.expect(text('Pas de mots de passe')).toHaveText('Pas de mots de passe ici.')
      yield* play.expect(box).toHaveAttribute('placeholder', 'Vide ta tête. Une ligne, une chose.')
      yield* play
        .expect(Locator.tag('main'))
        .toHaveText(
          /En retard.*Rappeler le garage pour la courroie(hier) à 10:00.*Aujourd’hui.*Acheter des piles(aujourd’hui à 20:00).*À venir.*Dentiste(mardi) 29 décembre à 14:00.*À garder.*La taille du filtre.*Fait.*Envoyer la facture de novembre/su
        )
      yield* play.expect(Locator.className('bad')).toHaveText('hier à 10:00')
      yield* play
        .expect(button('Fait : Acheter des piles'))
        .toHaveAttribute('aria-pressed', 'false')
      // Done things are folded
      yield* play.expect(button('Fait : Envoyer la facture de novembre')).toBeAbsent()
      yield* play
        .expect(
          HtmlLocator.role('button', {
            name: 'Fait : Envoyer la facture de novembre',
            hidden: true,
          })
        )
        .toHaveAttribute('aria-pressed', 'true')
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('says an empty memory, then a search that finds nothing', () => {
    const { layer } = page([])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      yield* play.expect(text('Rien à retenir')).toExist()
      yield* play.type(HtmlLocator.role('searchbox', { name: 'Chercher' }), 'portail')
      yield* play.expect(text('Rien ne correspond')).toHaveText('Rien ne correspond à « portail ».')
    }).pipe(over(layer))
  })

  test.effect('keeps what is written, says the date it understood, and undoes it', () => {
    const { layer, tracker } = page()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      yield* play.type(box, 'Dentiste mardi 12 janvier 14h')
      yield* play.click(keep)
      yield* play
        .expect(Locator.inside(said, Locator.className('good')))
        .toHaveText('Gardé pour le mardi 12 janvier 2027 à 14:00.')
      yield* play.expect(said).toHaveAttribute('role', 'status')
      yield* play.expect(box).toHaveValue('')
      yield* play.expect(text('mardi 12 janvier 2027 à 14:00')).toExist()
      // Several lines at once
      yield* play.type(box, 'Acheter du pain\n\nRappeler Marc demain')
      yield* play.click(keep)
      yield* play
        .expect(Locator.inside(said, Locator.className('good')))
        .toHaveText('2 choses gardées.')
      yield* play.click(button('Annuler'))
      yield* play.expect(said).toBeAbsent()
      yield* play.expect(text('Acheter du pain')).toBeAbsent()
      yield* play.expect(text('Rappeler Marc demain')).toBeAbsent()
      yield* play.expect(text('mardi 12 janvier 2027 à 14:00')).toExist()
      const [first, second, undo] = tracker.called
      assert.deepStrictEqual(first, ['Remember', { text: 'Dentiste mardi 12 janvier 14h' }])
      assert.deepStrictEqual(second, [
        'Remember',
        { text: 'Acheter du pain\n\nRappeler Marc demain' },
      ])
      // Undo forgets the two things the last save kept, and only them
      const kept = Result.flatMap(
        remembered(THINGS, 'Dentiste mardi 12 janvier 14h', AT),
        ({ next }) => remembered(next, 'Acheter du pain\n\nRappeler Marc demain', AT)
      )
      const ids = Arr.map(Result.getOrThrow(kept).answer, ({ id }) => id)
      assert.deepStrictEqual(undo, ['ForgetThings', { ids }])
    }).pipe(over(layer))
  })

  test.effect('keeps the text in the box when the save fails, saying why beside it', () => {
    const cut = new RpcClientError.RpcClientError({
      reason: new RpcClientError.RpcClientDefect({ message: 'Failed to fetch', cause: null }),
    })
    let calls = 0
    const tracker = memoryTrackerOf(THINGS)
    const layer = apiOf({
      ...tracker.calls,
      // The network cut on the second try
      Remember: (asked) => {
        calls += 1
        return calls === 2 ? Effect.fail(cut) : tracker.calls.Remember(asked)
      },
    }).pipe(Layer.provideMerge(TestHost.layer()))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      const lines = Arr.join(
        Arr.makeBy(51, (i) => `chose ${i + 1}`),
        '\n'
      )
      yield* play.type(box, lines)
      yield* play.click(keep)
      yield* play.expect(alert).toHaveText('50 lignes au plus à la fois : il y en a 51.')
      yield* play.expect(box).toHaveValue(lines)
      yield* play.click(keep)
      yield* play.expect(alert).toHaveText('Le serveur ne répond pas.')
      yield* play.expect(box).toHaveValue(lines)
      yield* play.expect(text('chose 1')).toHaveCount(0)
    }).pipe(over(layer))
  })

  test.effect('holds the box while it saves', () => {
    const tracker = memoryTrackerOf(THINGS)
    const layer = apiOf({
      ...tracker.calls,
      Remember: (asked) => later(tracker.calls.Remember(asked)),
    }).pipe(Layer.provideMerge(TestHost.layer()))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      yield* play.type(box, 'Acheter du pain')
      yield* play.click(keep)
      yield* play.expect(box).toBeDisabled()
      yield* play.expect(keep).toBeDisabled()
      yield* TestClock.adjust('1 second')
      yield* play.expect(box).toBeDisabled(false)
      yield* play.expect(box).toHaveValue('')
      yield* play.expect(Locator.inside(said, Locator.className('good'))).toHaveText('Gardé.')
      // One save, however many taps
      assert.lengthOf(tracker.called, 1)
    }).pipe(over(layer))
  })

  test.effect('finds every word of the search, done things too', () => {
    const { layer } = page()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      yield* play.type(HtmlLocator.role('searchbox', { name: 'Chercher' }), 'FACTURE nov')
      yield* play.expect(heading('En retard')).toBeAbsent()
      yield* play.expect(heading('À garder')).toBeAbsent()
      yield* play.expect(text('Envoyer la facture de novembre')).toExist()
      yield* play.type(HtmlLocator.role('searchbox', { name: 'Chercher' }), 'filtre a eau')
      yield* play.expect(heading('À garder')).toExist()
      yield* play.expect(text('Envoyer la facture')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('ticks a thing done, puts its date right, and forgets it', () => {
    const { layer, tracker } = page()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      yield* play.click(button('Fait : Acheter des piles'))
      yield* play.expect(heading('Aujourd’hui')).toBeAbsent()
      // A clock without its day is refused, and nothing leaves
      yield* play.type(dated('Dentiste', 'Jour'), '')
      yield* play.type(dated('Dentiste', 'Heure'), '15:30')
      yield* play.submit(dated('Dentiste', 'Heure'))
      yield* play
        .expect(alert)
        .toHaveText('Une heure sans jour ne se garde pas : donne aussi le jour.')
      yield* play.type(dated('Dentiste', 'Jour'), '2027-01-05')
      yield* play.submit(dated('Dentiste', 'Heure'))
      yield* play.expect(text('mardi 5 janvier 2027 à 15:30')).toExist()
      yield* play.expect(alert).toBeAbsent()
      yield* play.click(editing('Dentiste', 'button', 'Oublier'))
      yield* play.expect(text('Dentiste')).toBeAbsent()
      assert.deepStrictEqual(tracker.called, [
        ['ChangeThing', { id: BATTERIES.id, done: true }],
        [
          'ChangeThing',
          { id: DENTIST.id, text: 'Dentiste', due: { day: '2027-01-05', clock: '15:30' } },
        ],
        ['ForgetThings', { ids: [DENTIST.id] }],
      ])
    }).pipe(over(layer))
  })

  test.effect('keeps a thing whose words were emptied, saying why beside it', () => {
    const { layer, tracker } = page()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      yield* play.type(editing('Dentiste', 'textbox', 'Quoi'), '')
      yield* play.submit(editing('Dentiste', 'textbox', 'Quoi'))
      yield* play.expect(alert).toHaveText('Écris la chose, ou oublie-la.')
      yield* play.expect(heading('À venir')).toExist()
      yield* play.expect(button('Fait : Dentiste')).toExist()
      assert.deepStrictEqual(tracker.called, [
        ['ChangeThing', { id: DENTIST.id, text: '', due: { day: '2026-12-29', clock: '14:00' } }],
      ])
      // The box takes no more than its call does
      yield* play.expect(box).toHaveAttribute('maxlength', '120000')
    }).pipe(over(layer))
  })

  test.effect('keeps what is typed, and the rows, when a read again fails', () => {
    const tracker = memoryTrackerOf(THINGS)
    let reads = 0
    const layer = apiOf({
      ...tracker.calls,
      // The read after the first write is refused
      Memory: () => {
        reads += 1
        return reads === 2
          ? Effect.fail(new Refused({ status: 500, message: 'Indisponible.' }))
          : tracker.calls.Memory()
      },
    }).pipe(Layer.provideMerge(TestHost.layer()))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      yield* play.type(box, 'Rappeler Paul\nAcheter du pain')
      yield* play.type(editing('Dentiste', 'textbox', 'Quoi'), 'Dentiste à 15h')
      yield* play.click(button('Fait : Acheter des piles'))
      yield* play.expect(alert).toHaveText('Pas à jour : la dernière lecture a échoué.')
      yield* play.expect(box).toHaveValue('Rappeler Paul\nAcheter du pain')
      yield* play.expect(editing('Dentiste', 'textbox', 'Quoi')).toHaveValue('Dentiste à 15h')
      // The rows stay, and still answer a tap
      yield* play.click(button('Fait : La taille du filtre à eau est P1000'))
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(heading('À garder')).toBeAbsent()
      yield* play.expect(box).toHaveValue('Rappeler Paul\nAcheter du pain')
    }).pipe(over(layer))
  })

  test.effect(
    'reads again every minute while in front, and keeps what is typed and its focus',
    () => {
      const { layer, tracker } = page()
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(MemoryPage, {})
        yield* play.expect(heading('Aujourd’hui')).toExist()
        yield* play.type(editing('Dentiste', 'textbox', 'Quoi'), 'Dentiste à 15h')
        yield* play.type(box, 'Rappeler Paul')
        yield* play.focus(box)
        // The evening comes, the page left open: nothing is tapped
        tracker.clock.at = Date.parse('2026-12-24T19:30:00.000Z')
        yield* TestClock.adjust('1 minute')
        yield* play.expect(heading('Aujourd’hui')).toBeAbsent()
        yield* play
          .expect(Locator.tag('main'))
          .toHaveText(/En retard.*Rappeler le garage.*Acheter des piles.*À venir/su)
        yield* play.expect(box).toHaveValue('Rappeler Paul')
        yield* play.expect(box).toBeFocused()
        yield* play.expect(editing('Dentiste', 'textbox', 'Quoi')).toHaveValue('Dentiste à 15h')
        // Past midnight, what was today is yesterday (a row's « Modifier » is folded on the test
        // host, where its fields take no focus)
        tracker.clock.at = Date.parse('2026-12-25T08:00:00.000Z')
        yield* TestClock.adjust('1 minute')
        yield* play.expect(text('hier à 20:00')).toExist()
        yield* play.expect(box).toBeFocused()
        yield* play.expect(editing('Dentiste', 'textbox', 'Quoi')).toHaveValue('Dentiste à 15h')
        assert.lengthOf(tracker.called, 0)
      }).pipe(over(layer))
    }
  )

  test.effect(
    'shows each thing as it is read again: its words, and late once its clock is past',
    () => {
      const { layer, tracker } = page()
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(MemoryPage, {})
        yield* play.expect(editing('Dentiste', 'textbox', 'Quoi')).toHaveValue('Dentiste')
        // Meanwhile Claude renames it over MCP, and the evening comes
        yield* tracker.calls.ChangeThing({ id: DENTIST.id, text: 'Dentiste, cabinet du 2e' })
        tracker.clock.at = Date.parse('2026-12-24T19:30:00.000Z')
        yield* play.click(button('Fait : La taille du filtre à eau est P1000'))
        yield* play
          .expect(editing('Dentiste, cabinet du 2e', 'textbox', 'Quoi'))
          .toHaveValue('Dentiste, cabinet du 2e')
        yield* play
          .expect(Locator.tag('main'))
          .toHaveText(/En retard.*Rappeler le garage.*Acheter des piles.*À venir/su)
        yield* play.expect(heading('Aujourd’hui')).toBeAbsent()
        yield* play.expect(Locator.className('bad')).toHaveCount(2)
        assert.deepStrictEqual(
          Arr.map(tracker.called, ([tag]) => tag),
          ['ChangeThing', 'ChangeThing']
        )
      }).pipe(over(layer))
    }
  )
})
