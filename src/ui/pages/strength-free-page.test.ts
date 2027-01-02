// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, String as Str } from 'effect'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { SavedLog } from '../../strength/log.ts'
import type { Choice } from '../../strength/strength.ts'
import { App } from '../app.ts'
import { AppRoute } from '../routes.ts'
import { FREE_KEY } from '../strength/free.ts'
import { deviceOf, jsonOf, LUNGE, PLANK, ROW } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

// A free session through the whole app, made up, begun on Saturday 26 December 2026 in the evening

const EVENING = Date.parse('2026-12-26T22:30:00.000Z')
const minutes = (count: number) => TestClock.adjust(`${count} minutes`)

const FREE = '/renfo/libre'
const LIST = '/renfo/libre?step=add'
const sets = ({ id }: Choice) => `/renfo/libre?exercise=${id}`

const CHOICES: ReadonlyArray<Choice> = [
  LUNGE,
  ROW,
  PLANK,
  ...Arr.makeBy(30, (n) => ({ ...ROW, id: `other_${n}`, name: `Exercice ${n}`, needs: 'Machine' })),
]

const at = (url: string, calls: Parameters<typeof apiOf>[0] = {}) => {
  const { device, layer } = deviceOf()
  const saved: Array<SavedLog> = []
  const history = Router.memoryHistory(url)
  return {
    device,
    saved,
    history,
    layer: Layer.mergeAll(
      layer,
      Router.memory({ routes: AppRoute, history }),
      apiOf({
        Settings: () =>
          Effect.succeed({ theme: 'refuge' as const, features: ['strength' as const] }),
        StrengthChoices: () => Effect.succeed(CHOICES),
        StrengthSave: (log) => Effect.sync(() => void saved.push(log)),
        ...calls,
      })
    ).pipe(Layer.provideMerge(TestHost.layer())),
  }
}

const opened = Effect.gen(function* () {
  yield* TestClock.setTime(EVENING)
  const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
  const { navigate, back } = yield* Router.Router
  return { ...play, navigate, back }
})
type Play = Effect.Success<typeof opened>

const title = (name: string) => HtmlLocator.role('heading', { name, level: 1 })
const button = (name: string) => HtmlLocator.role('button', { name })
const link = (name: string) => HtmlLocator.role('link', { name })
const field = (name: string) => HtmlLocator.label(name)
const load = HtmlLocator.role('textbox', { name: /^Charge/u })
// A form's field keeps what is typed in it to itself
const fill = ({ root }: Play, locator: Locator.Locator, value: string) =>
  Effect.sync(() => {
    const input = root.get(locator)
    assert(input._tag === 'Element')
    input.props['value'] = value
  })
const alert = Locator.className('error')
const note = Locator.className('gym-note')
const held = Locator.className('gym-sets')
const rowsIn = ({ root }: Play) =>
  Arr.map(root.all(Locator.inside(held, Locator.tag('li'))), (row) => Locator.textOf(row))

const ROW_SETS = 'Tirage à la barre3 séries de 10 · 30 kg'
const PLANK_SETS = 'Planche3 séries de 30 s'

// From the form of the exercise, by the list as one goes there
const add = Effect.fnUntraced(function* (play: Play, choice: Choice) {
  yield* play.navigate(LIST)
  yield* play.navigate(sets(choice))
  if (choice.equipment !== 'bodyweight') {
    yield* play.expect(title(choice.name)).toExist()
    yield* fill(play, load, '30')
  }
  yield* play.click(button('Ajouter les séries'))
  yield* play.expect(title('Séance libre')).toExist()
  yield* minutes(1)
})

