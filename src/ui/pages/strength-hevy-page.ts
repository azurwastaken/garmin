import { Array as Arr, Effect, Result, Schema, String as Str } from 'effect'
import { Command, Component, Head, UiRpc, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json, WebRpcs } from '../../api/rpcs.ts'
import { MAX_BYTES } from '../../assistant/attachment.ts'
import { fmt, numberWord, plural, quoted, shortDate, withYear } from '../../format.ts'
import type { Brought, HevyPreview } from '../../strength/import-hevy.ts'
import { Stat } from '../game/parts.ts'
import { ErrorLine, Fold, held, KnownFold } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import { Leave, Onward } from '../leave.ts'
import { StrengthTag } from '../queries/tags.ts'
import { AppRoute } from '../routes.ts'
import { Api, NO_ANSWER, reasonOf } from '../rpc.ts'
import { Back, Note, PageHead, RowLink, Title, ToRenfo, whyOf } from '../strength/gym-parts.ts'
import {
  ASKED,
  chosenIn,
  chosenWords,
  FileJson,
  HevyStage,
  isAnswered,
  KEEP,
  leftOut,
  linksOf,
} from '../strength/hevy-stage.ts'
import type { Link, Previewed, Read } from '../strength/hevy-stage.ts'

// The sessions of a Hevy export brought into the logbook: its file, what the server read of it, the names
// nobody can tell, the days it already has, then what was added. Nothing is written before « Importer », and
// where the import is lives in strength/hevy-stage.ts.

const TITLE = 'Importer depuis Hevy'
const ABOUT = 'Ton historique de renfo'
const at = (step: 'preview' | 'map' | 'duplicates') =>
  AppRoute.StrengthHevy.href({ search: { step } })
const FILE = AppRoute.StrengthHevy.href()
const PREVIEW = at('preview')
const MAP = at('map')
const DUPLICATES = at('duplicates')
// The days shown before the fold
const LATEST = 10

// The form of the names, emptied each time one leaves it
const LinksForm = Schema.Struct({
  // What was picked of each name, over what was proposed
  picked: Schema.Record(Schema.String, Schema.String),
  // The first name left without an answer
  wrong: Schema.NullOr(Schema.String),
  // Whether the names past the most done are unfolded
  open: Schema.Boolean,
})

const HevyPageMessage = UiSchema.TaggedEnum({
  // Another address of the page
  Moved: {},
  ChoseFiles: { files: Schema.Array(Schema.instanceOf(File)) },
  FoundFile: { file: FileJson },
  RefusedFile: { words: Schema.String },
  SubmittedFile: {},
  SucceededPreviewHevy: { preview: Json<HevyPreview>() },
  FailedPreviewHevy: { reason: Schema.NullOr(Schema.String) },
  SelectedExercise: { name: Schema.String, value: Schema.String },
  ToggledOthers: { open: Schema.Boolean },
  SubmittedLinks: {},
  ClickedImport: {},
  SucceededImportHevy: { brought: Json<Brought>() },
  FailedImportHevy: { reason: Schema.String },
  ClickedBack: { to: Schema.String },
})
type H = Html.H<typeof HevyPageMessage.Type>
type Stage = typeof HevyStage.Type

// --- The file, then the import

// What its name and its size say, before it is opened
const refusalOf = ({ name, size }: File) => {
  if (!/\.csv$/iu.test(name)) {
    return 'Choisis un export Hevy au format CSV.'
  }
  return size > MAX_BYTES
    ? `Ce fichier est trop lourd. La limite est de ${fmt(MAX_BYTES / 1_000_000)}\u00A0Mo.`
    : null
}

// Opened here; the server has it with « Voir l’aperçu »
const OpenFile = Command.make('OpenFile', { args: { file: Schema.instanceOf(File) } }, ({ file }) =>
  Effect.tryPromise({
    try: () => file.text(),
    catch: () => 'Ce fichier ne se lit pas jusqu’au bout. Exporte-le de nouveau depuis Hevy.',
  }).pipe(
    Effect.match({
      onFailure: (words) => HevyPageMessage.RefusedFile({ words }),
      onSuccess: (text) => HevyPageMessage.FoundFile({ file: { name: file.name, text } }),
    })
  )
)

