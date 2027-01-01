// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import type { DayView } from '../../day/day.ts'
import { at, DAY, planned, readings, session, tooFew, viewAt } from '../../day/testing.ts'
import { addDays } from '../../days.ts'
import { FEATURES } from '../../features.ts'
import type { Feature, Home, Theme } from '../../features.ts'
import type { Goal } from '../../goals/goal.ts'
import { methodOf, PIANO, pianoGoal, PLAY, playing, SING, ticksFrom } from '../../goals/testing.ts'
import { HomePage } from '../pages/home-page.ts'
import { deviceOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import { checkInStage } from './check-in.ts'
import { dashboardOf } from './testing.ts'

// The evening's check-in on the home page: where it stands, what the rest of the page says beside
// it, its words, what it writes. The week of Monday the 7th of December 2026; « Jouer », 45 minutes
// five times a week, ten on a bad day

const TUESDAY = addDays(DAY, 1)
const SATURDAY = addDays(DAY, 5)
const SUNDAY = addDays(DAY, 6)

const piano = (week = '', extra: Partial<Goal> = {}) =>
  pianoGoal({ ticks: ticksFrom(DAY, week), ...extra })
// Another goal, whose action has no dose
const singing = (week = '') =>
  pianoGoal({
    id: instantOf(at('08:00', '2026-10-06')),
    method: methodOf([playing({ id: SING, text: 'Chanter', dose: null })]),
    ticks: ticksFrom(DAY, week, SING),
  })

// Tomorrow's run, in the calendar
const JOG = session('Sortie facile', { day: TUESDAY, minutes: 40 })
const COMING = { planned: [JOG], morning: { planned: [{ ...JOG, id: 9 }] } }
// Nothing of the day but the goals: no watch, or one that has no night and no plan to give yet
const NO_WATCH = {
  garmin: { connected: false, trouble: null, syncing: false, last_ok: null },
  readings: readings(null),
  night: null,
  today_on: false,
}
const NEW_WATCH = { readings: readings(null), night: null, plan: tooFew }
// A reminder of the day, ticked
const CHICKEN = {
  id: instantOf(at('06:00', '2026-12-01')),
  text: 'Sortir le poulet du congélateur',
  due: { day: DAY, clock: '19:00' },
  done: instantOf(at('18:30')),
}

const PARTS = Arr.filter(FEATURES, (one) => one !== 'nutrition')

// The page over a day; read again, the day is `after`. A write takes a second
const pageOf = (
  view: DayView,
  options: {
    readonly home?: Home
    readonly theme?: Theme
    readonly features?: ReadonlyArray<Feature>
    readonly after?: DayView
    readonly refuse?: boolean
  } = {}
) => {
  const { home = 'board', theme = 'classic', features = PARTS, after = view } = options
  const written: Array<unknown> = []
  let next = view
  const write = <A>(payload: unknown, answer: A) =>
    Effect.suspend(() => {
      written.push(payload)
      return options.refuse === true
        ? Effect.fail(new Refused({ status: 500, message: 'Le journal ne répond pas.' }))
        : Effect.succeed(answer)
    }).pipe(Effect.delay('1 second'))
  const layer = Layer.merge(
    apiOf({
      Settings: () => Effect.succeed({ theme, home, features }),
      Day: () =>
        Effect.sync(() => {
          const read = next
          next = after
          return read
        }),
      Dashboard: () => Effect.sync(dashboardOf),
      TickAction: (payload) => write(payload, { saved: piano(), replaced: null }),
      LogNote: (payload) =>
        write(payload, { time: instantOf(at('20:41')), day: DAY, text: payload.text }),
    }).pipe(Layer.provideMerge(TestHost.layer())),
    deviceOf().layer
  )
  return { layer, written }
}

const button = (name: string) => HtmlLocator.role('button', { name })
const heading = (name: string) => HtmlLocator.role('heading', { name })
const { text } = Locator
const link = HtmlLocator.role('link', { name: 'Bilan du soir' })
const section = HtmlLocator.role('region', { name: 'Bilan du soir' })
const sheet = Locator.className('check-in-sheet')
const time = Locator.className('check-in-time')
const aside = HtmlLocator.role('complementary', { name: 'Où tu en es' })
const WHOLE = button('Fait (45 min)')

// Each arrangement, and where it lists an action to tick
const HOMES = [
  { home: 'dial', theme: 'classic', list: 'day-free' },
  { home: 'thread', theme: 'classic', list: 'thread-free' },
  { home: 'board', theme: 'classic', list: 'board-ticks' },
  { home: 'board', theme: 'refuge', list: 'lake-actions' },
] as const

describe('where it stands', () => {
  test.effect.each(HOMES)(
    'is a link by day, and has the day’s actions alone once open: $home, $theme',
    ({ home, theme, list }) =>
      Effect.gen(function* () {
        const closed = yield* HtmlPlay.make(HomePage, {})
        yield* closed.expect(link).toHaveAttribute('href', `/?bilan=${DAY}#bilan`)
        yield* closed.expect(section).toBeAbsent()
        yield* closed.expect(Locator.inside(Locator.className(list), WHOLE)).toExist()

        const open = yield* HtmlPlay.make(HomePage, { bilan: DAY })
        yield* open.expect(link).toBeAbsent()
        yield* open.expect(WHOLE).toHaveCount(1)
        yield* open.expect(Locator.inside(sheet, WHOLE)).toExist()
        yield* open.expect(time).toHaveCount(2)

        // The address of another day opens nothing
        const other = yield* HtmlPlay.make(HomePage, { bilan: addDays(DAY, -1) })
        yield* other.expect(section).toBeAbsent()
        yield* other.expect(link).toExist()
      }).pipe(over(pageOf(viewAt('14:00', DAY, [piano()], COMING), { home, theme }).layer))
  )

  test.effect('leaves in the day what its goals read from the data', () => {
    const walking = playing({
      id: SING,
      text: 'Marcher',
      dose: null,
      check: { metric: 'steps', at_least: 8000 },
    })
    const view = viewAt('20:40', DAY, [piano('', { method: methodOf([playing(), walking]) })])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(Locator.inside(Locator.className('day-free'), text('Marcher'))).toExist()
      yield* play.expect(Locator.inside(sheet, text('Marcher'))).toBeAbsent()
    }).pipe(over(pageOf(view, { home: 'dial' }).layer))
  })

  // Past midnight the bed planned is the night's under way, maybe behind: nothing to come
  test.effect.each([
    { clock: '20:40', day: DAY, title: 'À venir', goals: [], features: ['today', 'journal'] },
    { clock: '20:40', day: DAY, title: 'À venir', goals: [piano()], features: ['today', 'goals'] },
    { clock: '00:10', day: TUESDAY, title: 'Cette nuit', goals: [], features: ['journal'] },
  ] as const)(
    'has its times beside the letter: $title, $features',
    ({ clock, day, title, goals, features }) => {
      const view = viewAt(clock, day, goals, { readings: readings(null), night: null })
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(HomePage, {})
        yield* play.expect(Locator.inside(aside, heading(title))).toExist()
        yield* play.expect(Locator.inside(aside, time)).toHaveCount(1)
        yield* play.expect(time).toHaveCount(1)
      }).pipe(over(pageOf(view, { home: 'thread', features }).layer))
    }
  )

  // Past midnight « Cette nuit » is over them already, and a bed planned before midnight is told apart;
  // before, a bed past midnight says it
  test.effect.each([
    { clock: '00:10', bed: 750, title: 'Cette nuit', said: 'Coucher prévu00:30' },
    { clock: '00:10', bed: 670, title: 'Cette nuit', said: 'Coucher prévuHier soir23:10' },
    { clock: '20:40', bed: 750, title: 'À venir', said: 'Coucher prévuCette nuit00:30' },
  ])('says the night once over the letter’s bed: $clock, $said', ({ clock, bed, title, said }) => {
    const view = viewAt(clock, clock < '05:00' ? TUESDAY : DAY, [piano()], { plan: planned(bed) })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(Locator.inside(aside, heading(title))).toExist()
      yield* play.expect(time).toHaveText(said)
    }).pipe(over(pageOf(view, { home: 'thread' }).layer))
  })

  test.effect.each(['thread', 'dial', 'board'] as const)(
    'has them under its title, where its link leads, when they are all it has: %s',
    (home) => {
      const title = Locator.inside(sheet, heading('Bilan du soir'))
      const view = viewAt('14:00', DAY, [], { readings: readings(null), night: null })
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(HomePage, { bilan: DAY })
        yield* play.expect(title).toHaveAttributes({ id: 'bilan', tabindex: '-1', autofocus: '' })
        yield* play.expect(section).toHaveAttributes({ id: false, tabindex: false })
        yield* play.expect(Locator.inside(sheet, time)).toHaveCount(1)
        yield* play.expect(time).toHaveCount(1)
        // Nothing is left to say beside the letter: no empty column
        yield* play.expect(aside).toBeAbsent()
      }).pipe(over(pageOf(view, { home, features: ['today'] }).layer))
    }
  )

  test.effect('comes by itself in the evening, on a page left open', () => {
    const view = viewAt('17:58', DAY, [piano()])
    const { layer } = pageOf(view, { after: viewAt('18:03', DAY, [piano()]) })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(section).toBeAbsent()
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(section).toExist()
      yield* play.expect(link).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('takes the focus on its title when its address asks for it', () =>
    Effect.gen(function* () {
      const title = heading('Bilan du soir')
      const landing = { id: 'bilan', tabindex: '-1', autofocus: '' }
      const none = { id: false, tabindex: false, autofocus: false } as const
      const asked = yield* HtmlPlay.make(HomePage, { bilan: DAY }).pipe(
        over(pageOf(viewAt('14:00', DAY, [piano()])).layer)
      )
      yield* asked.expect(title).toHaveAttributes(landing)
      yield* asked.expect(section).toHaveAttributes(none)
      // Open by itself, it leaves the focus where it is
      const open = yield* HtmlPlay.make(HomePage, {}).pipe(
        over(pageOf(viewAt('20:40', DAY, [piano()])).layer)
      )
      yield* open.expect(title).toHaveAttributes({ ...landing, autofocus: false })
      // With nothing to tick there is no title: the whole of it
      const bare = yield* HtmlPlay.make(HomePage, { bilan: DAY }).pipe(
        over(pageOf(viewAt('14:00', DAY, [])).layer)
      )
      yield* bare.expect(title).toBeAbsent()
      yield* bare.expect(section).toHaveAttributes(landing)
      // Over its times alone, open by itself: the same
      const times = yield* HtmlPlay.make(HomePage, {}).pipe(
        over(pageOf(viewAt('20:40', DAY, []), { features: ['today'] }).layer)
      )
      yield* times.expect(title).toHaveAttributes({ ...landing, autofocus: false })
    })
  )

  test.effect('is there for any one thing to put in it', () =>
    Effect.sync(() => {
      const nothing = viewAt('14:00', DAY, [], NO_WATCH)
      const full = viewAt('14:00', DAY, [piano()], COMING)
      const lost = viewAt('20:00', SUNDAY, [piano('kk')])
      const withOnly = (check_in: Partial<DayView['check_in']>) => ({
        ...nothing,
        check_in: { ...nothing.check_in, ...check_in },
      })
      assert.strictEqual(checkInStage(nothing, ['goals'], undefined), 'absent')
      assert.strictEqual(checkInStage(nothing, ['goals'], DAY), 'absent')
      assert.strictEqual(checkInStage(nothing, ['journal'], undefined), 'closed')
      const alone = [
        withOnly({ actions: full.check_in.actions }),
        withOnly({ ask: lost.check_in.ask }),
        withOnly({ next: full.check_in.next }),
        { ...nothing, tonight: full.tonight },
      ]
      assert.deepStrictEqual(
        Arr.map(alone, (view) => checkInStage(view, [], undefined)),
        ['closed', 'closed', 'closed', 'closed']
      )
    })
  )

  test.effect('leaves out what is not known, and the sentence while the journal is off', () => {
    const view = viewAt('20:40', DAY, [piano()], NEW_WATCH)
    const coming = Locator.className('check-in-coming')
    return Effect.gen(function* () {
      const known = yield* HtmlPlay.make(HomePage, {}).pipe(
        over(pageOf(view, { home: 'dial' }).layer)
      )
      // Neither a bed nor a session: the sentence's card alone
      yield* known.expect(Locator.inside(coming, Locator.className('card'))).toHaveCount(1)
      const off = yield* HtmlPlay.make(HomePage, {}).pipe(
        over(pageOf(view, { home: 'dial', features: ['goals'] }).layer)
      )
      yield* off.expect(Locator.className('check-in-note')).toBeAbsent()
    })
  })

  test.effect('leaves nothing of itself on a page with nothing to put in it', () =>
    Effect.gen(function* () {
      for (const clock of ['14:00', '20:40']) {
        const { layer } = pageOf(viewAt(clock, DAY, [], NO_WATCH), { features: ['goals'] })
        const play = yield* HtmlPlay.make(HomePage, {}).pipe(over(layer))
        yield* play.expect(section).toBeAbsent()
        yield* play.expect(link).toBeAbsent()
      }
    })
  )
})

