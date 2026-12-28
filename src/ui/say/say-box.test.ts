// @vitest-environment happy-dom
import { describe, expect, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer } from 'effect'
import type { Duration } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay, TestMediaQueries } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import type { CaffeineIntake } from '../../caffeine/intake.ts'
import type { Feature } from '../../features.ts'
import type { StatusPeriod } from '../../morning/status.ts'
import type { Said } from '../../say/said.ts'
import { apiOf } from '../testing.ts'

import { leavesOf, restored, SayBox } from './say-box.ts'
import { StandOnKeyboard } from './stand-on-keyboard.ts'

// « Dis-moi » on a test host: opened by its key, what is said sorted by a made-up server, each state
// as the owner sees it, and every write by its own call

const AT = Date.UTC(2026, 11, 23, 9, 0)
const ALL: ReadonlyArray<Feature> = ['memory', 'nutrition', 'caffeine', 'journal', 'body', 'blood']

const said: Said = {
  drafts: [
    {
      kind: 'food',
      meal: 'breakfast',
      day: '2026-12-23',
      foods: [
        {
          helping: {
            name: 'Œuf',
            nutrients: { kcal: 143, carb_g: 0.7, protein_g: 12.6, fat_g: 9.5 },
            quantity: { amount: 100, per: 100, unit: 'g' },
          },
          guessed: true,
        },
      ],
    },
    { kind: 'coffee', drink: 'filter', mg: 95, day: '2026-12-23', clock: null },
    { kind: 'thing', text: 'rappeler le garage lundi matin' },
  ],
  answer: null,
  dropped: ['Un aliment sans nom n’est pas repris.'],
  at: AT,
}

const field = HtmlLocator.role('textbox', { name: 'Dis-moi' })
const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
const drafts = HtmlLocator.role('list', { name: 'À garder' })
const toast = Locator.attr('role', 'status')
// « Dire autre chose » is its last button: the iPhone app finds it there (ios/App/say.js)
const foot = Locator.className('say-foot')
const AGAIN_LAST = /Dire autre chose$/u

const T1 = instantOf(AT)
const T2 = instantOf(AT + 1)

// The server's calls, each logged with what it was given
const serverOf = (options: {
  readonly assistant?: boolean
  readonly features?: ReadonlyArray<Feature>
  readonly about?: boolean
  readonly say?: () => Effect.Effect<Said, Refused>
  // The period of its key a status kept rewrites
  readonly replaced?: StatusPeriod
  readonly deleteFood?: () => Effect.Effect<never, Refused>
  // How long the memory takes to keep a thing
  readonly remembering?: Duration.Input
  readonly deleteCaffeine?: () => Effect.Effect<CaffeineIntake, Refused>
}) => {
  const calls: Array<readonly [string, unknown]> = []
  const log = <A>(name: string, payload: unknown, answer: A) =>
    Effect.sync(() => {
      calls.push([name, payload])
      return answer
    })
  const layer = apiOf({
    SayBox: () =>
      Effect.succeed({
        assistant: options.assistant ?? true,
        features: options.features ?? ALL,
        about: options.about ?? false,
      }),
    Say: (payload) =>
      Effect.flatMap(log('Say', payload, null), () =>
        (options.say ?? (() => Effect.succeed(said)))()
      ),
    LogFood: (payload) =>
      log('LogFood', payload, { day: '2026-12-23', foods: [{ id: T1, name: 'Œuf' }] } as never),
    LogCaffeine: (payload) => log('LogCaffeine', payload, { time: T2, kind: payload.kind, mg: 95 }),
    Remember: (payload) =>
      Effect.delay(
        log('Remember', payload, [{ id: T1, text: payload.text, due: null, done: null }]),
        options.remembering ?? 0
      ),
    DeleteFood: (payload) =>
      Effect.andThen(
        log('DeleteFood', payload, null),
        options.deleteFood ?? (() => Effect.succeed({} as never))
      ),
    DeleteCaffeine: (payload) =>
      Effect.andThen(
        log('DeleteCaffeine', payload, null),
        options.deleteCaffeine ??
          (() => Effect.succeed({ time: T2, kind: 'filter' as const, mg: 95 }))
      ),
    ForgetThings: (payload) => log('ForgetThings', payload, []),
    LogNote: (payload) =>
      log('LogNote', payload, { time: T1, day: payload.day ?? '2026-12-23', text: payload.text }),
    SetStatus: (payload) =>
      log('SetStatus', payload, { saved: payload, replaced: options.replaced ?? null }),
    DeleteStatus: (payload) => log('DeleteStatus', payload, { ...payload, note: 'malade' }),
  }).pipe(Layer.provideMerge(Layer.merge(TestHost.layer(), TestMediaQueries.layer)))
  return { calls, layer }
}