// What the server reads of it: nothing is written
export class PreviewHevy extends UiRpc.CommandService<PreviewHevy>()('strength/PreviewHevy', {
  group: WebRpcs,
  client: Api,
  tag: 'HevyPreview',
  invalidates: () => [],
}) {}

export class ImportHevy extends UiRpc.CommandService<ImportHevy>()('strength/ImportHevy', {
  group: WebRpcs,
  client: Api,
  tag: 'HevyImport',
  invalidates: () => [StrengthTag],
}) {}

// --- Where the focus goes

const FileField = Html.ref('FileField', 'input')
const Exercise = Html.ref('Exercise', 'select')
const Names = Html.ref('Names', 'a')
const Review = Html.ref('Review', 'a')
const silent = () => Component.noop

// --- The view

const ChooseFile = (h: H, stage: Exclude<Stage, { readonly _tag: 'Adding' | 'Added' }>) => {
  const pending = stage._tag === 'Reading'
  const { file } = stage
  const refused = stage._tag === 'Choosing' ? stage.refused : null
  return [
    PageHead(h, { at: FILE, title: TITLE, lead: ABOUT }),
    h.section
      .key('file')
      .class('card gym-slim')
      .children(
        h.form
          .class('gym-card')
          .attr('novalidate', '')
          .on('submit', HevyPageMessage.SubmittedFile())
          .children(
            h.h2('Choisis ton export CSV'),
            h.p
              .class('sub')
              .children(
                'Dans Hevy, ouvre Profil, puis Réglages, Exporter et importer, et Exporter les séances.'
              ),
            refused?.at === 'file' && Note(h, 'circle-alert', refused.words, true),
            h.label.class('dose-field').children(
              'Fichier Hevy',
              h.span.class('gym-file').children(
                Icon(h, 'file-up', 18),
                h.span(file?.name ?? 'Choisir un fichier CSV'),
                // Always empty, its file above it: one exported again under the same name is read again
                h.input
                  .ref(FileField)
                  .class('sr-only')
                  .attrs({
                    type: 'file',
                    accept: '.csv,text/csv',
                    'aria-invalid': refused?.at === 'field' ? 'true' : undefined,
                  })
                  .value('')
                  .disabled(pending)
                  .on('change', ({ files }) => HevyPageMessage.ChoseFiles({ files }))
              )
            ),
            ErrorLine(h, refused === null || refused.at === 'file' ? null : refused.words),
            Note(
              h,
              'shield',
              'Ton serveur lit le fichier pour préparer l’aperçu. Rien n’est ajouté avant ton accord.'
            ),
            h.div.class('gym-actions').children(
              h.button
                .attrs({ type: 'submit', 'aria-disabled': held(pending) })
                .class('primary small')
                .children(Icon(h, 'file-up', 18), pending ? 'Lecture…' : 'Voir l’aperçu'),
              Back(h, 'Annuler', HevyPageMessage.ClickedBack({ to: AppRoute.Strength.href() }))
            )
          )
      ),
  ]
}

const figure = (label: string, count: number) => ({ label, value: fmt(count), unit: null })

// The days of the file the logbook already has; the sessions of the file too, when a day has several
const asideWords = ({ aside, noted }: HevyPreview) => {
  const days = Arr.dedupe(Arr.map(noted, ({ day }) => day)).length
  const excluded = `${plural(days, 'journée')} ${days > 1 ? 'exclues' : 'exclue'}`
  return aside === days ? excluded : `${plural(aside, 'séance')}, ${excluded}`
}

const verifyWords = (count: number) => {
  if (count > ASKED) {
    return `Vérifie les ${ASKED} exercices les plus fréquents pour continuer.`
  }
  return count === 1
    ? 'Vérifie le nom pour continuer.'
    : `Vérifie les ${numberWord(count) ?? fmt(count)} noms pour continuer.`
}