describe('what the page says of the day beside it', () => {
  const outside = (said: Locator.Locator) =>
    Locator.and(said, Locator.not(Locator.inside(sheet, said)))
  const TICKED = outside(text('est coché'))
  const NOTHING = text('Rien pour l’instant')
  // What is said of a day done, or with nothing in it
  const OVER = [
    TICKED,
    NOTHING,
    text('Rien de prévu'),
    Locator.attr('aria-label', /Rien de prévu/u),
    Locator.attr('aria-valuetext', 'Rien de prévu'),
  ]
  const LEFT = [
    {
      what: 'a reminder ticked, an action left',
      view: viewAt('20:40', DAY, [piano()], { things: [CHICKEN] }),
      said: '1 à cocher',
    },
    {
      what: 'the goals alone, no watch',
      view: viewAt('20:40', DAY, [piano()], NO_WATCH),
      said: '1 à cocher',
    },
    {
      what: 'past midnight, no plan yet',
      view: viewAt('00:30', TUESDAY, [piano()], NEW_WATCH),
      said: '1 à cocher',
    },
    {
      what: 'past midnight, the new day’s ticked first',
      view: viewAt('00:30', TUESDAY, [piano('.k')], NEW_WATCH),
      said: '1 à cocher',
    },
    {
      what: 'the evening’s ticked, the new day’s to come',
      view: viewAt('00:35', TUESDAY, [piano('k')], NEW_WATCH),
      said: 'Tout est coché',
    },
  ]
  test.effect.each(Arr.cartesianWith(HOMES, LEFT, (one, left) => ({ ...one, ...left })))(
    'is neither done nor empty while something is left: $home, $theme, $what',
    ({ home, theme, view, said }) =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(HomePage, {})
        yield* play.expect(Locator.inside(sheet, text(said))).toExist()
        for (const words of OVER) {
          yield* play.expect(words).toBeAbsent()
        }
      }).pipe(over(pageOf(view, { home, theme }).layer))
  )

  test.effect.each([
    {
      home: 'dial',
      said: [NOTHING, heading('Rien de prévu'), Locator.attr('aria-valuetext', 'Rien de prévu')],
    },
    { home: 'thread', said: [NOTHING] },
    {
      home: 'board',
      said: [Locator.attr('aria-label', 'Ta journée en 24 heures. Rien de prévu.')],
    },
  ] as const)('is empty again once all is ticked: $home', ({ home, said }) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      for (const words of said) {
        yield* play.expect(words).toExist()
      }
    }).pipe(over(pageOf(viewAt('20:40', DAY, [piano('k')], NEW_WATCH), { home }).layer))
  )

  test.effect('is ticked whole once its last action is', () => {
    const { layer } = pageOf(viewAt('20:40', DAY, [piano('k')], { things: [CHICKEN] }))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(TICKED).toExist()
    }).pipe(over(layer))
  })
})