const ILL: StatusPeriod = { from: '2026-12-21', to: '2026-12-31', kind: 'ill', note: 'grippe' }
const stillIll = (replaces: StatusPeriod | null): Said => ({
  drafts: [
    { kind: 'status', status: 'ill', from: '2026-12-21', to: null, note: 'malade', replaces },
  ],
  answer: null,
  dropped: [],
  at: AT,
})

const names = (calls: ReadonlyArray<readonly [string, unknown]>) => Arr.map(calls, ([name]) => name)
const row = (kind: string, name: string) =>
  Locator.inside(HtmlLocator.role('listitem', { name: kind }), button(name))

describe('SayBox', () => {
  test.effect('sorts what is said in drafts, keeps them all, and undoes them', () => {
    const server = serverOf({})
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      // It follows an iPhone's keyboard, which covers the page's bottom
      yield* play.mounted(StandOnKeyboard, {
        top: 0,
        bottom: 508,
        inset: 336,
        resizing: false,
      })
      yield* play
        .expect(Locator.text('Ce que tu écris part chez Claude.', { exact: false }))
        .toExist()
      // The empty field's shortcuts, of the parts on
      yield* play.expect(button('Un double long')).toExist()
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Une douleur' }))
        .toHaveAttribute('href', '/body')
      yield* play.type(field, 'deux œufs, un café, rappeler le garage lundi matin')
      yield* play.expect(button('Un double long')).toBeAbsent()
      yield* play.click(button('Envoyer'))
      expect(server.calls[0]).toStrictEqual([
        'Say',
        { text: 'deux œufs, un café, rappeler le garage lundi matin', photo: null, about: false },
      ])
      // Its words stay over what was made of them
      yield* play
        .expect(Locator.text('«\u00A0deux œufs, un café, rappeler le garage lundi matin\u00A0»'))
        .toExist()
      yield* play.expect(Locator.text('3 brouillons à relire')).toExist()
      yield* play
        .expect(drafts)
        .toHaveText(
          /Repas\s*Petit-déjeuner, aujourd’hui\s*Œuf\s*100 g, 143 kcal\s*Quantité estimée à l’œil/u
        )
      yield* play.expect(drafts).toHaveText(/Café\s*Café filtre \/ allongé\s*95 mg, maintenant/u)
      yield* play
        .expect(drafts)
        .toHaveText(/À retenir\s*rappeler le garage lundi matin\s*lundi 28 décembre à 09:00/u)
      yield* play.expect(Locator.text('Un aliment sans nom n’est pas repris.')).toExist()

      yield* play.click(button('Tout garder'))
      expect(names(server.calls)).toStrictEqual(['Say', 'LogFood', 'LogCaffeine', 'Remember'])
      expect(server.calls[2]?.[1]).toStrictEqual({ kind: 'filter', mg: 95 })
      yield* play.expect(toast).toHaveText('C’est noté.Annuler')
      yield* play.expect(Locator.attr('id', 'say')).toHaveAttribute('popover', 'auto')

      // The last kept is undone first
      yield* play.click(button('Annuler'))
      expect(Arr.drop(names(server.calls), 4)).toStrictEqual([
        'ForgetThings',
        'DeleteCaffeine',
        'DeleteFood',
      ])
      yield* play.expect(toast).toBeAbsent()
    }).pipe(over(server.layer))
  })

  test.effect('keeps one draft changed in place, and drops another', () => {
    const server = serverOf({})
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('k', { ctrl: true })
      yield* play.type(field, 'deux œufs, un café, rappeler le garage lundi matin')
      yield* play.click(button('Envoyer'))
      yield* play.click(row('À retenir', 'Modifier'))
      yield* play.type(
        HtmlLocator.role('textbox', { name: 'À retenir' }),
        'rappeler le garage mardi'
      )
      yield* play.expect(drafts).toHaveText(/rappeler le garage mardi\s*mardi 29 décembre/u)
      yield* play.click(row('À retenir', 'Garder'))
      expect(server.calls.at(-1)).toStrictEqual(['Remember', { text: 'rappeler le garage mardi' }])
      yield* play.click(row('Café', 'Retirer'))
      yield* play.expect(HtmlLocator.role('listitem', { name: 'Café' })).toBeAbsent()
      yield* play.expect(drafts).toHaveText(/^Repas\s*Petit-déjeuner/u)
      // The last one is kept from the foot
      yield* play.expect(Locator.text('1 brouillon à relire')).toExist()
      yield* play.expect(row('Repas', 'Garder')).toBeAbsent()
      yield* play.click(button('Garder'))
      expect(server.calls.at(-1)?.[0]).toBe('LogFood')
    }).pipe(over(server.layer))
  })

  // Claude guesses a plate by eye: its grams are put right on the draft, a comma included
  test.effect('changes the quantity of a food, and keeps none that cannot be', () => {
    const server = serverOf({})
    const grams = HtmlLocator.role('textbox', { name: 'Quantité de Œuf' })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, 'deux œufs, un café, rappeler le garage lundi matin')
      yield* play.click(button('Envoyer'))
      yield* play.click(row('Repas', 'Modifier'))
      yield* play.expect(grams).toHaveValue('100')
      yield* play.type(grams, '')
      yield* play.expect(grams).toHaveValue('')
      yield* play.click(row('Repas', 'Garder'))
      yield* play
        .expect(Locator.attr('role', 'alert'))
        .toHaveText('Œuf : la quantité va de 0,1 à 5 000.')
      yield* play.type(grams, '62,')
      yield* play.expect(grams).toHaveValue('62,')
      yield* play.type(grams, '62,5')
      yield* play.expect(drafts).toHaveText(/Œuf\s*63 g, 89 kcal/u)
      yield* play.expect(Locator.text('Quantité estimée à l’œil')).toBeAbsent()
      yield* play.click(row('Repas', 'Garder'))
      expect(server.calls.at(-1)).toMatchObject([
        'LogFood',
        { foods: [{ name: 'Œuf', quantity: { amount: 62.5, per: 100, unit: 'g' } }] },
      ])
      expect(names(server.calls)).toStrictEqual(['Say', 'LogFood'])
    }).pipe(over(server.layer))
  })

  // Claude reads the day and the hour: what it misread is put right on the draft
  test.effect('changes the day of a meal, the hour and the day of a drink', () => {
    const server = serverOf({})
    const hour = HtmlLocator.label('Heure (vide si c’est maintenant)')
    const day = HtmlLocator.label('Jour')
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, 'deux œufs, un café, rappeler le garage lundi matin')
      yield* play.click(button('Envoyer'))
      yield* play.click(row('Repas', 'Modifier'))
      yield* play.type(day, '2026-12-22')
      yield* play.expect(drafts).toHaveText(/Petit-déjeuner, hier/u)
      yield* play.click(row('Repas', 'Garder'))
      expect(server.calls.at(-1)).toMatchObject(['LogFood', { day: '2026-12-22' }])

      yield* play.click(row('Café', 'Modifier'))
      // A drink of now has no day to change
      yield* play.expect(day).toBeAbsent()
      yield* play.type(hour, '22:00')
      yield* play.type(day, '2026-12-22')
      yield* play.expect(drafts).toHaveText(/95 mg, hier à 22:00/u)
      yield* play.type(hour, '')
      yield* play.expect(drafts).toHaveText(/95 mg, maintenant/u)
      yield* play.type(hour, '08:00')
      yield* play.expect(drafts).toHaveText(/95 mg, aujourd’hui à 08:00/u)
      yield* play.click(row('Café', 'Garder'))
      expect(server.calls.at(-1)).toStrictEqual([
        'LogCaffeine',
        { kind: 'filter', mg: 95, day: '2026-12-23', time: '08:00' },
      ])
    }).pipe(over(server.layer))
  })

  test.effect('answers a question, and says first that the week’s figures leave', () => {
    const server = serverOf({
      say: () => Effect.succeed({ drafts: [], answer: 'Oui, en facile.', dropped: [], at: AT }),
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      // An example of the empty field, written by a tap
      yield* play.click(button('« je peux courir ce soir ? »'))
      yield* play.expect(field).toHaveValue('je peux courir ce soir ?')
      yield* play
        .expect(
          Locator.text(
            'Ta question, tes séances, tes repas, ton poids et ce que tu as noté partent chez Claude.',
            { exact: false }
          )
        )
        .toExist()
      yield* play.click(button('Envoyer'))
      yield* play.expect(Locator.text('Oui, en facile.')).toExist()
      // Under the question it answers
      yield* play.expect(Locator.text('«\u00A0je peux courir ce soir ?\u00A0»')).toExist()
      yield* play.expect(foot).toHaveText(AGAIN_LAST)
      yield* play.click(button('Dire autre chose'))
      yield* play.expect(field).toHaveValue('')
    }).pipe(over(server.layer))
  })

  test.effect('shows what is read, and drops it with the words kept', () => {
    const server = serverOf({ say: () => Effect.never })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, 'une banane')
      yield* play.click(button('Envoyer'))
      yield* play.expect(Locator.text('Claude lit…')).toExist()
      yield* play.expect(HtmlLocator.role('blockquote')).toHaveText('une banane')
      yield* play.click(button('Laisse tomber'))
      yield* play.expect(field).toHaveValue('une banane')
    }).pipe(over(server.layer))
  })

  test.effect('fails with the words kept, and keeps them as they are in the memory', () => {
    const server = serverOf({
      say: () =>
        Effect.fail(
          new Refused({ status: 400, message: 'Claude n’a pas répondu. Réessaie dans un instant.' })
        ),
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, 'le code du portail est 4512')
      yield* play.click(button('Envoyer'))
      yield* play
        .expect(HtmlLocator.role('alert'))
        .toHaveText('Claude n’a pas répondu. Réessaie dans un instant.')
      yield* play.expect(field).toHaveValue('le code du portail est 4512')
      yield* play.expect(button('Réessayer')).toExist()
      yield* play.click(button('Garder tel quel dans la mémoire'))
      expect(server.calls.at(-1)).toStrictEqual([
        'Remember',
        { text: 'le code du portail est 4512' },
      ])
      yield* play.expect(toast).toHaveText('C’est noté.Annuler')
      yield* play.press('/')
      yield* play.expect(field).toHaveValue('')
      yield* TestClock.adjust('10 seconds')
      yield* play.expect(toast).toBeAbsent()
    }).pipe(over(server.layer))
  })

  test.effect('without Claude, keeps what is typed in the memory and says so', () => {
    const server = serverOf({ assistant: false, features: ['memory'] })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play
        .expect(Locator.text('Claude ne lit pas ici. Ce que tu écris va tel quel dans ta mémoire.'))
        .toExist()
      yield* play.expect(HtmlLocator.label('Photo')).toBeAbsent()
      yield* play.expect(button('Un double long')).toBeAbsent()
      yield* play.type(field, 'acheter du pain')
      yield* play.click(button('Garder dans la mémoire'))
      expect(names(server.calls)).toStrictEqual(['Remember'])
    }).pipe(over(server.layer))
  })

  test.effect('logs the usual coffee in one tap, with its undo', () => {
    const server = serverOf({})
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.click(button('Un double long'))
      expect(server.calls).toStrictEqual([['LogCaffeine', { kind: 'double_long' }]])
      yield* play.click(button('Annuler'))
      expect(server.calls.at(-1)).toStrictEqual(['DeleteCaffeine', { time: T2 }])
    }).pipe(over(server.layer))
  })

  test.effect('puts back the period a kept one rewrote when it is undone', () => {
    const server = serverOf({ say: () => Effect.succeed(stillIll(ILL)), replaced: ILL })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, 'toujours malade depuis lundi')
      yield* play.click(button('Envoyer'))
      yield* play
        .expect(drafts)
        .toHaveText(/Remplace la période du lundi 21 au jeudi 31 décembre\./u)
      yield* play.click(button('Garder'))
      expect(server.calls.at(-1)).toStrictEqual([
        'SetStatus',
        { from: '2026-12-21', kind: 'ill', note: 'malade' },
      ])
      yield* play.click(button('Annuler'))
      expect(server.calls.at(-1)).toStrictEqual(['SetStatus', ILL])
    }).pipe(over(server.layer))
  })

  test.effect('changes the days of a period in place', () => {
    const server = serverOf({ say: () => Effect.succeed(stillIll(null)) })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, 'malade depuis lundi')
      yield* play.click(button('Envoyer'))
      yield* play.click(row('Période', 'Modifier'))
      yield* play.type(HtmlLocator.label('Depuis'), '2026-12-22')
      yield* play.type(HtmlLocator.label('Jusqu’au (vide si tu ne sais pas)'), '2026-12-27')
      yield* play.expect(drafts).toHaveText(/Malade depuis hier, jusqu’au dimanche 27 décembre/u)
      yield* play.click(button('Garder'))
      expect(server.calls.at(-1)).toStrictEqual([
        'SetStatus',
        { from: '2026-12-22', to: '2026-12-27', kind: 'ill', note: 'malade' },
      ])
    }).pipe(over(server.layer))
  })

  test.effect('sends no period whose last day comes before its first', () => {
    const server = serverOf({ say: () => Effect.succeed(stillIll(null)) })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, 'malade depuis lundi')
      yield* play.click(button('Envoyer'))
      yield* play.click(row('Période', 'Modifier'))
      yield* play.type(HtmlLocator.label('Jusqu’au (vide si tu ne sais pas)'), '2026-12-20')
      yield* play.click(button('Garder'))
      expect(names(server.calls)).toStrictEqual(['Say'])
      const refused = Locator.text('Son dernier jour tombe avant le premier.')
      yield* play.expect(refused).toExist()
      yield* play.type(HtmlLocator.label('Jusqu’au (vide si tu ne sais pas)'), '2026-12-21')
      yield* play.expect(refused).toBeAbsent()
      yield* play.click(button('Garder'))
      expect(names(server.calls)).toStrictEqual(['Say', 'SetStatus'])
    }).pipe(over(server.layer))
  })

  test.effect('deletes a kept period that rewrote none when it is undone', () => {
    const server = serverOf({ say: () => Effect.succeed(stillIll(null)) })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, 'malade depuis lundi')
      yield* play.click(button('Envoyer'))
      yield* play.expect(Locator.text('Remplace', { exact: false })).toBeAbsent()
      yield* play.expect(drafts).toHaveText(/Malade depuis avant-hier, jusqu’à nouvel ordre/u)
      yield* play.click(button('Garder'))
      yield* play.click(button('Annuler'))
      expect(server.calls.at(-1)).toStrictEqual([
        'DeleteStatus',
        { from: '2026-12-21', kind: 'ill' },
      ])
    }).pipe(over(server.layer))
  })

  test.effect(
    'undoes each receipt on its own, says a failure in the toast, and retries it alone',
    () => {
      let refusals = 1
      const server = serverOf({
        // Gone already: counted as taken back
        deleteFood: () =>
          Effect.fail(
            new Refused({ status: 400, message: 'Cet aliment n’est plus dans le journal.' })
          ),
        deleteCaffeine: () =>
          refusals-- > 0
            ? Effect.fail(new Refused({ status: 500, message: 'Le serveur ne répond pas.' }))
            : Effect.succeed({ time: T2, kind: 'filter' as const, mg: 95 }),
      })
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(SayBox, {})
        yield* play.press('/')
        yield* play.type(field, 'deux œufs, un café, rappeler le garage lundi matin')
        yield* play.click(button('Envoyer'))
        yield* play.click(button('Tout garder'))
        yield* play.click(button('Annuler'))
        expect(Arr.drop(names(server.calls), 4)).toStrictEqual([
          'ForgetThings',
          'DeleteCaffeine',
          'DeleteFood',
        ])
        yield* play.expect(toast).toHaveText('Le serveur ne répond pas.Réessayer d’annuler')
        // It stays while it failed
        yield* TestClock.adjust('10 seconds')
        yield* play.expect(toast).toExist()
        yield* play.click(button('Réessayer d’annuler'))
        expect(Arr.drop(names(server.calls), 7)).toStrictEqual(['DeleteCaffeine'])
        yield* play.expect(toast).toBeAbsent()
      }).pipe(over(server.layer))
    }
  )

  test.effect('keeps « Annuler » for what was kept when the drafts are left', () => {
    const server = serverOf({})
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, 'deux œufs, un café, rappeler le garage lundi matin')
      yield* play.click(button('Envoyer'))
      yield* play.click(row('À retenir', 'Garder'))
      yield* play.expect(toast).toBeAbsent()
      yield* play.click(button('Dire autre chose'))
      yield* play.expect(toast).toHaveText('C’est noté.Annuler')
      yield* play.click(button('Annuler'))
      expect(server.calls.at(-1)).toStrictEqual(['ForgetThings', { ids: [T1] }])
    }).pipe(over(server.layer))
  })

  test.effect('takes the last draft away, and gives it back', () => {
    const server = serverOf({ say: () => Effect.succeed(stillIll(null)) })
    const box = HtmlLocator.role('dialog', { name: 'Dis-moi' })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, 'malade depuis lundi\n')
      yield* play.click(button('Envoyer'))
      yield* play.click(row('Période', 'Modifier'))
      yield* play.type(HtmlLocator.label('Depuis'), '2026-12-22')
      yield* play.click(row('Période', 'Retirer'))
      yield* play.expect(Locator.text('Brouillon retiré')).toExist()
      yield* play.expect(Locator.text('«\u00A0malade depuis lundi\u00A0»')).toExist()
      yield* play.expect(button('Rétablir le brouillon')).toBeFocused()
      yield* play.expect(button('Garder')).toBeAbsent()
      yield* play.expect(foot).toHaveText(/^Fermer\s*Dire autre chose$/u)

      yield* play.click(button('Rétablir le brouillon'))
      yield* play.expect(Locator.text('1 brouillon à relire')).toExist()
      // As it was changed
      yield* play.expect(drafts).toHaveText(/Malade depuis hier/u)
      yield* play.expect(row('Période', 'Modifier')).toBeFocused()

      yield* play.click(row('Période', 'Retirer'))
      yield* play.click(Locator.inside(foot, button('Fermer')))
      yield* play.expect(box).toBeAbsent()
      yield* play.press('/')
      yield* play.expect(field).toHaveValue('')
      expect(names(server.calls)).toStrictEqual(['Say'])
    }).pipe(over(server.layer))
  })

  test.effect('closes on what was kept when the last draft is taken away', () => {
    const server = serverOf({})
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, 'deux œufs, un café, rappeler le garage lundi matin')
      yield* play.click(button('Envoyer'))
      yield* play.click(row('Repas', 'Garder'))
      yield* play.click(row('Café', 'Retirer'))
      yield* play.click(row('À retenir', 'Retirer'))
      yield* play.expect(button('Rétablir le brouillon')).toBeAbsent()
      yield* play.expect(toast).toHaveText('C’est noté.Annuler')
    }).pipe(over(server.layer))
  })

  test.effect('leaves and drops no draft while one is being kept', () => {
    const server = serverOf({ remembering: '1 second' })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, 'deux œufs, un café, rappeler le garage lundi matin')
      yield* play.click(button('Envoyer'))
      yield* play.click(row('À retenir', 'Garder'))
      yield* play.expect(button('Dire autre chose')).toBeDisabled()
      yield* play.expect(row('Café', 'Retirer')).toBeDisabled()
      yield* play.expect(row('À retenir', 'Modifier')).toBeDisabled()
      yield* TestClock.adjust('1 second')
      yield* play.click(button('Dire autre chose'))
      yield* play.expect(toast).toHaveText('C’est noté.Annuler')
      yield* play.click(button('Annuler'))
      expect(server.calls.at(-1)).toStrictEqual(['ForgetThings', { ids: [T1] }])
    }).pipe(over(server.layer))
  })

  test.effect('says an undo that failed after « C’est noté. » had gone', () => {
    const server = serverOf({
      deleteCaffeine: () =>
        Effect.delay(
          Effect.fail(new Refused({ status: 500, message: 'Le serveur ne répond pas.' })),
          '5 seconds'
        ),
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.click(button('Un double long'))
      yield* TestClock.adjust('5 seconds')
      yield* play.click(button('Annuler'))
      yield* TestClock.adjust('4 seconds')
      yield* play.expect(toast).toBeAbsent()
      yield* TestClock.adjust('1 second')
      yield* play.expect(toast).toHaveText('Le serveur ne répond pas.Réessayer d’annuler')
    }).pipe(over(server.layer))
  })

  test.effect('shows when a pain began, to change or to leave out', () => {
    const pain = {
      kind: 'note',
      text: 'mal au genou depuis 3 jours',
      day: '2026-12-23',
      body: {
        structure: 'patellar_ligament_r',
        side: 'right',
        pain: 4,
        kind: 'sourde',
        when: [],
        since: '2026-12-20',
      },
      where: 'tendon rotulien droit',
    } as const
    const server = serverOf({
      say: () => Effect.succeed({ drafts: [pain], answer: null, dropped: [], at: AT }),
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, 'mal au genou depuis 3 jours')
      yield* play.click(button('Envoyer'))
      yield* play
        .expect(drafts)
        .toHaveText(
          /Aujourd’hui, sur ta carte du corps, tendon rotulien droit à 4 sur 10, sourde, depuis dimanche 20 décembre/u
        )
      yield* play.click(row('Note', 'Modifier'))
      yield* play.type(HtmlLocator.label('Depuis (vide si tu ne sais pas)'), '2026-12-21')
      yield* play.expect(drafts).toHaveText(/depuis avant-hier/u)
      yield* play.type(HtmlLocator.label('Depuis (vide si tu ne sais pas)'), '')
      yield* play.expect(drafts).toHaveText(/à 4 sur 10, sourde(?!, depuis)/u)
    }).pipe(over(server.layer))
  })

  test.effect('keeps a pain on the day it was felt, never one before it began', () => {
    const body = {
      structure: 'patella_r',
      side: 'right',
      pain: 6,
      kind: 'sourde',
      when: [],
      since: '2026-12-22',
    } as const
    const text = 'hier soir mal au genou droit, 6 sur 10'
    const server = serverOf({
      say: () =>
        Effect.succeed({
          drafts: [{ kind: 'note', text, day: '2026-12-22', body, where: 'genou droit' }],
          answer: null,
          dropped: [],
          at: AT,
        }),
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, text)
      yield* play.click(button('Envoyer'))
      yield* play.expect(drafts).toHaveText(/Hier, sur ta carte du corps, genou droit à 6 sur 10/u)
      yield* play.click(row('Note', 'Modifier'))
      yield* play.type(HtmlLocator.label('Jour'), '2026-12-21')
      yield* play.click(button('Garder'))
      expect(names(server.calls)).toStrictEqual(['Say'])
      yield* play.expect(Locator.text('Cette douleur commence après le jour de la note.')).toExist()
      yield* play.type(HtmlLocator.label('Jour'), '2026-12-22')
      yield* play.click(button('Garder'))
      expect(server.calls.at(-1)).toStrictEqual(['LogNote', { day: '2026-12-22', text, body }])
    }).pipe(over(server.layer))
  })

  test.effect('keeps the words that came to nothing, to keep as they are or say again', () => {
    const server = serverOf({
      say: () => Effect.succeed({ drafts: [], answer: null, dropped: [], at: AT }),
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, 'le code du portail est 4512')
      yield* play.click(button('Envoyer'))
      yield* play.expect(Locator.text('Rien à garder là-dedans.')).toExist()
      yield* play.expect(foot).toHaveText(AGAIN_LAST)
      yield* play.click(button('Dire autre chose'))
      yield* play.expect(field).toHaveValue('le code du portail est 4512')
      yield* play.click(button('Envoyer'))
      yield* play.click(button('Garder tel quel dans la mémoire'))
      expect(server.calls.at(-1)).toStrictEqual([
        'Remember',
        { text: 'le code du portail est 4512' },
      ])
      yield* play.expect(toast).toHaveText('C’est noté.Annuler')
    }).pipe(over(server.layer))
  })

  test.effect('sends with a question what its sentence said of the reader', () => {
    const server = serverOf({ about: true })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, 'je peux courir ?')
      yield* play
        .expect(Locator.className('ask-sent'))
        .toHaveText(/ce que tu gardes à ton sujet \(santé comprise\)/u)
      yield* play.click(button('Envoyer'))
      expect(server.calls[0]).toStrictEqual([
        'Say',
        { text: 'je peux courir ?', photo: null, about: true },
      ])
    }).pipe(over(server.layer))
  })

  test.effect('names what a question sends, of the parts on, its photo too', () =>
    Effect.sync(() => {
      expect(
        leavesOf('je peux courir ?', true, {
          about: false,
          features: ['today', 'body', 'nutrition', 'memory'],
        })
      ).toBe(
        'Ta question, ta photo, tes nuits, tes séances, tes repas, ton poids, une maladie ou une blessure notée, tes douleurs et ce que tu as noté partent chez Claude.'
      )
      expect(leavesOf('je peux courir ?', false, { about: false, features: [] })).toBe(
        'Ta question et tes séances partent chez Claude.'
      )
      expect(
        leavesOf('je peux courir ?', false, { about: true, features: ['memory', 'goals'] })
      ).toBe(
        'Ta question, tes séances, ce que tu as noté, ce que tu gardes à ton sujet (santé comprise) et tes objectifs partent chez Claude.'
      )
      // Never with what is only sorted
      expect(leavesOf('deux œufs', false, { about: true, features: ['memory'] })).toBe(
        'Ce que tu écris part chez Claude.'
      )
      expect(leavesOf('deux œufs', true, { about: false, features: ['today'] })).toBe(
        'Ce que tu écris et ta photo partent chez Claude.'
      )
    })
  )

  test.effect('says that the goals leave too, with any sentence, while they are on', () =>
    Effect.sync(() => {
      expect(leavesOf('', false, { about: false, features: ['goals'] })).toBe(
        'Ce que tu écris et la liste de tes objectifs partent chez Claude.'
      )
      expect(leavesOf('40 min de piano', true, { about: false, features: ['goals'] })).toBe(
        'Ce que tu écris, ta photo et la liste de tes objectifs partent chez Claude.'
      )
      expect(leavesOf(' ', true, { about: false, features: ['goals'] })).toBe(
        'Ta photo et la liste de tes objectifs partent chez Claude.'
      )
      expect(
        leavesOf('où en est le piano ?', false, { about: false, features: ['memory', 'goals'] })
      ).toBe('Ta question, tes séances, ce que tu as noté et tes objectifs partent chez Claude.')
    })
  )

  test.effect('Back brings neither the open box nor « Annuler » back', () =>
    Effect.sync(() => {
      const model = {
        open: true,
        desktop: false,
        text: '',
        photo: null,
        state: { _tag: 'Writing' as const },
        asked: 1,
        next: 2,
        pending: true,
        error: null,
        toast: { id: 1, receipts: [{ kind: 'coffee' as const, time: T2 }], error: null },
      }
      expect(restored(model)).toStrictEqual({ ...model, open: false, pending: false, toast: null })
    })
  )

  test.effect('says a period to come from its first day', () => {
    const server = serverOf({
      say: () =>
        Effect.succeed({
          drafts: [
            {
              kind: 'status',
              status: 'holiday',
              from: '2026-12-28',
              to: '2026-12-31',
              note: 'vacances',
              replaces: null,
            },
          ],
          answer: null,
          dropped: [],
          at: AT,
        }),
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, 'en vacances du 28 au 31')
      yield* play.click(button('Envoyer'))
      yield* play.expect(drafts).toHaveText(/En vacances du lundi 28 au jeudi 31 décembre/u)
    }).pipe(over(server.layer))
  })

  test.effect('sends on Enter at a desk, and makes a line of it on a phone', () => {
    const server = serverOf({})
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SayBox, {})
      yield* play.press('/')
      yield* play.type(field, 'une pomme')
      yield* play.keydown(field, 'Enter')
      yield* play.expectIgnored()
      expect(server.calls).toStrictEqual([])
      yield* TestMediaQueries.set('(hover: hover) and (pointer: fine)', true)
      yield* play.keydown(field, 'Enter', { shift: true })
      yield* play.expectIgnored()
      expect(server.calls).toStrictEqual([])
      yield* play.keydown(field, 'Enter')
      expect(names(server.calls)).toStrictEqual(['Say'])
    }).pipe(over(server.layer))
  })
})