describe('a free session', () => {
  test.effect('from the first exercise to the logbook', () => {
    const { layer, history, saved, device } = at(FREE)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(Locator.className('lead')).toHaveText('Samedi 26 décembre')
      yield* play
        .expect(Locator.className('dose-text'))
        .toHaveText('Ajoute ton premier exercice pour commencer.')
      yield* play.expect(button('Terminer la séance')).toBeAbsent()
      yield* play.expect(link('Ajouter un exercice')).toHaveAttribute('href', LIST)

      yield* play.navigate(LIST)
      yield* play.expect(title('Ajouter un exercice')).toBeFocused()
      yield* play.expect(Locator.className('sub')).toHaveText('33 exercices, les 20 premiers ici')
      yield* play.type(field('Chercher un exercice'), 'zut')
      yield* play.expect(Locator.className('sub')).toHaveText('Aucun exercice trouvé.')
      yield* play.type(field('Chercher un exercice'), 'haltere FENTE')
      yield* play.expect(Locator.className('sub')).toHaveText('1 exercice')
      yield* play
        .expect(Locator.inside(Locator.className('choices'), Locator.tag('a')))
        .toHaveAttribute('href', sets(LUNGE))

      // Its last time fills it
      yield* play.navigate(sets(LUNGE))
      yield* play.expect(title('Fente arrière avec haltères')).toBeFocused()
      yield* play.expect(field('Séries')).toHaveValue('4')
      yield* play.expect(field('Répétitions par côté')).toHaveValue('8')
      yield* play.expect(field('Charge par main (kg)')).toHaveValue('12,5')
      yield* play.click(button('Ajouter les séries'))
      yield* play.expect(title('Séance libre')).toBeFocused()
      assert.deepStrictEqual(rowsIn(play), [
        'Fente arrière avec haltères4 séries de 8 par côté · 12,5 kg par main',
      ])
      // The list before it, the sent form gone
      assert.deepStrictEqual(history.entries(), [FREE, LIST, FREE])

      yield* minutes(10)
      yield* play.navigate(sets(PLANK))
      yield* play.expect(field('Secondes')).toHaveValue('30')
      yield* play.expect(load).toBeAbsent()
      yield* play.click(button('Ajouter les séries'))

      yield* play.click(button('Terminer la séance'))
      yield* play.expect(Locator.className('status')).toHaveText('Séance notée.')
      yield* play.expect(title('Séance libre')).toBeFocused()
      yield* play.expect(button('Retirer Planche')).toBeAbsent()
      yield* play.expect(link('Ajouter un exercice')).toBeAbsent()
      yield* play.expect(link('Retour au renfo')).toHaveAttribute('href', '/renfo')
      assert.deepStrictEqual(
        Arr.map(saved, ({ time, finished, source, session, title: named, sets: rows }) => [
          time,
          finished,
          source,
          session,
          named,
          rows.length,
        ]),
        [
          [
            '2026-12-26T22:30:00.000Z',
            '2026-12-26T22:40:00.000Z',
            'free',
            'libre',
            'Séance libre',
            4 * 2 + 3,
          ],
        ]
      )
      assert.include(device.store.get(FREE_KEY), 'Ended')

      // The next one starts from nothing
      yield* play.navigate(LIST)
      yield* play.expect(title('Ajouter un exercice')).toExist()
      yield* play.back
      yield* play.expect(Locator.className('dose-text')).toExist()
    }).pipe(over(layer))
  })

  test.effect('says what is wrong at its field, and adds nothing', () => {
    const { layer, device } = at(sets(ROW))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(title('Tirage à la barre')).toExist()
      for (const [name, typed, said] of [
        ['Séries', '31', 'Vérifie le nombre de séries. La limite est de 30 par exercice.'],
        ['Répétitions', '', 'Saisis de 1 à 300 répétitions.'],
        ['Charge par série (kg)', '-5', 'Saisis une charge entre 0 et 500 kg.'],
      ] as const) {
        yield* fill(play, field(name), typed)
        yield* play.submit(field(name))
        yield* play.expect(alert).toHaveText(said)
        yield* play.expect(field(name)).toBeFocused()
        yield* play.expect(field(name)).toHaveAttribute('aria-invalid', 'true')
        yield* play.expect(Locator.attr('aria-invalid', 'true')).toHaveCount(1)
        // Put right, the next one is asked for
        yield* fill(play, field(name), '5')
      }
      assert.isUndefined(device.store.get(FREE_KEY))
      yield* play.submit(field('Séries'))
      yield* play.expect(title('Séance libre')).toExist()
      assert.deepStrictEqual(rowsIn(play), ['Tirage à la barre5 séries de 5 · 5 kg'])
    }).pipe(over(layer))
  })

  test.effect('takes an exercise out, then puts it back where it was', () => {
    const { layer, device } = at(FREE)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* add(play, ROW)
      yield* add(play, PLANK)
      const before = device.store.get(FREE_KEY)
      const bin = button('Retirer Tirage à la barre')
      const said = Locator.inside(Locator.className('pane'), HtmlLocator.role('status'))

      yield* play.click(bin)
      assert.deepStrictEqual(rowsIn(play), ['Tirage à la barre retiré.Annuler', PLANK_SETS])
      yield* play.expect(said).toHaveText('Tirage à la barre retiré.')
      yield* play.expect(button('Annuler')).toBeFocused()
      assert.notInclude(device.store.get(FREE_KEY), ROW.id)

      yield* play.click(button('Annuler'))
      assert.deepStrictEqual(rowsIn(play), [ROW_SETS, PLANK_SETS])
      yield* play.expect(said).toHaveText('Tirage à la barre rétabli.')
      yield* play.expect(bin).toBeFocused()
      assert.strictEqual(device.store.get(FREE_KEY), before)

      // The list of exercises ends the offer
      yield* play.click(bin)
      yield* play.navigate(LIST)
      yield* play.expect(title('Ajouter un exercice')).toExist()
      yield* play.back
      yield* play.expect(title('Séance libre')).toExist()
      assert.deepStrictEqual(rowsIn(play), [PLANK_SETS])
    }).pipe(over(layer))
  })

  test.effect('goes back to the list of exercises, never to a form already sent', () => {
    const { layer } = at(FREE)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* add(play, ROW)
      yield* play.back
      yield* play.expect(title('Ajouter un exercice')).toBeFocused()
      yield* play.navigate(sets(PLANK))
      yield* play.expect(title('Planche')).toExist()
      yield* play.click(button('Annuler'))
      yield* play.expect(title('Ajouter un exercice')).toBeFocused()
      yield* play.click(button('Retour'))
      yield* play.expect(title('Séance libre')).toBeFocused()
      assert.deepStrictEqual(rowsIn(play), [ROW_SETS])
    }).pipe(over(layer))
  })

  test.effect('is found again, the day it was begun on', () => {
    const first = at(FREE)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* add(play, ROW)
      const again = at(FREE)
      again.device.store.set(FREE_KEY, first.device.store.get(FREE_KEY) ?? '')
      yield* Effect.gen(function* () {
        const reloaded = yield* opened
        yield* minutes(60)
        yield* add(reloaded, PLANK)
        assert.deepStrictEqual(rowsIn(reloaded), [ROW_SETS, PLANK_SETS])
        yield* reloaded.expect(Locator.className('lead')).toHaveText('Samedi 26 décembre')
      }).pipe(over(again.layer))
    }).pipe(over(first.layer))
  })

  test.effect('a refusal says why; sent again, it is the same session', () => {
    let refusals = 1
    const sent: Array<SavedLog> = []
    const { layer } = at(FREE, {
      StrengthSave: (log) =>
        Effect.suspend(() => {
          sent.push(log)
          refusals -= 1
          return refusals < 0
            ? Effect.void
            : Effect.fail(new Refused({ status: 500, message: 'An error has occurred' }))
        }),
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* add(play, ROW)
      yield* play.click(button('Terminer la séance'))
      yield* play.expect(alert).toHaveText('Le serveur ne répond pas.')
      yield* play.click(button('Retirer Tirage à la barre'))
      yield* play.click(button('Annuler'))
      yield* play.expect(alert).toBeAbsent()
      yield* play.click(button('Terminer la séance'))
      yield* play.expect(Locator.className('status')).toHaveText('Séance notée.')
      assert.deepStrictEqual(sent[1], sent[0])
    }).pipe(over(layer))
  })

  test.effect('holds its buttons while it is sent', () => {
    const { layer, device } = at(FREE, { StrengthSave: () => Effect.never })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* add(play, ROW)
      const before = device.store.get(FREE_KEY)
      yield* play.click(button('Terminer la séance'))
      for (const control of [
        button('Terminer la séance'),
        button('Retirer Tirage à la barre'),
        link('Ajouter un exercice'),
      ]) {
        yield* play.expect(control).toHaveAttribute('aria-disabled', 'true')
      }
      yield* play.expect(link('Ajouter un exercice')).toHaveAttribute('href', false)
      yield* play.click(button('Retirer Tirage à la barre'))
      assert.strictEqual(device.store.get(FREE_KEY), before)
    }).pipe(over(layer))
  })

  test.effect('four hours after the last exercise, it can only be ended', () => {
    const { layer, saved } = at(FREE)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* add(play, ROW)
      yield* play.navigate(sets(PLANK))
      yield* play.expect(title('Planche')).toExist()
      yield* minutes(4 * 60 + 1)
      yield* play.click(button('Ajouter les séries'))
      yield* play
        .expect(note)
        .toHaveText(
          'Le dernier ajout remonte à plus de 4 h. Termine cette séance pour en commencer une nouvelle.'
        )
      yield* play.expect(title('Séance libre')).toBeFocused()
      assert.deepStrictEqual(rowsIn(play), [ROW_SETS])
      yield* play.expect(link('Ajouter un exercice')).toBeAbsent()
      yield* play.click(button('Terminer la séance'))
      assert.deepStrictEqual(
        Arr.map(saved, ({ finished }) => finished),
        ['2026-12-26T22:30:00.000Z']
      )
    }).pipe(over(layer))
  })
})

