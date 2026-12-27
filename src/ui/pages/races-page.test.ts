// @vitest-environment happy-dom
// The rows read as one text, their cells joined: cspell:words Quaisdimanche
import { assert, describe, it as test } from '@effect/vitest'
import { Effect, Layer, Array as Arr } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { RaceView, RacesView } from '../../api/views.ts'
import { SlugSchema } from '../../races/slug.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

import { RacesPage } from './races-page.ts'

// The neighbours of a row read as one text
// cspell:words Quaisdimanche

// The races' list on a test host, on Saturday 26 December 2026: the next race large, the others
// down a line of time, the past ones folded, and the upload's plain form

const RACES: RacesView['races'] = [
  {
    _tag: 'Race',
    slug: SlugSchema.make('dix-km-du-parc-2027'),
    name: '10 km du parc',
    date: '2027-05-09',
    km: 10,
    d_plus: 40,
    d_minus: 40,
    km_effort: 10.4,
    planned: false,
    predicted_s: null,
  },
  {
    _tag: 'Race',
    slug: SlugSchema.make('trail-des-cretes-2027'),
    name: 'Trail des Crêtes',
    date: '2027-03-21',
    km: 42.34,
    d_plus: 2150,
    d_minus: 2090,
    km_effort: 63.84,
    planned: true,
    predicted_s: 19_500,
  },
  {
    _tag: 'Race',
    slug: SlugSchema.make('semi-des-quais-2026'),
    name: 'Semi des Quais',
    date: '2026-10-04',
    km: 21.1,
    d_plus: 60,
    d_minus: 60,
    km_effort: 21.7,
    planned: true,
    predicted_s: 6400,
  },
  { _tag: 'Broken', slug: SlugSchema.make('casse-2027'), problem: 'facts.json illisible' },
]

// The next race's course: a climb of 400 m then down, a point every 1 050 m
const COURSE = {
  track: Arr.map(
    [1000, 1100, 1200, 1300, 1400, 1300, 1200, 1100, 1000, 950],
    (altitude, i) => [6.1 + i * 0.01, 45.5, altitude, i * 1050, null] as const
  ),
  view: {
    slug: 'trail-des-cretes-2027',
    name: 'Trail des Crêtes',
    facts: { aid_stations: [{ km: 4.2, name: 'Refuge' }] },
    segments: [
      {
        index: 1,
        kind: 'climb',
        from_km: 0,
        to_km: 4.2,
        km: 4.2,
        d_plus: 400,
        grade_pct: 9.5,
        plan: null,
      },
      {
        index: 2,
        kind: 'descent',
        from_km: 4.2,
        to_km: 9.5,
        km: 5.3,
        d_plus: 0,
        grade_pct: -8.7,
        plan: null,
      },
    ],
  },
} as unknown as NonNullable<RaceView>

const TODAY = Date.parse('2026-12-26T09:00:00Z')

const hostOf = (races: Effect.Effect<RacesView['races'], Refused>, next: RaceView = null) =>
  apiOf({
    Races: () => Effect.map(races, (listed) => ({ races: listed, next })),
  }).pipe(Layer.provideMerge(TestHost.layer()))

const listed = hostOf(Effect.succeed(RACES))

// Each test on the 26th of December, the races' list of its host
const onTheDay = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.andThen(TestClock.setTime(TODAY), effect)

const form = Locator.tag('form')
const field = (name: string) => Locator.attr('name', name).pipe(Locator.inside(form))
const alert = HtmlLocator.role('alert')
const next = Locator.className('race-next')
const coming = Locator.className('race-row').pipe(Locator.inside(Locator.className('race-coming')))
const past = Locator.className('race-past')

