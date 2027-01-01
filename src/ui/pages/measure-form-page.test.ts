// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer } from 'effect'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlLocator, TestHtmlHost } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { Entry } from '../../nutrition/measure.ts'
import { appOver, follow, opened } from '../food/testing.ts'
import { BEFORE, LATEST, OLDEST, TODAY, weightOf } from '../nutrition/testing.ts'
import { drawn } from '../testing.ts'

// A day's sheet of measurements, through the whole app: its form, what becomes of it, its erasing

const LIST = '/nutrition/mensurations'
const NOTE = `${LIST}/noter`
// No sheet on that day
const FREE = '2026-12-20'
const TOMORROW = '2026-12-29'

const title = (name: string) => HtmlLocator.role('heading', { name, level: 1 })
const button = (name: string) => HtmlLocator.role('button', { name })
const link = (name: string) => HtmlLocator.role('link', { name })
const TITLE = title('Noter les mesures')
const DAY = HtmlLocator.label('Jour')
const WAIST = HtmlLocator.label('Taille')
const LEFT_ARM = HtmlLocator.label('Bras gauche')
const HIPS = HtmlLocator.label('Hanches')
const SAVE = button('Enregistrer')
const CANCEL = button('Annuler')
const alert = HtmlLocator.role('alert')
const notice = Locator.className('plate-done')
const question = HtmlLocator.role('group', { name: /^Effacer/u })
const KEEP = Locator.inside(question, CANCEL)
const ERASE = button('Effacer les mesures du 28 décembre')
const ERASE_ALL = button('Effacer les 8 mesures')

type Play = Effect.Success<typeof opened>
const pageOf = (play: Play) => drawn(play, Locator.tag('main'))

// The eight fields, in the order they are asked
const NAMES = [
  'Taille',
  'Poitrine',
  'Épaules',
  'Bras gauche',
  'Bras droit',
  'Cuisse gauche',
  'Cuisse droite',
  'Hanches',
]
const FIELDS = Locator.inside(Locator.className('dose-fields'), Locator.tag('label'))
const filled = (values: ReadonlyArray<string>) =>
  Arr.zipWith(NAMES, values, (name, value) => `${name} ‹${value}›`)
const shows = (play: Play, values: ReadonlyArray<string>) =>
  assert.deepStrictEqual(drawn(play, FIELDS), filled(values))
const NONE = Arr.makeBy(8, () => '')

const refused = () => Effect.fail(new Refused({ status: 500, message: 'boom' }))