// What this browser holds, changed by another window while the page shows something else
describe('a free session in two windows', () => {
  const draftOf = (...choices: ReadonlyArray<Choice>) =>
    jsonOf({
      _tag: 'Open',
      draft: {
        begun: '2026-12-26T22:00:00.000Z',
        blocks: Arr.map(choices, ({ id, name, equipment, one_side, held: timed }, index) => ({
          at: `2026-12-26T22:0${index}:00.000Z`,
          exercise: id,
          name,
          equipment,
          one_side,
          sets: 3,
          reps: timed ? null : 10,
          seconds: timed ? 30 : null,
          weight_kg: timed ? null : 30,
        })),
      },
    })
  const ended = Str.replace('Open', 'Ended')(draftOf(ROW))

  test.effect('an exercise added in the other one stays', () => {
    const { layer, device } = at(FREE)
    device.store.set(FREE_KEY, draftOf(ROW))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.navigate(sets(PLANK))
      yield* play.expect(title('Planche')).toExist()
      device.store.set(FREE_KEY, draftOf(ROW, LUNGE))
      yield* play.click(button('Ajouter les séries'))
      yield* play.expect(title('Séance libre')).toExist()
      assert.deepStrictEqual(rowsIn(play), [
        ROW_SETS,
        'Fente arrière avec haltères3 séries de 10 par côté · 30 kg par main',
        PLANK_SETS,
      ])
    }).pipe(over(layer))
  })

  test.effect('what was taken out does not come back over what the other one did', () => {
    const { layer, device } = at(FREE)
    device.store.set(FREE_KEY, draftOf(ROW, PLANK))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Retirer Planche'))
      device.store.set(FREE_KEY, draftOf(ROW, LUNGE))
      yield* play.click(button('Annuler'))
      assert.strictEqual(rowsIn(play).length, 2)
      assert.strictEqual(device.store.get(FREE_KEY), draftOf(ROW, LUNGE))
      yield* play.expect(title('Séance libre')).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect.each(['Retirer Tirage à la barre', 'Terminer la séance'])(
    'ended in the other one, « %s » shows it noted and sends nothing',
    (pressed) => {
      const { layer, device, saved } = at(FREE)
      device.store.set(FREE_KEY, draftOf(ROW))
      return Effect.gen(function* () {
        const play = yield* opened
        yield* play.expect(button(pressed)).toExist()
        device.store.set(FREE_KEY, ended)
        yield* play.click(button(pressed))
        yield* play.expect(Locator.className('status')).toHaveText('Séance notée.')
        assert.deepStrictEqual(rowsIn(play), [ROW_SETS])
        assert.deepStrictEqual(saved, [])
      }).pipe(over(layer))
    }
  )

  test.effect('ended in the other one, an exercise added begins the next', () => {
    const { layer, device, saved } = at(FREE)
    device.store.set(FREE_KEY, draftOf(ROW))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.navigate(sets(PLANK))
      yield* play.expect(title('Planche')).toExist()
      device.store.set(FREE_KEY, ended)
      yield* play.click(button('Ajouter les séries'))
      yield* play.expect(title('Séance libre')).toExist()
      assert.deepStrictEqual(rowsIn(play), [PLANK_SETS])
      yield* play.click(button('Terminer la séance'))
      assert.deepStrictEqual(
        Arr.map(saved, ({ time }) => time),
        ['2026-12-26T22:30:00.000Z']
      )
    }).pipe(over(layer))
  })

  test.effect('another session begun there shows, and is not the one sent', () => {
    const { layer, device, saved } = at(FREE)
    device.store.set(FREE_KEY, draftOf(ROW))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(button('Terminer la séance')).toExist()
      device.store.set(FREE_KEY, Str.replaceAll('T22:0', 'T22:1')(draftOf(PLANK)))
      yield* play.click(button('Terminer la séance'))
      assert.deepStrictEqual(rowsIn(play), [PLANK_SETS])
      assert.deepStrictEqual(saved, [])
    }).pipe(over(layer))
  })

  test.effect('a browser that keeps nothing: the page does', () => {
    const { layer, device, saved } = at(FREE)
    device.store.set = () => device.store
    return Effect.gen(function* () {
      const play = yield* opened
      yield* add(play, ROW)
      yield* add(play, PLANK)
      yield* play.click(button('Retirer Tirage à la barre'))
      yield* play.click(button('Annuler'))
      assert.deepStrictEqual(rowsIn(play), [ROW_SETS, PLANK_SETS])
      yield* play.click(button('Terminer la séance'))
      assert.strictEqual(saved.length, 1)
      yield* play.navigate(LIST)
      yield* play.expect(title('Ajouter un exercice')).toExist()
      yield* play.back
      yield* play.expect(Locator.className('dose-text')).toExist()
    }).pipe(over(layer))
  })
})
