// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Effect, Layer, Array as Arr } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import type { DayView, Moment, Tick } from '../../day/day.ts'
import { DAY, dayInput, food, session } from '../../day/testing.ts'
import type { Situation } from '../../day/testing.ts'
import { dayViewOf } from '../../day/view.ts'
import { FEATURES } from '../../features.ts'
import type { Feature, Home } from '../../features.ts'
import type { Thing } from '../../memory/thing.ts'
import { SlugSchema } from '../../races/slug.ts'
import { GOAL, READ, READING } from '../goals/testing.ts'
import { apiOf } from '../testing.ts'

import { HomePage } from './home-page.ts'

// The home page as a dial on a test host, over a day made by the server's own functions
// (day/view.ts) on Monday 7 December 2026

const thingOf = (n: number, text: string, due: Thing['due']): Thing => ({
  id: instantOf(Date.parse('2026-12-01T08:00:00.000Z') + n),
  text,
  due,
  done: null,
})
const PHYSIO = thingOf(1, 'Appeler le kiné', { day: DAY, clock: '18:00' })

const moment = (over: Partial<Moment> & Pick<Moment, 'id'>): Moment => ({
  kind: 'thing',
  clock: null,
  state: 'ahead',
  minutes: null,
  place: 'day',
  sport: null,
  title: over.id,
  detail: null,
  href: null,
  tick: null,
  ...over,
})

// An action of a goal, to tick today
const READING_TODAY = moment({
  id: 'action reading',
  kind: 'action',
  place: 'ahead',
  title: 'Lire dix pages',
  detail: 'avant de dormir',
  tick: { of: 'action', goal: GOAL, action: READ, dose: null },
})

const dayOf = (situation: Partial<Situation> = {}): DayView =>
  dayViewOf(
    dayInput({
      clock: '10:00',
      planned: [session('Footing 45’', { minutes: 45 })],
      things: [PHYSIO],
      ...situation,
    })
  )

const DAY_VIEW: DayView = (() => {
  const view = dayOf()
  return { ...view, anytime: [...view.anytime, READING_TODAY] }
})()

type Calls = NonNullable<Parameters<typeof apiOf>[0]>

// The day behind the page, and the ticks it is sent: each moves its moment, as the server's next
// read would; `refuse`: the writes fail as the server says, `slow`: they take a second
const homeOf = (
  first: DayView,
  options: {
    readonly features?: ReadonlyArray<Feature>
    readonly home?: Home
    readonly refuse?: boolean
    readonly slow?: boolean
    readonly calls?: Calls
  } = {}
) => {
  let view = first
  const called: Array<readonly [string, unknown]> = []
  const settle = (match: (tick: Tick) => boolean, done: boolean) => {
    const set = (one: Moment): Moment =>
      one.tick !== null && match(one.tick) ? { ...one, state: done ? 'done' : 'ahead' } : one
    view = { ...view, moments: Arr.map(view.moments, set), anytime: Arr.map(view.anytime, set) }
  }
  const write = <A>(tag: string, payload: unknown, apply: () => void, answer: A) => {
    called.push([tag, payload])
    if (options.refuse === true) {
      return Effect.fail(new Refused({ status: 404, message: 'Cette chose n’existe plus.' }))
    }
    const done = Effect.sync(() => {
      apply()
      return answer
    })
    return options.slow === true ? Effect.andThen(Effect.sleep('1 second'), done) : done
  }
  const calls: Calls = {
    Settings: () =>
      Effect.succeed({
        theme: 'classic',
        features: options.features ?? FEATURES,
        ...(options.home === undefined ? {} : { home: options.home }),
      }),
    Day: () => Effect.sync(() => view),
    ChangeThing: (payload) =>
      write(
        'ChangeThing',
        payload,
        () =>
          settle((tick) => tick.of === 'thing' && tick.id === payload.id, payload.done ?? false),
        { ...PHYSIO, done: payload.done === true ? payload.id : null }
      ),
    TickAction: (payload) =>
      write(
        'TickAction',
        payload,
        () =>
          settle((tick) => tick.of === 'action' && tick.action === payload.action, payload.done),
        { saved: READING, replaced: null }
      ),
    ...options.calls,
  }
  return { called, layer: apiOf(calls).pipe(Layer.provideMerge(TestHost.layer())) }
}

const heading = (name: string | RegExp) => HtmlLocator.role('heading', { name })
const link = (name: string | RegExp) => HtmlLocator.role('link', { name })
const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
const text = (part: string) => Locator.text(part, { exact: false })
const thread = Locator.className('thread')
const centre = Locator.className('dial-centre')
const slider = HtmlLocator.role('slider', { name: 'Les moments de la journée' })

