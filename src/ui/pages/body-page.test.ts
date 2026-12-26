// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Deferred, Effect, Layer, Option, String as Str, pipe } from 'effect'
import { Component } from 'effect/ui'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import type { Catalog, Structure } from '../../anatomy/catalog.ts'
import { Refused } from '../../api/rpcs.ts'
import { dayLabel, dayWords } from '../../format.ts'
import { bodyHistory } from '../../journal/history.ts'
import type { BodyNote } from '../../journal/history.ts'
import type { JournalNote } from '../../journal/note.ts'
import { AttachBodyScene, BodySceneMessage } from '../body/body-scene.ts'
import { CatalogFailed, GetCatalog } from '../catalog.ts'
import { GetBodyHistory } from '../queries/get-body-history.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

import { BodyPageNoDeps } from './body-page.ts'

// The body map on a test host, over a made-up catalog and made-up pains. No mount runs there: the
// 3D scene is what the tests report for it.

const TODAY = '2026-12-10'

const KNEECAP: Structure = {
  latin: 'Patella',
  english: 'Kneecap',
  french: 'rotule',
  french_alt: null,
  kind: 'bone',
  side: 'right',
  region: 'knee',
}

const CATALOG: Catalog = {
  linea_alba: {
    latin: 'Linea alba',
    english: 'Linea alba',
    french: 'ligne blanche',
    french_alt: null,
    kind: 'fascia',
    side: 'midline',
    region: 'core',
  },
  patella_r: KNEECAP,
  patellar_ligament_r: {
    latin: 'Ligamentum patellae',
    english: 'Patellar tendon (patellar ligament)',
    french: 'tendon rotulien',
    french_alt: 'ligament patellaire',
    kind: 'tendon',
    side: 'right',
    region: 'knee',
  },
  vastus_lateralis_l: {
    latin: 'Musculus vastus lateralis',
    english: 'Vastus lateralis (quadriceps)',
    french: 'vaste latéral (quadriceps)',
    french_alt: 'vaste externe',
    kind: 'muscle',
    side: 'left',
    region: 'thigh',
  },
  vastus_lateralis_r: {
    latin: 'Musculus vastus lateralis',
    english: 'Vastus lateralis (quadriceps)',
    french: 'vaste latéral (quadriceps)',
    french_alt: 'vaste externe',
    kind: 'muscle',
    side: 'right',
    region: 'thigh',
  },
}

const STIFF: BodyNote = {
  time: '2026-12-02T07:30:00.000Z',
  day: '2026-12-02',
  text: 'Genou raide au réveil.',
  body: {
    structure: 'patellar_ligament_r',
    side: 'right',
    pain: 3,
    kind: 'raideur',
    when: ['reveil'],
  },
}
const PULLING: BodyNote = {
  time: '2026-12-08T18:10:00.000Z',
  day: '2026-12-08',
  text: 'Ça tire en descente.',
  body: {
    structure: 'vastus_lateralis_r',
    side: 'right',
    point: [0.09, 0.62, 0.04],
    pain: 6,
    kind: 'tiraillement',
    when: ['descente', 'escaliers'],
    since: '2026-12-05',
  },
}

// The same area as STIFF, the same day, in the evening
const STIFF_EVENING: BodyNote = {
  ...STIFF,
  time: '2026-12-02T19:00:00.000Z',
  text: 'Encore raide le soir.',
  body: { ...STIFF.body, pain: 4, when: [] },
}
// A structure of the midline, noted on one side
const ALBA_LEFT: BodyNote = {
  time: '2026-12-06T08:00:00.000Z',
  day: '2026-12-06',
  text: 'Ça tire à gauche du nombril.',
  body: { structure: 'linea_alba', side: 'left', pain: 4, kind: 'tiraillement', when: [] },
}

const SAVED_AT = '2026-12-10T09:00:00.000Z'

type LogPayload = Parameters<NonNullable<Parameters<typeof apiOf>[0]['LogNote']>>[0]

interface Server {
  // The periods asked, in order
  readonly asked: Array<number>
  readonly logged: Array<LogPayload>
}

