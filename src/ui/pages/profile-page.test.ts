// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Scheduler, Schema, Scope, String as Str } from 'effect'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import type { Feature } from '../../features.ts'
import type { Facts } from '../../profile/fact.ts'
import { App } from '../app.ts'
import { goalsTrackerOf, WALKING } from '../goals/testing.ts'
import { Icon } from '../kit/icons.ts'
import {
  BATCH,
  BREAK,
  DISH,
  FRIDAY,
  HOB,
  KEPT,
  MAT,
  OFFICE,
  profileTrackerOf,
  READING,
} from '../memory/profile-testing.ts'
import { AT as MEMORY_AT } from '../memory/testing.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

// « À mon sujet » in the app on a test host, its writes answered by the core's own functions, its history the
// browser's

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
type Playing = Effect.Success<typeof open>

const main = Locator.tag('main')
const lead = Locator.className('lead')
const link = (name: string) => HtmlLocator.role('link', { name })
const inMain = (locator: Locator.Locator) => Locator.inside(main, locator)
const button = (name: string) => inMain(HtmlLocator.role('button', { name }))
const heading = (name: string) => HtmlLocator.role('heading', { name })
const field = HtmlLocator.label('Information')
const theme = HtmlLocator.role('combobox', { name: /^Thème/u })
const said = inMain(HtmlLocator.role('status'))
const alert = HtmlLocator.role('alert')
const sheet = Locator.className('profile-sheet')
const tab = inMain(link('À mon sujet'))
// « Ajouter », or « Ajouter une information » while nothing is kept
const more = inMain(HtmlLocator.role('link', { name: /^Ajouter/u }))
const GONE = 'Cette information n’est plus disponible.'
// The page of the first tab
const reminders = Locator.className('memory-page')
// By its title, how many it holds written after
const fold = (title: string) =>
  Locator.make(`the fold « ${title} »`, (root) =>
    Arr.filter(Locator.all(root, Locator.className('dose-fold')), (node) =>
      Str.startsWith(title)(Locator.textOf(node))
    )
  )
// A link as the browser follows it: its address, a new entry of the history
const follow = (play: Playing, locator: Locator.Locator) =>
  Effect.suspend(() => {
    const node = play.root.get(locator)
    assert(node._tag === 'Element')
    return goTo(String(node.attrs['href']))
  })
const goTo = (url: string) => Effect.flatMap(Router.Router, (router) => router.navigate(url))
const back = Effect.flatMap(Router.Router, (router) => router.back)
const urlNow = Effect.map(Router.Router, (router) => router.location().url)

// What says that it is held: a button, « Information », « Thème »
const held = inMain(
  Locator.make('what is held', (root) =>
    Arr.filter(Locator.elements(root), ({ attrs }) =>
      Arr.some(['aria-disabled', 'readonly', 'disabled'], (name) => attrs?.[name] !== undefined)
    )
  )
)
// « Information » refused for its words, then a refusal the page says: not the app's « Pas à jour… »
const wrong = Locator.attr('aria-invalid')
const refused = Locator.make('a refusal', (root) =>
  Arr.filter(
    Locator.all(root, alert),
    (node) => !Str.startsWith('Pas à jour')(Locator.textOf(node))
  )
)
// The theme and the words of the form, when one is shown
const typedIn = (play: Playing) =>
  Arr.map([...play.root.all(theme), ...play.root.all(field)], (node) => HtmlLocator.value(node))
// The page's name to the browser, the tab lit, where its links lead (a theme's only while it is open), what it
// says but for what a write said, what is typed in it
const shownIn = (play: Playing) => [
  play.root.head().title,
  ...Arr.map(play.root.all(inMain(Locator.attr('aria-current', 'page'))), (node) =>
    Locator.textOf(node)
  ),
  ...Arr.map(play.root.all(inMain(HtmlLocator.role('link'))), ({ attrs }) => attrs?.['href']),
  Arr.reduce(
    [...play.root.all(alert), ...play.root.all(said)],
    Locator.textOf(play.root.get(main)),
    (text, node) => Str.replace(Locator.textOf(node), '')(text)
  ),
  ...typedIn(play),
]

// Each theme, its name and its icon, in the order of the page
const THEMES = [
  { category: 'schedule', name: 'Emploi du temps', icon: 'calendar-days' },
  { category: 'equipment', name: 'Matériel', icon: 'dumbbell' },
  { category: 'nutrition', name: 'Alimentation', icon: 'utensils' },
  { category: 'training', name: 'Entraînement', icon: 'activity' },
  { category: 'goals', name: 'Objectifs', icon: 'flag' },
  { category: 'health', name: 'Santé', icon: 'heart-pulse' },
  { category: 'learned', name: 'Ce que j’ai appris', icon: 'sprout' },
] as const
// A fact of each, that a trial showed
const TRIED = Arr.map(THEMES, ({ category }, n) => ({
  ...OFFICE,
  id: instantOf(n),
  category,
  source: 'experiment' as const,
}))
// The pencils of the facts whose theme is open
const pencils = HtmlLocator.role('link', { name: /^Modifier «/u })
// What takes the list's place: where the focus goes in it, how many controls it has, how it is filled, what it
// sends of the fact, then a pencil seen once it is done, and how many are
const WRITING = {
  first: field,
  controls: 4,
  fill: (play: Playing) =>
    Effect.andThen(play.change(theme, 'training'), play.type(field, 'Je cours le matin.')),
  call: 'SaveFact',
  words: { category: 'training', text: 'Je cours le matin.' },
  line: link('Modifier «\u00A0Je cours le matin.\u00A0»'),
  lines: 1,
}
const ASKING = {
  first: button('Annuler'),
  controls: 2,
  fill: () => Effect.void,
  call: 'DeleteFact',
  words: {},
}
const FIELDS = ['Thème', ...Arr.map(THEMES, ({ name }) => name), 'Information']
const FORMS = [
  {
    title: 'Ajouter une information',
    says: [
      'Ajouter une information',
      ...FIELDS,
      'À mon sujet',
      '0 / 300',
      'Le coach pourra en tenir compte dans ses réponses.',
      'Ajouter',
      'Annuler',
    ],
    opener: link('Ajouter'),
    id: null,
    sends: 'Ajouter',
    did: 'Information ajoutée dans « Entraînement ».',
    ...WRITING,
  },
  {
    title: 'Modifier l’information',
    says: [
      'Modifier l’information',
      ...FIELDS,
      'À mon sujet',
      '23 / 300',
      'Ajout le 4 nov. · Moi',
      'Enregistrer',
      'Annuler',
    ],
    opener: link(`Modifier «\u00A0${MAT.text}\u00A0»`),
    id: MAT.id,
    sends: 'Enregistrer',
    did: 'Information modifiée.',
    ...WRITING,
  },
  {
    title: 'Modifier la proposition',
    says: [
      'Modifier la proposition',
      ...FIELDS,
      'Proposée par Claude',
      '27 / 300',
      'En la gardant, tu autorises le coach à utiliser cette version.',
      'Modifier et garder',
      'Annuler',
    ],
    opener: Locator.inside(sheet, link('Modifier')),
    id: HOB.id,
    sends: 'Modifier et garder',
    did: 'Information gardée dans « Entraînement ».',
    ...WRITING,
  },
  {
    title: 'Effacer cette information ?',
    says: [
      'Matériel',
      'Effacer cette information ?',
      '« J’ai un tapis chez moi. »',
      'Le coach ne pourra plus utiliser cette information. Tes rappels resteront en place.',
      'Annuler',
      'Effacer',
    ],
    opener: link(`Effacer «\u00A0${MAT.text}\u00A0»`),
    id: MAT.id,
    sends: 'Effacer',
    did: 'Information effacée.',
    line: link(`Modifier «\u00A0${OFFICE.text}\u00A0»`),
    lines: 2,
    ...ASKING,
  },
  {
    title: 'Effacer cette proposition ?',
    says: [
      'Matériel',
      'Effacer cette proposition ?',
      '« J’ai une plaque de cuisson. »',
      'La proposition disparaîtra sans être ajoutée à ta mémoire.',
      'Annuler',
      'Effacer',
    ],
    opener: Locator.inside(sheet, link('Effacer')),
    id: HOB.id,
    sends: 'Effacer',
    did: 'Proposition effacée.',
    line: link(`Modifier «\u00A0${MAT.text}\u00A0»`),
    lines: 3,
    ...ASKING,
  },
]
// These icons as the app draws them, then a line's pencil and its bin
const Icons = Html.component({
  name: 'Icons',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.children(
      Arr.map([...THEMES, { icon: 'pencil' }, { icon: 'trash-2' }] as const, ({ icon }) =>
        Icon(h, icon)
      )
    ),
})
const drawingsIn = (
  play: {
    readonly root: { readonly all: (locator: Locator.Locator) => ReadonlyArray<TestHost.TestNode> }
  },
  locator: Locator.Locator
) =>
  Arr.map(play.root.all(Locator.inside(locator, Locator.tag('path'))), (node) =>
    node._tag === 'Element' ? node.attrs['d'] : undefined
  )