describe('RacesPage', () => {
  test.effect('waits for the races, the form already there', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacesPage, { route: AppRoute.Races() })
        assert.strictEqual(play.root.head().title, 'Courses')
        yield* play.expect(Locator.className('skeleton')).toHaveAttribute('aria-busy', 'true')
        yield* play.expect(HtmlLocator.role('heading', { name: 'Courses' })).toExist()
        yield* play.expect(form).toExist()
        yield* play.expect(alert).toBeAbsent()
      })
    ).pipe(over(hostOf(Effect.never)))
  )

  test.effect('says so when the races do not load', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacesPage, { route: AppRoute.Races() })
        yield* play.expect(alert).toHaveText('Les courses ne se chargent pas.')
        yield* play.expect(form).toExist()
      })
    ).pipe(over(hostOf(Effect.fail(new Refused({ status: 500, message: 'boom' })))))
  )

  test.effect('says what will come when there is no race yet, the form open', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacesPage, { route: AppRoute.Races() })
        yield* play
          .expect(Locator.className('lead'))
          .toHaveText(
            'Pas encore de course. Ajoute son parcours en GPX, je calcule la prévision et le plan.'
          )
        yield* play
          .expect(Locator.className('empty'))
          .toHaveText(
            'Ici viendra la course que tu prépares, son compte à rebours, son profil et ta prévision.'
          )
        yield* play.expect(Locator.className('race-add')).toHaveAttribute('open', '')
        yield* play.expect(next).toBeAbsent()
      })
    ).pipe(over(hostOf(Effect.succeed([]))))
  )

  test.effect('leads with the next race: its countdown, its figures, its page', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacesPage, { route: AppRoute.Races() })
        yield* play
          .expect(Locator.className('lead'))
          .toHaveText(
            'Trail des Crêtes est ta prochaine course. Ton plan est écrit. Puis 10 km du parc en mai.'
          )
        yield* play.expect(Locator.className('race-next-when')).toHaveText('dimanche 21 mars 2027')
        yield* play
          .expect(HtmlLocator.role('heading', { name: 'Trail des Crêtes' }))
          .toHaveAttribute('class', 'as-is')
        yield* play
          .expect(Locator.className('hero').pipe(Locator.inside(next)))
          .toHaveText('85jours')
        yield* play
          .expect(Locator.className('facts').pipe(Locator.inside(next)))
          .toHaveText('Distance42,3 kmMontée2 150 mPrévision5 h 25')
        yield* play
          .expect(HtmlLocator.role('link', { name: 'Voir le plan' }))
          .toHaveAttributes({ href: '/races/trail-des-cretes-2027', class: 'cta quiet' })
        // Its profile, still
        yield* play
          .expect(HtmlLocator.role('img', { name: 'Profil de Trail des Crêtes' }))
          .toHaveAttributes({ tabindex: false })
        yield* play.expect(Locator.className('profile-climb')).toHaveCount(1)
        yield* play.expect(Locator.className('profile-aid')).toHaveCount(1)
      })
    ).pipe(over(hostOf(Effect.succeed(RACES), COURSE)))
  )

  test.effect('draws no other course than the next race’s, the day changed since it was read', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse('2027-03-22T09:00:00Z'))
      const play = yield* HtmlPlay.make(RacesPage, { route: AppRoute.Races() })
      yield* play.expect(HtmlLocator.role('heading', { name: '10 km du parc' })).toExist()
      yield* play.expect(Locator.className('race-next-profile')).toBeAbsent()
    }).pipe(over(hostOf(Effect.succeed(RACES), COURSE)))
  )

  test.effect('lists the others down a line of time, a broken one with what is wrong', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacesPage, { route: AppRoute.Races() })
        yield* play.expect(coming).toHaveCount(2)
        yield* play
          .expect(HtmlLocator.role('link', { name: /^10 km du parc/u }))
          .toHaveAttribute('href', '/races/dix-km-du-parc-2027')
        // Not planned, and without a run to predict from; the broken one last
        yield* play
          .expect(
            Locator.className('race-line').pipe(Locator.inside(Locator.className('race-coming')))
          )
          .toHaveText(
            '9mai10 km du parcdimanche 9 mai 2027, 10 km, 40 m de montée–dans 4 mois' +
              'casse-2027facts.json illisible'
          )
        yield* play.expect(HtmlLocator.role('link', { name: /casse-2027/u })).toBeAbsent()
      })
    ).pipe(over(listed))
  )

  test.effect('folds the races run', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacesPage, { route: AppRoute.Races() })
        yield* play
          .expect(Locator.tag('summary').pipe(Locator.inside(past)))
          .toHaveText('Courues (1)')
        yield* play.expect(past).toHaveAttributes({ open: false })
        yield* play
          .expect(Locator.className('race-row').pipe(Locator.inside(past)))
          .toHaveText(
            '4oct.Semi des Quaisdimanche 4 octobre, 21,1 km, 60 m de montée1 h 47il y a 3 mois'
          )
      })
    ).pipe(over(listed))
  )

  test.effect('posts the new race’s GPX as a plain multipart form, folded', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacesPage, { route: AppRoute.Races() })
        yield* play.expect(Locator.className('race-add')).toHaveAttributes({ open: false })
        yield* play
          .expect(Locator.tag('summary').pipe(Locator.inside(Locator.className('race-add'))))
          .toHaveText('Ajouter une course')
        yield* play.expect(form).toHaveAttributes({
          method: 'post',
          action: '/races',
          enctype: 'multipart/form-data',
          class: 'stack',
        })
        // Folded: the fields are there, out of the accessibility tree until opened
        yield* play.expect(field('name')).toHaveAttributes({
          required: '',
          maxlength: '120',
          placeholder: 'Trail des Aiguilles Rouges',
        })
        yield* play.expect(field('date')).toHaveAttributes({ type: 'date', required: '' })
        yield* play.expect(field('start_time')).toHaveAttributes({ type: 'time', required: false })
        yield* play.expect(field('gpx')).toHaveAttributes({
          type: 'file',
          accept: '.gpx,application/gpx+xml,application/xml',
          required: '',
        })
        yield* play.expect(Locator.tag('label').pipe(Locator.inside(form))).toHaveCount(4)
        yield* play
          .expect(Locator.text('Fichier GPX (20 Mo au plus)').pipe(Locator.inside(form)))
          .toExist()
        yield* play
          .expect(Locator.tag('button').pipe(Locator.inside(form)))
          .toHaveAttributes({ type: 'submit', class: 'primary' })
        yield* play
          .expect(
            Locator.text(
              'Les ravitaillements et les barrières horaires, demande à Claude de les ajouter.'
            )
          )
          .toExist()
        yield* play.expect(alert).toBeAbsent()
      })
    ).pipe(over(listed))
  )

  const refusals = [
    ['size', 'Fichier trop gros, 20 Mo au plus.'],
    [
      'fields',
      'Il faut un nom (avec au moins une lettre ou un chiffre), une date et un fichier GPX.',
    ],
    ['gpx', 'Ce fichier n’est pas un GPX lisible.'],
    ['exists', 'Une course de ce nom existe déjà cette année.'],
    ['file', 'La course n’a pas pu être enregistrée sur le disque.'],
    [
      'terrain',
      'Le GPX n’a pas d’altitudes et les tuiles d’élévation n’ont pas répondu. Réessaie.',
    ],
  ] as const

  for (const [error, message] of refusals) {
    test.effect(`says what the upload was refused for, the form open: ${error}`, () =>
      onTheDay(
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(RacesPage, {
            route: AppRoute.Races({ search: { error } }),
          })
          yield* play.expect(alert).toHaveText(message)
          yield* play.expect(alert.pipe(Locator.inside(form))).toHaveAttribute('class', 'error')
          yield* play.expect(Locator.className('race-add')).toHaveAttribute('open', '')
        })
      ).pipe(over(listed))
    )
  }

  test.effect('adds the server’s detail to the refusal', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacesPage, {
          route: AppRoute.Races({ search: { error: 'gpx', detail: 'aucun point de trace' } }),
        })
        yield* play
          .expect(alert)
          .toHaveText('Ce fichier n’est pas un GPX lisible. (aucun point de trace)')
      })
    ).pipe(over(listed))
  )

  test.effect('says nothing for a refusal it does not know', () =>
    onTheDay(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RacesPage, {
          route: AppRoute.Races({ search: { error: 'autre', detail: 'x' } }),
        })
        yield* play.expect(alert).toBeAbsent()
        yield* play.expect(Locator.className('race-add')).toHaveAttributes({ open: false })
      })
    ).pipe(over(listed))
  )

  test.effect('renders on the server with its races and its form', () =>
    onTheDay(
      Effect.gen(function* () {
        const result = yield* ssr(RacesPage, {
          route: AppRoute.Races({ search: { error: 'size' } }),
        })
        assert.include(result.html, 'Trail des Crêtes')
        assert.include(result.html, 'enctype="multipart/form-data"')
        assert.include(result.html, 'Fichier trop gros, 20 Mo au plus.')
      })
    ).pipe(over(listed))
  )
})
