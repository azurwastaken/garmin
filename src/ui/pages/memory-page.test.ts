// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Option, Result, String as Str } from 'effect'
import { RpcClientError } from 'effect/rpc'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'
import { afterEach, vi } from 'vitest'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import { DONE_SHOWN, remembered } from '../../memory/thing.ts'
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
const saidLine = Locator.inside(said, Locator.className('good'))
// The browser's own yes or no, answered
const confirming = (answer: boolean) => {
  const confirm = vi.fn((_question?: string) => answer)
  vi.stubGlobal('confirm', confirm)
  return confirm
}
afterEach(() => {
  vi.unstubAllGlobals()
})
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
  test.effect(
    'says what waits, then lists the things by when they matter, done ones folded',
    () => {
      const { layer } = page()
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(MemoryPage, {})
        assert.strictEqual(play.root.head().title, 'Mémoire')
        yield* play.expect(text('Pas de mots de passe')).toHaveText('Pas de mots de passe ici.')
        yield* play
          .expect(box)
          .toHaveAttribute('placeholder', 'Vide ta tête. Une ligne, une chose.')
        yield* play
          .expect(Locator.className('lead'))
          .toHaveText('Une chose en retard, et une aujourd’hui à 20 h.')
        yield* play
          .expect(Locator.tag('main'))
          .toHaveText(
            /En retard.*Rappeler le garage pour la courroie.?hier à 10:00.*Aujourd’hui.*Acheter des piles.?20:00.*Dans la semaine.*Dentiste.?mardi à 14:00.*Sans date.*La taille du filtre.*Déjà fait.*Envoyer la facture de novembre/su
          )
        yield* play.expect(Locator.className('thing-late')).toHaveText('hier à 10:00')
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
    }
  )

  test.effect('says an empty memory and how a thing finds its day, with nothing to search', () => {
    const { layer } = page([])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      yield* play.expect(Locator.className('lead')).toHaveText('Rien à retenir pour l’instant.')
      yield* play.expect(text('« dentiste mardi 14h »')).toExist()
      yield* play.expect(HtmlLocator.role('searchbox', { name: 'Chercher' })).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('says a search that finds nothing', () => {
    const { layer } = page()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      yield* play.type(HtmlLocator.role('searchbox', { name: 'Chercher' }), 'portail')
      yield* play.expect(text('Rien ne correspond')).toHaveText('Rien ne correspond à « portail ».')
      // The sentence still says what waits
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText('Une chose en retard, et une aujourd’hui à 20 h.')
    }).pipe(over(layer))
  })

  test.effect('keeps what is written and says back each thing with the date it understood', () => {
    const { layer, tracker } = page()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      yield* play.type(box, 'Dentiste mardi 12 janvier 14h')
      yield* play.click(keep)
      yield* play.expect(saidLine).toHaveText('Gardé pour le mardi 12 janvier 2027 à 14:00.')
      yield* play.expect(said).toHaveAttribute('role', 'status')
      yield* play.expect(box).toHaveValue('')
      yield* play.expect(text('mardi 12 janvier 2027 à 14:00')).toExist()
      // Nothing understood is said so
      yield* play.type(box, 'Le code du portail est 4512')
      yield* play.click(keep)
      yield* play.expect(saidLine).toHaveText('Gardé, sans date.')
      // Several lines at once: each one, with its date or none
      yield* play.type(box, 'Acheter du pain\n\nRappeler Marc demain')
      yield* play.click(keep)
      yield* play.expect(saidLine).toHaveText('2 choses gardées.')
      yield* play
        .expect(Locator.inside(said, Locator.tag('ul')))
        .toHaveText(/^Acheter du pain\s*sans date\s*Rappeler Marc demain\s*vendredi 25 décembre$/u)
      assert.deepStrictEqual(
        Arr.map(tracker.called, ([tag]) => tag),
        ['Remember', 'Remember', 'Remember']
      )
    }).pipe(over(layer))
  })

  test.effect('undoes the last save, giving its words back to an empty box', () => {
    const { layer, tracker } = page()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      yield* play.type(box, 'Acheter du pain\n\nRappeler Marc demain')
      yield* play.click(keep)
      yield* play.click(button('Annuler'))
      yield* play.expect(said).toBeAbsent()
      yield* play.expect(box).toHaveValue('Acheter du pain\nRappeler Marc demain')
      yield* play.expect(heading('Aujourd’hui')).toExist()
      yield* play.expect(button('Fait : Rappeler Marc demain')).toBeAbsent()
      // Undone again with something typed meanwhile: what is typed stays
      yield* play.click(keep)
      yield* play.type(box, 'Arroser les plantes')
      yield* play.click(button('Annuler'))
      yield* play.expect(said).toBeAbsent()
      yield* play.expect(box).toHaveValue('Arroser les plantes')
      // Undo forgets the things the last save kept, and only them: the first undo gave the
      // memory back as it was
      const kept = remembered(THINGS, 'Acheter du pain\nRappeler Marc demain', AT)
      const ids = Arr.map(Result.getOrThrow(kept).answer, ({ id }) => id)
      assert.deepStrictEqual(Option.getOrNull(Arr.last(tracker.called)), ['ForgetThings', { ids }])
    }).pipe(over(layer))
  })

  test.effect('takes the undo away once what it would forget is gone already', () => {
    const { layer } = page()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      confirming(true)
      yield* play.type(box, 'Arroser les plantes')
      yield* play.click(keep)
      yield* play.click(editing('Arroser les plantes', 'button', 'Oublier'))
      yield* play.expect(button('Fait : Arroser les plantes')).toBeAbsent()
      yield* play.click(button('Annuler'))
      yield* play.expect(alert).toHaveText('Cette chose n’est plus dans ta mémoire.')
      yield* play.expect(said).toBeAbsent()
      yield* play.expect(box).toHaveValue('')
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
      yield* play
        .expect(Locator.inside(said, Locator.className('good')))
        .toHaveText('Gardé, sans date.')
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
      yield* play.expect(heading('Sans date')).toBeAbsent()
      yield* play.expect(text('Envoyer la facture de novembre')).toExist()
      yield* play.type(HtmlLocator.role('searchbox', { name: 'Chercher' }), 'filtre a eau')
      yield* play.expect(heading('Sans date')).toExist()
      yield* play.expect(text('Envoyer la facture')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('shows the last 50 done things, and a search reads them all', () => {
    // 60 done things, a minute apart; the oldest is the passport
    const done: Things = Arr.makeBy(60, (n) => ({
      id: instantOf(Date.UTC(2026, 0, 1, 8, n)),
      text: n === 0 ? 'Renouveler le passeport' : `Facture ${n}`,
      due: null,
      done: instantOf(Date.UTC(2026, 0, 2, 8, n)),
    }))
    const { layer } = page(done)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      const rows = Locator.inside(Locator.tag('details'), Locator.tag('li'))
      yield* play.expect(rows).toHaveCount(DONE_SHOWN)
      yield* play.expect(text('Renouveler le passeport')).toBeAbsent()
      yield* play.type(HtmlLocator.role('searchbox', { name: 'Chercher' }), 'passeport')
      yield* play.expect(rows).toHaveCount(1)
      yield* play.expect(text('Renouveler le passeport')).toExist()
      yield* play.type(HtmlLocator.role('searchbox', { name: 'Chercher' }), 'facture')
      yield* play.expect(rows).toHaveCount(59)
    }).pipe(over(layer))
  })

  test.effect('ticks a thing done, puts its date right, and forgets it', () => {
    const { layer, tracker } = page()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      // Ticked, it stays a moment where it was, shown done: a second tap takes it back
      yield* play.click(button('Fait : Acheter des piles'))
      yield* play.expect(button('Fait : Acheter des piles')).toHaveAttribute('aria-pressed', 'true')
      yield* play.expect(heading('Aujourd’hui')).toExist()
      yield* play.click(button('Fait : Acheter des piles'))
      yield* play
        .expect(button('Fait : Acheter des piles'))
        .toHaveAttribute('aria-pressed', 'false')
      yield* play.click(button('Fait : Acheter des piles'))
      // At the next read it joins the done ones
      tracker.clock.at = AT + 60_000
      yield* TestClock.adjust('1 minute')
      yield* play.expect(heading('Aujourd’hui')).toBeAbsent()
      yield* play.expect(button('Fait : Acheter des piles')).toBeAbsent()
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
      // « Oublier » asks first: no, and nothing leaves; yes, and it is gone
      const asked = confirming(false)
      yield* play.click(editing('Dentiste', 'button', 'Oublier'))
      assert.deepStrictEqual(asked.mock.calls, [['Oublier « Dentiste » ?']])
      yield* play.expect(button('Fait : Dentiste')).toExist()
      confirming(true)
      yield* play.click(editing('Dentiste', 'button', 'Oublier'))
      yield* play.expect(text('Dentiste')).toBeAbsent()
      assert.deepStrictEqual(tracker.called, [
        ['ChangeThing', { id: BATTERIES.id, done: true }],
        ['ChangeThing', { id: BATTERIES.id, done: false }],
        ['ChangeThing', { id: BATTERIES.id, done: true }],
        [
          'ChangeThing',
          { id: DENTIST.id, text: 'Dentiste', due: { day: '2027-01-05', clock: '15:30' } },
        ],
        ['ForgetThings', { ids: [DENTIST.id] }],
      ])
    }).pipe(over(layer))
  })

  test.effect('moves a thing to tomorrow, its clock kept, from its one quiet button', () => {
    const { layer, tracker } = page()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      yield* play.click(editing('Dentiste', 'button', 'À demain'))
      yield* play.expect(heading('Demain')).toExist()
      yield* play.expect(Locator.tag('main')).toHaveText(/Demain.*Dentiste.?14:00.*Sans date/su)
      // Already tomorrow, it is not offered again; a done thing is not moved
      yield* play.expect(editing('Dentiste', 'button', 'À demain')).toBeAbsent()
      yield* play
        .expect(editing('Envoyer la facture de novembre', 'button', 'À demain'))
        .toBeAbsent()
      assert.deepStrictEqual(tracker.called, [
        ['ChangeThing', { id: DENTIST.id, due: { day: '2026-12-25', clock: '14:00' } }],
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
      yield* play.expect(heading('Dans la semaine')).toExist()
      yield* play.expect(button('Fait : Dentiste')).toExist()
      assert.deepStrictEqual(tracker.called, [
        ['ChangeThing', { id: DENTIST.id, text: '', due: { day: '2026-12-29', clock: '14:00' } }],
      ])
    }).pipe(over(layer))
  })

  test.effect('takes no more than its call does, and keeps what it refuses', () => {
    const { layer, tracker } = page()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {})
      yield* play.expect(box).toHaveAttribute('maxlength', '120000')
      // maxlength stops the keyboard only
      const pasted = Str.repeat(120_001)('a')
      yield* play.type(box, pasted)
      yield* play.click(keep)
      yield* play
        .expect(alert)
        .toHaveText('120 000 caractères au plus à la fois : rien n’est gardé.')
      yield* play.expect(box).toHaveValue(pasted)
      assert.deepStrictEqual(tracker.called, [])
    }).pipe(over(layer))
  })

  test.effect('is the first of two tabs, each with its address, though it does not load', () => {
    const { layer } = page(THINGS, {
      Memory: () => later(Effect.fail(new Refused({ status: 500, message: 'Indisponible.' }))),
    })
    const main = Locator.tag('main')
    const reminders = HtmlLocator.role('link', { name: 'Rappels' })
    const other = HtmlLocator.role('link', { name: 'À mon sujet' })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MemoryPage, {}).pipe(over(page().layer))
      yield* play.expect(reminders).toHaveAttribute('aria-current', 'page')
      yield* play.expect(other).toHaveAttribute('aria-current', false)
      // Between its sentence and its box
      yield* play
        .expect(main)
        .toHaveText(/^Mémoire.*Une chose en retard.*Rappels.*À mon sujet.*À retenir/su)
      yield* Effect.gen(function* () {
        const failed = yield* HtmlPlay.make(MemoryPage, {})
        yield* failed.expect(main).toHaveText(/^Mémoire.*Rappels.*À mon sujet.*Chargement…$/su)
        yield* TestClock.adjust('1 second')
        yield* failed.expect(main).toHaveText(/^Mémoire.*Rappels.*À mon sujet.*ne se charge pas/su)
        yield* failed.expect(reminders).toHaveAttribute('href', '/memoire')
        yield* failed.expect(other).toHaveAttribute('href', '/memoire/profil')
      }).pipe(over(layer))
    }).pipe(Effect.scoped)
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
      yield* play.expect(alert).toHaveText('Pas à jour, la dernière lecture a échoué.')
      yield* play.expect(box).toHaveValue('Rappeler Paul\nAcheter du pain')
      yield* play.expect(editing('Dentiste', 'textbox', 'Quoi')).toHaveValue('Dentiste à 15h')
      // The rows stay, and still answer a tap
      yield* play.click(button('Fait : La taille du filtre à eau est P1000'))
      yield* play.expect(alert).toBeAbsent()
      yield* play
        .expect(button('Fait : La taille du filtre à eau est P1000'))
        .toHaveAttribute('aria-pressed', 'true')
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
          .toHaveText(
            /En retard.*Rappeler le garage.*Acheter des piles.?aujourd’hui à 20:00.*Dans la semaine/su
          )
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
          .toHaveText(
            /En retard.*Rappeler le garage.*Acheter des piles.?aujourd’hui à 20:00.*Dans la semaine/su
          )
        yield* play.expect(heading('Aujourd’hui')).toBeAbsent()
        yield* play.expect(Locator.className('thing-late')).toHaveCount(2)
        assert.deepStrictEqual(
          Arr.map(tracker.called, ([tag]) => tag),
          ['ChangeThing', 'ChangeThing']
        )
      }).pipe(over(layer))
    }
  )
})
