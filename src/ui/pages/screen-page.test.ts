// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import {
  Array as Arr,
  Deferred,
  Effect,
  Layer,
  Option,
  Result,
  Schema,
  String as Str,
} from 'effect'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import { addDays } from '../../days.ts'
import { quoted } from '../../format.ts'
import { CLOSED } from '../../goals/goal.ts'
import type { Goal } from '../../goals/goal.ts'
import { numbersOf } from '../../goals/numbers.ts'
import {
  answered,
  arranged,
  BlocksJson,
  lineDone,
  NO_LINE,
  NO_QUESTION,
  screenOf,
} from '../../goals/screen.ts'
import type { Block, Blocks, Idea, Screens } from '../../goals/screen.ts'
import { knownOn } from '../../goals/testing.ts'
import { DEFAULT_PREFS } from '../../proactive/prefs.ts'
import { App } from '../app.ts'
import { nameOf } from '../goals/draft.ts'
import { goalsTrackerOf, PIANO, PLAY, PLAYING, TODAY } from '../goals/testing.ts'
import { AppRoute, screenHref } from '../routes.ts'
import { apiOf } from '../testing.ts'

// A goal's screen arranged through the whole app, its file behind it changed by the core's own functions, as
// another window would change it too

type Calls = NonNullable<Parameters<typeof apiOf>[0]>

const at = (n: number): Instant => instantOf(Date.parse('2026-12-01T09:00:00.000Z') + n)
const session: Block = {
  id: at(0),
  kind: 'session',
  title: 'Au piano',
  action: PLAY,
  prompt: 'Le début, lentement.',
}
const figures: Block = { id: at(1), kind: 'figures', title: 'Mes repères', figures: ['volume_7d'] }
const note: Block = { id: at(2), kind: 'note', title: 'À retenir', text: 'La main gauche.' }
const empty: Block = { id: at(3), kind: 'note', title: 'Plus tard', text: null }
const question: Block = {
  id: at(4),
  kind: 'question',
  title: 'Qu’est-ce qui coince ?',
  cadence: 'weekly',
}
const LINE = at(7)
const list: Block = {
  id: at(6),
  kind: 'list',
  title: 'Avant la séance',
  lines: [{ id: LINE, text: 'Accorder' }],
}
const later: Block = { id: at(8), kind: 'other', raw: { id: at(8), kind: 'timer', every: 3 } }
const BLOCKS: Blocks = [session, figures, note, empty]
const phone: Block = { ...note, id: at(5), title: 'Pour jeudi', text: 'Deux exemples.' }
const PHONE: Blocks = [figures, session, phone]

// As the server has them: a call is made with less
const blocksIn = Schema.decodeUnknownEffect(Schema.NullOr(Schema.toType(BlocksJson)))

const appOf = (
  url: string,
  {
    blocks = BLOCKS,
    goal = PLAYING,
    calls = {},
    slow = Effect.void,
  }: {
    readonly blocks?: Blocks | null
    readonly goal?: Goal
    readonly calls?: Calls
    // What an arrangement waits for before it is written, or why it cannot be
    readonly slow?: Effect.Effect<void, Refused>
  } = {}
) => {
  let file: Screens = blocks === null ? [] : arranged(null, goal, { was: null, to: blocks }).next
  const sent: Array<Blocks | null> = []
  const onFile = () => Option.getOrNull(screenOf(file, goal.id))
  const write = (changed: ReturnType<typeof lineDone>) =>
    Result.match(changed, {
      onFailure: (message) => Effect.fail(new Refused({ status: 400, message })),
      onSuccess: ({ next }) => {
        file = next
        return Effect.succeed(null)
      },
    })
  let isOpen = true
  let today = TODAY
  const tracker = goalsTrackerOf([goal])
  const history = Router.memoryHistory(url)
  const layer = Layer.mergeAll(
    Router.memory({ routes: AppRoute, history }),
    apiOf({
      // In the settings, with the goals on
      Coach: () =>
        Effect.succeed({ prefs: DEFAULT_PREFS, quiet: false, devices: [], failed: null }),
      Settings: () => Effect.succeed({ theme: 'refuge' as const, features: ['goals' as const] }),
      ...tracker.calls,
      Goals: () =>
        Effect.map(tracker.calls.Goals(), (read) => {
          const screen = onFile()
          return {
            ...read,
            today,
            screens: {
              kind: 'read' as const,
              screens: Arr.filter(
                [
                  {
                    goal: goal.id,
                    shown: screen?.shown ?? false,
                    blocks: screen?.blocks ?? null,
                    done: screen?.done ?? [],
                    answers: screen?.answers ?? [],
                    numbers: numbersOf(
                      { goal, known: knownOn(TODAY) },
                      read.goals[0]?.followed?.adherence ?? null
                    ),
                  },
                ],
                () => isOpen
              ),
            },
          }
        }),
      ArrangeScreen: (asked) =>
        Effect.gen(function* () {
          const was = yield* Effect.orDie(blocksIn(asked.was))
          const to = yield* Effect.orDie(blocksIn(asked.to))
          sent.push(to)
          yield* slow
          const { next, answer } = arranged(file, goal, { was, to })
          file = next
          return answer
        }),
      TickLine: (tick) => write(lineDone(file, goal.id, tick)),
      AnswerQuestion: (given) => write(answered(file, goal.id, given, today)),
      ...calls,
    })
  ).pipe(Layer.provideMerge(TestHost.layer()))
  return {
    layer,
    tracker,
    history,
    sent,
    onFile,
    elsewhere: (to: Blocks | null) => {
      file = arranged(file, goal, { was: onFile()?.blocks ?? null, to }).next
    },
    closes: () => {
      isOpen = false
    },
    midnight: () => {
      today = addDays(TODAY, 1)
    },
  }
}

const opened = HtmlPlay.make(App, Router.props(AppRoute))
type Played = Effect.Success<typeof opened>
const to = (view: 'apercu' | 'choix' | 'ordre' | 'standard') => screenHref(PIANO, view)
const button = (name: RegExp | string) => HtmlLocator.role('button', { name })
const link = (name: string) => HtmlLocator.role('link', { name })
const title = (name: string) => HtmlLocator.role('heading', { name, level: 1 })
const CHANGED = HtmlLocator.role('heading', { name: 'Cet écran a changé ailleurs.', level: 2 })
const said = Locator.and(Locator.className('screen-said'), HtmlLocator.role('status'))
const alert = HtmlLocator.role('alert')
// What a screen reader alone is told
const heard = Locator.and(Locator.className('sr-only'), HtmlLocator.role('status'))
// What became of a write, over the bar once one is at another stage
const toast = Locator.className('toast')
const losses = Locator.className('screen-loss')
const now = Locator.className('screen-now')
const rows = Locator.className('screen-pick')
const lossOf = (name: string) =>
  `Si tu appliques cet écran, le bloc ${quoted(name)} et son contenu seront effacés.`