// The names to tell, then the import; what went wrong of either
const Ready = (h: H, stage: Previewed) => {
  const { preview, chosen } = stage
  const pending = stage._tag === 'Adding'
  const lost = stage._tag === 'Read' ? stage.lost : []
  const count = preview.unsure.length
  const answered = isAnswered(stage)
  return [
    h.h2('Avant d’importer'),
    count > 0 &&
      h.div.class('choices').children(
        RowLink(
          h,
          {
            href: MAP,
            title: 'Exercices à relier',
            about: answered ? chosenWords(chosen) : `${plural(count, 'nom')} à vérifier`,
          },
          pending
        ).ref(Names)
      ),
    ...Arr.map(lost, (name) =>
      Note(
        h,
        'circle-alert',
        `L’exercice associé à “${name}” n’est plus disponible. Choisis-en un autre.`,
        true
      )
    ),
    lost.length > 0 &&
      h.a
        .ref(Review)
        .class('cta small')
        .attr('href', MAP)
        .children(Icon(h, 'pencil', 18), 'Revoir les exercices'),
    !answered && lost.length === 0 && h.p.class('sub').children(verifyWords(count)),
    ErrorLine(h, stage._tag === 'Read' ? stage.refused : null),
    answered &&
      h.button
        .key('import')
        .attrs({
          type: 'button',
          'aria-disabled': held(pending),
          'aria-busy': pending ? 'true' : undefined,
        })
        .class('primary small')
        .on('click', HevyPageMessage.ClickedImport())
        .children(
          pending
            ? 'Import en cours…'
            : [Icon(h, 'file-up', 18), `Importer ${plural(preview.add, 'séance')}`]
        ),
  ]
}

const Preview = (h: H, stage: Previewed) => {
  const { file, preview } = stage
  const pending = stage._tag === 'Adding'
  const left = leftOut(preview)
  const isEmpty = preview.add === 0
  const why = Arr.map(left?.why ?? [], (words) => h.p.key(words).class('sub').children(words))
  return [
    PageHead(h, {
      at: PREVIEW,
      title: 'Aperçu de l’import',
      lead:
        stage._tag === 'Read' && stage.refused === null
          ? 'Aucune séance ajoutée pour l’instant.'
          : ABOUT,
    }),
    h.div
      .key('preview')
      .class('gym-pair')
      .children(
        h.section
          .class('card gym-card')
          .children(
            h.h2(file.name),
            Stat(h, figure('Séances lues', preview.read)),
            Stat(h, figure('À ajouter', preview.add)),
            left !== null && Stat(h, figure(left.label, left.count)),
            preview.aside > 0 &&
              h.div
                .class('choices')
                .children(
                  RowLink(
                    h,
                    { href: DUPLICATES, title: 'Déjà notées', about: asideWords(preview) },
                    pending
                  )
                )
          ),
        h.div.class('pane').children(
          h.section.class('card gym-card').children(
            ...(isEmpty
              ? [
                  h.div
                    .class('gym-tight')
                    .children(
                      h.h2(
                        left === null
                          ? 'Rien à ajouter, tout est déjà noté.'
                          : 'Aucune séance à ajouter.'
                      ),
                      ...why
                    ),
                ]
              : [...Ready(h, stage), ...why]),
            !(isEmpty && left === null) &&
              h.p.class('sub').children('Les échauffements et le cardio ne sont pas repris.'),
            Back(h, 'Changer de fichier', HevyPageMessage.ClickedBack({ to: FILE }), pending),
            // There from the start, for what is said in it to be read out
            h.p
              .key('said')
              .class('sr-only')
              .attr('role', 'status')
              .children(pending && 'Import en cours.')
          )
        )
      ),
  ]
}

const inLetters = (count: number) => numberWord(count) ?? fmt(count)
// « Les 86 autres noms »
const othersWords = (count: number, [one, many]: readonly [string, string]) =>
  count === 1 ? `L’autre ${one}` : `Les ${fmt(count)} autres ${many}`