// The page over a catalog read as `catalog` says
const pageOf = (catalog: Effect.Effect<Catalog | null, CatalogFailed>) =>
  BodyPageNoDeps.pipe(
    Component.provide(
      Layer.mergeAll(
        GetBodyHistory.layer,
        GetCatalog.toLayer(() => catalog)
      )
    )
  )

const playOf = (catalog: Effect.Effect<Catalog | null, CatalogFailed>, days: 7 | 30 | 90) =>
  HtmlPlay.make(pageOf(catalog), { route: AppRoute.Body({ search: { days } }) })

// The page at a period, over a server holding `notes`: a logged pain joins them, so the history
// read again has it
const withPage = <A, E>(
  options: {
    readonly days?: 7 | 30 | 90
    readonly notes?: ReadonlyArray<BodyNote>
    readonly catalog?: Effect.Effect<Catalog | null, CatalogFailed>
    // The answer to the n-th read of the history (from 0), instead of the notes'
    readonly history?: (read: number) => Effect.Effect<never, Refused> | undefined
    readonly log?: Effect.Effect<never, Refused>
  },
  test: (play: Effect.Success<ReturnType<typeof playOf>>, server: Server) => Effect.Effect<A, E>
) => {
  const notes = [...(options.notes ?? [])]
  const server: Server = { asked: [], logged: [] }
  return Effect.gen(function* () {
    const play = yield* playOf(options.catalog ?? Effect.succeed(CATALOG), options.days ?? 30)
    return yield* test(play, server)
  }).pipe(
    over(
      apiOf({
        BodyHistory: ({ days }) => {
          server.asked.push(days)
          return (
            options.history?.(server.asked.length - 1) ??
            Effect.sync(() => bodyHistory({ from: '2026-11-11', to: TODAY }, notes, CATALOG))
          )
        },
        LogNote: (payload) => {
          server.logged.push(payload)
          return (
            options.log ??
            Effect.sync((): JournalNote => {
              const note = {
                time: SAVED_AT,
                day: TODAY,
                text: payload.text,
                ...(payload.body === undefined ? {} : { body: payload.body }),
              }
              if (payload.body !== undefined) {
                notes.push({ ...note, body: payload.body })
              }
              return note
            })
          )
        },
      }).pipe(Layer.provideMerge(TestHost.layer()))
    )
  )
}

const refused = Effect.fail(new Refused({ status: 500, message: 'The server could not answer.' }))

const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
const save = button('Noter')
const readout = Locator.className('body-readout')
const form = Locator.className('body-form')
const area = Locator.className('body-area')
const rows = Locator.inside(Locator.className('body-rows'), Locator.className('body-row'))
// The n-th area of the list, from 0
const row = (index: number) =>
  Locator.make(`area ${index}`, (root) =>
    pipe(Locator.all(root, rows), Arr.get(index), Option.toArray)
  )
// What a fold holds is out of the accessibility tree until it is opened: found by its tag and words
// A zone of the list, by its words
const zone = (words: string) => Locator.and(Locator.tag('button'), Locator.text(words))
// A box or a choice, by its label's words
const labelled = (words: string) =>
  Locator.inside(Locator.and(Locator.tag('label'), Locator.text(words)), Locator.tag('input'))
const note = Locator.tag('textarea')
const lead = Locator.className('lead')
const level = (name: string) => HtmlLocator.role('radio', { name })
const within = Locator.inside