interface Shown {
  readonly root: { readonly all: (locator: Locator.Locator) => ReadonlyArray<Locator.Node> }
}
const textsOf = ({ root }: Shown, locator: Locator.Locator) =>
  Arr.map(root.all(locator), (node) => Locator.textOf(node))

// Pressed, it says these words, and again at the next press: the very same would not be read
const saysEachTime = Effect.fnUntraced(function* (
  play: Played,
  locator: Locator.Locator,
  words: string,
  names: ReadonlyArray<string>
) {
  for (const name of names) {
    const before = textsOf(play, locator)
    yield* play.click(button(name))
    yield* play.expect(locator).toHaveText(words)
    assert.notDeepEqual(textsOf(play, locator), before)
  }
})

// A link followed as the browser does, once it is there: the test host gives none a click
const follow = Effect.fnUntraced(function* (play: Played, name: string) {
  const router = yield* Router.Router
  yield* play.expect(link(name)).toExist()
  const [node] = play.root.all(link(name))
  yield* router.navigate(node?.attrs?.['href'] ?? '/')
})
// What the focus goes to on a page one has just been led to, by the browser's own hand
const first = Locator.attr('autofocus', '')

const moved: Blocks = [figures, session, note, empty]
const titlesOf = (blocks: Blocks) => Arr.map(blocks, nameOf)
// The order changed in a draft, and looked at
const previewed = Effect.gen(function* () {
  const play = yield* opened
  yield* play.click(button('Descendre Au piano'))
  yield* follow(play, 'Voir l’aperçu')
  yield* play.expect(Locator.inside(Locator.tag('main'), first)).toHaveText('Aperçu de l’écran')
  return play
})

