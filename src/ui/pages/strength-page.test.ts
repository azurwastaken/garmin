// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Effect, Layer, Array as Arr, String as Str } from 'effect'
import { Component } from 'effect/ui'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import type { Catalog } from '../../anatomy/catalog.ts'
import { Refused } from '../../api/rpcs.ts'
import type { Instant } from '../../caffeine/intake.ts'
import type { Feature } from '../../features.ts'
import { DEFAULT_PROGRAM as PROGRAM } from '../../strength/program.ts'
import type { Variant } from '../../strength/program.ts'
import { homeViews } from '../../strength/strength.ts'
import type { LoggedView, StrengthHistory, StrengthView } from '../../strength/strength.ts'
import { AttachBodyScene, BodySceneMessage } from '../body/body-scene.ts'
import { GetCatalog } from '../catalog.ts'
import { AppRoute } from '../routes.ts'
import { Device } from '../strength/device.ts'
import { KeptDraft, withBlock, written } from '../strength/free.ts'
import type { Block } from '../strength/free.ts'
import { KNEE_PAIN, LABELS, NO_SETS, viewOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import { StrengthPage } from './strength-page.ts'

// The Renfo page on a test host, over the default programme and made-up sessions and pains

const CATALOG: Catalog = {
  rectus_femoris_r: {
    latin: 'Musculus rectus femoris',
    english: 'Rectus femoris',
    french: 'droit fémoral',
    french_alt: null,
    kind: 'muscle',
    side: 'right',
    region: 'thigh',
  },
}

const HISTORY: StrengthHistory = {
  target: PROGRAM.sessions_per_week,
  sets: NO_SETS,
  weeks: [
    { week: '2026-11-30', sessions: 2 },
    { week: '2026-12-07', sessions: 1 },
  ],
  total: 3,
  progressions: [
    {
      key: 'LUNGE/DUMBBELL_BULGARIAN_SPLIT_SQUAT',
      name: 'Fente bulgare',
      points: [
        {
          day: '2026-12-01',
          activity_id: 1,
          sets: 3,
          reps: 30,
          top_kg: 10,
          e1rm_kg: 13.3,
          volume_kg: 300,
          seconds: 0,
        },
        {
          day: '2026-12-08',
          activity_id: 3,
          sets: 3,
          reps: 30,
          top_kg: 12,
          e1rm_kg: 16,
          volume_kg: 360,
          seconds: 0,
        },
      ],
    },
    {
      key: 'PLANK/SIDE_PLANK',
      name: 'Gainage latéral',
      points: [
        {
          day: '2026-12-04',
          activity_id: 2,
          sets: 2,
          reps: 0,
          top_kg: null,
          e1rm_kg: null,
          volume_kg: 0,
          seconds: 60,
        },
      ],
    },
  ],
  last: {
    activity: {
      id: 3,
      day: '2026-12-08',
      name: 'Musculation',
      workout_name: 'Renfo A - mar 08/12 - Lourd et lent',
      minutes: 42,
    },
    exercises: [
      {
        key: 'LUNGE/DUMBBELL_BULGARIAN_SPLIT_SQUAT',
        name: 'Fente bulgare',
        summary: '2 × 10 à 12 kg par côté',
        sets: Arr.map(['left', 'right', 'left', 'right'] as const, (side) => ({
          side,
          reps: 10,
          weight_kg: 12,
          duration_s: 40,
        })),
      },
      {
        key: null,
        name: 'Gainage',
        summary: '30 s',
        sets: [{ side: null, reps: null, weight_kg: null, duration_s: 30 }],
      },
    ],
  },
  logged: [],
}

const LOGGED: ReadonlyArray<LoggedView> = [
  {
    time: '2026-12-08T18:00:00.000Z',
    day: '2026-12-08',
    title: 'Séance A · Lourd et lent',
    minutes: 41,
    source: 'program',
    exercises: [{ name: 'Fente bulgare', summary: '3 × 10 à 12 kg par côté' }],
    volume_kg: 720,
  },
  {
    time: '2026-12-05T09:30:00.000Z',
    day: '2026-12-05',
    title: 'Jambes à la chaise',
    minutes: 25,
    source: 'home',
    exercises: [{ name: 'Squat sur chaise', summary: '3 × 15' }],
    volume_kg: 0,
  },
]

// A free session of one exercise, as this browser keeps it
const PLANK: Block = {
  at: '2026-12-10T17:00:00.000Z' as Instant,
  exercise: 'plank',
  name: 'Planche',
  equipment: 'bodyweight',
  one_side: false,
  sets: 3,
  reps: null,
  seconds: 30,
  weight_kg: null,
}
const DRAFT = withBlock(null, PLANK)

interface Setup {
  // What the server answers for a variant; the logbook's sessions are the test's own
  readonly strength?: (variant: Variant) => Effect.Effect<StrengthView, Refused>
  readonly logged?: ReadonlyArray<LoggedView>
  readonly features?: ReadonlyArray<Feature>
  readonly catalog?: Effect.Effect<Catalog | null>
  // The user's answer to the browser's question
  readonly confirm?: boolean
  // What this browser keeps of a free session
  readonly kept?: string | null
  readonly remove?: Effect.Effect<void, Refused>
  readonly variant?: Variant
}

// The page over a fake server and a fake browser, and what they were asked
const pageOf = (setup: Setup = {}) => {
  let logged = setup.logged ?? []
  const asked = {
    variants: [] as Array<Variant>,
    questions: [] as Array<string>,
    removed: [] as Array<string>,
  }
  const Page = StrengthPage.pipe(
    Component.provide(GetCatalog.toLayer(() => setup.catalog ?? Effect.succeed(CATALOG)))
  )
  const layer = Layer.mergeAll(
    apiOf({
      Settings: () => Effect.succeed({ theme: 'classic', features: setup.features ?? [] }),
      Strength: ({ variant }) => {
        asked.variants.push(variant)
        return setup.strength?.(variant) ?? Effect.sync(() => viewOf(variant, { logged }))
      },
      StrengthDelete: ({ time }) => {
        asked.removed.push(time)
        return (setup.remove ?? Effect.void).pipe(
          Effect.tap(() =>
            Effect.sync(() => {
              logged = Arr.filter(logged, (session) => session.time !== time)
            })
          )
        )
      },
    }),
    Layer.succeed(Device, {
      ...Device.defaultValue(),
      read: () => Effect.succeed(setup.kept ?? null),
      confirm: (question) =>
        Effect.sync(() => {
          asked.questions.push(question)
          return setup.confirm ?? true
        }),
    })
  ).pipe(Layer.provideMerge(TestHost.layer()))
  const route = AppRoute.Strength({ search: { variant: setup.variant ?? 'gym' } })
  return {
    asked,
    Page,
    layer,
    route,
    // Over a server that lives as long as the test: what is read again is asked of it
    play: Effect.flatMap(Layer.build(layer), (context) =>
      Effect.provideContext(HtmlPlay.make(Page, { route }), context)
    ),
  }
}

// The elements `outer` matches that hold a match of `inner`
const holding = (outer: Locator.Locator, inner: Locator.Locator) =>
  Locator.make('an element holding another', (root) =>
    Arr.filter(Locator.all(root, outer), (node) => Locator.all(node, inner).length > 0)
  )

const section = (title: string) => holding(Locator.tag('section'), Locator.text(title))
const fold = (title: string) => holding(Locator.tag('details'), Locator.text(title))
const link = (name: string | RegExp) => HtmlLocator.role('link', { name })
const next = Locator.className('renfo-next')

const removeButton = (day: string) =>
  // Folded in the history: there, closed
  HtmlLocator.role('button', { name: `Supprimer la séance du ${day}`, hidden: true })

describe('StrengthPage', () => {
  test.effect('shows a loading shape until the server answers', () =>
    Effect.gen(function* () {
      const play = yield* pageOf({ strength: () => Effect.never }).play
      assert.strictEqual(play.root.head().title, 'Renfo')
      yield* play.expect(HtmlLocator.role('heading', { name: 'Renfo' })).toExist()
      yield* play
        .expect(Locator.inside(Locator.className('skeleton'), Locator.text('Chargement…')))
        .toExist()
      yield* play.expect(Locator.className('lead')).toBeAbsent()
    })
  )

  test.effect('says so when the server refuses', () =>
    Effect.gen(function* () {
      const play = yield* pageOf({
        strength: () =>
          Effect.fail(new Refused({ status: 500, message: 'The server could not answer.' })),
      }).play
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('Le renfo ne se charge pas.')
    })
  )

  test.effect('says the phase and the coach’s sentence, then the next session with its start', () =>
    Effect.gen(function* () {
      const { asked, play: mounting } = pageOf()
      const play = yield* mounting
      assert.deepStrictEqual(asked.variants, ['gym'])
      yield* play
        .expect(Locator.className('kicker'))
        .toHaveText('Bloc marathon de Paris, jusqu’au 20 mars')
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText(/^Séance [AB] .+\. Pas encore de séance cette semaine, l’objectif est de 2\.$/u)
      yield* play.expect(Locator.inside(next, Locator.text('Mieux à la salle.'))).toExist()
      // The place of the page, filled; the other place a tap away beside it
      yield* play
        .expect(Locator.inside(next, link('Commencer')))
        .toHaveAttributes({ href: /^\/renfo\/seance/u, class: 'cta' })
      yield* play
        .expect(Locator.inside(next, HtmlLocator.role('navigation', { name: 'Lieu' })))
        .toExist()
      yield* play.expect(Locator.inside(next, Locator.className('tag'))).toHaveText('Proposée')
      yield* play
        .expect(Locator.inside(next, Locator.text('Pas encore sur ta montre', { exact: false })))
        .toExist()
      // Its exercises at a glance
      yield* play.expect(Locator.inside(next, Locator.className('renfo-moves'))).toExist()
    })
  )

  test.effect('leads to a session of one’s own, beside the next one or without any', () =>
    Effect.gen(function* () {
      const play = yield* pageOf().play
      yield* play
        .expect(Locator.inside(next, link('Séance libre')))
        .toHaveAttribute('href', '/renfo/libre')
      const nothing = yield* pageOf({
        strength: (variant) => Effect.succeed(viewOf(variant, { next: null })),
      }).play
      yield* nothing.expect(Locator.inside(next, link('Séance libre'))).toExist()
      yield* nothing.expect(Locator.inside(next, link('Commencer'))).toBeAbsent()
    })
  )

  test.effect.each([
    { name: 'open', kept: KeptDraft.Open({ draft: DRAFT }), said: 'Reprendre la séance libre' },
    { name: 'emptied', kept: KeptDraft.Open({ draft: null }), said: 'Séance libre' },
    { name: 'in the logbook', kept: KeptDraft.Ended({ draft: DRAFT }), said: 'Séance libre' },
  ])('takes up again the free session of this browser while it is open: $name', ({ kept, said }) =>
    Effect.gen(function* () {
      const play = yield* pageOf({ kept: written(kept) }).play
      yield* play.expect(Locator.inside(next, link(said))).toExist()
    })
  )

  test.effect('counts the week against its target, and lays out the two weeks’ days', () =>
    Effect.gen(function* () {
      const play = yield* pageOf().play
      yield* play
        .expect(Locator.inside(Locator.className('renfo-count'), Locator.className('hero')))
        .toHaveText('0sur 2 prévues')
      const coming = HtmlLocator.role('list', { name: 'La suivante' })
      yield* play.expect(Locator.inside(coming, Locator.tag('li'))).toHaveCount(7)
      yield* play.expect(Locator.inside(coming, Locator.className('is-proposed'))).toHaveCount(2)
      // Both weeks' sessions, with why each day
      yield* play
        .expect(Locator.inside(fold('Pourquoi ces jours'), Locator.className('line-main')))
        .toHaveCount(4)
    })
  )

  test.effect.each([
    { missing: [3, 1], says: '4 séances n’ont pas pu être planifiées sur ces deux semaines.' },
    { missing: [0, 1], says: '1 séance n’a pas pu être planifiée sur ces deux semaines.' },
  ])('says how many sessions the two weeks have no day for: $missing', ({ missing, says }) =>
    Effect.gen(function* () {
      const play = yield* pageOf({
        strength: (variant) => {
          const view = viewOf(variant)
          const short = ([of, count]: readonly [
            (typeof view.weeks)[number],
            number | undefined,
          ]) => ({ ...of, placement: { ...of.placement, missing: count ?? 0 } })
          const [now, coming] = view.weeks
          return Effect.succeed({
            ...view,
            weeks: [short([now, missing[0]]), short([coming, missing[1]])] as const,
          })
        },
      }).play
      yield* play.expect(Locator.className('renfo-warn')).toHaveText(says)
    })
  )

  test.effect.each([
    {
      name: 'some',
      sets: {
        groups: [
          { group: 'back' as const, label: 'Dos', sets: 9 },
          { group: 'biceps' as const, label: 'Biceps', sets: 1.5 },
          { group: 'quadriceps' as const, label: 'Quadriceps', sets: 1 },
        ],
        unknown: 0,
      },
      says: 'Volume de travailDos 9 sériesBiceps 1,5 sérieTous les muscles',
    },
    {
      name: 'none yet',
      sets: { groups: [], unknown: 0 },
      says: 'Volume de travailPas encore de série cette semaine.Tous les muscles',
    },
    {
      name: 'none the app can place',
      sets: { groups: [], unknown: 3 },
      says: 'Volume de travailTous les muscles',
    },
  ])('says the two muscles the week’s sets worked most: $name', ({ sets, says }) =>
    Effect.gen(function* () {
      const play = yield* pageOf({
        strength: (variant) => {
          const view = viewOf(variant)
          return Effect.succeed({
            ...view,
            history: { ...view.history, sets: { ...NO_SETS, ...sets } },
          })
        },
      }).play
      yield* play.expect(section('Volume de travail')).toHaveText(says)
      yield* play.expect(link('Tous les muscles')).toHaveAttribute('href', '/renfo/muscles')
    })
  )

  test.effect('asks for the place of the URL, and links to the other one', () =>
    Effect.gen(function* () {
      const { asked, play: mounting } = pageOf({ variant: 'maison' })
      const play = yield* mounting
      assert.deepStrictEqual(asked.variants, ['maison'])
      const places = HtmlLocator.role('navigation', { name: 'Lieu' })
      yield* play
        .expect(Locator.inside(places, link('Salle')))
        .toHaveAttributes({ href: '/renfo', 'aria-current': false, class: false })
      yield* play
        .expect(Locator.inside(places, link('Maison')))
        .toHaveAttributes({ href: '/renfo?variant=maison', 'aria-current': 'page', class: 'on' })
      yield* play
        .expect(Locator.inside(next, link('Commencer')))
        .toHaveAttribute('href', /variant=maison/u)
      yield* play
        .expect(Locator.text('Version maison ici, le lieu se choisit avec la prochaine séance.'))
        .toExist()
    })
  )

  test.effect('lists the home sessions, each with its start in the player', () =>
    Effect.gen(function* () {
      const play = yield* pageOf().play
      const home = section('À la maison')
      const sessions = homeViews([], PROGRAM.pain_rule.threshold)
      const [first] = sessions
      assert.isDefined(first)
      yield* play
        .expect(Locator.inside(home, Locator.className('renfo-play')))
        .toHaveCount(sessions.length)
      yield* play
        .expect(Locator.inside(home, link(`Commencer ${first.name}`)))
        .toHaveAttribute('href', `/renfo/seance?source=home&id=${first.id}&variant=maison`)
    })
  )

  test.effect('names the exercises the pain rule lightens, next to the pains that flag them', () =>
    Effect.gen(function* () {
      const pains = [{ ...KNEE_PAIN, label: LABELS.rectus_femoris_r }]
      const play = yield* pageOf({
        strength: (variant) => Effect.succeed(viewOf(variant, { pains })),
      }).play
      // Folded under the pains
      const flags = HtmlLocator.role('list', { name: 'Exercices en version douce', hidden: true })
      yield* play
        .expect(holding(Locator.inside(flags, Locator.tag('li')), Locator.text('Fente bulgare')))
        .toHaveText(/^Fente bulgare.+Pour ton droit fémoral droit \(4\ssur\s10\)\.$/u)
      yield* play
        .expect(Locator.inside(Locator.className('renfo-pains'), Locator.className('renfo-score')))
        .toHaveText('4/10')
      // The same beside the exercise in the next session, and in the lead
      yield* play.expect(Locator.inside(next, Locator.className('renfo-soft'))).toExist()
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText(/version douce, à cause d’une douleur\.$/u)
      yield* play.expect(link(/Carte du corps/u)).toBeAbsent()
    })
  )

  test.effect('offers the body map for the pains only while that part is on', () =>
    Effect.gen(function* () {
      const off = yield* pageOf().play
      yield* off
        .expect(
          Locator.inside(
            Locator.className('renfo-pains'),
            Locator.text('Aucune douleur notée, rien à alléger.')
          )
        )
        .toExist()
      yield* off.expect(link(/Carte du corps/u)).toBeAbsent()
      const on = yield* pageOf({ features: ['strength', 'body'] }).play
      yield* on.expect(link('Carte du corps')).toHaveAttribute('href', '/body')
    })
  )

  test.effect('draws what the week works on the model, once the catalog is read', () =>
    Effect.gen(function* () {
      const play = yield* pageOf().play
      const stage = Locator.className('renfo-stage')
      yield* play.expect(stage).toHaveAttribute('aria-label', 'Modèle 3D')
      // The scene's own line until its mount says the model is in (the test host runs no mount)
      yield* play.expect(Locator.inside(stage, Locator.text('Chargement de la vue 3D…'))).toExist()
      yield* play.mounted(AttachBodyScene, BodySceneMessage.LoadedScene())
      yield* play.expect(Locator.inside(stage, Locator.className('body-stage-note'))).toBeAbsent()
      yield* play
        .expect(Locator.inside(Locator.className('renfo-worked'), Locator.text('droit fémoral')))
        .toExist()
    })
  )

  test.effect('says when the server has no anatomy model, and while it reads it', () =>
    Effect.gen(function* () {
      const absent = yield* pageOf({ catalog: Effect.succeed(null) }).play
      yield* absent
        .expect(Locator.className('body-stage-note'))
        .toHaveText('Modèle anatomique absent, la liste dessous dit tout.')
      const reading = yield* pageOf({ catalog: Effect.never }).play
      yield* reading
        .expect(Locator.className('body-stage-note'))
        .toHaveText('Chargement du modèle…')
    })
  )

  test.effect('says so when no session is recorded yet, and how one is followed', () =>
    Effect.gen(function* () {
      const play = yield* pageOf().play
      const empty = Locator.className('renfo-empty')
      yield* play
        .expect(Locator.inside(empty, Locator.text('Aucune séance de renfo enregistrée.')))
        .toExist()
      yield* play
        .expect(Locator.inside(empty, Locator.text('Ici, « Commencer »', { exact: false })))
        .toExist()
      yield* play.expect(fold('Historique')).toBeAbsent()
    })
  )

  test.effect('shows each movement’s progress, the weeks and the last session', () =>
    Effect.gen(function* () {
      const play = yield* pageOf({
        strength: (variant) => Effect.succeed(viewOf(variant, { history: HISTORY })),
      }).play
      // Charts folded with the dates are there, closed
      const chart = (title: string) =>
        HtmlLocator.role('img', {
          name: new RegExp(`^${Str.replaceAll(title, /[()]/gu, String.raw`\$&`)}`, 'u'),
          hidden: true,
        })
      yield* play
        .expect(Locator.inside(Locator.className('renfo-count'), Locator.className('hero')))
        .toHaveText('1sur 2 prévues')
      // A line a movement: its curve, where it is, how far it came; the dated chart in its fold
      const lunge = holding(
        Locator.inside(Locator.className('renfo-movements'), Locator.tag('li')),
        Locator.text('Fente bulgare')
      )
      yield* play
        .expect(Locator.inside(lunge, Locator.className('renfo-move-now')))
        .toHaveText('16kg+2,7 kg')
      yield* play.expect(Locator.inside(lunge, chart('Fente bulgare, 2 séances'))).toExist()
      yield* play.expect(chart('Fente bulgare (kg, charge max estimée)')).toExist()
      yield* play.expect(chart('Gainage latéral (secondes tenues)')).toExist()
      const history = fold('Historique')
      yield* play
        .expect(
          Locator.inside(history, chart('Séances par semaine, 1 sur 2 prévues cette semaine'))
        )
        .toExist()
      const last = Locator.className('renfo-last')
      yield* play
        .expect(
          Locator.inside(
            last,
            HtmlLocator.role('heading', {
              name: 'Dernière séance sur la montre, mardi 8 décembre',
              hidden: true,
            })
          )
        )
        .toExist()
      yield* play
        .expect(Locator.inside(last, Locator.text('Renfo A - mar 08/12 - Lourd et lent · 42 min')))
        .toExist()
      yield* play
        .expect(holding(Locator.inside(last, Locator.tag('li')), Locator.text('Fente bulgare')))
        .toHaveText('Fente bulgare2 × 10 à 12 kg par côté')
      yield* play
        .expect(holding(Locator.inside(last, Locator.tag('li')), Locator.text('Gainage')))
        .toHaveText('Gainage30 s')
      yield* play.expect(Locator.className('renfo-empty')).toBeAbsent()
    })
  )

  test.effect('never says of a session followed here, or brought in, that it is the watch’s', () =>
    Effect.gen(function* () {
      const { last } = HISTORY
      const here = last && { ...last, activity: { ...last.activity, id: -1, minutes: null } }
      const play = yield* pageOf({
        strength: (variant) =>
          Effect.succeed(viewOf(variant, { history: { ...HISTORY, last: here } })),
      }).play
      const title = Locator.inside(Locator.className('renfo-last'), Locator.tag('h3'))
      yield* play.expect(title).toHaveText('Dernière séance, mardi 8 décembre')
    })
  )

  test.effect('folds the programme of the phase, with the watch’s name of each exercise', () =>
    Effect.gen(function* () {
      const play = yield* pageOf().play
      const exercises = HtmlLocator.role('navigation', { name: 'Exercices' })
      yield* play
        .expect(Locator.inside(exercises, link('Les exercices en animation')))
        .toHaveAttribute('href', '/renfo/exercices')
      yield* play
        .expect(Locator.inside(exercises, link('La bibliothèque')))
        .toHaveAttribute('href', '/renfo/bibliotheque')
      const programme = fold('Le programme')
      yield* play
        .expect(
          Locator.inside(
            programme,
            Locator.text('Le programme par défaut du 24 novembre 2026', { exact: false })
          )
        )
        .toHaveText(/Doses de la phase « Bloc marathon de Paris »\. /u)
      yield* play
        .expect(Locator.inside(programme, Locator.className('renfo-session')))
        .toHaveCount(2)
      const session = holding(
        Locator.className('renfo-session'),
        Locator.text('Séance A · Lourd et lent')
      )
      yield* play
        .expect(holding(Locator.inside(session, Locator.tag('li')), Locator.text('Fente bulgare')))
        .toHaveText(/droit fémoral.*Nom Garmin/u)
      yield* play
        .expect(Locator.inside(session, link('À la salle')))
        .toHaveAttribute('class', 'cta quiet')
      yield* play.expect(Locator.className('renfo-evidence')).toExist()
    })
  )

  test.effect('removes a logbook session once the user confirms, and reads the page again', () =>
    Effect.gen(function* () {
      const { asked, play: mounting } = pageOf({ logged: LOGGED })
      const play = yield* mounting
      const logbook = Locator.className('renfo-logbook')
      yield* play.expect(Locator.inside(logbook, Locator.className('line-main'))).toHaveCount(2)
      yield* play
        .expect(Locator.inside(logbook, Locator.text('41 min · 720 kg soulevés')))
        .toExist()
      yield* play.click(removeButton('mar. 8 déc.'))
      assert.deepStrictEqual(asked.questions, ['Supprimer cette séance du carnet ?'])
      assert.deepStrictEqual(asked.removed, ['2026-12-08T18:00:00.000Z'])
      // The strength queries read again: the session is gone
      yield* play.expect(removeButton('mar. 8 déc.')).toBeAbsent()
      assert.deepStrictEqual(asked.variants, ['gym', 'gym'])
      yield* play.expect(removeButton('sam. 5 déc.')).toBeDisabled(false)
      yield* play.expect(HtmlLocator.role('alert')).toBeAbsent()
    })
  )

  test.effect('says no length of a free session noted in one go', () => {
    const [first] = LOGGED
    assert.isDefined(first)
    const logged = [{ ...first, title: 'Séance libre', source: 'free' as const, minutes: null }]
    return Effect.gen(function* () {
      const play = yield* pageOf({ logged }).play
      yield* play
        .expect(Locator.inside(Locator.className('renfo-logbook'), Locator.tag('small')))
        .toHaveText('720 kg soulevés')
    })
  })

  test.effect('keeps the session when the user says no', () =>
    Effect.gen(function* () {
      const { asked, play: mounting } = pageOf({ logged: LOGGED, confirm: false })
      const play = yield* mounting
      yield* play.click(removeButton('mar. 8 déc.'))
      assert.deepStrictEqual(asked.questions, ['Supprimer cette séance du carnet ?'])
      assert.deepStrictEqual(asked.removed, [])
      yield* play.expect(removeButton('mar. 8 déc.')).toBeDisabled(false)
    })
  )

  test.effect('holds the button while the session is being removed', () =>
    Effect.gen(function* () {
      const play = yield* pageOf({ logged: LOGGED, remove: Effect.never }).play
      yield* play.click(removeButton('mar. 8 déc.'))
      yield* play.expect(removeButton('mar. 8 déc.')).toBeDisabled()
      yield* play.expect(removeButton('sam. 5 déc.')).toBeDisabled(false)
    })
  )

  test.effect('says so when the session could not be removed', () =>
    Effect.gen(function* () {
      const { asked, play: mounting } = pageOf({
        logged: LOGGED,
        remove: Effect.fail(new Refused({ status: 500, message: 'The server could not answer.' })),
      })
      const play = yield* mounting
      yield* play.click(removeButton('mar. 8 déc.'))
      assert.deepStrictEqual(asked.removed, ['2026-12-08T18:00:00.000Z'])
      yield* play
        .expect(
          // In the history the user opened to tap: closed in the test
          HtmlLocator.role('alert', { hidden: true })
        )
        .toHaveText('La séance n’a pas été supprimée, réessaie.')
      yield* play.expect(removeButton('mar. 8 déc.')).toBeDisabled(false)
    })
  )

  test.effect('hydrates what the server rendered', () =>
    Effect.gen(function* () {
      const { Page, layer, route } = pageOf({ logged: LOGGED, catalog: Effect.never })
      const result = yield* ssr(Page, { route }).pipe(over(layer))
      assert.include(result.html, 'Bloc marathon de Paris')
      assert.include(result.html, 'Séance A · Lourd et lent')
      // The catalog is the browser's: the server renders its loading line
      assert.include(result.html, 'Chargement du modèle…')
    })
  )
})