const LinkField = (h: H, { name, among, value, open }: Link, wrong: string | null) =>
  h.label
    .key(name)
    .class('dose-field')
    .children(
      name,
      h.select
        .ref(Exercise.at(name))
        .attr('aria-invalid', wrong === name ? 'true' : undefined)
        .value(value)
        .on('change', (event) => HevyPageMessage.SelectedExercise({ name, value: event.value }))
        .children(
          open && h.option.key('').attr('value', '').children('Choisir…'),
          h.option.key(KEEP).attr('value', KEEP).children('Garder ce nom'),
          Arr.map(among, (each) => h.option.key(each.id).attr('value', each.id).children(each.name))
        )
    )

// Each name nobody can tell on an exercise, or kept as it is
const Links = (h: H, stage: Read, { picked, wrong, open }: typeof LinksForm.Type) => {
  const links = linksOf(stage, picked)
  const [asked, others] = Arr.splitAt(links, ASKED)
  return [
    PageHead(h, {
      at: MAP,
      title: 'Relier les exercices',
      lead:
        links.length === 1
          ? 'Un nom à reconnaître dans le fichier'
          : `${Str.capitalize(inLetters(links.length))} noms à reconnaître dans le fichier`,
    }),
    h.section
      .key('map')
      .class('card gym-slim')
      .children(
        h.form
          .class('gym-card')
          .attr('novalidate', '')
          .on('submit', HevyPageMessage.SubmittedLinks())
          .children(
            others.length > 0 && h.h2(`Les ${ASKED} plus fréquents`),
            Note(
              h,
              'info',
              `${quoted('Garder ce nom')} conserve l’exercice dans ton carnet et tes records. Ses séries ne compteront pas dans le graphique par muscle.`
            ),
            ...Arr.map(asked, (link) => LinkField(h, link, wrong)),
            others.length > 0 &&
              KnownFold(
                h,
                {
                  icon: null,
                  words: othersWords(others.length, ['nom', 'noms']),
                  open,
                  toggled: (isOpen) => HevyPageMessage.ToggledOthers({ open: isOpen }),
                },
                [
                  h.div
                    .class('gym-card')
                    .children(...Arr.map(others, (link) => LinkField(h, link, wrong))),
                ]
              ),
            ErrorLine(
              h,
              wrong === null ? null : `Choisis un exercice ou ${quoted('Garder ce nom')}.`
            ),
            h.div.class('gym-actions').children(
              h.button
                .attr('type', 'submit')
                .class('primary small')
                .children(Icon(h, 'check', 18), 'Valider les liens'),
              Back(h, 'Annuler', HevyPageMessage.ClickedBack({ to: PREVIEW }))
            )
          )
      ),
  ]
}

// The days left aside, as the logbook has them
const Duplicates = (h: H, { today, noted }: HevyPreview) => {
  const [latest, others] = Arr.splitAt(noted, LATEST)
  const days = Arr.dedupe(Arr.map(noted, ({ day }) => day)).length
  // Two sessions of a day may have the same name
  const rows = (some: HevyPreview['noted']) =>
    h.ul
      .class('gym-rows')
      .children(
        ...Arr.map(some, ({ day, title, exercises }) =>
          h.li
            .class('dose-action')
            .children(
              h.span.class('dose-emblem').children(Icon(h, 'calendar-check', 20)),
              h.div.children(
                h.strong.class('dose-name').children(withYear(shortDate, day, today)),
                h.span(`${title} · ${plural(exercises, 'exercice')}`)
              )
            )
        )
      )
  return [
    PageHead(h, { at: DUPLICATES, title: 'Jours déjà notés', lead: ABOUT }),
    h.section
      .key('duplicates')
      .class('card gym-card gym-slim')
      .children(
        rows(latest),
        others.length > 0 &&
          Fold(h, { icon: null, words: othersWords(others.length, ['séance', 'séances']) }, [
            rows(others),
          ]),
        Note(
          h,
          'info',
          `${days === 1 ? 'Cette journée est exclue' : `Ces ${inLetters(days)} journées sont exclues`} de l’import. Les séances existantes restent intactes.`
        ),
        Back(h, 'Retour à l’aperçu', HevyPageMessage.ClickedBack({ to: PREVIEW }))
      ),
  ]
}