describe('a screen applied', () => {
  test.effect('over the one it began from, is said once', () => {
    const { layer, onFile, sent, history } = appOf(to('ordre'))
    return Effect.gen(function* () {
      const play = yield* previewed
      // Only looked at: nothing starts from it
      yield* play.expect(Locator.className('screen-board')).toHaveAttribute('disabled', '')
      yield* play
        .expect(link('Commencer'))
        .toHaveAttributes({ 'aria-disabled': 'true', href: false })
      yield* play.click(button('Appliquer cet écran'))
      yield* play.expect(said).toHaveText('Écran appliqué.')
      yield* play.expect(Locator.inside(Locator.tag('main'), first)).toHaveText('Écran appliqué.')
      assert.deepStrictEqual(onFile()?.blocks, moved)
      assert.strictEqual(sent.length, 1)
      // Gone elsewhere and come back to, it says nothing
      const router = yield* Router.Router
      yield* router.navigate(to('choix'))
      yield* play.expect(title('Mon écran')).toExist()
      yield* router.back
      yield* play.expect(title('Objectifs')).toExist()
      yield* play.expect(HtmlLocator.role('heading', { name: 'Au piano', level: 3 })).toExist()
      yield* play.expect(said).toBeAbsent()
      assert.include(history.entries().at(1), 'said=applied')
      // Nor does the menu's own way there
      yield* router.navigate('/objectifs')
      yield* play.expect(said).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('the first one of a goal whose action is longer than a title', () => {
    const method = PLAYING.method && {
      ...PLAYING.method,
      actions: Arr.map(PLAYING.method.actions, (action) => ({
        ...action,
        text: Str.repeat('Jouer lentement ', 10),
      })),
    }
    const { layer, onFile } = appOf(to('apercu'), { blocks: null, goal: { ...PLAYING, method } })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Appliquer cet écran'))
      yield* play.expect(said).toHaveText('Écran appliqué.')
      assert.strictEqual(onFile()?.blocks[0]?.kind, 'session')
    }).pipe(over(layer))
  })

  test.effect('over another that came meanwhile, writes nothing and asks', () => {
    const { layer, onFile, sent, elsewhere } = appOf(to('ordre'))
    return Effect.gen(function* () {
      const play = yield* previewed
      elsewhere(PHONE)
      const [apply] = play.root.all(button('Appliquer cet écran'))
      yield* play.click(button('Appliquer cet écran'))
      yield* play.expect(CHANGED).toBeFocused()
      // A press that came late chooses nothing
      apply?.fire('click', {})
      yield* play.expect(title('Aperçu de l’écran')).toExist()
      yield* play.expect(button('Appliquer cet écran')).toBeAbsent()
      assert.deepStrictEqual(onFile()?.blocks, PHONE)
      assert.strictEqual(sent.length, 1)
      assert.deepStrictEqual(textsOf(play, now), [
        '1 · Mes repères',
        '2 · Au pianoLe début, lentement.',
        '3 · Pour jeudiDeux exemples.',
      ])
      yield* play.click(button('Remplacer l’écran actuel'))
      yield* play.expect(said).toHaveText('Écran remplacé.')
      assert.deepStrictEqual(onFile()?.blocks, moved)
      assert.strictEqual(sent.length, 2)
    }).pipe(over(layer))
  })

  test.effect(
    'looked at and not changed, over another that came, is still the one looked at',
    () => {
      const { layer, onFile, elsewhere } = appOf(to('apercu'))
      return Effect.gen(function* () {
        const play = yield* opened
        yield* play.expect(title('Aperçu de l’écran')).toExist()
        elsewhere(PHONE)
        yield* play.click(button('Appliquer cet écran'))
        yield* play.expect(CHANGED).toBeFocused()
        assert.deepStrictEqual(textsOf(play, losses), [lossOf('Pour jeudi')])
        yield* play.click(button('Remplacer l’écran actuel'))
        yield* play.expect(said).toHaveText('Écran remplacé.')
        assert.deepStrictEqual(onFile()?.blocks, BLOCKS)
      }).pipe(over(layer))
    }
  )

  test.effect('kept as it is elsewhere, leaves the draft behind, whole on the way back', () => {
    const { layer, onFile, sent, elsewhere } = appOf(to('ordre'))
    return Effect.gen(function* () {
      const play = yield* previewed
      elsewhere(PHONE)
      yield* play.click(button('Appliquer cet écran'))
      yield* follow(play, 'Garder l’écran actuel')
      yield* play
        .expect(HtmlLocator.role('heading', { name: 'Apprendre le piano', level: 2 }))
        .toExist()
      yield* play.expect(said).toBeAbsent()
      assert.deepStrictEqual(onFile()?.blocks, PHONE)
      assert.strictEqual(sent.length, 1)
      const router = yield* Router.Router
      yield* router.back
      yield* play.expect(CHANGED).toExist()
      yield* follow(play, 'Revoir mon brouillon')
      yield* play.expect(title('Mon écran')).toExist()
      assert.deepStrictEqual(textsOf(play, rows), [
        'Mes repèresChiffres',
        'Au pianoSéance guidée',
        'À retenirNote',
        'Plus tardNote',
      ])
      // The card is not to be come back to over a version not chosen yet
      yield* play.expect(link('Revenir à l’écran standard')).toBeAbsent()
      yield* follow(play, 'Voir l’aperçu')
      yield* play
        .expect(Locator.inside(Locator.tag('main'), first))
        .toHaveText('Garder l’écran actuel')
    }).pipe(over(layer))
  })
})

// A page left open reads the goals again by itself
const readAgain = TestClock.adjust('6 minutes')

const board = Locator.className('screen-board')
const block = (name: string) => HtmlLocator.role('heading', { name, level: 3 })

test.effect(
  'back to the card, over another screen that came: it stays and it is said, then goes',
  () => {
    const app = appOf('/objectifs')
    const confirmed = Effect.fnUntraced(function* (play: Played) {
      yield* follow(play, 'Revenir à l’écran standard')
      yield* readAgain
      yield* play.click(button('Revenir à l’écran standard'))
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(block('Au piano')).toExist()
      app.elsewhere(PHONE)
      yield* TestClock.adjust('2 minutes')
      // Read again while it asks, it is still about the one that was there
      yield* confirmed(play)
      yield* play.expect(said).toHaveText('Cet écran a changé ailleurs.')
      yield* play.expect(block('Pour jeudi')).toExist()
      assert.isTrue(app.onFile()?.shown)
      // Seen now
      yield* confirmed(play)
      yield* play.expect(board).toBeAbsent()
      assert.isFalse(app.onFile()?.shown)
      assert.deepStrictEqual(app.onFile()?.blocks, PHONE)
    }).pipe(over(app.layer))
  }
)

// Pressed, its answer not there yet
describe('a write under way', () => {
  const FULL = 'Le disque est plein.'
  // Held until `come` has it written, or `refuse` says why it cannot be. Whatever fails before, it ends:
  // nothing stops one that began
  const slowly = (url: string, options: Parameters<typeof appOf>[1] = {}) => {
    const through = Deferred.makeUnsafe<true, Refused>()
    let isHeld = true
    const { layer, ...app } = appOf(url, {
      ...options,
      slow: Effect.suspend(() => (isHeld ? Effect.asVoid(Deferred.await(through)) : Effect.void)),
    })
    const come = Deferred.succeed(through, true)
    return {
      ...app,
      come,
      refuse: (message: string) => Deferred.fail(through, new Refused({ status: 500, message })),
      // Another having come first
      overtaken: Effect.andThen(
        Effect.sync(() => app.elsewhere(PHONE)),
        come
      ),
      // At the choice, another having come: that answer was not waited for
      choosing: Effect.gen(function* () {
        const play = yield* previewed
        app.elsewhere(PHONE)
        isHeld = false
        yield* play.click(button('Appliquer cet écran'))
        yield* play.expect(CHANGED).toBeFocused()
        isHeld = true
        return play
      }),
      played: <A, E, R>(test: Effect.Effect<A, E, R>) =>
        test.pipe(Effect.ensuring(come), over(layer)),
    }
  }
  type Slow = ReturnType<typeof slowly>
  // At the question, from the order
  const asking = Effect.tap(opened, (play) => follow(play, 'Revenir à l’écran standard'))

  const tiles = Locator.inside(board, HtmlLocator.role('heading', { level: 3 }))
  const back = Effect.flatMap(Router.Router, (router) => router.back)
  const go = (href: string) => Effect.flatMap(Router.Router, (router) => router.navigate(href))
  const where = Effect.map(Router.Router, (router) => router.location().url)
  const saysNothing = (play: Played) =>
    Effect.forEach([said, toast, alert], (words) => play.expect(words).toBeAbsent())

  // What may become of it, and the blocks on file then
  const ENDS = [
    ['written', ({ come }: Slow) => come, moved],
    ['refused', ({ refuse }: Slow) => refuse(FULL), BLOCKS],
    ['another having come', ({ overtaken }: Slow) => overtaken, PHONE],
  ] as const

  test.effect.each([
    ['Appliquer cet écran', () => previewed],
    ['Remplacer l’écran actuel', ({ choosing }: Slow) => choosing],
    ['Revenir à l’écran standard', () => asking],
  ] as const)('« %s » pressed twice: asked once, and marked stopped', ([name, begun]) => {
    const app = slowly(to('ordre'))
    return Effect.gen(function* () {
      const play = yield* begun(app)
      const before = app.sent.length
      yield* play.click(button(name))
      yield* play.expect(button(name)).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(button(name))
      assert.strictEqual(app.sent.length, before + 1)
    }).pipe(app.played)
  })

  test.effect('« Annuler » of the question does nothing, then the card comes', () => {
    const { onFile, come, played } = slowly(to('ordre'))
    return Effect.gen(function* () {
      const play = yield* asking
      yield* play.click(button('Revenir à l’écran standard'))
      yield* play.expect(button('Annuler')).toHaveAttribute('aria-disabled', 'true')
      const there = yield* where
      yield* play.click(button('Annuler'))
      assert.strictEqual(yield* where, there)
      yield* come
      yield* play.expect(title('Objectifs')).toExist()
      yield* play.expect(board).toBeAbsent()
      assert.isFalse(onFile()?.shown)
    }).pipe(played)
  })

  test.effect('over another’s, « Garder » waits, as the buttons do', () => {
    const { onFile, come, choosing, played } = slowly(to('ordre'))
    return Effect.gen(function* () {
      const play = yield* choosing
      yield* play.click(button('Remplacer l’écran actuel'))
      yield* (
        play
          .expect(link('Garder l’écran actuel'))
          // A link without an address takes no focus by itself
          .toHaveAttributes({ 'aria-disabled': 'true', href: false, tabindex: '0' })
      )
      yield* come
      yield* play.expect(said).toHaveText('Écran remplacé.')
      assert.deepStrictEqual(onFile()?.blocks, moved)
    }).pipe(played)
  })

  test.effect.each([
    [
      'Appliquer cet écran',
      () => previewed,
      (play: Played) => follow(play, 'Ranger les blocs'),
      rows,
    ],
    [
      'Revenir à l’écran standard',
      () => asking,
      (play: Played) => play.click(button('Annuler')),
      rows,
    ],
    [
      'Remplacer l’écran actuel',
      ({ choosing }: Slow) => choosing,
      (play: Played) => follow(play, 'Garder l’écran actuel'),
      title('Objectifs'),
    ],
  ] as const)(
    '« %s » refused: why, beside it, alive again, and one may leave',
    ([name, begun, leaves, there]) => {
      const app = slowly(to('ordre'))
      return Effect.gen(function* () {
        const play = yield* begun(app)
        yield* play.click(button(name))
        yield* app.refuse(FULL)
        yield* play.expect(alert).toHaveText(FULL)
        yield* play.expect(toast).toBeAbsent()
        yield* play.expect(button(name)).toHaveAttribute('aria-disabled', false)
        yield* leaves(play)
        yield* play.expect(there).toExist()
      }).pipe(app.played)
    }
  )

  test.effect('« Annuler » under the order waits, a block’s own two buttons do not', () => {
    const { come, played } = slowly(to('ordre'))
    return Effect.gen(function* () {
      const play = yield* previewed
      yield* play.click(button('Appliquer cet écran'))
      yield* follow(play, 'Ranger les blocs')
      yield* play
        .expect(link('Annuler'))
        .toHaveAttributes({ 'aria-disabled': 'true', href: false, tabindex: '0' })
      for (const name of ['Annuler', 'Valider le bloc']) {
        yield* go(screenHref(PIANO, 'bloc', { block: note.id }))
        yield* play.click(button(name))
        yield* play.expect(rows).toExist()
      }
      yield* come
      // The focus it may have is not lost as it leads again
      yield* play
        .expect(link('Annuler'))
        .toHaveAttributes({ 'aria-disabled': false, href: /objectifs/u, tabindex: '0' })
    }).pipe(played)
  })

  test.effect.each([
    ['Appliquer cet écran', () => previewed, 'Ranger les blocs', 'Écran appliqué.'],
    [
      'Remplacer l’écran actuel',
      ({ choosing }: Slow) => choosing,
      'Revoir mon brouillon',
      'Écran remplacé.',
    ],
  ] as const)(
    '« %s », then at the order: said over the bar, a moment, and one stays',
    ([name, begun, leads, words]) => {
      const app = slowly(to('ordre'))
      return Effect.gen(function* () {
        const play = yield* begun(app)
        yield* play.click(button(name))
        yield* follow(play, leads)
        yield* play.expect(rows).toExist()
        const there = yield* where
        yield* app.come
        yield* play.expect(toast).toHaveText(words)
        yield* TestClock.adjust('2500 millis')
        yield* play.expect(toast).toBeAbsent()
        assert.strictEqual(yield* where, there)
        assert.deepStrictEqual(app.onFile()?.blocks, moved)
      }).pipe(app.played)
    }
  )

  test.effect.each([
    ['Appliquer cet écran', previewed, CHANGED],
    ['Revenir à l’écran standard', asking, button('Appliquer cet écran')],
  ] as const)(
    '« %s » over another that came, then at the order: said over the bar, there alone',
    ([name, begun, looked]) => {
      const { onFile, overtaken, played } = slowly(to('ordre'))
      return Effect.gen(function* () {
        const play = yield* begun
        yield* play.click(button(name))
        yield* back
        yield* play.expect(rows).toExist()
        const there = yield* where
        yield* overtaken
        yield* play.expect(toast).toHaveText('Cet écran a changé ailleurs.')
        assert.strictEqual(yield* where, there)
        assert.deepStrictEqual(onFile()?.blocks, PHONE)
        assert.isTrue(onFile()?.shown)
        yield* follow(play, 'Voir l’aperçu')
        yield* play.expect(looked).toExist()
        yield* play.expect(toast).toBeAbsent()
      }).pipe(played)
    }
  )

  test.effect('refused once one is at « Mon écran »: said over the bar, not as Claude’s', () => {
    const { refuse, played } = slowly(to('ordre'))
    return Effect.gen(function* () {
      const play = yield* previewed
      yield* play.click(button('Appliquer cet écran'))
      yield* go(to('choix'))
      yield* play.expect(title('Mon écran')).toExist()
      const there = yield* where
      yield* refuse(FULL)
      yield* play.expect(toast).toHaveText(FULL)
      assert.strictEqual(yield* where, there)
      assert.deepStrictEqual(textsOf(play, alert), [FULL])
      yield* follow(play, 'Ranger les blocs')
      yield* play.expect(rows).toExist()
      yield* play.expect(alert).toBeAbsent()
    }).pipe(played)
  })

  test.effect(
    'another draft looked at meanwhile: one stays with it, begun from what is written',
    () => {
      const { onFile, come, played } = slowly(to('ordre'))
      return Effect.gen(function* () {
        const play = yield* previewed
        yield* play.click(button('Appliquer cet écran'))
        yield* follow(play, 'Ranger les blocs')
        yield* play.click(button('Enlever Plus tard'))
        yield* follow(play, 'Voir l’aperçu')
        yield* play.expect(button('Appliquer cet écran')).toHaveAttribute('aria-disabled', 'true')
        const there = yield* where
        yield* come
        yield* play.expect(toast).toHaveText('Écran appliqué.')
        assert.strictEqual(yield* where, there)
        assert.deepStrictEqual(onFile()?.blocks, moved)
        yield* play.click(button('Appliquer cet écran'))
        yield* play.expect(said).toHaveText('Écran appliqué.')
        assert.deepStrictEqual(onFile()?.blocks, [figures, session, note])
      }).pipe(played)
    }
  )

  test.effect.each(ENDS)(
    'left by the menu, %s: nobody is brought back, and the card has what is on file',
    ([, ends, stays]) => {
      const app = slowly(to('ordre'))
      return Effect.gen(function* () {
        const play = yield* previewed
        yield* play.click(button('Appliquer cet écran'))
        yield* go('/settings')
        yield* play.expect(title('Aperçu de l’écran')).toBeAbsent()
        assert.deepStrictEqual(app.onFile()?.blocks, BLOCKS)
        yield* ends(app)
        yield* saysNothing(play)
        assert.deepStrictEqual(app.onFile()?.blocks, stays)
        assert.strictEqual(yield* where, '/settings')
        yield* go('/objectifs')
        yield* play.expect(board).toExist()
        assert.deepStrictEqual(textsOf(play, tiles), titlesOf(stays))
        yield* saysNothing(play)
      }).pipe(app.played)
    }
  )

  test.effect('left and refused: Back has the draft whole, its button alive', () => {
    const { refuse, played } = slowly(to('ordre'))
    return Effect.gen(function* () {
      const play = yield* previewed
      yield* play.click(button('Appliquer cet écran'))
      yield* go('/objectifs')
      yield* play.expect(title('Objectifs')).toExist()
      yield* refuse(FULL)
      yield* back
      yield* play.expect(button('Appliquer cet écran')).toHaveAttribute('aria-disabled', false)
      assert.deepStrictEqual(textsOf(play, tiles), titlesOf(moved))
    }).pipe(played)
  })

  test.effect('its goal closed first on the phone: the page says so, and nothing else', () => {
    const app = slowly(to('ordre'))
    return Effect.gen(function* () {
      const play = yield* previewed
      yield* play.click(button('Appliquer cet écran'))
      app.closes()
      yield* app.refuse(CLOSED)
      yield* play.expect(Locator.className('lead')).toHaveText(CLOSED)
      yield* play.expect(button('Appliquer cet écran')).toBeAbsent()
      yield* saysNothing(play)
    }).pipe(app.played)
  })

  test.effect('what was asked of Claude before is let go: its refusal is not the write’s', () => {
    const claude = Deferred.makeUnsafe<never, Refused>()
    const { onFile, come, played } = slowly(to('choix'), {
      calls: { ProposeScreen: () => Deferred.await(claude) },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Proposer un écran'))
      yield* follow(play, 'Ranger les blocs')
      yield* play.click(button('Descendre Au piano'))
      yield* follow(play, 'Voir l’aperçu')
      yield* play.click(button('Appliquer cet écran'))
      yield* Deferred.fail(claude, new Refused({ status: 500, message: 'Claude ne répond pas.' }))
      yield* play.expect(alert).toBeAbsent()
      yield* come
      yield* play.expect(said).toHaveText('Écran appliqué.')
      assert.deepStrictEqual(onFile()?.blocks, moved)
    }).pipe(played)
  })

  test.effect('asked of Claude, then left: its refusal is not said', () => {
    const claude = Deferred.makeUnsafe<never, Refused>()
    const { layer } = appOf(to('choix'), {
      calls: { ProposeScreen: () => Deferred.await(claude) },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Proposer un écran'))
      yield* follow(play, 'Ranger les blocs')
      yield* play.expect(rows).toExist()
      yield* Deferred.fail(claude, new Refused({ status: 500, message: 'Claude ne répond pas.' }))
      // Its button alive again, it has come
      yield* go(to('choix'))
      yield* play.expect(button('Proposer un écran')).toHaveAttribute('aria-disabled', false)
      yield* play.expect(alert).toBeAbsent()
      yield* follow(play, 'Ranger les blocs')
      yield* play.expect(rows).toExist()
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('an answer noted, then the goals left: written too', () => {
    const through = Deferred.makeUnsafe<true>()
    const noted: Array<string> = []
    const { layer } = appOf('/objectifs', {
      blocks: [question],
      calls: {
        AnswerQuestion: ({ text }) =>
          Effect.as(
            Effect.tap(Deferred.await(through), () => Effect.sync(() => noted.push(text))),
            null
          ),
      },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(
        Locator.inside(Locator.className('screen-answer'), Locator.tag('textarea')),
        'La pédale.'
      )
      yield* play.submit(Locator.className('screen-answer'))
      yield* go('/settings')
      yield* play.expect(board).toBeAbsent()
      yield* Deferred.succeed(through, true)
      yield* play.expect(board).toBeAbsent()
      assert.deepStrictEqual(noted, ['La pédale.'])
    }).pipe(Effect.ensuring(Deferred.succeed(through, true)), over(layer))
  })
})

describe('a block taken away elsewhere', () => {
  const card = Locator.inside(board, Locator.className('card'))
  const titles = Locator.inside(board, HtmlLocator.role('heading', { level: 3 }))
  // Why it stays, in its card; what was done, or is said again there, from the board itself
  const why = Locator.inside(card, HtmlLocator.role('status'))
  const aloud = Locator.and(Locator.inside(board, HtmlLocator.role('status')), Locator.not(why))
  const form = Locator.className('screen-answer')
  const field = Locator.inside(form, Locator.tag('textarea'))
  const answering = [session, question, note]
  // An answer noted, then another typed in its place
  const typing = Effect.gen(function* () {
    const play = yield* opened
    yield* play.type(field, 'La main gauche.')
    yield* play.submit(form)
    yield* play.expect(aloud).toHaveText('Réponse enregistrée.')
    yield* play.focus(field)
    yield* play.type(field, 'La pédale.')
    // The place of the reason is there before it, so that it is read when it comes
    yield* play.expect(why).toHaveText('')
    return play
  })
  // The words, the focus in them, why right below and told of the field, no save said and no error
  const stays = Effect.fnUntraced(function* (play: Played) {
    yield* play.expect(why).toHaveText(NO_QUESTION)
    yield* play.expect(form).toHaveText(`Ta réponse${NO_QUESTION}Enregistrer`)
    const [reason] = play.root.all(why)
    yield* play.expect(field).toHaveAttribute('aria-describedby', reason?.attrs?.['id'] ?? 'none')
    yield* play.expect(field).toHaveValue('La pédale.')
    yield* play.expect(field).toBeFocused()
    yield* play.expect(aloud).toHaveText('')
    yield* play.expect(alert).toBeAbsent()
  })

  test.effect('its question answered here: it stays, with the words and why', () => {
    const { layer, onFile, elsewhere } = appOf('/objectifs', { blocks: answering })
    return Effect.gen(function* () {
      const play = yield* typing
      elsewhere([note, session])
      yield* play.submit(form)
      yield* stays(play)
      yield* readAgain
      yield* stays(play)
      // Where it was, among the others as they now are
      assert.deepStrictEqual(textsOf(play, titles), [
        'À retenir',
        'Qu’est-ce qui coince ?',
        'Au piano',
      ])
      assert.deepStrictEqual(
        Arr.map(onFile()?.answers ?? [], ({ text }) => text),
        ['La main gauche.']
      )
      // Emptied, it does not go from under one's hands
      yield* play.type(field, '')
      yield* play.expect(field).toHaveValue('')
    }).pipe(over(layer))
  })

  test.effect(
    'typed in and not sent: the same; sent, it is said again, and nothing is asked',
    () => {
      const { layer, elsewhere } = appOf('/objectifs', { blocks: answering })
      return Effect.gen(function* () {
        const play = yield* opened
        yield* play.focus(field)
        yield* play.type(field, 'La pédale.')
        elsewhere([note, session])
        yield* readAgain
        yield* stays(play)
        const heard = Effect.gen(function* () {
          yield* play.submit(form)
          yield* play.expect(aloud).toHaveText(NO_QUESTION)
          return textsOf(play, aloud)
        })
        // Sent again, it is read again: the very same words would not be
        assert.notDeepEqual(yield* heard, yield* heard)
        yield* play.type(field, 'La pédale !')
        yield* play.expect(aloud).toHaveText('')
        yield* play.expect(why).toHaveText(NO_QUESTION)
      }).pipe(over(layer))
    }
  )

  test.effect('with nothing left to do in it, it goes', () => {
    const { layer, onFile, elsewhere } = appOf('/objectifs', { blocks: [list, question, note] })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Accorder'))
      yield* play.type(field, 'La pédale.')
      yield* play.submit(form)
      assert.deepStrictEqual(onFile()?.done, [LINE])
      assert.strictEqual(onFile()?.answers.length, 1)
      elsewhere([note])
      yield* readAgain
      assert.deepStrictEqual(textsOf(play, titles), ['À retenir'])
      yield* play.expect(why).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('a line of it ticked here, then pressed again: it stays, and says why', () => {
    const { layer, onFile, elsewhere } = appOf('/objectifs', { blocks: [list, note] })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Accorder'))
      yield* play.expect(aloud).toHaveText('Liste mise à jour.')
      elsewhere([note])
      yield* play.click(button('Accorder'))
      // Right below its lines, no change said and no error, the focus on the line
      const there = Effect.gen(function* () {
        assert.deepStrictEqual(textsOf(play, card), [
          `Avant la séanceAccorder${NO_LINE}`,
          'À retenirLa main gauche.',
        ])
        yield* play.expect(why).toHaveText(NO_LINE)
        yield* play.expect(button('Accorder')).toBeFocused()
        yield* play.expect(alert).toBeAbsent()
      })
      yield* there
      yield* readAgain
      yield* there
      yield* play.expect(aloud).toHaveText('')
      // Pressed once more, it is said again, and nothing is asked
      yield* play.click(button('Accorder'))
      yield* play.expect(aloud).toHaveText(NO_LINE)
      yield* there
      assert.deepStrictEqual(onFile()?.done, [LINE])
    }).pipe(over(layer))
  })

  const SCORE = { id: at(10), text: 'Sortir la partition' }
  const both: Blocks = [{ ...list, lines: [{ id: LINE, text: 'Accorder' }, SCORE] }, note]
  const TUNED = { id: at(11), text: 'Accorder le piano' }
  const tuned: Blocks = [note, { ...list, lines: [TUNED, SCORE] }]

  test.effect('a line put right there, ticked here: the list stays as it was, and says why', () => {
    const { layer, onFile, elsewhere } = appOf('/objectifs', { blocks: both })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(button('Accorder')).toExist()
      elsewhere(tuned)
      // Pressed, then pressed again
      for (const _press of [1, 2]) {
        yield* play.click(button('Accorder'))
        yield* readAgain
        assert.deepStrictEqual(textsOf(play, card), [
          `Avant la séanceAccorderSortir la partition${NO_LINE}`,
          'À retenirLa main gauche.',
        ])
        yield* play.expect(why).toHaveText(NO_LINE)
        yield* play.expect(button('Accorder')).toBeFocused()
        yield* play.expect(alert).toBeAbsent()
      }
      assert.deepStrictEqual(onFile()?.done, [])
      // The next thing written, it is as it was put right
      yield* play.click(button('Sortir la partition'))
      assert.deepStrictEqual(textsOf(play, card), [
        'À retenirLa main gauche.',
        'Avant la séanceAccorder le pianoSortir la partition',
      ])
      yield* play.expect(button('Sortir la partition')).toBeFocused()
      assert.deepStrictEqual(onFile()?.done, [SCORE.id])
    }).pipe(over(layer))
  })

  test.effect('a line put right there, the answer still to come: it does not go meanwhile', () => {
    const { layer, elsewhere } = appOf('/objectifs', {
      blocks: both,
      calls: { TickLine: () => Effect.never },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Accorder'))
      elsewhere(tuned)
      yield* readAgain
      yield* play
        .expect(Locator.inside(board, Locator.attr('aria-pressed', 'true')))
        .toHaveText('Accorder')
      yield* play.expect(button('Accorder')).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('a milestone taken away there, ticked here: it stays, and says why', () => {
    const PIECE = at(12)
    const { layer, tracker } = appOf('/objectifs', {
      blocks: [{ id: at(9), kind: 'milestones', title: 'Jalons', completed: true }, note],
      goal: {
        ...PLAYING,
        milestones: [{ id: PIECE, text: 'Finir un morceau', by: null, done: null }],
      },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(button('Finir un morceau')).toExist()
      yield* tracker.calls.SetMilestone({ id: PIANO, change: { milestone: PIECE, to: null } })
      yield* play.click(button('Finir un morceau'))
      yield* readAgain
      yield* play.expect(alert).toHaveText('Ce jalon n’existe plus.')
      yield* play.expect(button('Finir un morceau')).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('a tick refused for another reason is an error, as in the app’s forms', () => {
    const refused = new Refused({ status: 400, message: 'Le disque est plein.' })
    const { layer, elsewhere } = appOf('/objectifs', {
      blocks: [list, note],
      calls: { TickLine: () => Effect.fail(refused) },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Accorder'))
      yield* play.expect(alert).toHaveText('Le disque est plein.')
      yield* play.expect(why).toHaveText('')
      // The line still in it, the list is as it now is there
      elsewhere(both)
      yield* readAgain
      yield* play.expect(button('Sortir la partition')).toExist()
    }).pipe(over(layer))
  })
})

describe('the settings of a block, typed in', () => {
  const text = Locator.inside(Locator.className('screen-form'), Locator.tag('textarea'))
  const TYPED = 'La main gauche, lentement.'
  const typing = Effect.gen(function* () {
    const play = yield* opened
    yield* play.type(text, TYPED)
    return play
  })

  test.effect('while another screen came without it: kept, and the choice asked', () => {
    const { layer, onFile, elsewhere } = appOf(screenHref(PIANO, 'bloc', { block: note.id }))
    return Effect.gen(function* () {
      const play = yield* typing
      elsewhere([figures, session])
      yield* readAgain
      yield* play.expect(text).toHaveValue(TYPED)
      yield* play.click(button('Valider le bloc'))
      yield* follow(play, 'Voir l’aperçu')
      yield* play.click(button('Appliquer cet écran'))
      yield* play.expect(CHANGED).toBeFocused()
      assert.deepStrictEqual(onFile()?.blocks, [figures, session])
    }).pipe(over(layer))
  })

  test.effect('given up, the order is the one on file', () => {
    const { layer, elsewhere } = appOf(screenHref(PIANO, 'bloc', { block: note.id }))
    return Effect.gen(function* () {
      const play = yield* typing
      yield* play.click(button('Annuler'))
      yield* play.expect(rows).toExist()
      elsewhere(PHONE)
      yield* readAgain
      assert.deepStrictEqual(textsOf(play, rows), [
        'Mes repèresChiffres',
        'Au pianoSéance guidée',
        'Pour jeudiNote',
      ])
    }).pipe(over(layer))
  })

  test.effect('found again by Back, and never under another block', () => {
    const { layer } = appOf(screenHref(PIANO, 'bloc', { block: note.id }))
    return Effect.gen(function* () {
      const play = yield* typing
      const router = yield* Router.Router
      yield* router.navigate(screenHref(PIANO, 'bloc', { block: empty.id }))
      yield* play.expect(text).toHaveValue('')
      yield* router.back
      yield* play.expect(text).toHaveValue(TYPED)
      // Two new ones begun one after the other have the same id
      yield* router.navigate(to('ordre'))
      yield* follow(play, 'Ajouter un bloc')
      yield* play.click(button(/^Note/u))
      yield* play.type(text, 'Une autre')
      yield* router.back
      yield* follow(play, 'Ajouter un bloc')
      yield* play.click(button(/^Liste à cocher/u))
      yield* play.expect(text).toHaveValue('')
    }).pipe(over(layer))
  })
})

test.effect('what is wrong with a block, asked again, is said again', () => {
  const { layer } = appOf(screenHref(PIANO, 'bloc', { block: figures.id }))
  return Effect.gen(function* () {
    const play = yield* opened
    yield* play.click(button('Volume · 7 j'))
    yield* saysEachTime(play, alert, 'Choisis au moins un chiffre.', [
      'Valider le bloc',
      'Valider le bloc',
    ])
    for (const name of ['Régularité · 7 j', 'Régularité · 28 j', 'Volume · 7 j', 'Volume · 28 j']) {
      yield* play.click(button(name))
    }
    yield* play.expect(alert).toBeAbsent()
    yield* saysEachTime(play, alert, 'Choisis quatre chiffres au maximum.', [
      'Semaines tenues',
      'Semaines tenues',
    ])
  }).pipe(over(layer))
})

test.effect(
  'what goes with a block is said before it does, where it is taken away and looked at',
  () => {
    const { layer } = appOf(to('ordre'), { blocks: [...BLOCKS, question, later] })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Descendre À retenir'))
      yield* play.expect(losses).toBeAbsent()
      yield* play.click(button('Enlever À retenir'))
      // Without a word of one's own, they go without one
      yield* play.click(button('Enlever Mes repères'))
      yield* play.click(button('Enlever Plus tard'))
      yield* play.click(button('Enlever Qu’est-ce qui coince ?'))
      assert.deepStrictEqual(textsOf(play, losses), [lossOf('À retenir')])
      // What a later version's holds cannot be read here: it is said
      yield* play.click(button('Enlever Bloc d’une autre version'))
      yield* follow(play, 'Voir l’aperçu')
      yield* play.expect(title('Aperçu de l’écran')).toExist()
      assert.deepStrictEqual(textsOf(play, losses), [
        lossOf('À retenir'),
        'Si tu appliques cet écran, ce bloc d’une autre version et son contenu seront effacés.',
      ])
    }).pipe(over(layer))
  }
)

describe('the order, said', () => {
  const line = (name: RegExp) => HtmlLocator.role('link', { name })

  test.effect('a block moved: its name and its rank, a later version’s too', () => {
    const { layer } = appOf(to('ordre'), { blocks: [...BLOCKS, later] })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Descendre Au piano'))
      yield* play.expect(heard).toHaveText('Ordre mis à jour. Au piano, 2 sur 5.')
      yield* play.expect(line(/^Au piano/u)).toBeFocused()
      yield* play.click(button('Monter Bloc d’une autre version'))
      yield* play.expect(heard).toHaveText('Ordre mis à jour. Bloc d’une autre version, 4 sur 5.')
      // Its name alone, that leads nowhere
      const row = Locator.inside(Locator.className('screen-row'), Locator.attr('tabindex', '-1'))
      yield* play.expect(row).toHaveText('Bloc d’une autre version')
      yield* play.expect(row).toBeFocused()
      yield* play.expect(line(/^Bloc/u)).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect(
    'one taken away, then others: that alone, each time, the focus on the line in its place',
    () => {
      const { layer } = appOf(to('ordre'))
      return Effect.gen(function* () {
        const play = yield* opened
        const isTold = Effect.fnUntraced(function* (...names: ReadonlyArray<string>) {
          for (const name of names) {
            yield* saysEachTime(play, heard, 'Ordre mis à jour.', [`Enlever ${name}`])
            yield* play.expect(line(/^À retenir/u)).toBeFocused()
          }
        })
        yield* isTold('Mes repères', 'Plus tard')
        // Looked at and come back to, it says so still
        yield* follow(play, 'Voir l’aperçu')
        yield* follow(play, 'Ranger les blocs')
        yield* isTold('Au piano')
      }).pipe(over(layer))
    }
  )
})

test.effect('a week nothing is known of is not one with nothing done, seen or read', () => {
  const { layer } = appOf('/objectifs', {
    blocks: [{ id: at(9), kind: 'chart', title: 'Temps au piano', series: 'volume', weeks: 7 }],
    goal: {
      ...PLAYING,
      ticks: Arr.filter(PLAYING.ticks, ({ day }) => day < '2026-11-23' || day > '2026-11-29'),
    },
  })
  return Effect.gen(function* () {
    const play = yield* opened
    const board = Locator.className('screen-board')
    const bars = Locator.inside(board, HtmlLocator.role('img'))
    yield* play
      .expect(bars)
      .toHaveAttribute(
        'aria-label',
        /^Semaine 1, pas de données\. Semaine 2, 3 h 45\. Semaine 3, 0 min\. /u
      )
    // A bar has no mark
    yield* play.expect(bars).toHaveText('–0')
    assert.deepStrictEqual(
      Arr.take(textsOf(play, Locator.inside(board, Locator.className('game-stat'))), 3),
      ['Semaine 1 pas de données', 'Semaine 2 3 h 45', 'Semaine 3 0 min']
    )
  }).pipe(over(layer))
})

test.effect('nothing proposed: it says so each time, and asks again', () => {
  const ideas: Array<ReadonlyArray<Idea>> = [[], [], [{ kind: 'note', title: 'Penser à' }]]
  const NOTHING =
    'Claude n’a rien proposé pour cet objectif. Tu peux réessayer ou choisir les blocs toi-même.'
  const { layer } = appOf(to('choix'), {
    blocks: null,
    calls: { ProposeScreen: () => Effect.sync(() => ideas.shift() ?? []) },
  })
  return Effect.gen(function* () {
    const play = yield* opened
    yield* play.expect(Locator.text('Si tu continues', { exact: false })).toExist()
    yield* saysEachTime(play, heard, NOTHING, ['Proposer un écran', 'Réessayer'])
    yield* play
      .expect(Locator.inside(Locator.className('screen-slim'), Locator.text(NOTHING)))
      .toExist()
    yield* play.expect(Locator.text('Si tu continues', { exact: false })).toBeAbsent()
    yield* play.click(button('Réessayer'))
    yield* play.expect(Locator.inside(Locator.tag('main'), first)).toHaveText('Aperçu de l’écran')
    yield* play.expect(Locator.text('Penser à')).toExist()
  }).pipe(over(layer))
})

test.effect(
  'a goal that came to need the body has the app’s card, its screen kept and said so',
  () => {
    const { layer } = appOf('/objectifs', { goal: { ...PLAYING, needs_body: true } })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(HtmlLocator.role('heading', { name: PLAYING.title, level: 2 })).toExist()
      yield* play.expect(Locator.className('screen-board')).toBeAbsent()
      yield* play
        .expect(Locator.className('screen-note'))
        .toHaveText(
          'Les objectifs sportifs utilisent la fiche standard. Ton écran personnalisé est conservé.'
        )
    }).pipe(over(layer))
  }
)

describe('the app’s card, under the screen', () => {
  const fold = Locator.make('the fold of the card', (root) =>
    Arr.filter(Locator.all(root, Locator.tag('details')), (node) =>
      Str.startsWith('Toute la fiche')(Locator.textOf(node))
    )
  )
  const isOpen = ({ root }: Played) => root.get(fold).props?.['open']

  test.effect('closed under « Commencer », that leads to the guided session', () => {
    const { layer } = appOf('/objectifs')
    return Effect.gen(function* () {
      const play = yield* opened
      const href = AppRoute.Guided.href({ search: { goal: PIANO, action: PLAY } })
      yield* play.expect(link('Commencer')).toHaveAttributes({ href, 'aria-disabled': false })
      assert.isFalse(isOpen(play))
    }).pipe(over(layer))
  })

  test.effect('open at once for the milestones its address names', () => {
    const { layer } = appOf(AppRoute.Goals.href({ search: { milestones: PIANO } }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(fold).toExist()
      assert.isTrue(isOpen(play))
    }).pipe(over(layer))
  })

  test.effect('typed in while a screen is applied elsewhere: the words stay', () => {
    const { layer, elsewhere } = appOf('/objectifs', { blocks: null })
    const hidden = (name: string) => HtmlLocator.role('button', { name, hidden: true })
    const field = HtmlLocator.placeholder('Par exemple, finir un chapitre')
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(link('Personnaliser cet écran')).toExist()
      yield* play.click(hidden('Ajouter mon premier jalon'))
      yield* play.type(field, 'Un morceau entier')
      elsewhere(BLOCKS)
      yield* readAgain
      yield* play.expect(board).toExist()
      yield* play.expect(field).toHaveValue('Un morceau entier')
    }).pipe(over(layer))
  })
})

test.effect('an answer begun before midnight and sent after it is the day before’s', () => {
  const { layer, onFile, midnight } = appOf('/objectifs', { blocks: [question] })
  const form = Locator.className('screen-answer')
  return Effect.gen(function* () {
    const play = yield* opened
    yield* play.type(Locator.inside(form, Locator.tag('textarea')), 'La péd')
    midnight()
    yield* readAgain
    yield* play.type(Locator.inside(form, Locator.tag('textarea')), 'La pédale.')
    yield* play.submit(form)
    assert.deepStrictEqual(onFile()?.answers, [
      { question: question.id, day: TODAY, text: 'La pédale.' },
    ])
  }).pipe(over(layer))
})

test.effect('a file that does not read: every goal its card, and why, once', () => {
  const reason = 'Le fichier screens.json ne se lit pas.'
  const { layer } = appOf('/objectifs', {
    calls: {
      Goals: () =>
        Effect.map(goalsTrackerOf([PLAYING]).calls.Goals(), (read) => ({
          ...read,
          screens: { kind: 'lost' as const, reason },
        })),
    },
  })
  return Effect.gen(function* () {
    const play = yield* opened
    yield* play.expect(HtmlLocator.role('heading', { name: PLAYING.title, level: 2 })).toExist()
    yield* play.expect(Locator.text(reason)).toHaveCount(1)
    yield* play.expect(link('Personnaliser cet écran')).toBeAbsent()
  }).pipe(over(layer))
})