describe('its words', () => {
  // A bed planned at 23:10, or at half past midnight
  const LATE = 750
  // What is noted of the evening's 45 minutes: ten are enough
  test.effect.each([
    { clock: '14:00', noted: null, bed: 670, said: ['Ce soir', '1 à cocher', 'Ce soir'] },
    { clock: '20:40', noted: 5, bed: 670, said: ['Ce soir', 'À compléter', 'Ce soir'] },
    { clock: '20:40', noted: 10, bed: LATE, said: ['Ce soir', 'Tout est coché', 'Cette nuit'] },
    { clock: '00:10', noted: null, bed: 670, said: ['Cette nuit', '1 à cocher', 'Hier soir'] },
    { clock: '00:10', noted: 45, bed: LATE, said: ['Cette nuit', 'Tout est coché', 'Cette nuit'] },
  ])(
    'are the hour’s and what is noted: $clock, $noted, bed $bed',
    ({ clock, noted, bed, said }) => {
      const [part = '', left = '', when = ''] = said
      const ticks = noted === null ? [] : [{ action: PLAY, day: DAY, amount: noted }]
      const day = clock < '05:00' ? TUESDAY : DAY
      const view = viewAt(clock, day, [pianoGoal({ ticks })], { plan: planned(bed) })
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(HomePage, { bilan: DAY })
        yield* play.expect(Locator.inside(sheet, Locator.className('kicker'))).toHaveText(part)
        yield* play
          .expect(Locator.inside(Locator.className('check-in-head'), Locator.className('sub')))
          .toHaveText(left)
        yield* play
          .expect(time)
          .toHaveText(`Coucher prévu${when}${bed === LATE ? '00:30' : '23:10'}`)
      }).pipe(over(pageOf(view).layer))
    }
  )

  test.effect('count what is left of two actions, begun or not', () => {
    const left = Locator.inside(Locator.className('check-in-head'), Locator.className('sub'))
    const begun = pianoGoal({ ticks: [{ action: PLAY, day: DAY, amount: 5 }] })
    const pageWith = (goals: ReadonlyArray<Goal>) =>
      HtmlPlay.make(HomePage, {}).pipe(over(pageOf(viewAt('20:40', DAY, goals)).layer))
    return Effect.gen(function* () {
      // One begun under its short version, the other not: not all of it is to complete
      const half = yield* pageWith([begun, singing()])
      yield* half.expect(left).toHaveText('2 à cocher')
      // One done: what is left alone is counted
      const one = yield* pageWith([piano('k'), singing()])
      yield* one.expect(left).toHaveText('1 à cocher')
      // One done, with no dose to note, the other begun: all that is left is to complete
      const rest = yield* pageWith([begun, singing('k')])
      yield* rest.expect(left).toHaveText('À compléter')
    })
  })

  test.effect('say tomorrow’s session, its minutes when they are known', () =>
    Effect.gen(function* () {
      const last = (minutes: number | null) => {
        const jog = { ...JOG, minutes }
        const morning = { planned: [{ ...jog, id: 9 }] }
        return pageOf(viewAt('20:40', DAY, [], { ...NEW_WATCH, planned: [jog], morning })).layer
      }
      const known = yield* HtmlPlay.make(HomePage, {}).pipe(over(last(40)))
      yield* known.expect(time).toHaveText('Sortie facileDemain40 min')
      // As the coach's words beside it say it
      const long = yield* HtmlPlay.make(HomePage, {}).pipe(over(last(90)))
      yield* long.expect(time).toHaveText('Sortie facileDemain1 h 30')
      const unknown = yield* HtmlPlay.make(HomePage, {}).pipe(over(last(null)))
      yield* unknown.expect(time).toHaveText('Sortie facileDemain')
    })
  )
})

