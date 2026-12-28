// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer } from 'effect'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { weekOf } from '../../coach/week.ts'
import type { WeekActivity, WeekInputs, WeekPlanned } from '../../coach/week.ts'
import { addDays } from '../../days.ts'
import { DOSE, PIANO } from '../../goals/testing.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

import { WeekPage } from './week-page.ts'

// The /semaine page on a test host, over made-up weeks the coach's own code reads (coach/week.ts):
// the week of Monday 14 December 2026, today its Thursday. Four weeks before hold three runs each.

const WEEK = '2026-12-14'
const TODAY = '2026-12-17'
const day = (offset: number) => addDays(WEEK, offset)

const run = (id: number, on: string, over: Partial<WeekActivity> = {}): WeekActivity => ({
  id,
  day: on,
  sport: 'running',
  name: 'Footing',
  minutes: 50,
  km: 9,
  z45_minutes: 0,
  load: 60,
  ascent_m: 40,
  ...over,
})

const plan = (id: number, on: string, over: Partial<WeekPlanned> = {}): WeekPlanned => ({
  id,
  day: on,
  name: 'Footing',
  description: null,
  sport: 'running',
  steps: null,
  minutes: 50,
  km: 9,
  ...over,
})

const HISTORY = Arr.flatMap(Arr.range(1, 4), (back) =>
  Arr.map([1, 3, 5], (offset) => run(back * 10 + offset, addDays(WEEK, -7 * back + offset)))
)

// Named as a plan names it, its day inside: the page writes it without
const SEUIL = plan(503, day(5), { name: 'Seuil - sam 19/12 - 3 × 10 min', minutes: 60 })

const INPUTS: WeekInputs = {
  week: WEEK,
  today: TODAY,
  first_day: '2026-09-01',
  last_planned: day(5),
  planned: [
    plan(500, day(0)),
    plan(501, day(1), { name: 'Fractionné' }),
    plan(502, day(3), { name: 'Renfo A', sport: 'strength_training', minutes: 40, km: null }),
    SEUIL,
  ],
  activities: [...HISTORY, run(9001, day(0), { minutes: 52, km: 9.4, load: 71 })],
  nights: [],
  statuses: [],
  decision: 'Fais la séance prévue, ta nuit le permet.',
  player: '/renfo/seance?id=B&variant=maison',
  strength: null,
  pains: null,
  goals: null,
  weight: null,
  protein: null,
  races: null,
}

// The week, read again after a move: the Saturday's session on the Sunday
const moved = (inputs: WeekInputs): WeekInputs => ({
  ...inputs,
  planned: Arr.map(inputs.planned, (entry) =>
    entry.id === SEUIL.id ? { ...entry, id: 504, day: day(6) } : entry
  ),
})

const page = (week?: string) =>
  HtmlPlay.make(WeekPage, {
    route: AppRoute.Week({ search: week === undefined ? {} : { week } }),
  })

const hostOf = (api: ReturnType<typeof apiOf>) => api.pipe(Layer.provideMerge(TestHost.layer()))

// The page over a week that one move changes, every Week and MoveWorkout call kept
const tracked = (refusal: string | null = null) => {
  let inputs = INPUTS
  const weeks: Array<unknown> = []
  const moves: Array<unknown> = []
  return {
    weeks,
    moves,
    layer: hostOf(
      apiOf({
        Week: (payload) =>
          Effect.sync(() => {
            weeks.push(payload)
            return weekOf(inputs)
          }),
        MoveWorkout: (payload) =>
          Effect.suspend(() => {
            moves.push(payload)
            if (refusal !== null) {
              return Effect.fail(new Refused({ status: 400, message: refusal }))
            }
            inputs = moved(inputs)
            return Effect.void
          }),
      })
    ),
  }
}

// The elements `outer` matches that hold a match of `inner`
const holding = (outer: Locator.Locator, inner: Locator.Locator) =>
  Locator.make('an element holding another', (root) =>
    Arr.filter(Locator.all(root, outer), (node) => Locator.all(node, inner).length > 0)
  )

const days = Locator.className('week-day')
const lead = Locator.className('lead')
const hero = Locator.className('week-hero')
const figures = Locator.className('figure')
const today = Locator.attr('aria-current', 'date')
const sessionOf = (name: string) => holding(Locator.className('session'), Locator.text(name))