describe('HomePage', () => {
  test.effect('opens on the dial, with the coach’s words and the one thing to do now', () => {
    const { layer } = homeOf(DAY_VIEW)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      assert.strictEqual(play.root.head().title, 'Aujourd’hui')
      yield* play.expect(Locator.tag('main')).toHaveAttribute('data-home', 'dial')
      yield* play.expect(Locator.tag('main')).toHaveAttribute('data-sky', 'morning')
      yield* play.expect(text('Lundi 7 décembre')).toExist()
      yield* play.expect(HtmlLocator.role('heading', { level: 1 })).toHaveText('Bonjour.')
      yield* play
        .expect(Locator.className('coach-words'))
        .toHaveText('Tu as bien dormi, 7 h 21, et ton cœur est calme. Fais la séance prévue.')
      yield* play
        .expect(Locator.inside(Locator.className('coach-words'), link('7 h 21')))
        .toHaveAttribute('href', '/sleep')
      // The centre of the dial: the session of now, and the day's action
      yield* play.expect(Locator.inside(centre, heading('Footing 45’'))).toExist()
      yield* play.expect(Locator.inside(centre, text('Maintenant'))).toExist()
      yield* play
        .expect(Locator.inside(centre, link('Voir la séance')))
        .toHaveAttribute('href', '/semaine')
      yield* play.expect(slider).toHaveAttribute('aria-valuetext', /Footing 45’/u)
      yield* play.expect(button('Revenir à maintenant')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('draws the dial when the settings ask for it, as when they say nothing', () => {
    const { layer } = homeOf(DAY_VIEW, { home: 'dial' })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(Locator.tag('main')).toHaveAttribute('data-home', 'dial')
      yield* play.expect(Locator.className('dial')).toExist()
      yield* play.expect(heading('Ta journée')).toExist()
    }).pipe(over(layer))
  })

  test.effect('makes a row that has a page a link to it, and the others plain', () => {
    const { layer } = homeOf(DAY_VIEW)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play
        .expect(Locator.inside(thread, link('Footing 45’')))
        .toHaveAttribute('href', '/semaine')
      yield* play
        .expect(Locator.inside(thread, link('Appeler le kiné')))
        .toHaveAttribute('href', '/memoire')
      yield* play.expect(Locator.inside(thread, text('Lire dix pages'))).toExist()
      yield* play.expect(Locator.inside(thread, link('Lire dix pages'))).toBeAbsent()
      yield* play.expect(Locator.inside(thread, heading('Quand tu veux'))).toExist()
    }).pipe(over(layer))
  })

  test.effect('ticks a thing once, while it is sent, then undoes it', () => {
    const { layer, called } = homeOf(DAY_VIEW, { slow: true })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      const box = Locator.inside(thread, button('Fait : Appeler le kiné'))
      yield* play.expect(box).toHaveAttribute('aria-pressed', 'false')
      yield* play.click(box)
      // Shown at the tap; a second tap finds it waiting for the server, and nothing else goes out
      yield* play.expect(box).toHaveAttribute('aria-pressed', 'true')
      yield* play.expect(box).toBeDisabled()
      yield* TestClock.adjust('1 second')
      yield* play.expect(box).toHaveAttribute('aria-pressed', 'true')
      yield* play.click(box)
      yield* TestClock.adjust('1 second')
      yield* play.expect(box).toHaveAttribute('aria-pressed', 'false')
      assert.deepStrictEqual(called, [
        ['ChangeThing', { id: PHYSIO.id, done: true }],
        ['ChangeThing', { id: PHYSIO.id, done: false }],
      ])
    }).pipe(over(layer))
  })

  test.effect('ticks an action of a goal for today', () => {
    const { layer, called } = homeOf(DAY_VIEW)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      const box = Locator.inside(thread, button('Fait : Lire dix pages'))
      yield* play.click(box)
      yield* play.expect(box).toHaveAttribute('aria-pressed', 'true')
      assert.deepStrictEqual(called, [
        ['TickAction', { id: GOAL, action: READ, day: DAY, done: true }],
      ])
    }).pipe(over(layer))
  })

  test.effect('says a refused tick beside its box, and leaves it as it was', () => {
    const { layer } = homeOf(DAY_VIEW, { refuse: true })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      const box = Locator.inside(thread, button('Fait : Appeler le kiné'))
      yield* play.click(box)
      yield* play
        .expect(Locator.inside(thread, HtmlLocator.role('alert')))
        .toHaveText('Cette chose n’existe plus.')
      yield* play.expect(box).toHaveAttribute('aria-pressed', 'false')
    }).pipe(over(layer))
  })

  test.effect('folds what is done from three moments on, and keeps two in the day', () => {
    const done = (id: string, clock: string) =>
      moment({ id, title: id, clock, state: 'done', place: 'meals' })
    const view = (count: number): DayView => ({
      ...DAY_VIEW,
      moments: [
        ...Arr.take(
          [done('Café', '07:20'), done('Petit-déjeuner', '07:40'), done('Thé', '09:00')],
          count
        ),
        moment({ id: 'Déjeuner', clock: '12:30', place: 'meals' }),
      ],
    })
    return Effect.gen(function* () {
      const folded = yield* HtmlPlay.make(HomePage, {}).pipe(over(homeOf(view(3)).layer))
      const fold = Locator.inside(thread, Locator.tag('details'))
      yield* folded
        .expect(Locator.inside(fold, Locator.tag('summary')))
        .toHaveText('3 moments depuis ce matin')
      yield* folded.expect(Locator.inside(fold, text('Petit-déjeuner'))).toExist()
      yield* folded.expect(Locator.inside(fold, text('Déjeuner'))).toBeAbsent()

      // Before five, the day began at midnight
      const night = yield* HtmlPlay.make(HomePage, {}).pipe(
        over(homeOf({ ...view(3), clock: '01:30' }).layer)
      )
      yield* night
        .expect(
          Locator.inside(Locator.inside(thread, Locator.tag('details')), Locator.tag('summary'))
        )
        .toHaveText('3 moments depuis minuit')

      const open = yield* HtmlPlay.make(HomePage, {}).pipe(over(homeOf(view(2)).layer))
      yield* open.expect(Locator.inside(thread, Locator.tag('details'))).toBeAbsent()
      yield* open.expect(Locator.inside(thread, text('Petit-déjeuner'))).toExist()
    })
  })

  test.effect('turns the dial with the arrow keys, and comes back to now', () => {
    const view: DayView = {
      ...DAY_VIEW,
      moments: [
        moment({
          id: 'wake',
          kind: 'wake',
          clock: '06:51',
          state: 'done',
          place: 'health',
          title: 'Réveil',
        }),
        moment({ id: 'lunch', kind: 'meal', clock: '12:30', place: 'meals', title: 'Déjeuner' }),
      ],
      anytime: [
        moment({
          id: 'run',
          kind: 'session',
          state: 'now',
          place: 'sport',
          title: 'Footing 45’',
          minutes: 45,
          href: '/semaine',
        }),
      ],
    }
    const { layer } = homeOf(view)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(slider).toHaveAttribute('aria-valuenow', '1')
      yield* play.focus(slider)
      yield* play.press('ArrowRight')
      yield* play.expect(slider).toHaveAttribute('aria-valuenow', '2')
      yield* play.expect(Locator.inside(centre, heading('Déjeuner'))).toExist()
      yield* play.expect(Locator.inside(centre, text('12:30'))).toExist()
      yield* play.press('ArrowLeft')
      yield* play.press('ArrowLeft')
      yield* play.expect(Locator.inside(centre, heading('Réveil'))).toExist()
      // Past the first, it stays there
      yield* play.press('ArrowLeft')
      yield* play.expect(slider).toHaveAttribute('aria-valuenow', '0')
      yield* play.click(button('Revenir à maintenant'))
      yield* play.expect(Locator.inside(centre, heading('Footing 45’'))).toExist()
      yield* play.expect(button('Revenir à maintenant')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('says what to do on a day with nothing in it', () => {
    const { layer } = homeOf({ ...DAY_VIEW, moments: [], anytime: [] })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(Locator.inside(centre, heading('Rien de prévu'))).toExist()
      yield* play
        .expect(Locator.inside(thread, Locator.className('note')))
        .toHaveText('Rien pour l’instant. Dis-moi ce que tu manges, bois ou dois retenir.')
      yield* play.expect(Locator.inside(thread, Locator.tag('li'))).toHaveCount(0)
    }).pipe(over(layer))
  })

  test.effect('asks a new account to connect Garmin in the dial', () => {
    const empty = dayViewOf(
      dayInput({
        clock: '10:00',
        readings: [],
        night: null,
        plan: { kind: 'too-few', missing: ['plateau'], mornings: 0, reason: 'Pas assez de nuits.' },
        garmin: { connected: false, trouble: 'Garmin non connecté', syncing: false, last_ok: null },
      })
    )
    const { layer } = homeOf(empty)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(Locator.inside(centre, heading('Ta montre d’abord'))).toExist()
      yield* play
        .expect(Locator.inside(centre, link('Connecter Garmin')))
        .toHaveAttribute('href', '/garmin')
    }).pipe(over(layer))
  })

  // The server leaves out what a part that is off would give (day/view.ts); the page draws what is
  // left, and links only to the pages that are on
  const RACE = {
    slug: SlugSchema.make('trail-des-cretes'),
    name: 'Trail des Crêtes',
    date: '2026-12-20',
    days: 13,
    km: 42.3,
    predicted_s: null,
  }
  const NOTE = {
    time: '2026-12-06T18:00:00.000Z',
    day: '2026-12-06',
    text: 'tiraillement en descente',
    where: 'tendon rotulien, côté droit',
    body: null,
  }
  const FULL: DayView = {
    ...dayOf({ food: food([{}]) }),
    race: RACE,
    goals: [{ id: GOAL, title: 'Lire chaque soir', done: 0, due: 0, verdict: null }],
    notes: [NOTE],
  }

  test.effect('draws each part that is on', () => {
    const { layer } = homeOf(FULL)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      for (const name of ['Énergie', 'Ta semaine', 'Ta nuit', 'Le cap']) {
        yield* play.expect(heading(name)).toExist()
      }
      yield* play.expect(link('Le cap')).toHaveAttribute('href', '/objectifs')
      yield* play.expect(text('nouveau')).toExist()
      yield* play.expect(link(/^13jours/u)).toHaveAttribute('href', '/races/trail-des-cretes')
      // Folded: its rows are read by their tags
      const journal = Locator.className('journal')
      yield* play
        .expect(Locator.inside(journal, Locator.tag('summary')))
        .toHaveText('Ton journal des 14 derniers jours')
      yield* play
        .expect(Locator.inside(journal, Locator.tag('a')))
        .toHaveAttribute('href', /^\/body/u)
    }).pipe(over(layer))
  })

  // The cap shows while either the races or the goals give it something
  test.effect.each([
    ['nutrition', { energy: null }, () => heading('Énergie')],
    ['races', { race: null }, () => link(/^13jours/u)],
    ['goals', { goals: [] }, () => text('nouveau')],
    ['journal', { notes: [] }, () => text('Ton journal')],
  ] as const)('leaves out what %s gives while it is off', ([feature, off, gone]) =>
    Effect.gen(function* () {
      const { layer } = homeOf(
        { ...FULL, ...off },
        { features: Arr.filter(FEATURES, (one) => one !== feature) }
      )
      const play = yield* HtmlPlay.make(HomePage, {}).pipe(over(layer))
      yield* play.expect(gone()).toBeAbsent()
      yield* play.expect(heading('Ta semaine')).toExist()
    })
  )

  test.effect('counts down to a race as the race page does, « Jour J » on its day', () => {
    const { layer } = homeOf({ ...FULL, race: { ...RACE, date: DAY, days: 0 } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(link(/^Jour J/u)).toHaveAttribute('href', '/races/trail-des-cretes')
    }).pipe(over(layer))
  })

  test.effect('leaves out of the night a measure it does not have', () => {
    const night = FULL.night === null ? null : { ...FULL.night, hrv: null }
    const { layer } = homeOf({ ...FULL, night })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(text('Cœur au repos 54\u00A0bpm')).toExist()
      yield* play.expect(text('HRV')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('names the body part of a note as plain words while the body map is off', () => {
    const { layer } = homeOf(FULL, { features: Arr.filter(FEATURES, (one) => one !== 'body') })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      const journal = Locator.className('journal')
      yield* play.expect(Locator.inside(journal, text('tendon rotulien, côté droit'))).toExist()
      yield* play.expect(Locator.inside(journal, Locator.tag('a'))).toHaveCount(0)
    }).pipe(over(layer))
  })

  test.effect('says so when the day cannot be read', () => {
    const { layer } = homeOf(DAY_VIEW, {
      calls: {
        Day: () =>
          Effect.fail(new Refused({ status: 500, message: 'The server could not answer.' })),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('Ta journée ne se charge pas.')
    }).pipe(over(layer))
  })

  test.effect('hydrates what the server rendered', () =>
    Effect.gen(function* () {
      const result = yield* ssr(HomePage, {})
      assert.include(result.html, 'Footing 45’')
      assert.include(result.adopted, '/HomePage/DayDial[2026-12-07]')
    }).pipe(over(homeOf(DAY_VIEW).layer))
  )
})