const Imported = (h: H, { added, noted }: Extract<Stage, { readonly _tag: 'Added' }>) => [
  PageHead(h, { at: 'added', title: 'Import terminé', lead: ABOUT }),
  h.section
    .key('added')
    .class('card game-paper gym-card gym-slim')
    .children(
      h.p.class('kicker').children(Icon(h, 'file-check-2', 16), 'Hevy'),
      h.h2
        .class('gym-big')
        .children(
          added === 0
            ? 'Rien à ajouter, tout est déjà noté.'
            : `${plural(added, 'séance')} ${added > 1 ? 'ajoutées' : 'ajoutée'}`
        ),
      added > 0 &&
        noted > 0 &&
        h.p
          .class('sub')
          .children(
            noted === 1
              ? 'Un jour déjà noté a été laissé de côté.'
              : `${fmt(noted)} jours déjà notés ont été laissés de côté.`
          ),
      h.div.class('gym-actions').children(
        h.a
          .class('game-link')
          .attr('href', AppRoute.StrengthLog.href())
          .children(Icon(h, 'notebook-pen', 18), 'Ouvrir le carnet'),
        ToRenfo(h)
      )
    ),
]

// --- The page

// What shows: where the import is first; the address then, once the file is read
const Shown = (
  h: H,
  { stage, form }: { readonly stage: Stage; readonly form: typeof LinksForm.Type },
  step: 'preview' | 'map' | 'duplicates' | undefined
) => {
  if (stage._tag === 'Added') {
    return Imported(h, stage)
  }
  if (stage._tag === 'Adding' || (stage._tag === 'Read' && step === 'preview')) {
    return Preview(h, stage)
  }
  if (stage._tag !== 'Read' || step === undefined) {
    return ChooseFile(h, stage)
  }
  return step === 'map' ? Links(h, stage, form) : Duplicates(h, stage.preview)
}

const untouched: typeof LinksForm.Type = { picked: {}, wrong: null, open: false }