describe('WeekPage', () => {
  test.effect('says the week first, then its seven days, its figures and what to change', () => {
    const { layer, weeks } = tracked()
    return Effect.gen(function* () {
      const play = yield* page()
      assert.strictEqual(play.root.head().title, 'Semaine')
      assert.deepStrictEqual(weeks, [{}])
      yield* play.expect(HtmlLocator.role('heading', { name: 'Cette semaine', level: 1 })).toExist()
      yield* play.expect(Locator.text('Du 14 au 20 décembre')).toExist()
      yield* play
        .expect(lead)
        .toHaveText('1 séance manquée sur 4 prévues. Il en reste 2 d’ici dimanche.')
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Semaine précédente' }))
        .toHaveAttribute('href', '/semaine?week=2026-12-07')
      yield* play.expect(HtmlLocator.role('link', { name: 'Semaine suivante' })).toBeAbsent()

      yield* play.expect(days).toHaveCount(7)
      yield* play
        .expect(Locator.inside(today, HtmlLocator.role('heading', { level: 3 })))
        .toHaveAttribute('aria-label', 'Aujourd’hui, jeudi 17 décembre')
      yield* play
        .expect(today)
        .toHaveText(/^Aujourd’hui17Fais la séance prévue, ta nuit le permet\./u)
      yield* play.expect(sessionOf('Footing')).toHaveText(/^FaiteFooting52 min9,4 km/u)
      yield* play.expect(Locator.inside(sessionOf('Footing'), Locator.text('charge 71'))).toExist()
      yield* play.expect(sessionOf('Footing')).toHaveAttribute('data-state', 'done')
      yield* play
        .expect(Locator.inside(sessionOf('Footing'), HtmlLocator.role('link')))
        .toHaveAttribute('href', '/activities/9001')
      yield* play.expect(sessionOf('Fractionné')).toHaveText('ManquéeFractionné50 min9 km')
      yield* play
        .expect(Locator.inside(sessionOf('Renfo A'), HtmlLocator.role('link', { name: 'Renfo A' })))
        .toHaveAttribute('href', '/renfo/seance?id=B&variant=maison')
      yield* play.expect(Locator.inside(days, Locator.text('Repos'))).toHaveCount(1)
      yield* play.expect(Locator.inside(days, Locator.text('Rien de prévu'))).toHaveCount(2)
      // A session missed or done moves no more; those to come do
      yield* play.expect(HtmlLocator.role('group', { name: /^Déplacer/u })).toHaveCount(0)
      yield* play.expect(Locator.className('move')).toHaveCount(2)

      yield* play
        .expect(HtmlLocator.role('heading', { name: 'Face aux 4 semaines d’avant', level: 2 }))
        .toExist()
      // The hours are the hero, held against the usual; the four other figures under it
      yield* play
        .expect(hero)
        .toHaveText('En mouvement cette semaine0 h 5235 % de tes 2 h 30 habituelles')
      yield* play.expect(figures).toHaveCount(4)
      yield* play
        .expect(Locator.text('La semaine est en cours, ses chiffres montent jusqu’à dimanche.'))
        .toExist()
      yield* play
        .expect(holding(figures, Locator.text('Charge')))
        .toHaveText('Charge71moyenne 18039 % de l’habitude')
      yield* play.expect(holding(figures, Locator.text('Nuits'))).toHaveText('Nuits–inconnue')

      yield* play
        .expect(HtmlLocator.role('heading', { name: 'La semaine prochaine', level: 2 }))
        .toExist()
      yield* play.expect(Locator.text('Rien à changer, continue sur ce rythme.')).toExist()
      yield* play
        .expect(Locator.text('1 séance manquée, charge à 0,4\u00A0fois ta moyenne.'))
        .toExist()

      yield* play
        .expect(HtmlLocator.role('img', { name: /^Heures en mouvement par semaine/u }))
        .toExist()
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Semaine du 28 sept.' }))
        .toHaveAttribute('href', '/semaine?week=2026-09-28')
      // The week read is lit, and leads nowhere: it is this page
      yield* play.expect(HtmlLocator.role('link', { name: 'Semaine du 14 déc.' })).toBeAbsent()
      yield* play.expect(Locator.className('lit')).toHaveCount(1)
      yield* play.expect(Locator.text('Comment c’est calculé')).toExist()
    }).pipe(over(layer))
  })

  test.effect('shows what a goal needs, and what the week did of its dose', () => {
    const goals: WeekInputs['goals'] = {
      done: 3,
      due: 5,
      lever: {
        goal: PIANO,
        title: 'Apprendre le piano',
        fact: 'Trois fois en 28 jours, tu as manqué de temps.',
        idea: 'Essaie après le déjeuner.',
      },
      figures: [{ name: 'Jouer', amount: 100, dose: DOSE, rate: { done: 3, due: 5 } }],
    }
    return Effect.gen(function* () {
      const play = yield* page()
      const change = Locator.className('change')
      yield* play
        .expect(change)
        .toHaveText(
          /^À changer la semaine prochainePour «\sApprendre le piano\s», essaie après le déjeuner\.Trois fois en 28 jours, tu as manqué de temps\.Voir l’objectif$/u
        )
      yield* play
        .expect(Locator.inside(change, HtmlLocator.role('link')))
        .toHaveAttribute('href', `/objectifs?goal=${encodeURIComponent(PIANO)}#objectif-${PIANO}`)
      // Held against no other week, unlike the four beside it
      yield* play
        .expect(HtmlLocator.role('heading', { name: 'Les chiffres de la semaine', level: 2 }))
        .toExist()
      yield* play.expect(figures).toHaveCount(5)
      yield* play
        .expect(holding(figures, Locator.text('Jouer')))
        .toHaveText(/^Jouer1\sh\s403\sséances sur 5$/u)
    }).pipe(over(hostOf(apiOf({ Week: () => Effect.succeed(weekOf({ ...INPUTS, goals })) }))))
  })

  test.effect('moves a session to come once confirmed, then reads the week again', () => {
    const { layer, weeks, moves } = tracked()
    return Effect.gen(function* () {
      const play = yield* page()
      const seuil = sessionOf('Seuil · 3\u00A0×\u00A010\u00A0min')
      const pick = Locator.inside(
        seuil,
        HtmlLocator.role('combobox', { name: 'Nouveau jour', hidden: true })
      )
      yield* play.change(pick, day(6))
      yield* play.submit(pick)
      assert.deepStrictEqual(moves, [])
      yield* play
        .expect(Locator.inside(seuil, Locator.text('Ça change le calendrier', { exact: false })))
        .toHaveText(/^« Seuil · 3 × 10 min » passe au dimanche 20 décembre\./u)
      yield* play.click(HtmlLocator.role('button', { name: 'Confirmer', hidden: true }))
      assert.deepStrictEqual(moves, [
        { schedule_id: 503, name: 'Seuil - sam 19/12 - 3 × 10 min', from: day(5), to: day(6) },
      ])
      yield* play.expect(Locator.text('Ça change le calendrier', { exact: false })).toBeAbsent()
      assert.deepStrictEqual(weeks, [{}, {}])
      yield* play
        .expect(holding(days, HtmlLocator.role('heading', { name: 'dimanche 20 décembre' })))
        .toHaveText(/Seuil · 3 × 10 min/u)
    }).pipe(over(layer))
  })

  test.effect('shows a move refused beside its session', () => {
    const refusal = 'Le dimanche 20 décembre a déjà une séance. Choisis un autre jour.'
    const { layer } = tracked(refusal)
    return Effect.gen(function* () {
      const play = yield* page()
      const seuil = sessionOf('Seuil · 3\u00A0×\u00A010\u00A0min')
      const pick = Locator.inside(
        seuil,
        HtmlLocator.role('combobox', { name: 'Nouveau jour', hidden: true })
      )
      yield* play.change(pick, day(6))
      yield* play.submit(pick)
      yield* play.click(HtmlLocator.role('button', { name: 'Confirmer', hidden: true }))
      yield* play
        .expect(Locator.inside(seuil, HtmlLocator.role('alert', { hidden: true })))
        .toHaveText(refusal)
    }).pipe(over(layer))
  })

  test.effect('reads a week to come as to come, with nothing to change yet', () =>
    Effect.gen(function* () {
      const play = yield* page(day(7))
      yield* play
        .expect(HtmlLocator.role('heading', { name: 'Semaine du 21 décembre', level: 1 }))
        .toExist()
      yield* play.expect(lead).toHaveText('Aucune séance prévue sur la montre pour cette semaine.')
      // Nothing measured yet, nothing planned: no figure, no hero
      yield* play.expect(Locator.className('week-figures')).toBeAbsent()
      yield* play.expect(hero).toBeAbsent()
      yield* play.expect(Locator.className('change')).toBeAbsent()
      yield* play.expect(Locator.className('move')).toHaveCount(0)
    }).pipe(
      over(
        hostOf(
          apiOf({
            Week: (payload) =>
              Effect.succeed(
                weekOf({ ...INPUTS, ...payload, planned: [], week: payload.week ?? WEEK })
              ),
          })
        )
      )
    )
  )

  test.effect('reads a week without data right, and says when it cannot load', () =>
    Effect.gen(function* () {
      const play = yield* page()
      // What comes here, and the one thing to do, in place of the days, figures and change
      yield* play
        .expect(Locator.className('empty'))
        .toHaveText(
          'Ta semaine se dessine ici dès que ta montre envoie une séance ou une nuit.Connecter Garmin'
        )
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Connecter Garmin' }))
        .toHaveAttribute('href', '/garmin')
      yield* play.expect(lead).toBeAbsent()
      yield* play.expect(days).toHaveCount(0)
      yield* play.expect(Locator.className('change')).toBeAbsent()
      yield* play.expect(HtmlLocator.role('link', { name: 'Semaine précédente' })).toBeAbsent()
    }).pipe(
      over(
        hostOf(
          apiOf({
            Week: () =>
              Effect.succeed(
                weekOf({
                  ...INPUTS,
                  first_day: null,
                  last_planned: null,
                  planned: [],
                  activities: [],
                  decision: null,
                })
              ),
          })
        )
      )
    )
  )

  test.effect('says the week does not load', () =>
    Effect.gen(function* () {
      const play = yield* page()
      yield* play.expect(HtmlLocator.role('heading', { name: 'Semaine', level: 1 })).toExist()
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('La semaine ne se charge pas.')
    }).pipe(
      over(
        hostOf(
          apiOf({
            Week: () =>
              Effect.fail(new Refused({ status: 500, message: 'The server could not answer.' })),
          })
        )
      )
    )
  )
})
