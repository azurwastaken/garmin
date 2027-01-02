// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Deferred, Effect, Layer, Record as Rec, String as Str, pipe } from 'effect'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { Brought, HevyPreview } from '../../strength/import-hevy.ts'
import type { Chosen } from '../../strength/log.ts'
import { App } from '../app.ts'
import { AppRoute } from '../routes.ts'
import { deviceOf, viewOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

// An import through the whole app: a made-up export of six sessions, two of them on days already noted

const FILE = '/renfo/hevy'
const PREVIEW = '/renfo/hevy?step=preview'
const MAP = '/renfo/hevy?step=map'
const DUPLICATES = '/renfo/hevy?step=duplicates'

const csvOf = (name: string, text = 'title,start_time') => new File([text], name)
const EXPORT = csvOf('hevy_export.csv')

const among = [
  { id: 'barbell_bent_over_row', name: 'Tirage à la barre' },
  { id: 'dumbbell_row_bilateral', name: 'Tirage avec haltères' },
]
const previewOf = (change: Partial<HevyPreview> = {}): HevyPreview => ({
  today: '2026-12-26',
  read: 6,
  add: 4,
  aside: 2,
  left: { unset: 0, ahead: 0 },
  noted: [
    { day: '2026-11-22', title: 'Bas du corps', exercises: 5 },
    { day: '2025-11-19', title: 'Haut du corps', exercises: 1 },
  ],
  unsure: [
    { name: 'Bent Over Row', guess: 'barbell_bent_over_row', among },
    { name: 'Goblet Squat', guess: null, among },
  ],
  ...change,
})
const WHOLE = previewOf({ unsure: [] })

// What the server answers; its imports are kept, each with what was said of the names
const at = (
  url: string,
  {
    preview = Effect.succeed(previewOf()),
    bring = Effect.succeed({ _tag: 'Added', added: 4, noted: 2 }),
  }: {
    readonly preview?: Effect.Effect<HevyPreview, Refused>
    readonly bring?: Effect.Effect<Brought, Refused>
  } = {}
) => {
  const read: Array<string> = []
  const sent: Array<Chosen> = []
  const history = Router.memoryHistory(url)
  return {
    read,
    sent,
    history,
    layer: Layer.mergeAll(
      deviceOf().layer,
      Router.memory({ routes: AppRoute, history }),
      apiOf({
        Settings: () =>
          Effect.succeed({ theme: 'refuge' as const, features: ['strength' as const] }),
        Strength: ({ variant }) => Effect.succeed(viewOf(variant)),
        HevyPreview: ({ text }) => {
          read.push(text)
          return preview
        },
        HevyImport: ({ chosen }) => {
          sent.push(chosen)
          return bring
        },
      })
    ).pipe(Layer.provideMerge(TestHost.layer())),
  }
}

const opened = Effect.gen(function* () {
  const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
  const { navigate, back } = yield* Router.Router
  return { ...play, navigate, back }
})
type Play = Effect.Success<typeof opened>

const title = (name: string) => HtmlLocator.role('heading', { name, level: 1 })
const button = (name: string) => HtmlLocator.role('button', { name })
const link = (name: string | RegExp) => HtmlLocator.role('link', { name })
const picker = Locator.attr('type', 'file')
const shown = Locator.className('gym-file')
const lead = Locator.className('lead')
const alert = HtmlLocator.role('alert')
const names = link(/^Exercices à relier/u)
// The list of a name, in the fold or not
const list = (name: string) =>
  Locator.make(`the list of ${name}`, (root) =>
    pipe(
      Locator.all(root, Locator.className('dose-field')),
      Arr.filter((field) =>
        Arr.some(['Choisir…', 'Garder ce nom'], (first) =>
          Str.startsWith(`${name}${first}`)(Locator.textOf(field))
        )
      ),
      Arr.flatMap((field) => Locator.all(field, Locator.tag('select')))
    )
  )
const unfolded = ({ root }: Play) => {
  const fold = root.get(Locator.tag('details'))
  return fold._tag === 'Element' && fold.props['open']
}
const words = ({ root }: Play) =>
  Arr.map(root.all(Locator.inside(Locator.className('pane'), Locator.className('sub'))), (line) =>
    Locator.textOf(line)
  )

// Up to the preview of an export
const read = Effect.fnUntraced(function* (play: Play) {
  yield* play.change(picker, { files: [EXPORT] })
  yield* play.expect(shown).toHaveText('hevy_export.csv')
  yield* play.click(button('Voir l’aperçu'))
  yield* play.expect(title('Aperçu de l’import')).toBeFocused()
})

describe('an import from Hevy', () => {
  test.effect('goes from its file to what was added, each name told on the way', () => {
    const { layer, read: texts, sent, history } = at(FILE)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* read(play)
      assert.deepStrictEqual(texts, ['title,start_time'])
      yield* play.expect(lead).toHaveText('Aucune séance ajoutée pour l’instant.')
      yield* play.expect(names).toHaveText('Exercices à relier2 noms à vérifier')
      assert.deepStrictEqual(words(play), [
        'Vérifie les deux noms pour continuer.',
        'Les échauffements et le cardio ne sont pas repris.',
      ])

      yield* play.navigate(MAP)
      yield* play.expect(title('Relier les exercices')).toBeFocused()
      yield* play.expect(lead).toHaveText('Deux noms à reconnaître dans le fichier')
      yield* play.expect(list('Bent Over Row')).toHaveValue('barbell_bent_over_row')
      yield* play.click(button('Valider les liens'))
      yield* play.expect(alert).toHaveText('Choisis un exercice ou « Garder ce nom ».')
      yield* play.expect(list('Goblet Squat')).toBeFocused()
      yield* play.change(list('Goblet Squat'), 'keep-name')
      yield* play.expect(alert).toBeAbsent()
      yield* play.click(button('Valider les liens'))
      yield* play.expect(title('Aperçu de l’import')).toBeFocused()
      yield* play.expect(names).toHaveText('Exercices à relier1 nom relié · 1 nom conservé')

      yield* play.click(button('Importer 4 séances'))
      yield* play.expect(title('Import terminé')).toBeFocused()
      yield* play.expect(Locator.className('gym-big')).toHaveText('4 séances ajoutées')
      yield* play
        .expect(Locator.inside(Locator.className('game-paper'), Locator.className('sub')))
        .toHaveText('2 jours déjà notés ont été laissés de côté.')
      yield* play.expect(link('Ouvrir le carnet')).toHaveAttribute('href', '/renfo/carnet')
      assert.deepStrictEqual(sent, [
        { 'Bent Over Row': 'barbell_bent_over_row', 'Goblet Squat': null },
      ])
      assert.strictEqual(history.entries()[history.index()], PREVIEW)
    }).pipe(over(layer))
  })

  test.effect('a file that is none of Hevy’s leaves its field, which asks for another', () => {
    const refusal =
      'Les colonnes attendues sont absentes. Vérifie que le fichier est un export Hevy.'
    const { layer, read: texts } = at(FILE, {
      preview: Effect.fail(new Refused({ status: 400, message: refusal })),
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Voir l’aperçu'))
      yield* play.expect(alert).toHaveText('Choisis d’abord un fichier.')
      yield* play.expect(picker).toBeFocused()
      // Seen here, before it is opened
      yield* play.change(picker, { files: [csvOf('seances.xlsx')] })
      yield* play.expect(alert).toHaveText('Choisis un export Hevy au format CSV.')
      yield* play.change(picker, { files: [csvOf('long.csv', Str.repeat(10_000_001)('a'))] })
      yield* play.expect(alert).toHaveText('Ce fichier est trop lourd. La limite est de 10 Mo.')
      assert.deepStrictEqual(texts, [])

      yield* play.change(picker, { files: [EXPORT] })
      yield* play.expect(shown).toHaveText('hevy_export.csv')
      yield* play.expect(alert).toBeAbsent()
      yield* play.click(button('Voir l’aperçu'))
      yield* play.expect(alert).toHaveText(refusal)
      yield* play.expect(shown).toHaveText('Choisir un fichier CSV')
      yield* play.expect(picker).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('a file without an answer stays, to be sent again', () => {
    let fails = 1
    const { layer } = at(FILE, {
      preview: Effect.suspend(() => {
        fails -= 1
        return fails < 0
          ? Effect.succeed(WHOLE)
          : Effect.fail(new Refused({ status: 500, message: 'An error has occurred' }))
      }),
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.change(picker, { files: [EXPORT] })
      yield* play.click(button('Voir l’aperçu'))
      yield* play.expect(alert).toHaveText('Le serveur ne répond pas.')
      yield* play.expect(shown).toHaveText('hevy_export.csv')
      yield* play.click(button('Voir l’aperçu'))
      yield* play.expect(title('Aperçu de l’import')).toBeFocused()
      // Every name was known: nothing to tell
      yield* play.expect(names).toBeAbsent()
      yield* play.expect(button('Importer 4 séances')).toExist()
    }).pipe(over(layer))
  })

  test.effect('is sent once; without an answer it says so, and can be sent again', () => {
    const answers = [
      Deferred.makeUnsafe<Brought, Refused>(),
      Deferred.makeUnsafe<Brought, Refused>(),
    ] as const
    let index = -1
    const { layer, sent } = at(FILE, {
      preview: Effect.succeed(WHOLE),
      bring: Effect.suspend(() => {
        index += 1
        return Deferred.await(index === 0 ? answers[0] : answers[1])
      }),
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* read(play)
      yield* play.click(button('Importer 4 séances'))
      const pending = button('Import en cours…')
      yield* play.expect(pending).toBeFocused()
      yield* play.expect(pending).toHaveAttribute('aria-disabled', 'true')
      yield* play.expect(lead).toHaveText('Ton historique de renfo')
      yield* play.expect(link(/^Déjà notées/u)).toHaveAttribute('href', false)
      yield* play.click(button('Changer de fichier'))
      yield* play.click(pending)

      yield* Deferred.fail(answers[0], new Refused({ status: 500, message: 'An error' }))
      yield* play.expect(alert).toHaveText('Le serveur ne répond pas.')
      yield* play.expect(button('Importer 4 séances')).toBeFocused()
      // Nobody knows whether it was: never that nothing was added
      yield* play.expect(lead).toHaveText('Ton historique de renfo')
      yield* play.click(button('Importer 4 séances'))
      yield* play.expect(alert).toBeAbsent()
      yield* Deferred.succeed(answers[1], { _tag: 'Added', added: 0, noted: 6 })
      yield* play
        .expect(Locator.className('gym-big'))
        .toHaveText('Rien à ajouter, tout est déjà noté.')
      assert.strictEqual(sent.length, 2)
    }).pipe(over(layer))
  })

  test.effect('an exercise gone meanwhile is asked again, its name alone', () => {
    const many = previewOf({
      unsure: Arr.makeBy(12, (at12) => ({ name: `Row ${at12 + 1}`, guess: 'plank', among })),
    })
    const { layer } = at(FILE, {
      preview: Effect.succeed(many),
      bring: Effect.succeed({
        _tag: 'Asks',
        chosen: Rec.fromEntries(Arr.map(Arr.range(1, 11), (n) => [`Row ${n}`, null] as const)),
        lost: ['Row 12'],
        preview: many,
      }),
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* read(play)
      yield* play
        .expect(Locator.text('Vérifie les 10 exercices les plus fréquents pour continuer.'))
        .toExist()
      yield* play.navigate(MAP)
      yield* play.expect(title('Relier les exercices')).toExist()
      assert.strictEqual(unfolded(play), false)
      yield* play.click(button('Valider les liens'))
      yield* play.expect(names).toHaveText('Exercices à relier10 noms reliés · 2 noms conservés')
      yield* play.click(button('Importer 4 séances'))
      yield* play
        .expect(alert)
        .toHaveText('L’exercice associé à “Row 12” n’est plus disponible. Choisis-en un autre.')
      yield* play.expect(link('Revoir les exercices')).toBeFocused()
      yield* play.expect(button('Importer 4 séances')).toBeAbsent()
      yield* play.navigate(MAP)
      yield* play.expect(list('Row 12')).toHaveValue('')
      // Unfolded where it is
      assert.strictEqual(unfolded(play), true)
      yield* play.expect(list('Row 11')).toHaveValue('keep-name')
    }).pipe(over(layer))
  })

  test.effect('has the days it leaves aside, as the logbook has them', () => {
    const noted = [
      ...previewOf().noted,
      ...Arr.makeBy(10, () => ({ day: '2025-11-02', title: 'Jambes', exercises: 2 })),
    ]
    const { layer } = at(FILE, { preview: Effect.succeed(previewOf({ noted, aside: 4 })) })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* read(play)
      yield* play
        .expect(link(/^Déjà notées/u))
        .toHaveText('Déjà notées4 séances, 3 journées exclues')
      yield* play.navigate(DUPLICATES)
      yield* play.expect(title('Jours déjà notés')).toBeFocused()
      const rows = Arr.map(play.root.all(Locator.className('dose-action')), (row) =>
        Locator.textOf(row)
      )
      assert.deepStrictEqual(Arr.take(rows, 2), [
        '22 novembreBas du corps · 5 exercices',
        '19 novembre 2025Haut du corps · 1 exercice',
      ])
      yield* play.expect(Locator.tag('summary')).toHaveText('Les 2 autres séances')
      yield* play
        .expect(Locator.className('gym-note'))
        .toHaveText(
          'Ces trois journées sont exclues de l’import. Les séances existantes restent intactes.'
        )
    }).pipe(over(layer))
  })

  test.effect.each([
    [
      'all noted',
      previewOf({ read: 2, add: 0, unsure: [] }),
      ['Rien à ajouter, tout est déjà noté.'],
    ],
    [
      'nothing to note',
      previewOf({ read: 2, add: 0, aside: 0, noted: [], unsure: [], left: { unset: 2, ahead: 0 } }),
      [
        'Aucune séance à ajouter.',
        'Ces séances ne contiennent aucune série à importer.',
        'Les échauffements et le cardio ne sont pas repris.',
      ],
    ],
  ] as const)('offers nothing to send when there is none: %s', ([, preview, said]) => {
    const { layer } = at(FILE, { preview: Effect.succeed(preview) })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* read(play)
      const heading = Locator.inside(Locator.className('pane'), Locator.tag('h2'))
      assert.deepStrictEqual(
        [...Arr.map(play.root.all(heading), (each) => Locator.textOf(each)), ...words(play)],
        [...said]
      )
      yield* play.expect(button('Changer de fichier')).toExist()
      yield* play.expect(Locator.className('primary')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('reloaded at a step, it starts again at its own address', () => {
    const { layer, history } = at(MAP)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(title('Importer depuis Hevy')).toExist()
      assert.deepStrictEqual(history.entries(), [FILE])
      yield* read(play)
      yield* play.click(button('Changer de fichier'))
      yield* play.expect(title('Importer depuis Hevy')).toBeFocused()
      // The file read is still there, and its preview
      yield* play.expect(shown).toHaveText('hevy_export.csv')
      yield* play.click(button('Voir l’aperçu'))
      yield* play.expect(title('Aperçu de l’import')).toBeFocused()
    }).pipe(over(layer))
  })
})