export const StrengthHevyPage = Html.component({
  name: 'StrengthHevyPage',
  props: Schema.Struct({ route: AppRoute.subset(['StrengthHevy']) }),
  model: Schema.Struct({ stage: HevyStage, form: LinksForm }),
  message: HevyPageMessage,
  // The file is in this page alone
  restore: false,
}).make({
  init: ($) => {
    const { route } = $.props
    const begun = $.set({
      stage: HevyStage.Choosing({ file: null, refused: null }),
      form: untouched,
    })
    // An address left open, or come back to: its file is gone, and so is its step
    return route.search.step === undefined
      ? begun
      : begun.run(Onward.make({ from: route, to: FILE, replace: true }).pipe(Command.asNoop))
  },
  onPropsChange: () => HevyPageMessage.Moved(),
  update: ($, message) => {
    const { route } = $.props
    const { stage, form } = $.model
    const toPreview = Onward.make({ from: route, to: PREVIEW, replace: false }).pipe(Command.asNoop)
    const choosing = (so: Omit<Extract<Stage, { readonly _tag: 'Choosing' }>, '_tag'>) =>
      $.evolve({ stage: HevyStage.Choosing(so) })
    const noFile = (at: 'field' | 'file', words: string) =>
      choosing({ file: null, refused: { at, words } }).run(HtmlCommand.focus(FileField, silent))
    return HevyPageMessage.match(message, {
      Moved: () =>
        $.evolve({
          form: {
            ...untouched,
            // A name to say again is not to be looked for
            open:
              stage._tag === 'Read' &&
              Arr.some(Arr.drop(stage.preview.unsure, ASKED), ({ name }) =>
                Arr.contains(stage.lost, name)
              ),
          },
        }).run(HtmlCommand.focus(Title, silent)),
      ChoseFiles: ({ files: [file] }) => {
        if (file === undefined) {
          return $.model
        }
        const why = refusalOf(file)
        return why === null ? $.run(OpenFile.make({ file })) : noFile('field', why)
      },
      FoundFile: ({ file }) => choosing({ file, refused: null }),
      RefusedFile: ({ words }) => noFile('field', words),
      SubmittedFile: () => {
        if (stage._tag === 'Read') {
          return $.run(toPreview)
        }
        if (stage._tag !== 'Choosing') {
          return $.model
        }
        const { file } = stage
        return file === null
          ? noFile('field', 'Choisis d’abord un fichier.')
          : $.evolve({ stage: HevyStage.Reading({ file }) }).run(
              PreviewHevy.make({ text: file.text }).pipe(
                Command.match({
                  onSuccess: (preview) => HevyPageMessage.SucceededPreviewHevy({ preview }),
                  onFailure: (error) =>
                    HevyPageMessage.FailedPreviewHevy({ reason: reasonOf(error) }),
                })
              )
            )
      },
      SucceededPreviewHevy: ({ preview }) => {
        if (stage._tag !== 'Reading') {
          return $.model
        }
        const { file } = stage
        return $.evolve({
          stage: HevyStage.Read({ file, preview, chosen: {}, lost: [], refused: null }),
        }).run(toPreview)
      },
      FailedPreviewHevy: ({ reason }) => {
        if (stage._tag !== 'Reading') {
          return $.model
        }
        return reason === null
          ? choosing({ file: stage.file, refused: { at: 'server', words: NO_ANSWER } })
          : noFile('file', reason)
      },
      SelectedExercise: ({ name, value }) =>
        $.evolve({ form: { ...form, picked: { ...form.picked, [name]: value }, wrong: null } }),
      ToggledOthers: ({ open }) => $.evolve({ form: { ...form, open } }),
      SubmittedLinks: () => {
        if (stage._tag !== 'Read') {
          return $.model
        }
        const { file, preview, refused } = stage
        const links = linksOf(stage, form.picked)
        return Result.match(chosenIn(links), {
          onFailure: (link) =>
            $.evolve({
              form: {
                ...form,
                wrong: link.name,
                open: form.open || Arr.contains(Arr.drop(links, ASKED), link),
              },
            }).run(HtmlCommand.focus(Exercise.at(link.name), silent)),
          onSuccess: (chosen) =>
            $.evolve({ stage: HevyStage.Read({ file, preview, chosen, lost: [], refused }) }).run(
              Leave.make({ from: route, to: PREVIEW }).pipe(Command.asNoop)
            ),
        })
      },
      ClickedImport: () => {
        if (stage._tag !== 'Read') {
          return $.model
        }
        const { file, preview, chosen } = stage
        return $.evolve({ stage: HevyStage.Adding({ file, preview, chosen }) }).run(
          ImportHevy.make({ text: file.text, chosen }).pipe(
            Command.match({
              onSuccess: (brought) => HevyPageMessage.SucceededImportHevy({ brought }),
              onFailure: (error) => HevyPageMessage.FailedImportHevy({ reason: whyOf(error) }),
            })
          )
        )
      },
      SucceededImportHevy: ({ brought }) => {
        if (stage._tag !== 'Adding') {
          return $.model
        }
        if (brought._tag === 'Added') {
          const { added, noted } = brought
          return $.evolve({ stage: HevyStage.Added({ added, noted }) }).run(
            HtmlCommand.focus(Title, silent)
          )
        }
        const { file } = stage
        const { preview, chosen, lost } = brought
        return $.evolve({
          stage: HevyStage.Read({ file, preview, chosen, lost, refused: null }),
        }).run(HtmlCommand.focus(lost.length > 0 ? Review : Names, silent))
      },
      FailedImportHevy: ({ reason }) => {
        if (stage._tag !== 'Adding') {
          return $.model
        }
        const { file, preview, chosen } = stage
        return $.evolve({
          stage: HevyStage.Read({ file, preview, chosen, lost: [], refused: reason }),
        })
      },
      ClickedBack: ({ to }) =>
        stage._tag === 'Adding'
          ? $.model
          : $.run(Leave.make({ from: route, to }).pipe(Command.asNoop)),
    })
  },
  head: () => [Head.title(TITLE)],
  view: (h, model) => h.main.children(...Shown(h, model, h.props.route.search.step)),
})