describe('the form', () => {
  test.effect('notes a first sheet, today’s, for the page before, that says so', () => {
    const { layer, history, saved, server } = appOver(LIST, weightOf())
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* follow(play, link('Noter des mesures'))
      yield* play.expect(TITLE).toExist()
      assert.strictEqual(play.root.head().title, 'Noter les mesures · Health')
      assert.deepStrictEqual(pageOf(play), [
        'Noter les mesures',
        'Une seule fiche par jour',
        `Jour ‹${TODAY}›`,
        'En centimètres',
        'Renseigne seulement les mesures que tu as prises.',
        ...filled(NONE),
        '‹check› Enregistrer',
        '‹arrow-left› Annuler',
      ])
      yield* play.expect(DAY).toHaveAttributes({ type: 'date', max: TODAY })
      yield* play.expect(ERASE).toBeAbsent()
      yield* play.type(WAIST, '77')
      yield* play.type(HIPS, '94,5')
      yield* play.submit(WAIST)
      yield* play.expect(title('Mensurations')).toExist()
      yield* play.expect(notice).toHaveText('Mesures enregistrées.')
      assert.deepStrictEqual(saved, [{ day: TODAY, change: { waist: 77, hips: 94.5 } }])
      assert.deepStrictEqual(server.sheets, [{ day: TODAY, waist: 77, hips: 94.5 }])
      assert.deepStrictEqual(history.entries(), [LIST, `${LIST}?said=saved`])
      // Back never opens the form that is done with
      yield* router.back
      yield* play.expect(title('Mensurations')).toExist()
      yield* play.expect(notice).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('opens on the day’s own values, and sends those touched alone', () => {
    const { layer, saved, server } = appOver(NOTE, weightOf({ sheets: [LATEST, BEFORE] }))
    return Effect.gen(function* () {
      const play = yield* opened
      shows(play, ['77', '93', '111', '30,5', '31', '53,5', '54,5', '94'])
      assert.deepStrictEqual(Arr.takeRight(pageOf(play), 2), [
        '‹arrow-left› Annuler',
        '‹trash-2› Effacer les mesures du 28 décembre',
      ])
      yield* play.type(WAIST, '76,5')
      yield* play.type(HIPS, '')
      // Noted meanwhile in another window
      server.sheets = [{ ...LATEST, chest: 92 }, BEFORE]
      yield* play.submit(WAIST)
      yield* play.expect(notice).toExist()
      assert.deepStrictEqual(saved, [{ day: TODAY, change: { waist: 76.5, hips: null } }])
      const { hips: _, ...others } = LATEST
      assert.deepStrictEqual(
        Arr.filter(server.sheets, (sheet) => sheet.day === TODAY),
        [{ ...others, waist: 76.5, chest: 92 }]
      )
      assert.deepStrictEqual(
        Arr.filter(server.sheets, (sheet) => sheet.day !== TODAY),
        [BEFORE]
      )
    }).pipe(over(layer))
  })

  test.effect('shows the sheet of another date, and keeps what was typed for one without', () => {
    const { layer, saved } = appOver(NOTE, weightOf({ sheets: [BEFORE, OLDEST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(WAIST, '76')
      // On the way to the date, one that has its own
      yield* play.type(DAY, BEFORE.day)
      shows(play, ['78', '92', '111', '30', '31', '53', '54', '94'])
      yield* play.expect(button('Effacer les mesures du 14 décembre')).toExist()
      yield* play.type(DAY, FREE)
      shows(play, ['76', ...Arr.drop(NONE, 1)])
      yield* play.expect(Locator.text('Effacer les mesures')).toBeAbsent()
      yield* play.submit(WAIST)
      yield* play.expect(notice).toExist()
      assert.deepStrictEqual(saved, [{ day: FREE, change: { waist: 76 } }])
    }).pipe(over(layer))
  })

  test.effect('takes to a date without a sheet what was typed alone, never over another’s', () => {
    const own = ['77', '93', '111', '30,5', '31', '53,5', '54,5', '94']
    const { layer, saved } = appOver(NOTE, weightOf({ sheets: [LATEST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      shows(play, own)
      yield* play.type(WAIST, '76')
      shows(play, ['76', ...Arr.drop(own, 1)])
      yield* play.type(DAY, FREE)
      shows(play, ['76', ...Arr.drop(NONE, 1)])
      // Come back to, the sheet it was typed on shows its own too
      yield* play.type(DAY, TODAY)
      shows(play, own)
      yield* play.type(DAY, FREE)
      yield* play.submit(WAIST)
      yield* play.expect(notice).toExist()
      assert.deepStrictEqual(saved, [{ day: FREE, change: { waist: 76 } }])
    }).pipe(over(layer))
  })

  test.effect(
    'stays as it was while its date is empty or to come, and for the same one again',
    () => {
      const { layer, saved } = appOver(NOTE, weightOf({ sheets: [LATEST, BEFORE] }))
      return Effect.gen(function* () {
        const play = yield* opened
        yield* play.type(DAY, BEFORE.day)
        yield* play.type(WAIST, '76')
        const was = Arr.drop(pageOf(play), 3)
        // A date is typed a figure at a time
        for (const day of ['', TOMORROW, BEFORE.day]) {
          yield* play.type(DAY, day)
          yield* play.expect(DAY).toHaveValue(day)
          assert.deepStrictEqual(Arr.drop(pageOf(play), 3), was)
        }
        yield* play.submit(WAIST)
        yield* play.expect(notice).toExist()
        assert.deepStrictEqual(saved, [{ day: BEFORE.day, change: { waist: 76 } }])
      }).pipe(over(layer))
    }
  )

  test.effect('never lays what was typed for a day over the sheet of another', () => {
    const { layer, saved } = appOver(NOTE, weightOf({ sheets: [BEFORE] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(WAIST, '76')
      yield* play.type(DAY, BEFORE.day)
      yield* play.type(HIPS, '95')
      yield* play.expect(WAIST).toHaveValue('78')
      yield* play.submit(HIPS)
      yield* play.expect(notice).toExist()
      assert.deepStrictEqual(saved, [{ day: BEFORE.day, change: { hips: 95 } }])
    }).pipe(over(layer))
  })

  test.effect('keeps what it took to a date noted meanwhile, its save refused', () => {
    const { layer, server } = appOver(NOTE, weightOf())
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(WAIST, '76')
      yield* play.type(DAY, FREE)
      // Noted meanwhile in another window
      server.sheets = [{ day: FREE, hips: 95 }]
      server.refusal = 'boom'
      yield* play.click(SAVE)
      yield* play.expect(HIPS).toHaveValue('95')
      yield* play.expect(WAIST).toHaveValue('76')
      server.refusal = null
      yield* play.click(SAVE)
      yield* play.expect(notice).toExist()
      assert.deepStrictEqual(server.sheets, [{ day: FREE, hips: 95, waist: 76 }])
    }).pipe(over(layer))
  })

  test.effect('keeps what it took to a date noted while another page was shown', () => {
    const { layer, history, saved, server } = appOver(LIST, weightOf())
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate(NOTE)
      yield* play.type(WAIST, '76')
      yield* play.type(DAY, FREE)
      yield* router.back
      yield* play.expect(title('Mensurations')).toExist()
      server.sheets = [{ day: FREE, hips: 95 }]
      yield* TestClock.adjust('2 minutes')
      history.go(1)
      yield* play.expect(HIPS).toHaveValue('95')
      yield* play.expect(WAIST).toHaveValue('76')
      yield* play.click(SAVE)
      yield* play.expect(notice).toExist()
      assert.deepStrictEqual(saved, [{ day: FREE, change: { waist: 76 } }])
    }).pipe(over(layer))
  })

  test.effect('is another one at another day’s address', () => {
    const { layer } = appOver(NOTE, weightOf({ sheets: [BEFORE] }))
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* play.type(WAIST, '76')
      yield* router.navigate(`${NOTE}?day=${BEFORE.day}`)
      yield* play.expect(DAY).toHaveValue(BEFORE.day)
      yield* play.expect(WAIST).toHaveValue('78')
      yield* router.back
      yield* play.expect(DAY).toHaveValue(TODAY)
      yield* play.expect(WAIST).toHaveValue('76')
    }).pipe(over(layer))
  })

  test.effect('is of the date it shows, once that one has come', () => {
    const { layer, history, saved, server } = appOver(LIST, weightOf({ sheets: [LATEST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate(NOTE)
      yield* play.type(WAIST, '76')
      yield* play.type(DAY, TOMORROW)
      yield* router.back
      yield* play.expect(title('Mensurations')).toExist()
      server.today = TOMORROW
      yield* TestClock.adjust('2 minutes')
      history.go(1)
      yield* play.expect(DAY).toHaveAttribute('max', TOMORROW)
      const own = ['76', ...Arr.drop(NONE, 1)]
      shows(play, own)
      yield* play.expect(Locator.text('Effacer les mesures')).toBeAbsent()
      // Emptied, it leaves that day's on screen
      yield* play.type(DAY, '')
      shows(play, own)
      yield* play.type(DAY, TOMORROW)
      yield* play.submit(WAIST)
      assert.deepStrictEqual(saved, [{ day: TOMORROW, change: { waist: 76 } }])
    }).pipe(over(layer))
  })

  test.effect('gives back what was typed once the sheet of its date is gone', () => {
    const { layer, server } = appOver(NOTE, weightOf({ sheets: [LATEST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(DAY, FREE)
      yield* play.type(WAIST, '76')
      yield* play.type(DAY, TODAY)
      yield* play.click(ERASE)
      // Erased, its answer lost
      server.sheets = []
      server.refusal = 'boom'
      yield* play.click(ERASE_ALL)
      yield* play.click(KEEP)
      shows(play, ['76', ...Arr.drop(NONE, 1)])
      // There from then on, noted again or not
      server.sheets = [{ day: TODAY, hips: 95 }]
      yield* play.click(SAVE)
      shows(play, ['76', ...Arr.drop(Arr.dropRight(NONE, 1), 1), '95'])
      server.refusal = null
      yield* play.click(SAVE)
      yield* play.expect(notice).toExist()
      assert.deepStrictEqual(server.sheets, [{ day: TODAY, hips: 95, waist: 76 }])
    }).pipe(over(layer))
  })

  test.effect('is of the day it was asked to erase, whatever today becomes', () => {
    const { layer, server } = appOver(NOTE, weightOf({ sheets: [LATEST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(ERASE)
      server.today = TOMORROW
      server.refusal = 'boom'
      yield* play.click(ERASE_ALL)
      yield* play.click(KEEP)
      yield* play.expect(DAY).toHaveAttribute('max', TOMORROW)
      yield* play.expect(DAY).toHaveValue(TODAY)
      yield* play.expect(ERASE).toExist()
    }).pipe(over(layer))
  })

  test.effect('takes nothing away from a date noted meanwhile by a field left empty', () => {
    const { layer, saved, server } = appOver(NOTE, weightOf({ sheets: [LATEST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      // On the sheet it comes from, then where there was none
      yield* play.type(HIPS, '')
      yield* play.type(DAY, FREE)
      yield* play.type(WAIST, '76')
      yield* play.type(LEFT_ARM, '30')
      yield* play.type(LEFT_ARM, ' ')
      // Noted in another window
      server.sheets = [LATEST, { day: FREE, left_arm: 31, hips: 95 }]
      server.refusal = 'boom'
      yield* play.click(SAVE)
      shows(play, ['76', '', '', '31', '', '', '', '95'])
      server.refusal = null
      yield* play.click(SAVE)
      yield* play.expect(notice).toExist()
      assert.deepStrictEqual(
        saved,
        Arr.makeBy(2, () => ({ day: FREE, change: { waist: 76 } }))
      )
    }).pipe(over(layer))
  })

  test.effect('is of today, whatever today becomes, until something is typed', () => {
    const { layer, history, server } = appOver(LIST, weightOf({ sheets: [LATEST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      // The page before left open at night, then a slow network
      server.today = TOMORROW
      server.read = '3 seconds'
      yield* TestClock.adjust('8 hours')
      yield* follow(play, link('Noter ou corriger des mesures'))
      yield* TestClock.adjust('2 seconds')
      yield* play.expect(DAY).toHaveValue(TODAY)
      yield* TestClock.adjust('2 seconds')
      yield* play.expect(DAY).toHaveValue(TOMORROW)
      shows(play, NONE)
      server.read = 0
      const comeBackOn = (today: string) =>
        Effect.gen(function* () {
          yield* router.back
          yield* play.expect(title('Mensurations')).toExist()
          server.today = today
          yield* TestClock.adjust('2 minutes')
          history.go(1)
          yield* play.expect(DAY).toHaveAttribute('max', today)
        })
      yield* comeBackOn('2026-12-30')
      yield* play.expect(DAY).toHaveValue('2026-12-30')
      // Of that day from then on
      yield* play.type(WAIST, '76')
      yield* comeBackOn('2026-12-31')
      yield* play.expect(DAY).toHaveValue('2026-12-30')
      yield* play.expect(WAIST).toHaveValue('76')
    }).pipe(over(layer))
  })

  test.effect('starts from today at the address of a day to come', () => {
    const { layer } = appOver(`${NOTE}?day=${TOMORROW}`, weightOf({ sheets: [LATEST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(DAY).toHaveValue(TODAY)
      yield* play.expect(WAIST).toHaveValue('77')
    }).pipe(over(layer))
  })

  test.effect.each([
    {
      of: 'no date',
      field: DAY,
      typed: '',
      right: FREE,
      says: 'Choisis une date au plus tard le 28 décembre 2026.',
    },
    {
      of: 'a comma lost',
      field: LEFT_ARM,
      typed: '305',
      right: '30,5',
      says: 'Saisis une valeur entre 15 et 210 cm.',
    },
  ])('says what is wrong, its field taking the focus: $of', ({ field, typed, right, says }) => {
    const { layer, saved } = appOver(NOTE, weightOf())
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(WAIST, '77')
      yield* play.type(field, typed)
      yield* play.submit(WAIST)
      yield* play.expect(alert).toHaveText(says)
      yield* play.expect(field).toBeFocused()
      yield* play.expect(field).toHaveAttribute('aria-invalid', 'true')
      yield* play.expect(Locator.attr('aria-invalid')).toHaveCount(1)
      assert.deepStrictEqual(saved, [])
      yield* play.type(field, right)
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(Locator.attr('aria-invalid')).toBeAbsent()
      yield* play.expect(WAIST).toHaveValue('77')
    }).pipe(over(layer))
  })
})

describe('saving', () => {
  test.effect('sends nothing of a sheet left as it was, and goes back', () => {
    const { layer, history, saved } = appOver(LIST, weightOf({ sheets: [LATEST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* follow(play, link('Noter ou corriger des mesures'))
      yield* play.submit(WAIST)
      yield* play.expect(title('Mensurations')).toExist()
      yield* play.expect(notice).toBeAbsent()
      assert.deepStrictEqual(saved, [])
      assert.strictEqual(history.index(), 0)
    }).pipe(over(layer))
  })

  test.effect('holds the form until the next page shows: one press, one call', () => {
    const { layer, server, saved } = appOver(NOTE, weightOf({ sheets: [LATEST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(WAIST, '76')
      server.write = '3 seconds'
      server.read = '5 seconds'
      const isHeld = Effect.gen(function* () {
        yield* play.expect(TITLE).toExist()
        yield* play.expect(WAIST).toHaveAttribute('readonly', '')
        yield* play.expect(DAY).toHaveAttribute('readonly', '')
        yield* play.expect(SAVE).toHaveAttribute('aria-disabled', 'true')
        yield* play.expect(CANCEL).toHaveAttribute('aria-disabled', 'true')
        yield* play.expect(ERASE).toHaveAttribute('aria-disabled', 'true')
        // Whatever is pressed meanwhile
        yield* play.type(WAIST, '90')
        yield* play.type(DAY, FREE)
        yield* play.submit(WAIST)
        yield* play.click(CANCEL)
        yield* play.click(ERASE)
        yield* play.expect(WAIST).toHaveValue('76')
        yield* play.expect(DAY).toHaveValue(TODAY)
        assert.strictEqual(saved.length, 1)
      })
      yield* play.submit(WAIST)
      yield* isHeld
      // Written, the sheets read again
      yield* TestClock.adjust('4 seconds')
      yield* isHeld
      yield* TestClock.adjust('10 seconds')
      yield* play.expect(notice).toHaveText('Mesures enregistrées.')
      assert.strictEqual(saved.length, 1)
    }).pipe(over(layer))
  })

  test.effect('keeps what was typed when it is refused, said until the next key', () => {
    const { layer } = appOver(NOTE, weightOf({}, { SaveMeasurements: refused }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(WAIST, '76')
      yield* play.submit(WAIST)
      yield* play.expect(alert).toHaveText('boom')
      yield* play.expect(WAIST).toHaveValue('76')
      yield* play.expect(WAIST).toHaveAttribute('readonly', false)
      yield* play.expect(Locator.attr('aria-invalid')).toBeAbsent()
      yield* play.type(HIPS, '94')
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('sends it again, and says it saved, when its answer was lost', () => {
    const { layer, server, saved } = appOver(NOTE, weightOf())
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(WAIST, '76')
      // Written, but its answer never came
      server.sheets = [{ day: TODAY, waist: 76 }]
      server.refusal = 'boom'
      yield* play.click(SAVE)
      yield* play.expect(alert).toHaveText('boom')
      yield* play.expect(ERASE).toExist()
      yield* play.expect(WAIST).toHaveValue('76')
      server.refusal = null
      yield* play.click(SAVE)
      yield* play.expect(notice).toHaveText('Mesures enregistrées.')
      assert.deepStrictEqual(saved, [
        { day: TODAY, change: { waist: 76 } },
        { day: TODAY, change: { waist: 76 } },
      ])
    }).pipe(over(layer))
  })

  test.effect('goes to the measurements from a form opened by its own address', () => {
    const { layer, history } = appOver(NOTE, weightOf())
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(CANCEL)
      yield* play.expect(title('Mensurations')).toExist()
      assert.deepStrictEqual(history.entries(), [LIST])
    }).pipe(over(layer))
  })

  test.effect('keeps what was typed for the way forward, ready to be sent', () => {
    const { layer, history } = appOver(
      LIST,
      weightOf({ sheets: [LATEST] }, { SaveMeasurements: () => Effect.never })
    )
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate(NOTE)
      yield* play.type(WAIST, '76')
      for (const leaves of [play.submit(WAIST), play.click(ERASE)]) {
        yield* leaves
        yield* router.back
        yield* play.expect(title('Mensurations')).toExist()
        history.go(1)
        yield* play.expect(TITLE).toExist()
        yield* play.expect(WAIST).toHaveValue('76')
        yield* play.expect(SAVE).toHaveAttribute('aria-disabled', false)
      }
    }).pipe(over(layer))
  })

  test.effect('forgets what was typed once left by « Annuler »', () => {
    const { layer, history } = appOver(LIST, weightOf({ sheets: [LATEST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate(NOTE)
      yield* play.type(WAIST, '76')
      yield* play.type(DAY, FREE)
      yield* play.click(CANCEL)
      yield* play.expect(title('Mensurations')).toExist()
      history.go(1)
      yield* play.expect(DAY).toHaveValue(TODAY)
      yield* play.expect(WAIST).toHaveValue('77')
    }).pipe(over(layer))
  })
})

describe('a sheet left as it was, while what was typed waits for a day without one', () => {
  const FIRST: Entry = { day: '2026-12-01', waist: 78.5, hips: 94.5 }
  const said = Locator.inside(Locator.tag('form'), HtmlLocator.role('status'))
  const WORDS = [
    '‹info›',
    'Fiche du 1er décembre inchangée.',
    'Ta saisie n’est pas enregistrée. Choisis un jour sans fiche pour la retrouver.',
  ]
  // Typed for a day without a sheet, then the date taken to one that has its own
  const left = (play: Play) =>
    Effect.gen(function* () {
      yield* play.type(DAY, FREE)
      yield* play.type(WAIST, '76')
      yield* play.type(DAY, FIRST.day)
    })

  test.effect('stays on screen, sends nothing, and says where it is', () => {
    const { layer, history, saved } = appOver(LIST, weightOf({ sheets: [FIRST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* follow(play, link('Noter ou corriger des mesures'))
      // There from the start, and empty: a screen reader says what comes into it
      yield* play.expect(said).toHaveText('')
      const [region] = play.root.all(said)
      yield* left(play)
      const was = pageOf(play)
      // Pressed twice, it says the same
      for (const press of Arr.makeBy(2, () => play.click(SAVE))) {
        yield* press
        // Under the buttons, before what erases the sheet
        assert.deepStrictEqual(pageOf(play), [
          ...Arr.dropRight(was, 1),
          ...WORDS,
          '‹trash-2› Effacer les mesures du 1er décembre',
        ])
      }
      assert.strictEqual(play.root.all(said)[0], region)
      yield* play.expect(SAVE).toBeFocused()
      yield* play.expect(alert).toBeAbsent()
      assert.deepStrictEqual(saved, [])
      assert.deepStrictEqual(history.entries(), [LIST, NOTE])
      yield* play.type(DAY, FREE)
      yield* play.expect(said).toHaveText('')
      shows(play, ['76', ...Arr.drop(NONE, 1)])
      yield* play.click(SAVE)
      yield* play.expect(notice).toHaveText('Mesures enregistrées.')
      assert.deepStrictEqual(saved, [{ day: FREE, change: { waist: 76 } }])
    }).pipe(over(layer))
  })

  test.effect.each([
    { of: 'another day', field: DAY, typed: TODAY },
    { of: 'no day', field: DAY, typed: '' },
    { of: 'a measure', field: HIPS, typed: '95' },
    { of: 'a measure emptied', field: HIPS, typed: '' },
  ])('says so until the date or a measure changes: $of', ({ field, typed }) => {
    const { layer } = appOver(NOTE, weightOf({ sheets: [LATEST, FIRST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* left(play)
      yield* play.click(SAVE)
      assert.deepStrictEqual(drawn(play, said), WORDS)
      yield* play.type(field, typed)
      assert.deepStrictEqual(drawn(play, said), [])
    }).pipe(over(layer))
  })

  test.effect(
    'sent from a field, gives the button the focus and brings what it says in sight',
    () => {
      const { layer } = appOver(NOTE, weightOf({ sheets: [FIRST] }))
      const shown: Array<unknown> = []
      const host = TestHtmlHost.layer({
        scrollIntoView: (element, options) => {
          shown.push(element, options)
        },
      })
      return Effect.gen(function* () {
        const play = yield* opened
        yield* left(play)
        yield* play.focus(WAIST)
        yield* play.submit(WAIST)
        yield* play.expect(SAVE).toBeFocused()
        assert.strictEqual(shown[0], play.root.all(said)[0])
        assert.deepStrictEqual(Arr.drop(shown, 1), [{ block: 'nearest' }])
      }).pipe(over(Layer.merge(layer, host)))
    }
  )

  test.effect.each([
    { of: 'typed, then taken away', day: FREE, typed: ['76', ' '] },
    { of: 'a value taken away from another sheet', day: TODAY, typed: [''] },
  ])('goes back as ever when a day without one would show nothing: $of', ({ day, typed }) => {
    const { layer, history, saved } = appOver(LIST, weightOf({ sheets: [LATEST, FIRST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* follow(play, link('Noter ou corriger des mesures'))
      yield* play.type(DAY, day)
      for (const value of typed) {
        yield* play.type(WAIST, value)
      }
      yield* play.type(DAY, FIRST.day)
      yield* play.click(SAVE)
      yield* play.expect(title('Mensurations')).toExist()
      yield* play.expect(notice).toBeAbsent()
      assert.deepStrictEqual(saved, [])
      assert.strictEqual(history.index(), 0)
    }).pipe(over(layer))
  })

  test.effect('says nothing any more once its erasing is given up, or come back to', () => {
    const { layer, history } = appOver(LIST, weightOf({ sheets: [FIRST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate(NOTE)
      yield* left(play)
      const asked = Effect.gen(function* () {
        yield* play.click(button('Effacer les mesures du 1er décembre'))
        yield* play.click(KEEP)
      })
      const away = Effect.gen(function* () {
        yield* router.back
        yield* play.expect(title('Mensurations')).toExist()
        history.go(1)
      })
      for (const elsewhere of [asked, away]) {
        yield* play.click(SAVE)
        assert.deepStrictEqual(drawn(play, said), WORDS)
        yield* elsewhere
        yield* play.expect(TITLE).toExist()
        assert.deepStrictEqual(drawn(play, said), [])
      }
      yield* play.type(DAY, FREE)
      yield* play.expect(WAIST).toHaveValue('76')
    }).pipe(over(layer))
  })

  test.effect('gives back what was typed, and says no more, once that sheet is gone', () => {
    const { layer, saved, server } = appOver(NOTE, weightOf({ sheets: [FIRST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* left(play)
      yield* play.click(SAVE)
      assert.deepStrictEqual(drawn(play, said), WORDS)
      // Erased in another window, this one looked at again
      yield* TestHost.setVisible(false)
      server.sheets = []
      yield* TestClock.adjust('2 minutes')
      yield* TestHost.setVisible(true)
      yield* play.expect(WAIST).toHaveValue('76')
      assert.deepStrictEqual(drawn(play, said), [])
      yield* play.click(SAVE)
      yield* play.expect(notice).toExist()
      assert.deepStrictEqual(saved, [{ day: FIRST.day, change: { waist: 76 } }])
    }).pipe(over(layer))
  })
})

describe('erasing a day', () => {
  const ALONE =
    'Seules les mensurations de ce jour seront effacées. Tes pesées et les autres dates resteront intactes.'
  // The values on file
  const QUESTION = [
    'Mensurations',
    'Une seule fiche par jour',
    '‹calendar-days› 28 décembre 2026',
    'Effacer les 8 mesures du 28 décembre ?',
    ALONE,
    'Mesures concernées',
    'Taille 77 cm',
    'Poitrine 93 cm',
    'Épaules 111 cm',
    'Bras gauche 30,5 cm',
    'Bras droit 31 cm',
    'Cuisse gauche 53,5 cm',
    'Cuisse droite 54,5 cm',
    'Hanches 94 cm',
  ]
  const ANSWERS = ['Annuler', '‹trash-2› Effacer les 8 mesures']

  test.effect('asks in the form’s place, then gives it back as it was typed', () => {
    const { layer, erased } = appOver(NOTE, weightOf({ sheets: [LATEST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(WAIST, '80')
      yield* play.click(ERASE)
      yield* play.expect(title('Mensurations')).toExist()
      assert.strictEqual(play.root.head().title, 'Mensurations · Health')
      assert.deepStrictEqual(pageOf(play), [...QUESTION, ...ANSWERS])
      yield* play
        .expect(HtmlLocator.role('group', { name: 'Effacer les 8 mesures du 28 décembre ?' }))
        .toExist()
      yield* play.expect(Locator.tag('details')).toHaveAttribute('open', false)
      yield* play.expect(KEEP).toBeFocused()
      yield* play.expect(WAIST).toBeAbsent()
      yield* play.click(KEEP)
      yield* play.expect(question).toBeAbsent()
      yield* play.expect(TITLE).toExist()
      yield* play.expect(WAIST).toHaveValue('80')
      yield* play.expect(ERASE).toBeFocused()
      assert.deepStrictEqual(erased, [])
    }).pipe(over(layer))
  })

  test.effect('erases that day alone, said over the last one left', () => {
    const { layer, history, erased, server } = appOver(NOTE, weightOf({ sheets: [BEFORE, LATEST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(ERASE)
      yield* play.click(ERASE_ALL)
      yield* play.expect(notice).toHaveText('Mesures du 28 décembre effacées.')
      yield* play.expect(Locator.className('lead')).toHaveText('14 décembre · En cm')
      assert.deepStrictEqual(erased, [LATEST])
      assert.deepStrictEqual(server.sheets, [BEFORE])
      assert.deepStrictEqual(history.entries(), [`${LIST}?day=${TODAY}&said=erased`])
    }).pipe(over(layer))
  })

  test.effect('says one measure as one, then that there is none left', () => {
    const only: Entry = { day: BEFORE.day, waist: 78 }
    const { layer } = appOver(`${NOTE}?day=${BEFORE.day}`, weightOf({ sheets: [only] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Effacer les mesures du 14 décembre'))
      yield* play
        .expect(HtmlLocator.role('group', { name: 'Effacer la mesure du 14 décembre ?' }))
        .toExist()
      yield* play.click(button('Effacer la mesure'))
      yield* play.expect(notice).toHaveText('Mesure du 14 décembre effacée.')
      yield* play.expect(Locator.className('lead')).toHaveText('Aucune mesure pour le moment.')
    }).pipe(over(layer))
  })

  test.effect('erases nothing of a sheet changed elsewhere before it is shown', () => {
    const now: Entry = { day: TODAY, waist: 76, hips: 95 }
    const { layer, erased, server } = appOver(NOTE, weightOf({ sheets: [LATEST, BEFORE] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(ERASE)
      server.sheets = [now, BEFORE]
      yield* play.click(ERASE_ALL)
      // Announced as an alert, in a note's colour: nothing has failed
      yield* play
        .expect(Locator.inside(Locator.inside(question, alert), Locator.attr('class', 'note')))
        .toHaveText('Cette fiche a changé entre-temps. Voici ses valeurs actuelles.')
      // Laid out, without their fold
      assert.deepStrictEqual(pageOf(play), [
        'Mensurations',
        'Une seule fiche par jour',
        '‹calendar-days› 28 décembre 2026',
        '‹circle-alert› Cette fiche a changé entre-temps. Voici ses valeurs actuelles.',
        'Taille 76 cm',
        'Hanches 95 cm',
        'Effacer les 2 mesures du 28 décembre ?',
        ALONE,
        'Annuler',
        '‹trash-2› Effacer les 2 mesures',
      ])
      yield* play.expect(Locator.tag('details')).toBeAbsent()
      yield* play.expect(KEEP).toBeFocused()
      assert.deepStrictEqual(server.sheets, [now, BEFORE])
      yield* play.click(button('Effacer les 2 mesures'))
      yield* play.expect(notice).toHaveText('Mesures du 28 décembre effacées.')
      assert.deepStrictEqual(erased, [LATEST, now])
      assert.deepStrictEqual(server.sheets, [BEFORE])
    }).pipe(over(layer))
  })

  test.effect('holds the question until the next page shows: two presses, one call', () => {
    const { layer, erased, server } = appOver(NOTE, weightOf({ sheets: [LATEST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(ERASE)
      server.write = '3 seconds'
      server.read = '5 seconds'
      yield* play.click(ERASE_ALL)
      // Erased after three seconds, its list read again five later
      for (const passed of ['1 second', '4 seconds', '10 seconds'] as const) {
        yield* play.expect(KEEP).toHaveAttribute('aria-disabled', 'true')
        yield* play.expect(ERASE_ALL).toHaveAttribute('aria-disabled', 'true')
        yield* play.click(ERASE_ALL)
        yield* play.click(KEEP)
        yield* play.expect(question).toExist()
        yield* TestClock.adjust(passed)
      }
      yield* play.expect(notice).toHaveText('Mesures du 28 décembre effacées.')
      assert.strictEqual(erased.length, 1)
    }).pipe(over(layer))
  })

  test.effect('says a refusal in the question, that stays and can be pressed again', () => {
    let isDown = true
    const { layer } = appOver(
      NOTE,
      weightOf(
        { sheets: [LATEST] },
        {
          EraseMeasurements: () =>
            Effect.suspend(() =>
              isDown ? refused() : Effect.succeed({ kind: 'erased' as const })
            ),
        }
      )
    )
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(ERASE)
      yield* play.click(ERASE_ALL)
      yield* play.expect(Locator.inside(question, alert)).toHaveText('boom')
      assert.deepStrictEqual(pageOf(play), [...QUESTION, 'boom', ...ANSWERS])
      isDown = false
      yield* play.click(ERASE_ALL)
      yield* play.expect(notice).toHaveText('Mesures du 28 décembre effacées.')
    }).pipe(over(layer))
  })
})