describe('BodyPage', () => {
  test.effect('shows the model’s loading line until its catalog is read', () =>
    withPage({ catalog: Effect.never }, (play) =>
      Effect.gen(function* () {
        assert.strictEqual(play.root.head().title, 'Corps')
        yield* play.expect(HtmlLocator.role('heading', { name: 'Corps' })).toExist()
        yield* play.expect(Locator.text('Chargement du modèle…')).toExist()
        yield* play.expect(Locator.className('body-atlas')).toBeAbsent()
        // The model's licences are owed on every state of the page
        yield* play.expect(HtmlLocator.role('link', { name: 'Z-Anatomy', hidden: true })).toExist()
        yield* play
          .expect(Locator.text('Z-Anatomy – The libre 3D atlas of anatomy – CC BY-SA 4.0'))
          .toExist()
        yield* play.expect(Locator.text('https://www.z-anatomy.com', { exact: false })).toBeAbsent()
      })
    )
  )

  test.effect('says so when the server has no model, how to install it folded', () =>
    withPage({ catalog: Effect.succeed(null) }, (play) =>
      Effect.gen(function* () {
        yield* play
          .expect(Locator.text('Le modèle 3D du corps n’est pas installé sur le serveur.'))
          .toExist()
        yield* play
          .expect(Locator.inside(Locator.className('install'), Locator.tag('summary')))
          .toHaveText('Installation')
        yield* play
          .expect(Locator.className('install'))
          .toHaveText(/dans le dossier de données du serveur, puis recharge la page\.$/u)
      })
    )
  )

  test.effect('says why the model does not load', () =>
    withPage({ catalog: Effect.fail(new CatalogFailed({ message: 'HTTP 500' })) }, (play) =>
      play
        .expect(Locator.className('error'))
        .toHaveText('Le modèle du corps ne se charge pas. Recharge la page.')
    )
  )

  test.effect('shows a loading line until the pains are read, and says when they are not', () =>
    Effect.gen(function* () {
      yield* withPage({ history: () => Effect.never }, (play) =>
        play.expect(Locator.text('Chargement…')).toExist()
      )
      yield* withPage({ history: () => refused }, (play) =>
        play.expect(HtmlLocator.role('alert')).toHaveText('Les douleurs ne se chargent pas.')
      )
    })
  )

  test.effect('asks for the period of the URL, and links to the others', () =>
    withPage({ days: 7 }, (play, server) =>
      Effect.gen(function* () {
        assert.deepStrictEqual(server.asked, [7])
        yield* play
          .expect(HtmlLocator.role('link', { name: '7 jours' }))
          .toHaveAttributes({ href: '/body?days=7', 'aria-current': 'page', class: 'on' })
        yield* play
          .expect(HtmlLocator.role('link', { name: '30 jours' }))
          .toHaveAttributes({ href: '/body', 'aria-current': false, class: false })
        yield* play
          .expect(HtmlLocator.role('link', { name: '90 jours' }))
          .toHaveAttributes({ href: '/body?days=90', 'aria-current': false, class: false })
        yield* play.expect(Locator.text('Aucune douleur notée sur cette période.')).toExist()
        yield* play.expect(lead).toHaveText('Rien ne t’a fait mal ces 7 derniers jours.')
      })
    )
  )

  test.effect('says the worst area now, lists the areas the worst first, and opens one', () =>
    withPage({ notes: [STIFF, PULLING] }, (play) =>
      Effect.gen(function* () {
        yield* play
          .expect(lead)
          .toHaveText(
            'Ton quadriceps droit est à 6 sur 10 depuis ta note d’avant-hier. Une autre zone est notée, plus légère.'
          )
        yield* play.expect(rows).toHaveCount(2)
        yield* play
          .expect(row(0))
          .toHaveText(/^6\/10Quadriceps droit\s*vaste latéral\s*Modérée · une note/u)
        yield* play.expect(row(0)).toHaveText(/Pas de course$/u)
        yield* play.expect(row(1)).toHaveText(/^3\/10Tendon rotulien droit/u)
        yield* play.expect(row(1)).toHaveText(/Légère · une note, mer\. 2 déc\.$/u)
        yield* play.expect(Locator.text('Ta note a 8 jours')).toExist()

        yield* play.click(row(0))
        yield* play.expect(row(0)).toHaveAttribute('aria-expanded', 'true')
        yield* play.expect(within(area, HtmlLocator.role('heading'))).toHaveText('Quadriceps droit')
        yield* play.expect(area).toHaveText(/Pas de course tant qu’elle est à 5 ou plus\./u)
        yield* play.expect(area).toHaveText(/pas un diagnostic\./u)
        yield* play.expect(area).toHaveText(/Tiraillement, en descente, dans les escaliers/u)
        yield* play
          .expect(area)
          .toHaveText(
            new RegExp(
              Str.replaceAll(
                `${dayLabel('2026-12-08')} · depuis le ${dayLabel('2026-12-05')}`,
                '.',
                String.raw`\.`
              ),
              'u'
            )
          )
        yield* play.expect(area).toHaveText(/Ça tire en descente\./u)
        yield* play
          .expect(within(area, Locator.className('body-level')))
          .toHaveStyle({ color: 'var(--warning-ink)' })
        // The model highlights the area and turns to where it was touched
        yield* play.expectMount(
          AttachBodyScene({
            catalog: CATALOG,
            layers: ['surface', 'muscle', 'tendon', 'ligament', 'bone'],
            side: 'both',
            selected: 'vastus_lateralis_r',
            pins: bodyHistory({ from: '2026-11-11', to: TODAY }, [STIFF, PULLING], CATALOG).pins,
            heat: { patellar_ligament_r: 3, vastus_lateralis_r: 6 },
            focus: [0.09, 0.62, 0.04],
          })
        )

        yield* play.click(button('Fermer'))
        yield* play.expect(area).toBeAbsent()
      })
    )
  )

  // The home counts the last 7 days: an older note gives no advice until it is told again
  test.effect('asks again about an old note, from its last figure', () =>
    withPage({ notes: [STIFF] }, (play, server) =>
      Effect.gen(function* () {
        yield* play
          .expect(lead)
          .toHaveText(
            `Ton tendon rotulien droit était à 3 sur 10 ${dayWords('2026-12-02', TODAY)}. Où en est-il ?`
          )
        yield* play.expect(Locator.text('Ta note a 8 jours')).toExist()
        yield* play.expect(Locator.text('Course en facile')).toBeAbsent()
        yield* play.click(row(0))
        yield* play.expect(area).toHaveText(/Ta note a 8 jours\. Redis-moi où elle en est/u)

        yield* play.click(button('Redis-moi : Tendon rotulien droit'))
        yield* play.expect(Locator.className('body-scale-said')).toHaveText('3 sur 10, légère')
        yield* play.click(level('1 sur 10, légère'))
        yield* play.click(save)
        assert.strictEqual(server.logged[0]?.body?.pain, 1)
      })
    )
  )

  test.effect('notes an area again from where it was touched', () =>
    withPage({ notes: [PULLING] }, (play, server) =>
      Effect.gen(function* () {
        yield* play.click(row(0))
        yield* play.click(button('Noter à nouveau'))
        yield* play
          .expect(within(form, HtmlLocator.role('heading')))
          .toHaveText('Vaste latéral (quadriceps), côté droit')
        yield* play.click(level('2 sur 10, légère'))
        yield* play.expect(Locator.className('body-scale-said')).toHaveText('2 sur 10, légère')
        yield* play.click(save)
        assert.deepStrictEqual(server.logged[0]?.body, {
          structure: 'vastus_lateralis_r',
          side: 'right',
          pain: 2,
          kind: 'sourde',
          when: [],
          point: [0.09, 0.62, 0.04],
        })
        yield* play
          .expect(area)
          .toHaveText(/^Quadriceps droit\s*vaste latéral\s*En baisse, 6 puis 2, 2 notes/u)
      })
    )
  )

  test.effect('draws two notes of one area on one day as two points', () =>
    withPage({ notes: [STIFF, STIFF_EVENING] }, (play) =>
      Effect.gen(function* () {
        yield* play.click(row(0))
        yield* play
          .expect(within(Locator.className('body-history'), Locator.tag('circle')))
          .toHaveCount(2)
        yield* play
          .expect(within(area, Locator.className('body-notes')))
          .toHaveText(/Encore raide le soir\..*Genou raide au réveil\./u)
      })
    )
  )

  test.effect('notes a midline area again on the side it was noted', () =>
    withPage({ notes: [ALBA_LEFT] }, (play, server) =>
      Effect.gen(function* () {
        yield* play.click(row(0))
        yield* play.click(button('Noter à nouveau'))
        yield* play.expect(HtmlLocator.role('combobox', { name: 'Côté' })).toHaveValue('left')
        yield* play.click(level('2 sur 10, légère'))
        yield* play.click(save)
        assert.strictEqual(server.logged[0]?.body?.side, 'left')
        yield* play.expect(area).toHaveText(/2 notes/u)
      })
    )
  )

  test.effect('asks for a level before writing a pain', () =>
    withPage({}, (play, server) =>
      Effect.gen(function* () {
        yield* play.click(zone('rotule, côté droit · Kneecap'))
        yield* play.expect(Locator.className('body-scale-said')).toHaveText('Touche un chiffre.')
        yield* play.click(save)
        yield* play.expect(HtmlLocator.role('alert')).toHaveText('Choisis un chiffre, de 0 à 10.')
        assert.deepStrictEqual(server.logged, [])
      })
    )
  )

  test.effect('lists the shown structures, by layer, side and search', () =>
    withPage({}, (play) =>
      Effect.gen(function* () {
        const structures = Locator.inside(
          Locator.className('body-structures'),
          Locator.tag('button')
        )
        yield* play.expect(Locator.text('Toutes les zones (5)')).toExist()
        yield* play.expect(structures).toHaveCount(5)
        yield* play.expect(zone('rotule, côté droit · Kneecap')).toExist()
        yield* play.click(labelled('Os'))
        yield* play.expect(labelled('Os')).toBeChecked(false)
        yield* play.expect(Locator.text('Toutes les zones (4)')).toExist()
        yield* play.expect(zone('rotule, côté droit · Kneecap')).toBeAbsent()
        yield* play.click(labelled('Os'))

        // The midline shows on either side
        yield* play.click(labelled('Gauche'))
        yield* play.expect(Locator.text('Toutes les zones (2)')).toExist()
        yield* play.click(labelled('Les deux'))

        // By the other French name, without its accents
        yield* play.type(HtmlLocator.role('searchbox'), 'vaste externe')
        yield* play.expect(Locator.text('2 zones trouvées')).toExist()
        yield* play.type(HtmlLocator.role('searchbox'), 'kneecap')
        yield* play.expect(Locator.text('1 zone trouvée')).toExist()
        yield* play.expect(structures).toHaveCount(1)
      })
    )
  )

  test.effect('shows the scene what the page shows, and names what it hovers', () =>
    withPage({ notes: [STIFF, PULLING] }, (play) =>
      Effect.gen(function* () {
        const history = bodyHistory({ from: '2026-11-11', to: TODAY }, [STIFF, PULLING], CATALOG)
        const scene = {
          catalog: CATALOG,
          layers: ['surface', 'muscle', 'tendon', 'ligament', 'bone'],
          side: 'both',
          selected: null,
          pins: history.pins,
          heat: { patellar_ligament_r: 3, vastus_lateralis_r: 6 },
        } as const
        yield* play.expectMount(AttachBodyScene(scene))
        yield* play.expect(Locator.text('Chargement de la vue 3D…')).toExist()
        yield* play.mounted(AttachBodyScene, BodySceneMessage.LoadedScene())
        yield* play.expect(Locator.text('Chargement de la vue 3D…')).toBeAbsent()

        const idle = 'Clique sur le corps là où ça fait mal.Touche le corps là où ça fait mal.'
        yield* play.expect(readout).toHaveText(idle)
        yield* play.mounted(
          AttachBodyScene,
          BodySceneMessage.HoveredStructure({ id: 'patella_r', point: [0.08, 0.5, 0.05] })
        )
        yield* play.expect(readout).toHaveText('Rotule, côté droit')
        yield* play.mounted(
          AttachBodyScene,
          BodySceneMessage.HoveredStructure({ id: null, point: null })
        )
        yield* play.expect(readout).toHaveText(idle)

        // A peeled layer and a side reach the scene as they are
        yield* play.click(labelled('Fascias et bourses'))
        yield* play.click(labelled('Droit'))
        yield* play.expectMount(
          AttachBodyScene({
            ...scene,
            layers: ['muscle', 'tendon', 'ligament', 'bone'],
            side: 'right',
          })
        )

        // A pin clicked on the model opens its area
        yield* play.mounted(AttachBodyScene, BodySceneMessage.ClickedPin({ time: PULLING.time }))
        yield* play.expect(within(area, HtmlLocator.role('heading'))).toHaveText('Quadriceps droit')
      })
    )
  )

  test.effect('writes a pain placed on the model, then opens it among the period’s', () =>
    withPage({ notes: [STIFF] }, (play, server) =>
      Effect.gen(function* () {
        yield* play.mounted(
          AttachBodyScene,
          BodySceneMessage.PickedStructure({ id: 'patella_r', point: [0.08, 0.5, 0.05] })
        )
        yield* play
          .expect(within(form, HtmlLocator.role('heading')))
          .toHaveText('Rotule, côté droit')
        yield* play.expect(within(form, Locator.className('note'))).toHaveText('Kneecap · Patella')
        // A structure with a side has no side to choose
        yield* play.expect(HtmlLocator.role('combobox')).toBeAbsent()
        yield* play.expect(Locator.attr('type', 'date')).toHaveAttribute('max', TODAY)

        yield* play.click(level('7 sur 10, forte'))
        yield* play.expect(Locator.className('body-scale-said')).toHaveText('7 sur 10, forte')
        yield* play.click(labelled('vive'))
        yield* play.click(labelled('dans les escaliers'))
        yield* play.click(labelled('en descente'))
        yield* play.type(Locator.attr('type', 'date'), '2026-12-09')
        yield* play.click(save)

        // The moments in the API's order, the note in the page's words
        assert.deepStrictEqual(server.logged, [
          {
            text: 'Douleur vive 7/10, rotule, côté droit : en descente, dans les escaliers.',
            body: {
              structure: 'patella_r',
              side: 'right',
              pain: 7,
              kind: 'vive',
              when: ['descente', 'escaliers'],
              point: [0.08, 0.5, 0.05],
              since: '2026-12-09',
            },
          },
        ])
        // The history read again, and the new pain's area open: its form gone, its note in it
        assert.deepStrictEqual(server.asked, [30, 30])
        yield* play.expect(save).toBeAbsent()
        yield* play.expect(within(area, HtmlLocator.role('heading'))).toHaveText('Rotule droite')
        yield* play.expect(area).toHaveText(/Vive, en descente, dans les escaliers/u)
        yield* play.expect(rows).toHaveCount(2)
        yield* play.expect(row(0)).toHaveText(/^7\/10Rotule droite/u)
      })
    )
  )

  test.effect('writes a pain named from the list, without a point, in the user’s words', () =>
    withPage({}, (play, server) =>
      Effect.gen(function* () {
        yield* play.click(zone('ligne blanche · Linea alba'))
        yield* play
          .expect(within(form, Locator.className('note')))
          .toHaveText('Linea alba · Linea alba · sans point sur le modèle')
        // The scene highlights the structure the form is about
        yield* play.expectMount(
          AttachBodyScene({
            catalog: CATALOG,
            layers: ['surface', 'muscle', 'tendon', 'ligament', 'bone'],
            side: 'both',
            selected: 'linea_alba',
            pins: [],
            heat: {},
          })
        )

        // A midline structure hurts in the middle or on a side
        yield* play.change(HtmlLocator.role('combobox', { name: 'Côté' }), 'left')
        yield* play
          .expect(within(form, HtmlLocator.role('heading')))
          .toHaveText('Ligne blanche, côté gauche')
        yield* play.click(level('5 sur 10, modérée'))
        yield* play.type(note, '  Gêne après les abdos.  ')
        yield* play.click(save)

        assert.deepStrictEqual(server.logged, [
          {
            text: 'Gêne après les abdos.',
            body: { structure: 'linea_alba', side: 'left', pain: 5, kind: 'sourde', when: [] },
          },
        ])
        yield* play.expect(area).toHaveText(/Gêne après les abdos\./u)
      })
    )
  )

  test.effect('starts a new form when another structure is picked', () =>
    withPage({}, (play) =>
      Effect.gen(function* () {
        yield* play.click(zone('rotule, côté droit · Kneecap'))
        yield* play.type(note, 'Un brouillon')
        yield* play.click(zone('tendon rotulien, côté droit · Patellar tendon (patellar ligament)'))
        yield* play
          .expect(within(form, HtmlLocator.role('heading')))
          .toHaveText('Tendon rotulien, côté droit')
        yield* play.expect(note).toHaveValue('')
        yield* play.click(button('Fermer'))
        yield* play.expect(form).toBeAbsent()
      })
    )
  )

  test.effect('keeps a date the server would refuse from the write', () =>
    withPage({}, (play, server) =>
      Effect.gen(function* () {
        yield* play.click(zone('rotule, côté droit · Kneecap'))
        yield* play.click(level('3 sur 10, légère'))
        yield* play.type(Locator.attr('type', 'date'), 'hier')
        yield* play.click(save)
        yield* play.expect(HtmlLocator.role('alert')).toHaveText('La date s’écrit AAAA-MM-JJ.')
        assert.deepStrictEqual(server.logged, [])
      })
    )
  )

  test.effect('keeps a structure the journal would refuse from the write', () =>
    withPage(
      // A model whose mesh names are not the journal's ids
      { catalog: Effect.succeed({ Patella_R: KNEECAP }) },
      (play, server) =>
        Effect.gen(function* () {
          yield* play.click(zone('rotule, côté droit · Kneecap'))
          yield* play.click(level('3 sur 10, légère'))
          yield* play.click(save)
          yield* play
            .expect(HtmlLocator.role('alert'))
            .toHaveText('Le journal refuse cette douleur.')
          assert.deepStrictEqual(server.logged, [])
        })
    )
  )

  test.effect('says why the server refused a pain, and keeps the form', () =>
    withPage(
      {
        log: Effect.fail(new Refused({ status: 400, message: 'Unknown structure "patella_r".' })),
      },
      (play, server) =>
        Effect.gen(function* () {
          yield* play.click(zone('rotule, côté droit · Kneecap'))
          yield* play.click(level('3 sur 10, légère'))
          yield* play.click(save)
          yield* play.expect(HtmlLocator.role('alert')).toHaveText('Unknown structure "patella_r".')
          yield* play.expect(save).toBeDisabled(false)
          assert.strictEqual(server.logged.length, 1)
        })
    )
  )

  test.effect('says a pain is saved even when the page could not read it back', () =>
    withPage({ history: (read) => (read === 0 ? undefined : refused) }, (play, server) =>
      Effect.gen(function* () {
        yield* play.click(zone('rotule, côté droit · Kneecap'))
        yield* play.click(level('3 sur 10, légère'))
        yield* play.click(save)
        assert.strictEqual(server.logged.length, 1)
        yield* play
          .expect(HtmlLocator.role('alert'))
          .toHaveText('Enregistré, mais la page ne s’est pas rechargée.')
        // The pains read before stay on the page
        yield* play.expect(Locator.className('body-atlas')).toExist()
      })
    )
  )

  test.effect('renders on the server without the model, which the browser then reads', () =>
    Effect.gen(function* () {
      // The browser's read answers after the page has taken over the server's nodes, as a request
      // does
      const read = yield* Deferred.make<Catalog>()
      const result = yield* ssr(pageOf(Deferred.await(read)), {
        route: AppRoute.Body({ search: { days: 30 } }),
      })
      assert.include(result.html, '>Corps</h1>')
      assert.include(result.html, 'Chargement du modèle…')
      assert.notInclude(result.html, 'body-atlas')
      assert.include(result.adopted, '/BodyPage')
      yield* Deferred.succeed(read, CATALOG)
      yield* TestHost.settle
      assert.include(result.container.textContent, 'Toutes les zones (5)')
    }).pipe(
      over(
        apiOf({
          BodyHistory: () =>
            Effect.succeed(bodyHistory({ from: '2026-11-11', to: TODAY }, [PULLING], CATALOG)),
        }).pipe(Layer.provideMerge(TestHost.layer()))
      )
    )
  )
})