describe('what it writes', () => {
  test.effect('is the evening’s, past midnight too', () => {
    const { layer, written } = pageOf(viewAt('00:30', TUESDAY, [piano()], COMING))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(WHOLE).toHaveCount(1)
      yield* play.click(WHOLE)
      yield* TestClock.adjust('1 second')
      assert.deepStrictEqual(written, [
        { id: PIANO, action: PLAY, day: DAY, done: true, amount: 45 },
      ])
      // The bed alone: tomorrow is today, and in its list
      yield* play.expect(time).toHaveCount(1)
    }).pipe(over(layer))
  })

  describe('the week’s question', () => {
    const card = Locator.className('check-in-ask')
    const lost = viewAt('20:00', SUNDAY, [piano('kk'), singing('k')])
    const answered = piano('kk', { skips: [{ action: PLAY, day: SATURDAY, why: 'no_time' }] })

    test.effect('is one a visit, its answer there until the page is left', () => {
      // Read again, the day asks the other goal's
      const { layer, written } = pageOf(lost, {
        after: viewAt('20:00', SUNDAY, [answered, singing('k')]),
      })
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(HomePage, {})
        yield* play
          .expect(Locator.inside(card, Locator.className('kicker')))
          .toHaveText('Cette semaine · Jouer')
        // A title of the page, as its own beside it
        const name = 'Pourquoi as-tu sauté une séance\u00A0?'
        yield* play.expect(HtmlLocator.role('heading', { name, level: 2 })).toExist()
        yield* play.expect(text('Pour la séance de samedi.')).toExist()
        yield* play.click(button('Pas le temps'))
        yield* TestClock.adjust('1 second')
        assert.deepStrictEqual(written, [
          { id: PIANO, action: PLAY, day: SATURDAY, done: false, why: 'no_time' },
        ])
        yield* play.expect(Locator.inside(card, text('Tu as répondu'))).toExist()
        yield* play.expect(Locator.inside(card, text('Chanter'))).toBeAbsent()
        yield* play.click(button('Modifier la réponse'))
        yield* play.expect(button('Pas le temps')).toExist()
      }).pipe(over(layer))
    })

    test.effect('goes when its day is noted elsewhere', () => {
      // Saturday ticked in another window: the week is still lost, and Friday the day undone
      const { layer } = pageOf(lost, { after: viewAt('20:05', SUNDAY, [piano('kk...k')]) })
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(HomePage, {})
        yield* play.expect(button('Pas le temps')).toExist()
        yield* TestClock.adjust('5 minutes')
        yield* play.expect(button('Pas le temps')).toBeAbsent()
        yield* play.expect(Locator.inside(card, Locator.className('coach-nudge'))).toHaveText('')
      }).pipe(over(layer))
    })

    test.effect('names the day alone of what is no session', () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(HomePage, {})
        yield* play.expect(text('Pour samedi.')).toExist()
      }).pipe(over(pageOf(viewAt('20:00', SUNDAY, [singing('k')])).layer))
    )
  })

  describe('a sentence for the journal', () => {
    const note = Locator.className('check-in-note')
    const fold = Locator.inside(note, Locator.tag('details'))
    // Found while the fold is open
    const field = HtmlLocator.role('textbox', { name: 'Dans ton journal (facultatif)' })
    const add = button('Ajouter au journal')
    const unfolded = Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.fire(fold, 'toggle', { open: true })
      return play
    })

    test.effect('is written once it is sent, with the evening’s day', () => {
      const view = viewAt('00:30', TUESDAY, [piano()])
      const line = { time: '2026-12-07T23:30:00.000Z', day: DAY, where: null, body: null }
      const noted = { ...view, notes: [{ ...line, text: 'Une belle séance' }] }
      const { layer, written } = pageOf(view, { after: noted })
      return Effect.gen(function* () {
        const play = yield* unfolded
        // The call's own limit
        yield* play.expect(field).toHaveAttribute('maxlength', '2000')
        yield* play.click(add)
        yield* play
          .expect(Locator.inside(note, HtmlLocator.role('alert')))
          .toHaveText('Écris une phrase ou choisis « Passer ».')
        yield* play.expect(field).toBeFocused()
        yield* play.type(field, '  Une belle séance  ')
        yield* play.expect(Locator.inside(note, HtmlLocator.role('alert'))).toBeAbsent()
        yield* TestClock.adjust('1 minute')
        assert.deepStrictEqual(written, [])
        // A second press while it leaves sends nothing more
        yield* play.click(add)
        yield* play.expect(add).toHaveAttribute('aria-disabled', 'true')
        yield* play
          .expect(Locator.inside(note, button('Passer')))
          .toHaveAttribute('aria-disabled', 'true')
        yield* play.expect(field).toHaveAttribute('readonly', '')
        yield* play.click(add)
        yield* TestClock.adjust('1 second')
        assert.deepStrictEqual(written, [{ day: DAY, text: 'Une belle séance' }])
        yield* play
          .expect(Locator.inside(note, HtmlLocator.role('status')))
          .toHaveText('Note ajoutée au journalUne belle séance')
        yield* play.expect(Locator.inside(note, HtmlLocator.role('status'))).toBeFocused()
        // The day read again: the journal beside has it
        yield* play.expect(Locator.className('journal')).toExist()
      }).pipe(over(layer))
    })

    test.effect('stays in its field when it is refused', () => {
      const { layer } = pageOf(viewAt('20:40', DAY, [piano()]), { refuse: true })
      return Effect.gen(function* () {
        const play = yield* unfolded
        yield* play.type(field, 'Une belle séance')
        yield* play.click(add)
        yield* TestClock.adjust('1 second')
        yield* play
          .expect(Locator.inside(note, HtmlLocator.role('alert')))
          .toHaveText('Le journal ne répond pas.')
        yield* play.expect(field).toHaveValue('Une belle séance')
        yield* play.expect(field).toBeFocused()
      }).pipe(over(layer))
    })

    test.effect('is let go by « Passer », nothing written', () => {
      const { layer, written } = pageOf(viewAt('20:40', DAY, [piano()]))
      return Effect.gen(function* () {
        const play = yield* unfolded
        yield* play.type(field, 'Une belle séance')
        yield* play.click(Locator.inside(note, button('Passer')))
        yield* play.expect(field).toBeAbsent()
        yield* play.expect(Locator.inside(note, Locator.tag('summary'))).toBeFocused()
        yield* play.fire(fold, 'toggle', { open: true })
        yield* play.expect(field).toHaveValue('')
        assert.deepStrictEqual(written, [])
      }).pipe(over(layer))
    })
  })
})