const drawn = Effect.map(HtmlPlay.make(Icons, {}), (play) => drawingsIn(play, Locator.tag('div')))

describe('À mon sujet', () => {
  test.effect('says what is kept by category, how many, whose, since when, the latest first', () =>
    Effect.gen(function* () {
      const play = yield* open
      yield* play
        .expect(main)
        .toHaveText(
          /Par thème.*Ajouter.*Emploi du temps.*2.*Je travaille au bureau le mardi\..*Moi · 12 nov\.Je réserve le vendredi matin pour étudier\..*Moi · 6 nov\.Matériel.*1.*Alimentation.*1.*Claude · confirmé · 28 oct\..*Objectifs.*1.*Moi · 10 oct\. 2025/su
        )
      // No theme without anything
      yield* play.expect(fold('Entraînement')).toBeAbsent()
      yield* play.expect(sheet).toBeAbsent()
      // In its form too
      yield* goTo(`${LIST}?form=edit&id=${encodeURIComponent(BATCH.id)}`)
      yield* play.expect(main).toHaveText(/Ajout le 28 oct\. · Claude · confirmé/u)
      yield* goTo(`${LIST}?form=edit&id=${encodeURIComponent(READING.id)}`)
      yield* play.expect(main).toHaveText(/Ajout le 10 oct\. 2025 · Moi/u)
    }).pipe(over(appAt(LIST, KEPT).layer))
  )

  test.effect('has its title, its sentence, its tabs, what was done, the list, its help', () =>
    Effect.gen(function* () {
      const play = yield* open
      yield* play.expect(HtmlLocator.role('heading', { name: 'Mémoire', level: 1 })).toExist()
      yield* play
        .expect(main)
        .toHaveText(
          /^MémoireTu as deux propositions de Claude à relire\.RappelsÀ mon sujetProposition de Claude.*Par thème.*Ce que le coach utilise/su
        )
      yield* play.click(button('Garder'))
      yield* play
        .expect(main)
        .toHaveText(
          /^MémoireIl te reste une proposition de Claude à relire\.RappelsÀ mon sujetInformation gardée dans « Matériel »\.Proposition de Claude.*Par thème.*Ce que le coach utilise/su
        )
      yield* play.click(button('Garder'))
      yield* play.expect(lead).toHaveText('Voici ce que le coach peut utiliser pour te répondre.')
    }).pipe(over(appAt(LIST, [...KEPT, HOB, BREAK]).layer))
  )

  test.effect('« À mon sujet » to the browser and in the tabs « Mémoire », lit in the menus', () =>
    Effect.gen(function* () {
      const play = yield* open
      const tabs = HtmlLocator.role('navigation', { name: 'Mémoire' })
      yield* play
        .expect(Locator.inside(tabs, link('À mon sujet')))
        .toHaveAttribute('aria-current', 'page')
      yield* play
        .expect(Locator.inside(tabs, link('Rappels')))
        .toHaveAttribute('aria-current', false)
      yield* play
        .expect(Locator.inside(Locator.className('strip'), link('Mémoire')))
        .toHaveAttribute('aria-current', 'true')
      assert.strictEqual(play.root.head().title, 'À mon sujet · Health')
    }).pipe(over(appAt(LIST, KEPT).layer))
  )

  test.effect('opens and closes a category, or erases in it, the others left as they are', () =>
    Effect.gen(function* () {
      const play = yield* open
      const mat = link(`Modifier «\u00A0${MAT.text}\u00A0»`)
      const other = link(`Modifier «\u00A0${FRIDAY.text}\u00A0»`)
      yield* play.fire(fold('Matériel'), 'toggle', { open: true })
      // What the browser says of one the page had open
      yield* play.fire(fold('Emploi du temps'), 'toggle', { open: true })
      yield* play.expect(mat).toExist()
      yield* follow(play, link(`Effacer «\u00A0${OFFICE.text}\u00A0»`))
      yield* play.click(button('Effacer'))
      yield* play.expect(said).toHaveText('Information effacée.')
      yield* play.expect(mat).toExist()
      yield* play.expect(other).toExist()
      yield* play.fire(fold('Emploi du temps'), 'toggle', { open: false })
      yield* play.expect(other).toBeAbsent()
      yield* play.expect(mat).toExist()
    }).pipe(over(appAt(LIST, KEPT).layer))
  )

  test.effect('opens the first theme by itself, and the next one once it holds nothing', () =>
    Effect.gen(function* () {
      const play = yield* open
      const next = link(`Modifier «\u00A0${MAT.text}\u00A0»`)
      yield* play.expect(next).toBeAbsent()
      // What the browser says of a fold it finds open, which the owner did not touch
      yield* play.fire(fold('Emploi du temps'), 'toggle', { open: true })
      yield* follow(play, link(`Effacer «\u00A0${OFFICE.text}\u00A0»`))
      yield* play.click(button('Effacer'))
      yield* play.expect(said).toHaveText('Information effacée.')
      yield* play.expect(next).toExist()
    }).pipe(over(appAt(LIST, [MAT, OFFICE]).layer))
  )

  test.effect('has the themes in order, each named, its icon silent, a trial as « Essai »', () =>
    Effect.gen(function* () {
      const play = yield* open
      const heads = inMain(Locator.tag('summary'))
      assert.deepStrictEqual(
        Arr.map(play.root.all(heads), (head) => Locator.textOf(head)),
        Arr.map(THEMES, ({ name }) => `${name}1`)
      )
      assert.deepStrictEqual(drawingsIn(play, heads), Arr.take(yield* drawn, THEMES.length))
      // They say nothing by themselves
      assert.isTrue(
        Arr.every(
          play.root.all(inMain(Locator.tag('svg'))),
          (icon) => icon._tag === 'Element' && icon.attrs['aria-hidden'] === 'true'
        )
      )
      // What a trial showed
      yield* play.expect(fold('Emploi du temps')).toHaveText(/Essai · 12 nov\./u)
    }).pipe(over(appAt(LIST, TRIED).layer))
  )

  test.effect('has a pencil and a bin by a fact, its theme and its icon over the question', () =>
    Effect.gen(function* () {
      const play = yield* open
      const drawings = yield* drawn
      const line = Locator.inside(fold('Emploi du temps'), Locator.tag('li'))
      assert.deepStrictEqual(drawingsIn(play, line), Arr.drop(drawings, THEMES.length))
      // In this order: its words, whose it is, the two
      assert.deepStrictEqual(
        Arr.filter(
          Arr.map(Locator.elements(play.root.get(line)), ({ tag }) => tag),
          (tag) => Arr.contains(['p', 'small', 'a'], tag)
        ),
        ['p', 'small', 'a', 'a']
      )
      const kicker = inMain(Locator.className('kicker'))
      yield* Effect.forEach(THEMES, ({ name }, n) =>
        Effect.gen(function* () {
          yield* goTo(`${LIST}?form=erase&id=${encodeURIComponent(instantOf(n))}`)
          yield* play.expect(kicker).toHaveText(name)
          assert.deepStrictEqual(drawingsIn(play, kicker), [drawings[n]])
        })
      )
    }).pipe(over(appAt(LIST, TRIED).layer))
  )

  test.effect('says in letters how many wait, and a sheet its theme, its day, what it allows', () =>
    Effect.gen(function* () {
      const play = yield* open
      const says = (count: string, told: string) =>
        play
          .expect(sheet)
          .toHaveText(
            `Proposition de Claude${count}${told}Le coach pourra s’en servir seulement si tu la gardes.GarderModifierEffacer`
          )
      yield* play.expect(lead).toHaveText('Tu as trois propositions de Claude à relire.')
      yield* says('3 à lire', `Alimentation · 20 déc. 2025${DISH.text}`)
      yield* play.click(button('Garder'))
      yield* says('2 à lire', `Matériel · 15 nov.${HOB.text}`)
      yield* play.click(button('Garder'))
      yield* says('Dernière', `Emploi du temps · 16 nov.${BREAK.text}`)
    }).pipe(over(appAt(LIST, [...KEPT, DISH, HOB, BREAK]).layer))
  )

  test.effect('one proposal at a time, the oldest first, kept as it is', () => {
    const { tracker, layer } = appAt(LIST, [...KEPT, HOB, BREAK])
    return Effect.gen(function* () {
      const play = yield* open
      yield* play.expect(sheet).toHaveText(/J’ai une plaque de cuisson\./u)
      yield* play.click(button('Garder'))
      yield* play.expect(said).toHaveText('Information gardée dans « Matériel ».')
      yield* play.expect(said).toBeFocused()
      // The category it went to, alone open; the day it was kept
      yield* play.expect(link(`Modifier «\u00A0${HOB.text}\u00A0»`)).toExist()
      yield* play.expect(link(`Modifier «\u00A0${OFFICE.text}\u00A0»`)).toBeAbsent()
      yield* play
        .expect(fold('Matériel'))
        .toHaveText(/J’ai une plaque de cuisson\.Claude · confirmé · 17 nov\./u)
      yield* play.expect(sheet).toHaveText(/Le mercredi, ma pause/u)
      yield* play.click(button('Garder'))
      yield* play.expect(said).toHaveText('Information gardée dans « Emploi du temps ».')
      yield* play.expect(sheet).toBeAbsent()
      assert.deepStrictEqual(tracker.called, [
        ['KeepFact', { id: HOB.id }],
        ['KeepFact', { id: BREAK.id }],
      ])
    }).pipe(over(layer))
  })

  test.effect('sends « Garder » once, and says why a proposal gone meanwhile was not kept', () => {
    const { tracker, layer } = appAt(LIST, [...KEPT, HOB])
    return Effect.gen(function* () {
      const play = yield* open
      tracker.state.after = 1000
      yield* play.click(button('Garder'))
      yield* play.expect(button('Garder')).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(button('Garder'))
      yield* play.expect(button('Garder')).toBeFocused()
      // Not again either once a form was opened, then left
      yield* follow(play, link('Ajouter'))
      yield* back
      yield* play.expect(link('Ajouter')).toBeFocused()
      yield* play.click(button('Garder'))
      assert.lengthOf(tracker.called, 1)
      // Erased from another device
      tracker.state.facts = KEPT
      yield* TestClock.adjust('1 second')
      yield* play.expect(alert).toHaveText(GONE)
      yield* play.expect(sheet).toBeAbsent()
      yield* play.expect(said).toBeAbsent()
      yield* play.expect(tab).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect(
    'a theme opened or closed leaves « Garder » held and what is said, which leave it as it is',
    () => {
      const { tracker, layer } = appAt(LIST, [...KEPT, HOB, BREAK])
      return Effect.gen(function* () {
        const play = yield* open
        const mat = link(`Modifier «\u00A0${MAT.text}\u00A0»`)
        // One the owner opens or closes, then what the browser says of one the page has open
        const toggled = (isOpen: boolean) =>
          Effect.andThen(
            play.fire(fold('Matériel'), 'toggle', { open: isOpen }),
            play.fire(fold('Emploi du temps'), 'toggle', { open: true })
          )
        yield* toggled(true)
        yield* play.expect(held).toBeAbsent()
        tracker.state.after = 1000
        yield* play.click(button('Garder'))
        // Pressed again, it changes nothing
        yield* play.click(button('Garder'))
        yield* play.expect(mat).toExist()
        yield* toggled(false)
        yield* play.expect(held).toHaveCount(1)
        yield* toggled(true)
        // Erased from another device
        tracker.state.facts = [...KEPT, BREAK]
        yield* TestClock.adjust('1 second')
        yield* play.expect(mat).toExist()
        yield* toggled(false)
        yield* play.expect(alert).toHaveText(GONE)
        yield* play.expect(tab).toBeFocused()
        yield* play.expect(held).toBeAbsent()
        // The next one, a form opened then left meanwhile
        yield* play.click(button('Garder'))
        yield* follow(play, link('Ajouter'))
        yield* back
        yield* play.expect(heading('Par thème')).toExist()
        yield* toggled(true)
        yield* play.expect(held).toHaveCount(1)
        yield* TestClock.adjust('1 second')
        yield* toggled(true)
        yield* play.expect(said).toHaveText('Information gardée dans « Emploi du temps ».')
        yield* play.expect(said).toBeFocused()
        // A form closed with its fact, its refusal said on the list
        yield* follow(play, link(`Modifier «\u00A0${OFFICE.text}\u00A0»`))
        tracker.state.facts = [FRIDAY, MAT]
        yield* play.click(button('Enregistrer'))
        yield* TestClock.adjust('1 second')
        yield* play.expect(mat).toExist()
        yield* toggled(false)
        yield* play.expect(alert).toHaveText(GONE)
      }).pipe(over(layer))
    }
  )

  // What is sent with the list shown: « Garder », or a form then left
  const adding = (play: Playing) =>
    Effect.gen(function* () {
      yield* follow(play, more)
      yield* play.type(field, 'Je cours le matin.')
      yield* play.click(button('Ajouter'))
    })
  const keeping = { send: (play: Playing) => play.click(button('Garder')), holding: 1 }
  const leaving = { send: (play: Playing) => Effect.andThen(adding(play), back), holding: 0 }

  test.effect.each([
    { list: 'the themes, two proposals', facts: [...KEPT, HOB, BREAK], ...keeping },
    { list: 'the themes, one proposal', facts: [...KEPT, HOB], ...keeping },
    { list: 'the themes alone', facts: KEPT, ...leaving },
    { list: 'nothing kept, two proposals', facts: [HOB, BREAK], ...keeping },
    { list: 'nothing kept, one proposal', facts: [HOB], ...keeping },
    { list: 'nothing at all', facts: [], ...leaving },
  ])(
    '$list: the page stays whole, whatever is sent, refused or done',
    ({ facts, send, holding }) => {
      const { tracker, layer } = appAt(LIST, facts)
      return Effect.gen(function* () {
        const play = yield* open
        yield* play.expect(more).toExist()
        const shown = shownIn(play)
        tracker.state.after = 1000
        tracker.state.cut = true
        yield* send(play)
        yield* play.expect(more).toExist()
        yield* play.expect(held).toHaveCount(holding)
        assert.deepStrictEqual(shownIn(play), shown)
        // A form opened then left
        yield* follow(play, more)
        yield* back
        yield* play.expect(more).toBeFocused()
        yield* play.expect(held).toHaveCount(holding)
        assert.deepStrictEqual(shownIn(play), shown)
        yield* TestClock.adjust('1 second')
        yield* play.expect(refused).toHaveCount(1)
        assert.deepStrictEqual(shownIn(play), shown)
        // One added, then erased
        tracker.state.cut = false
        yield* adding(play)
        yield* TestClock.adjust('1 second')
        yield* play.expect(said).toExist()
        yield* follow(play, link('Effacer «\u00A0Je cours le matin.\u00A0»'))
        yield* play.click(button('Effacer'))
        yield* TestClock.adjust('1 second')
        yield* play.expect(said).toHaveText('Information effacée.')
        assert.deepStrictEqual(shownIn(play), shown)
      }).pipe(over(layer))
    }
  )

  test.effect('a refusal takes the focus to the tab only when what was pressed is gone', () => {
    const { tracker, layer } = appAt(LIST, [...KEPT, HOB, BREAK])
    return Effect.gen(function* () {
      const play = yield* open
      // As many as can be kept: the proposal stays, and may be kept once one is erased
      const full = Arr.makeBy(40, (at) => ({
        ...OFFICE,
        id: instantOf(100 + at),
        text: `Une information, la ${at}e.`,
      }))
      tracker.state.facts = [...full, HOB, BREAK]
      yield* play.click(button('Garder'))
      yield* play.expect(alert).toHaveText(/^Tu gardes déjà 40 informations/u)
      yield* play.expect(sheet).toHaveText(/Matériel · 15 nov\./u)
      yield* play.expect(button('Garder')).toBeFocused()
      // Gone, and the next one in its place: pressed again, « Garder » would keep one nobody read
      tracker.state.facts = [...KEPT, BREAK]
      yield* play.click(button('Garder'))
      yield* play.expect(alert).toHaveText(GONE)
      yield* play.expect(sheet).toHaveText(/Emploi du temps · 16 nov\./u)
      yield* play.expect(tab).toBeFocused()
      // A form left while it is sent
      const pencil = link(`Modifier «\u00A0${OFFICE.text}\u00A0»`)
      tracker.state.after = 1000
      yield* follow(play, pencil)
      yield* play.click(button('Enregistrer'))
      yield* back
      yield* play.expect(pencil).toBeFocused()
      tracker.state.facts = [FRIDAY]
      yield* TestClock.adjust('1 second')
      yield* play.expect(alert).toHaveText(GONE)
      yield* play.expect(tab).toBeFocused()
    }).pipe(over(layer))
  })

  // All but a new one
  test.effect.each(Arr.drop(FORMS, 1))(
    '« $title » closes once its fact is gone: why is said on the list, the focus on the tab',
    ({ opener, sends, fill }) => {
      const { tracker, layer } = appAt(LIST, [...KEPT, HOB])
      return Effect.gen(function* () {
        const play = yield* open
        yield* play.fire(fold('Matériel'), 'toggle', { open: true })
        yield* follow(play, opener)
        yield* fill(play)
        const typed = typedIn(play)
        // Erased from another device, and the page a second to read it
        tracker.state.facts = [OFFICE]
        tracker.state.reading = 1000
        yield* play.click(button(sends))
        yield* play.expect(alert).toHaveText(GONE)
        assert.deepStrictEqual(typedIn(play), typed)
        yield* TestClock.adjust('1 second')
        yield* play.expect(heading('Par thème')).toExist()
        yield* play.expect(alert).toHaveText(GONE)
        yield* play.expect(tab).toBeFocused()
      }).pipe(over(layer))
    }
  )

  test.effect('says what was done to a fact, and opens its theme, as the server has them', () => {
    const { tracker, layer } = appAt(LIST, [...KEPT, HOB, BREAK])
    return Effect.gen(function* () {
      const play = yield* open
      yield* play.expect(sheet).toHaveText(/Matériel · 15 nov\./u)
      // Kept from another device meanwhile, under another theme: the page's copy is older
      const moved = {
        ...HOB,
        category: 'nutrition',
        added_on: '2026-11-17',
        confirmed: true,
      } as const
      tracker.state.facts = [...KEPT, BREAK, moved]
      yield* play.click(button('Garder'))
      yield* play.expect(said).toHaveText('Information gardée dans « Alimentation ».')
      yield* play.expect(link(`Modifier «\u00A0${HOB.text}\u00A0»`)).toExist()
      yield* play.expect(link(`Modifier «\u00A0${MAT.text}\u00A0»`)).toBeAbsent()
      yield* follow(play, Locator.inside(sheet, link('Effacer')))
      tracker.state.facts = [...KEPT, { ...BREAK, added_on: '2026-11-17', confirmed: true }]
      yield* play.click(button('Effacer'))
      yield* play.expect(said).toHaveText('Information effacée.')
    }).pipe(over(layer))
  })

  test.effect.each(FORMS)(
    '« $title » sends its fact, then gives its entry to the list, which says so, its theme open',
    ({ opener, sends, fill, call, id, words, did, line, lines }) => {
      const { tracker, layer } = appAt(LIST, [...KEPT, HOB])
      return Effect.gen(function* () {
        const play = yield* open
        const router = yield* Router.Router
        yield* play.fire(fold('Matériel'), 'toggle', { open: true })
        yield* follow(play, opener)
        const { index } = router.location()
        yield* fill(play)
        yield* play.click(button(sends))
        yield* play.expect(said).toHaveText(did)
        yield* play.expect(said).toBeFocused()
        yield* play.expect(line).toExist()
        yield* play.expect(pencils).toHaveCount(lines)
        assert.strictEqual(yield* urlNow, LIST)
        assert.strictEqual(router.location().index, index)
        assert.deepStrictEqual(tracker.called, [[call, { id, ...words }]])
      }).pipe(over(layer))
    }
  )

  test.effect(
    'a new one is empty, on the first of all the themes, four lines, an example, 300 characters',
    () =>
      Effect.gen(function* () {
        const play = yield* open
        assert.deepStrictEqual(typedIn(play), ['schedule', ''])
        yield* play.expect(field).toHaveAttributes({
          rows: '4',
          maxlength: '300',
          placeholder: 'Par exemple, je travaille chez moi le vendredi.',
        })
        assert.deepStrictEqual(
          Arr.map(play.root.all(Locator.inside(theme, Locator.tag('option'))), (option) => [
            option._tag === 'Element' && option.attrs['value'],
            Locator.textOf(option),
          ]),
          Arr.map(THEMES, ({ category, name }) => [category, name])
        )
      }).pipe(over(appAt(`${LIST}?form=add`, KEPT).layer))
  )

  test.effect('Back closes a form and returns the focus, Forward opens it on the words kept', () =>
    Effect.gen(function* () {
      const play = yield* open
      const router = yield* Router.Router
      const pencil = link(`Modifier «\u00A0${FRIDAY.text}\u00A0»`)
      yield* follow(play, pencil)
      assert.strictEqual(yield* urlNow, `${LIST}?form=edit&id=${encodeURIComponent(FRIDAY.id)}`)
      yield* play.expect(field).toBeFocused()
      yield* WRITING.fill(play)
      yield* back
      assert.strictEqual(yield* urlNow, LIST)
      yield* play.expect(pencil).toBeFocused()
      yield* router.forward
      yield* play.expect(field).toBeFocused()
      assert.deepStrictEqual(typedIn(play), ['schedule', FRIDAY.text])
    }).pipe(over(appAt(LIST, KEPT).layer))
  )

  // Those with words
  test.effect.each(Arr.take(FORMS, 3))(
    '« $title » says why it is not saved, for that try alone, and keeps what was typed',
    ({ opener, sends }) => {
      const { tracker, layer } = appAt(LIST, [...KEPT, HOB])
      return Effect.gen(function* () {
        const play = yield* open
        yield* play.fire(fold('Matériel'), 'toggle', { open: true })
        yield* follow(play, opener)
        // Empty or blank, nothing is wrong before it is sent
        yield* play.expect(wrong).toBeAbsent()
        yield* play.change(theme, 'training')
        yield* play.type(field, '  ')
        yield* play.expect(wrong).toBeAbsent()
        yield* play.click(button(sends))
        yield* play.expect(alert).toHaveText('Écris une information avant de l’enregistrer.')
        yield* play.expect(field).toHaveAttribute('aria-invalid', 'true')
        yield* play.expect(field).toBeFocused()
        assert.deepStrictEqual(typedIn(play), ['training', '  '])
        assert.lengthOf(tracker.called, 0)
        const again = Str.toUpperCase(OFFICE.text)
        yield* play.type(field, again)
        yield* play.expect(alert).toBeAbsent()
        yield* play.change(theme, 'goals')
        yield* play.click(button(sends))
        yield* play.expect(alert).toHaveText('Cette information est déjà dans ta mémoire.')
        yield* play.expect(main).toHaveText(/32 \/ 300/u)
        assert.deepStrictEqual(typedIn(play), ['goals', again])
        yield* play.type(field, 'Je cours le matin.')
        yield* play.expect(alert).toBeAbsent()
        // The themes behind it too
        yield* play.click(button('Annuler'))
        yield* play.expect(link(`Modifier «\u00A0${MAT.text}\u00A0»`)).toExist()
      }).pipe(over(layer))
    }
  )

  test.effect('says why beside what was pressed, which may be pressed again', () => {
    const { tracker, layer } = appAt(LIST, [...KEPT, HOB, BREAK])
    return Effect.gen(function* () {
      const play = yield* open
      tracker.state.cut = true
      // Over the sheet, which may be gone
      yield* play.click(button('Garder'))
      yield* play
        .expect(main)
        .toHaveText(/À mon sujet.*Le serveur ne répond pas\..*Proposition de Claude/su)
      yield* play.expect(held).toBeAbsent()
      tracker.state.cut = false
      yield* play.click(button('Garder'))
      yield* play.expect(said).toHaveText('Information gardée dans « Matériel ».')
      // Over the buttons of a form, its words not at fault
      yield* follow(play, link('Ajouter'))
      tracker.state.cut = true
      yield* play.type(field, 'Je cours le matin.')
      yield* play.click(button('Ajouter'))
      yield* play
        .expect(main)
        .toHaveText(/dans ses réponses\..*Le serveur ne répond pas\..*Annuler/su)
      tracker.state.cut = false
      yield* play.click(button('Ajouter'))
      yield* play.expect(said).toHaveText('Information ajoutée dans « Emploi du temps ».')
      // And over those of the question
      yield* follow(play, Locator.inside(sheet, link('Effacer')))
      tracker.state.cut = true
      yield* play.click(button('Effacer'))
      yield* play
        .expect(main)
        .toHaveText(/à ta mémoire\..*Le serveur ne répond pas\..*Annuler.*Effacer/su)
      tracker.state.cut = false
      yield* play.click(button('Effacer'))
      yield* play.expect(said).toHaveText('Proposition effacée.')
    }).pipe(over(layer))
  })

  test.effect('holds its buttons until the list shows what is done, then says it', () => {
    const { tracker, layer } = appAt(LIST, [...KEPT, HOB, BREAK])
    return Effect.gen(function* () {
      const play = yield* open
      tracker.state.reading = 1000
      yield* play.click(button('Garder'))
      yield* play.expect(held).toHaveCount(1)
      yield* TestClock.adjust('1 second')
      yield* play.expect(said).toHaveText('Information gardée dans « Matériel ».')
      // The next one is free
      yield* play.expect(held).toBeAbsent()
      yield* follow(play, link('Ajouter'))
      yield* play.type(field, 'Je cours le matin.')
      yield* play.click(button('Ajouter'))
      yield* play.expect(held).toHaveCount(4)
      yield* TestClock.adjust('1 second')
      yield* play.expect(said).toHaveText('Information ajoutée dans « Emploi du temps ».')
      yield* follow(play, link('Effacer «\u00A0Je cours le matin.\u00A0»'))
      yield* play.click(button('Effacer'))
      yield* play.expect(held).toHaveCount(2)
      yield* TestClock.adjust('1 second')
      yield* play.expect(said).toHaveText('Information effacée.')
    }).pipe(over(layer))
  })

  // « Rappels » shown, then Back: as it was, but for a write, which went with the page
  const returned = (play: Playing) =>
    Effect.gen(function* () {
      const shown = shownIn(play)
      yield* goTo('/memoire')
      yield* play.expect(reminders).toExist()
      yield* back
      yield* play.expect(reminders).toBeAbsent()
      yield* play.expect(held).toBeAbsent()
      yield* play.expect(refused).toBeAbsent()
      yield* play.expect(said).toBeAbsent()
      assert.deepStrictEqual(shownIn(play), shown)
    })

  test.effect('comes back from another page as it was, with nothing under way nor said', () => {
    const { tracker, layer } = appAt(LIST, [...KEPT, HOB])
    return Effect.gen(function* () {
      const play = yield* open
      yield* play.fire(fold('Matériel'), 'toggle', { open: true })
      yield* play.expect(pencils).toHaveCount(3)
      tracker.state.after = 1000
      tracker.state.cut = true
      yield* play.click(button('Garder'))
      yield* play.expect(held).toHaveCount(1)
      yield* returned(play)
      // A form left while it is sent
      yield* adding(play)
      yield* back
      yield* play.expect(held).toHaveCount(1)
      yield* returned(play)
      yield* play.click(button('Garder'))
      yield* TestClock.adjust('1 second')
      yield* play.expect(refused).toHaveCount(1)
      yield* returned(play)
      tracker.state.cut = false
      yield* play.click(button('Garder'))
      yield* TestClock.adjust('1 second')
      yield* play.expect(said).toHaveText('Information gardée dans « Matériel ».')
      yield* returned(play)
    }).pipe(over(layer))
  })

  test.effect.each(FORMS)(
    '« $title » comes back from another page as it was, with nothing under way nor said',
    ({ opener, sends, controls, fill }) => {
      const { tracker, layer } = appAt(LIST, [...KEPT, HOB])
      return Effect.gen(function* () {
        const play = yield* open
        yield* play.fire(fold('Matériel'), 'toggle', { open: true })
        tracker.state.after = 1000
        tracker.state.cut = true
        // « Garder » under way
        yield* play.click(button('Garder'))
        yield* follow(play, opener)
        yield* fill(play)
        yield* play.expect(held).toHaveCount(2)
        yield* returned(play)
        yield* play.click(button(sends))
        yield* play.expect(held).toHaveCount(controls)
        yield* returned(play)
        yield* play.click(button(sends))
        yield* TestClock.adjust('1 second')
        yield* play.expect(refused).toHaveCount(1)
        yield* returned(play)
        // The themes behind it too
        yield* play.click(button('Annuler'))
        yield* play.expect(link(`Modifier «\u00A0${MAT.text}\u00A0»`)).toExist()
      }).pipe(over(layer))
    }
  )

  // « Rappels » pressed, then Back while it still loads: nothing has changed
  const calls = { Memory: () => Effect.never }
  const turned = (play: Playing) =>
    Effect.gen(function* () {
      const pressed = inMain(link('Rappels'))
      const all = () => [
        ...shownIn(play),
        Locator.textOf(play.root.get(main)),
        play.root.all(held).length,
      ]
      const before = all()
      yield* play.focus(pressed)
      yield* goTo('/memoire')
      yield* play.expect(reminders).toBeAbsent()
      yield* back
      yield* play.expect(pressed).toBeFocused()
      assert.deepStrictEqual(all(), before)
    })

  test.effect('goes on as it was when Back comes before the other page shows', () => {
    const { tracker, layer } = appAt(LIST, [...KEPT, HOB], { calls })
    return Effect.gen(function* () {
      const play = yield* open
      yield* play.fire(fold('Matériel'), 'toggle', { open: true })
      yield* play.expect(link(`Modifier «\u00A0${MAT.text}\u00A0»`)).toExist()
      yield* turned(play)
      tracker.state.after = 1000
      tracker.state.cut = true
      yield* play.click(button('Garder'))
      yield* play.expect(held).toHaveCount(1)
      yield* turned(play)
      yield* TestClock.adjust('1 second')
      yield* play.expect(refused).toHaveCount(1)
      yield* turned(play)
      // A form left while it is sent
      tracker.state.cut = false
      yield* follow(play, link('Ajouter'))
      yield* play.change(theme, 'training')
      yield* play.type(field, 'Je cours le matin.')
      yield* play.click(button('Ajouter'))
      yield* back
      yield* play.expect(link('Ajouter')).toBeFocused()
      yield* play.expect(held).toHaveCount(1)
      yield* turned(play)
      yield* TestClock.adjust('1 second')
      yield* play.expect(said).toHaveText('Information ajoutée dans « Entraînement ».')
      yield* turned(play)
      assert.strictEqual(yield* urlNow, LIST)
    }).pipe(over(layer))
  })

  test.effect.each(FORMS)(
    '« $title » goes on when Back comes before another page shows, or the list says what it did',
    ({ opener, sends, controls, fill, did, line }) => {
      const { tracker, layer } = appAt(LIST, [...KEPT, HOB], { calls })
      return Effect.gen(function* () {
        const play = yield* open
        const router = yield* Router.Router
        yield* play.fire(fold('Matériel'), 'toggle', { open: true })
        tracker.state.after = 500
        tracker.state.cut = true
        // « Garder » under way, then refused
        yield* play.click(button('Garder'))
        yield* follow(play, opener)
        yield* fill(play)
        yield* play.expect(held).toHaveCount(2)
        yield* turned(play)
        yield* TestClock.adjust('500 millis')
        yield* play.expect(held).toBeAbsent()
        yield* turned(play)
        const typed = typedIn(play)
        yield* play.click(button(sends))
        yield* play.expect(held).toHaveCount(controls)
        yield* turned(play)
        yield* TestClock.adjust('500 millis')
        yield* play.expect(refused).toHaveCount(1)
        yield* turned(play)
        // The themes behind it too, seen once it is left
        yield* play.click(button('Annuler'))
        yield* play.expect(link(`Modifier «\u00A0${MAT.text}\u00A0»`)).toExist()
        // Answered, then done while the other page loads
        yield* follow(play, opener)
        const { index } = router.location()
        yield* fill(play)
        tracker.state.cut = false
        tracker.state.reading = 500
        yield* play.click(button(sends))
        yield* TestClock.adjust('500 millis')
        yield* play.expect(held).toHaveCount(controls)
        yield* turned(play)
        yield* goTo('/memoire')
        yield* TestClock.adjust('500 millis')
        yield* play.expect(said).toHaveText(did)
        yield* play.expect(held).toBeAbsent()
        yield* play.expect(wrong).toBeAbsent()
        assert.deepStrictEqual(typedIn(play), typed)
        yield* back
        yield* play.expect(line).toExist()
        yield* play.expect(said).toHaveText(did)
        yield* play.expect(said).toBeFocused()
        assert.strictEqual(yield* urlNow, LIST)
        assert.strictEqual(router.location().index, index)
      }).pipe(over(layer))
    }
  )

  test.effect.each(FORMS)(
    '« $title » done while another page loads stays whole, and says what it did',
    ({ opener, sends, controls, fill, did }) => {
      const { tracker, layer } = appAt(LIST, [...KEPT, HOB], { calls })
      return Effect.gen(function* () {
        const play = yield* open
        yield* play.fire(fold('Matériel'), 'toggle', { open: true })
        yield* follow(play, opener)
        yield* fill(play)
        yield* play.expect(held).toBeAbsent()
        const shown = shownIn(play)
        // A write waits ten seconds for the page to read again: its fact is there still
        tracker.state.reading = 11_000
        yield* play.click(button(sends))
        yield* play.expect(held).toHaveCount(controls)
        yield* TestClock.adjust('9500 millis')
        yield* goTo('/memoire')
        yield* TestClock.adjust('500 millis')
        yield* play.expect(said).toHaveText(did)
        yield* play.expect(held).toBeAbsent()
        assert.deepStrictEqual(shownIn(play), shown)
      }).pipe(over(layer))
    }
  )

  // Each way a form may be left before the page gives its entry to the list, and how it is come back to
  const loading = { to: reminders, by: 'back' } as const
  const within = { to: heading('Par thème'), reading: 0 } as const
  test.effect.each(
    Arr.flatMap(
      [
        {
          when: 'done while another page loads',
          steps: ['send', 'leave'],
          reading: 0,
          ...loading,
        },
        {
          when: 'done, the list not read again',
          steps: ['send', 'leave'],
          reading: 2000,
          ...loading,
        },
        {
          when: 'sent once another page is asked for',
          steps: ['leave', 'send'],
          reading: 0,
          ...loading,
        },
        {
          when: 'sent, come back to, then left again',
          steps: ['send', 'leave', 'back', 'leave'],
          reading: 2000,
          ...loading,
        },
        { when: 'done once left by its tab', steps: ['send', 'list'], by: 'back', ...within },
        { when: 'done once left by Back', steps: ['send', 'back'], by: 'forward', ...within },
      ] as const,
      (way) => Arr.map(FORMS, (form) => ({ ...way, ...form }))
    )
  )(
    '« $title » $when: come back to, its entry shows the list, never the form again',
    ({ steps, reading, to, by, opener, sends, fill }) => {
      const { tracker, layer } = appAt(LIST, [...KEPT, HOB], { calls })
      return Effect.gen(function* () {
        const play = yield* open
        const router = yield* Router.Router
        yield* play.fire(fold('Matériel'), 'toggle', { open: true })
        yield* follow(play, opener)
        const { index } = router.location()
        yield* fill(play)
        tracker.state.after = 500
        tracker.state.reading = reading
        const does = {
          send: play.click(button(sends)),
          leave: goTo('/memoire'),
          list: goTo(LIST),
          back,
        }
        yield* Effect.forEach(steps, (step) => does[step])
        yield* TestClock.adjust('1 second')
        yield* play.expect(to).toExist()
        const before = play.root.frames().length
        yield* router[by]
        // The facts may still be read
        yield* TestClock.adjust('1 second')
        yield* play.expect(heading('Par thème')).toExist()
        // Nor for a moment
        assert.notInclude(
          Arr.join(Arr.drop(play.root.frames(), before), ''),
          'Tu choisis ce que le coach peut retenir.'
        )
        yield* play.expect(said).toBeAbsent()
        yield* play.expect(held).toBeAbsent()
        assert.strictEqual(yield* urlNow, LIST)
        assert.strictEqual(router.location().index, index)
        assert.lengthOf(tracker.called, 1)
      }).pipe(over(layer))
    }
  )

  test.effect(
    'forms done one after the other each give their entry to the list, an hour later',
    () => {
      const { tracker, layer } = appAt(LIST, KEPT)
      return Effect.gen(function* () {
        const play = yield* open
        const adds = (text: string) =>
          Effect.gen(function* () {
            yield* follow(play, more)
            yield* play.type(field, text)
            yield* play.click(button('Ajouter'))
          })
        yield* adds('Je cours le matin.')
        yield* play.expect(said).toExist()
        // Two more, their page gone before it reads again: in the entry of the first, then in one of its own
        yield* back
        yield* play.expect(more).toExist()
        tracker.state.reading = 1000
        yield* Effect.forEach(['Je lis le soir.', 'Je marche à midi.'], (text) =>
          Effect.gen(function* () {
            yield* adds(text)
            yield* goTo('/memoire')
            yield* play.expect(reminders).toExist()
            yield* goTo(LIST)
            yield* TestClock.adjust('1 hour')
          })
        )
        const urls = yield* Effect.forEach(Arr.range(1, 5), () =>
          Effect.gen(function* () {
            yield* back
            yield* TestClock.adjust('1 second')
            return yield* urlNow
          })
        )
        assert.deepStrictEqual(urls, ['/memoire', LIST, LIST, '/memoire', LIST])
      }).pipe(over(layer))
    }
  )

  test.effect.each(FORMS)(
    '« $title » is found again as it was, whatever form was done before it',
    ({ title, opener, fill }) => {
      const { tracker, layer } = appAt(LIST, [...KEPT, HOB])
      return Effect.gen(function* () {
        const play = yield* open
        const router = yield* Router.Router
        const adds = (text: string) =>
          Effect.gen(function* () {
            yield* follow(play, more)
            yield* play.type(field, text)
            yield* play.click(button('Ajouter'))
          })
        // Added too, but its page went before it read again
        const leaves = (text: string) =>
          Effect.gen(function* () {
            yield* adds(text)
            yield* goTo('/memoire')
            yield* play.expect(reminders).toExist()
          })
        const filled = Effect.gen(function* () {
          yield* TestClock.adjust('1 second')
          yield* play.fire(fold('Matériel'), 'toggle', { open: true })
          yield* follow(play, opener)
          yield* fill(play)
          yield* play.expect(heading(title)).toExist()
        })
        // In the entry of one done, which the list had
        yield* adds('Je cours le matin.')
        yield* play.expect(said).toExist()
        yield* back
        yield* filled
        yield* returned(play)
        yield* play.click(button('Annuler'))
        // In that of one left while it is sent
        tracker.state.after = 2000
        yield* adds('Je lis le soir.')
        yield* back
        yield* filled
        yield* TestClock.adjust('1 second')
        yield* play.expect(held).toBeAbsent()
        yield* returned(play)
        yield* play.click(button('Annuler'))
        // After one that the list has not: it has its entry once come back to, all the same
        tracker.state.after = 0
        tracker.state.reading = 1000
        const index = router.location().index + 1
        yield* leaves('Je marche à midi.')
        yield* goTo(LIST)
        yield* filled
        yield* returned(play)
        yield* Effect.forEach(Arr.range(1, 3), () => Effect.andThen(back, TestHost.settle))
        yield* play.expect(heading('Par thème')).toExist()
        assert.deepStrictEqual([router.location().index, yield* urlNow], [index, LIST])
        // Over one that the list has not
        yield* leaves('Je dors tôt.')
        yield* router.retry({ _tag: 'Go', index })
        yield* filled
        yield* returned(play)
      }).pipe(over(layer))
    }
  )

  // Those with words
  test.effect.each(
    Arr.flatMap(['Forward', 'a jump from the same one opened since'] as const, (by) =>
      Arr.map(Arr.take(FORMS, 3), (form) => ({ by, ...form }))
    )
  )(
    '« $title » opened again by $by while it is sent keeps what is typed then',
    ({ by, opener, sends, fill }) => {
      const { tracker, layer } = appAt(LIST, [...KEPT, HOB])
      return Effect.gen(function* () {
        const play = yield* open
        const router = yield* Router.Router
        yield* play.fire(fold('Matériel'), 'toggle', { open: true })
        yield* follow(play, opener)
        const { index } = router.location()
        yield* fill(play)
        tracker.state.after = 1000
        yield* play.click(button(sends))
        yield* by === 'Forward' ? back : goTo(LIST)
        yield* play.expect(heading('Par thème')).toExist()
        if (by !== 'Forward') {
          yield* follow(play, opener)
        }
        yield* router.retry({ _tag: 'Go', index })
        yield* play.expect(field).toBeFocused()
        yield* play.type(field, 'Je lis le soir.')
        const typed = typedIn(play)
        yield* TestClock.adjust('1 second')
        yield* play.expect(held).toBeAbsent()
        assert.deepStrictEqual(typedIn(play), typed)
        yield* returned(play)
      }).pipe(over(layer))
    }
  )

  test.effect('opens a form by its address, its own words, or the list: no such fact or form', () =>
    Effect.gen(function* () {
      const play = yield* open
      assert.deepStrictEqual(typedIn(play), ['nutrition', BATCH.text])
      // Where the browser puts the focus as the page comes
      yield* play.expect(field).toHaveAttribute('autofocus', '')
      // From one to another, nothing of what was typed
      yield* WRITING.fill(play)
      yield* goTo(`${LIST}?form=edit&id=${encodeURIComponent(HOB.id)}`)
      yield* play.expect(heading('Modifier la proposition')).toExist()
      assert.deepStrictEqual(typedIn(play), ['equipment', HOB.text])
      yield* WRITING.fill(play)
      yield* goTo(`${LIST}?form=add`)
      yield* play.expect(heading('Ajouter une information')).toExist()
      assert.deepStrictEqual(typedIn(play), ['schedule', ''])
      yield* goTo(`${LIST}?form=erase&id=${encodeURIComponent(BATCH.id)}`)
      yield* play.expect(button('Annuler')).toHaveAttribute('autofocus', '')
      yield* goTo(`${LIST}?form=other&id=${encodeURIComponent(BATCH.id)}`)
      yield* play.expect(heading('Par thème')).toExist()
      yield* goTo(`${LIST}?form=erase&id=2020-01-01T00:00:00.000Z`)
      yield* play.expect(heading('Par thème')).toExist()
      yield* goTo(`${LIST}?form=edit`)
      yield* play.expect(heading('Par thème')).toExist()
    }).pipe(
      over(appAt(`${LIST}?form=edit&id=${encodeURIComponent(BATCH.id)}`, [...KEPT, HOB]).layer)
    )
  )

  test.effect('without anything, or with a proposal alone', () =>
    Effect.gen(function* () {
      const play = yield* open.pipe(over(appAt(LIST, []).layer))
      yield* play.expect(lead).toHaveText('Que veux-tu que le coach garde en tête ?')
      yield* play
        .expect(main)
        .toHaveText(
          /Rappels.*À mon sujet.*À mon sujet.*Rien en mémoire pour l’instant.*Tu peux préciser tes horaires, le matériel que tu as chez toi ou ce qui t’aide à tenir une habitude\..*Ajouter une information/su
        )
      const alone = yield* open.pipe(over(appAt(LIST, [HOB]).layer))
      yield* alone.expect(lead).toHaveText('Il te reste une proposition de Claude à relire.')
      yield* alone.expect(main).toHaveText(/Garder.*Rien en mémoire.*Ajouter une information/su)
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

  // What a page gives itself is built after it is drawn once the browser has no time left: « Chargement… » first,
  // its facts there though
  test.effect('shows in one go from another page, however busy the browser', () => {
    const { layer } = appAt('/memoire', KEPT)
    return Effect.gen(function* () {
      // Never closed: as short of time, it would not end
      const play = yield* Scope.provide(open, yield* Scope.make())
      yield* play.expect(reminders).toExist()
      const before = play.root.frames().length
      yield* goTo(LIST)
      yield* play.expect(heading('Par thème')).toExist()
      assert.lengthOf(Arr.drop(play.root.frames(), before), 1)
    }).pipe(Effect.provideService(Scheduler.MaxOpsBeforeYield, 5), over(layer))
  })

  test.effect('has its title and its tabs, loaded or not, and says when it does not load', () => {
    const Profile = () =>
      Effect.delay(Effect.fail(new Refused({ status: 500, message: 'Indisponible.' })), '1 second')
    return Effect.gen(function* () {
      const play = yield* open
      yield* play.expect(main).toHaveText(/^Mémoire.*Rappels.*À mon sujet.*Chargement…$/su)
      yield* TestClock.adjust('1 second')
      yield* play.expect(alert).toHaveText('Ce que le coach sait de toi ne se charge pas.')
      yield* play.expect(main).toHaveText(/^Mémoire.*Rappels.*À mon sujet.*Ce que le coach sait/su)
      yield* play.expect(heading('Mémoire')).toExist()
      yield* play.expect(inMain(link('Rappels'))).toHaveAttribute('href', '/memoire')
      yield* play.expect(inMain(link('À mon sujet'))).toHaveAttribute('aria-current', 'page')
    }).pipe(over(appAt(LIST, KEPT, { calls: { Profile } }).layer))
  })

  test.effect(
    'reads again once back in front, the focus on the same line, and keeps what it has when that fails',
    () => {
      const { tracker, layer } = appAt(LIST, [BATCH, MAT])
      // Out of sight for as long as what it read is good
      const again = Effect.all([
        TestHost.setVisible(false),
        TestClock.adjust('1 minute'),
        TestHost.setVisible(true),
      ])
      return Effect.gen(function* () {
        const play = yield* open
        const pencil = link(`Modifier «\u00A0${MAT.text}\u00A0»`)
        yield* play.fire(fold('Alimentation'), 'toggle', { open: true })
        yield* play.focus(pencil)
        // A line, a theme and a proposal, each above it
        tracker.state.facts = [BATCH, MAT, FRIDAY, { ...OFFICE, category: 'equipment' }, HOB]
        yield* again
        yield* play.expect(sheet).toHaveText(/Dernière.*J’ai une plaque de cuisson\./su)
        // One more goes behind the one being read
        tracker.state.facts = [...tracker.state.facts, BREAK]
        yield* again
        yield* play.expect(sheet).toHaveText(/2 à lire.*J’ai une plaque de cuisson\./su)
        tracker.state.cut = true
        yield* again
        yield* play.expect(alert).toHaveText('Pas à jour, la dernière lecture a échoué.')
        yield* play.expect(heading('Mémoire')).toHaveCount(1)
        yield* play.expect(sheet).toHaveText(/2 à lire/u)
        yield* play.expect(pencil).toBeFocused()
      }).pipe(over(layer))
    }
  )

  test.effect.each(FORMS)(
    '« $title » says what it is for, between the tabs and what the coach uses',
    ({ says, opener }) =>
      Effect.gen(function* () {
        const play = yield* open
        yield* play.fire(fold('Matériel'), 'toggle', { open: true })
        yield* follow(play, opener)
        yield* play
          .expect(main)
          .toHaveText(
            Arr.join(
              [
                'Mémoire',
                'Tu choisis ce que le coach peut retenir.',
                'Rappels',
                'À mon sujet',
                ...says,
                'Ce que le coach utilise',
                'Tes informations enregistrées peuvent servir à adapter les réponses et les objectifs. Tu peux les modifier ou les effacer à tout moment.',
                'Les propositions en attente restent à part. Les rappels datés ont leur propre onglet.',
              ],
              ''
            )
          )
      }).pipe(over(appAt(LIST, [...KEPT, HOB]).layer))
  )

  test.effect.each(FORMS)(
    '« $title » names the page, takes the focus and gives it back, nothing left from before',
    ({ title, opener, first, fill }) => {
      const { tracker, layer } = appAt(LIST, [...KEPT, HOB, BREAK])
      return Effect.gen(function* () {
        const play = yield* open
        // Its words as it opens; others typed, it is left
        const entered = (waiting: number) =>
          Effect.gen(function* () {
            yield* follow(play, opener)
            yield* play.expect(first).toBeFocused()
            yield* play.expect(held).toHaveCount(waiting)
            yield* play.expect(refused).toBeAbsent()
            yield* play.expect(said).toBeAbsent()
            assert.strictEqual(play.root.head().title, `${title} · Health`)
            const words = typedIn(play)
            yield* fill(play)
            yield* back
            yield* play.expect(opener).toBeFocused()
            yield* play.expect(refused).toBeAbsent()
            return words
          })
        yield* play.click(button('Garder'))
        yield* play.expect(said).toHaveText('Information gardée dans « Matériel ».')
        const words = yield* entered(0)
        tracker.state.after = 1000
        tracker.state.cut = true
        yield* play.click(button('Garder'))
        // Its buttons wait, its fields are its own
        assert.deepStrictEqual(yield* entered(2), words)
        yield* TestClock.adjust('1 second')
        yield* play.expect(refused).toHaveCount(1)
        assert.deepStrictEqual(yield* entered(0), words)
      }).pipe(over(layer))
    }
  )

  test.effect.each(FORMS)(
    '« $title » is held whole while it is sent, as it was once refused, and leaves no entry cancelled',
    ({ opener, sends, controls, fill }) => {
      const { tracker, layer } = appAt(LIST, [...KEPT, HOB])
      return Effect.gen(function* () {
        const play = yield* open
        const router = yield* Router.Router
        yield* play.fire(fold('Matériel'), 'toggle', { open: true })
        yield* follow(play, opener)
        const { index } = router.location()
        yield* fill(play)
        yield* play.expect(held).toBeAbsent()
        const shown = shownIn(play)
        tracker.state.after = 1000
        tracker.state.cut = true
        yield* play.click(button(sends))
        yield* play.expect(held).toHaveCount(controls)
        yield* play.expect(wrong).toBeAbsent()
        yield* play.expect(button(sends)).toBeFocused()
        assert.deepStrictEqual(shownIn(play), shown)
        // Pressed meanwhile, neither does anything
        yield* play.click(button('Annuler'))
        yield* play.expect(button('Annuler')).toBeFocused()
        yield* play.click(button(sends))
        yield* TestClock.adjust('1 second')
        yield* play.expect(refused).toHaveCount(1)
        yield* play.expect(held).toBeAbsent()
        yield* play.expect(wrong).toBeAbsent()
        yield* play.expect(button(sends)).toBeFocused()
        assert.deepStrictEqual(shownIn(play), shown)
        assert.lengthOf(tracker.called, 1)
        // Left, the focus is on what opened it, the themes as they were
        yield* play.click(button('Annuler'))
        yield* play.expect(opener).toBeFocused()
        yield* play.expect(link(`Modifier «\u00A0${MAT.text}\u00A0»`)).toExist()
        yield* play.expect(refused).toBeAbsent()
        yield* play.expect(held).toBeAbsent()
        assert.strictEqual(yield* urlNow, LIST)
        assert.strictEqual(router.location().index, index)
      }).pipe(over(layer))
    }
  )

  test.effect.each(
    Arr.flatMap(
      [
        { end: 'answer', facts: KEPT },
        // Erased from another device
        { end: 'refusal', facts: Arr.filter(KEPT, (fact) => fact !== OFFICE) },
      ],
      (late) => Arr.map(FORMS, (form) => ({ ...late, ...form }))
    )
  )(
    '« $title » waits for the write under way, whose $end leaves it as it is',
    ({ facts, opener, first, sends, fill }) => {
      const { tracker, layer } = appAt(LIST, [...KEPT, HOB])
      return Effect.gen(function* () {
        const play = yield* open
        yield* play.fire(fold('Matériel'), 'toggle', { open: true })
        tracker.state.after = 1000
        yield* follow(play, link(`Modifier «\u00A0${OFFICE.text}\u00A0»`))
        yield* play.change(theme, 'goals')
        yield* play.click(button('Enregistrer'))
        yield* back
        yield* play.expect(heading('Par thème')).toExist()
        yield* follow(play, opener)
        yield* play.expect(wrong).toBeAbsent()
        yield* fill(play)
        yield* play.expect(first).toBeFocused()
        // Its buttons wait, its fields are its own
        yield* play.expect(held).toHaveCount(2)
        const shown = shownIn(play)
        yield* play.click(button('Annuler'))
        yield* play.expect(button('Annuler')).toBeFocused()
        yield* play.click(button(sends))
        tracker.state.facts = [...facts, HOB]
        yield* TestClock.adjust('1 second')
        yield* play.expect(held).toBeAbsent()
        yield* play.expect(alert).toBeAbsent()
        assert.deepStrictEqual(shownIn(play), shown)
        yield* play.expect(button(sends)).toBeFocused()
        assert.lengthOf(tracker.called, 1)
        // The themes too
        yield* play.click(button('Annuler'))
        yield* play.expect(opener).toBeFocused()
        yield* play.expect(link(`Modifier «\u00A0${MAT.text}\u00A0»`)).toExist()
      }).pipe(over(layer))
    }
  )

  test.effect.each(FORMS)(
    '« $title » left while it is sent gives the focus back, and has its end said on the list',
    ({ opener, sends, fill, did, line }) => {
      const { tracker, layer } = appAt(LIST, [...KEPT, HOB])
      return Effect.gen(function* () {
        const play = yield* open
        yield* play.fire(fold('Matériel'), 'toggle', { open: true })
        tracker.state.after = 1000
        const left = Effect.gen(function* () {
          yield* follow(play, opener)
          yield* fill(play)
          yield* play.click(button(sends))
          yield* back
          yield* play.expect(opener).toBeFocused()
          // Nothing else is sent meanwhile
          yield* play.click(button('Garder'))
          yield* TestClock.adjust('1 second')
        })
        tracker.state.cut = true
        yield* left
        yield* play.expect(refused).toHaveCount(1)
        tracker.state.cut = false
        yield* left
        yield* play.expect(said).toHaveText(did)
        yield* play.expect(said).toBeFocused()
        yield* play.expect(line).toExist()
        assert.lengthOf(tracker.called, 2)
      }).pipe(over(layer))
    }
  )

  test.effect('says what was erased though Back, then Forward, came before the answer', () => {
    const { tracker, layer } = appAt(LIST, KEPT)
    return Effect.gen(function* () {
      const play = yield* open
      const router = yield* Router.Router
      tracker.state.after = 1000
      yield* follow(play, link(`Effacer «\u00A0${OFFICE.text}\u00A0»`))
      yield* play.click(button('Effacer'))
      yield* back
      yield* play.expect(heading('Par thème')).toExist()
      yield* router.forward
      yield* play.expect(heading('Effacer cette information ?')).toExist()
      // Its fact is gone, so the list is what is shown, at the question's address
      yield* TestClock.adjust('1 second')
      yield* play.expect(said).toHaveText('Information effacée.')
      assert.strictEqual(yield* urlNow, LIST)
    }).pipe(over(layer))
  })

  test.effect('opens a form from « Ajouter une information », which has the focus back', () =>
    Effect.gen(function* () {
      const play = yield* open
      const first = link('Ajouter une information')
      yield* follow(play, first)
      yield* play.click(button('Annuler'))
      yield* play.expect(first).toBeFocused()
    }).pipe(over(appAt(LIST, []).layer))
  )

  test.effect('has « Dis-moi » name what is kept once a first fact is', () => {
    const box = { about: false }
    const SayBox = () =>
      Effect.sync(() => ({ assistant: true, features: ['memory' as const], about: box.about }))
    const { layer } = appAt(`${LIST}?form=add`, [], { calls: { SayBox } })
    return Effect.gen(function* () {
      const play = yield* open
      const note = Locator.className('ask-sent')
      yield* play.press('/')
      yield* play.type(HtmlLocator.role('textbox', { name: 'Dis-moi' }), 'je peux courir ?')
      yield* play
        .expect(note)
        .toHaveText(/^Ta question, tes séances et ce que tu as noté partent chez Claude\./u)
      yield* play.type(field, 'Je cours le matin.')
      box.about = true
      yield* play.click(button('Ajouter'))
      yield* play.expect(said).toHaveText('Information ajoutée dans « Emploi du temps ».')
      yield* play
        .expect(note)
        .toHaveText(/ce que tu gardes à ton sujet \(santé comprise\) partent chez Claude\./u)
    }).pipe(over(layer))
  })

  test.effect('has the goals say what is kept leaves, once a first fact is', () => {
    const box = { about: false }
    const goals = goalsTrackerOf([WALKING])
    const Goals = () => Effect.map(goals.calls.Goals(), (view) => ({ ...view, about: box.about }))
    const { layer } = appAt('/objectifs', [], { calls: { ...goals.calls, Goals } })
    const note = Locator.className('ask-sent')
    return Effect.gen(function* () {
      const play = yield* open
      yield* play
        .expect(note)
        .toHaveText(
          /^Ton objectif, ses chiffres, ta méthode et celles déjà essayées, avec ton suivi, partent/u
        )
      yield* goTo(`${LIST}?form=add`)
      yield* play.type(field, 'Je cours le matin.')
      box.about = true
      yield* play.click(button('Ajouter'))
      yield* play.expect(said).toHaveText('Information ajoutée dans « Emploi du temps ».')
      yield* goTo('/objectifs')
      yield* play
        .expect(note)
        .toHaveText(/avec ton suivi et ce que tu gardes à ton sujet \(sauf la santé\), partent/u)
    }).pipe(over(layer))
  })
})
