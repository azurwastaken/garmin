import {
  Array as Arr,
  Clock,
  Effect,
  Equal,
  Layer,
  Option,
  pipe,
  Result,
  Schema,
  String as Str,
} from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Head, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { instantOf, InstantSchema } from '../../caffeine/intake.ts'
import { parisWall } from '../../days.ts'
import { longDay } from '../../format.ts'
import { fieldNumber, typedNumber } from '../../numbers.ts'
import { perHand } from '../../strength/loads.ts'
import type { Choice } from '../../strength/strength.ts'
import { ErrorLine, held, linkTo } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { GoTo, Leave } from '../leave.ts'
import { GetStrengthChoices } from '../queries/get-strength-choices.ts'
import { AppRoute } from '../routes.ts'
import { failureOf } from '../rpc.ts'
import { Device } from '../strength/device.ts'
import { foundWords } from '../strength/exercises.ts'
import {
  blockOf,
  blockWords,
  DraftJson,
  FREE_KEY,
  FreeStage,
  keptIn,
  KeptDraft,
  logOf,
  matching,
  takesLoad,
  takesMore,
  UndoJson,
  withBlock,
  withoutBlock,
  written,
  WrongJson,
  wrongWords,
} from '../strength/free.ts'
import type { Block, Draft } from '../strength/free.ts'
import { Credit } from '../strength/movekit-credit.ts'
import { SaveSession } from '../strength/save-session.ts'

// A session noted as it goes, without a programme: what it holds, the list an exercise is added from,
// then its sets. It is kept in this browser (strength/free.ts) until « Terminer la séance » sends it to
// the logbook; each change reads first what another window may have made of it.

const SESSION = AppRoute.StrengthFree.href()
const LIST = AppRoute.StrengthFree.href({ search: { step: 'add' } })
const TITLE = 'Séance libre'

const OwnJson = Schema.NullOr(DraftJson)
const TypedJson = Schema.Struct({
  sets: Schema.NullOr(Schema.Finite),
  amount: Schema.NullOr(Schema.Finite),
  kg: Schema.NullOr(Schema.Finite),
})

const FreePageMessage = UiSchema.TaggedEnum({
  // Another address of the page
  Moved: {},
  FoundDraft: { draft: OwnJson, now: Schema.Finite },
  // Changed in another window meanwhile; over, there
  FoundChanged: { draft: OwnJson },
  FoundEnded: { draft: DraftJson },
  UpdatedSearch: { text: Schema.String },
  SubmittedSets: { choice: Json<Choice>(), typed: TypedJson },
  RefusedSets: { wrong: WrongJson, draft: OwnJson },
  AddedSets: { draft: DraftJson },
  ClickedRemove: { at: InstantSchema },
  RemovedSets: { draft: OwnJson, undo: UndoJson },
  ClickedUndo: {},
  PutSetsBack: { undo: UndoJson },
  ClickedEnd: {},
  FoundSession: { draft: DraftJson },
  SucceededSaveSession: {},
  FailedSaveSession: { reason: Schema.String },
  ClickedBack: { to: Schema.String },
})
type H = Html.H<typeof FreePageMessage.Type>
type Stage = typeof FreeStage.Type

// --- What this browser keeps

// Nothing readable there: what the page has
const readKept = (own: Draft | null) =>
  Effect.flatMap(Device, (device) =>
    Effect.map(device.read(FREE_KEY), (stored) => keptIn(stored, own))
  )
const keep = (kept: typeof KeptDraft.Type) =>
  Effect.flatMap(Device, (device) => device.write(FREE_KEY, written(kept)))

// What is done to the session under way: one that is over shows as it was saved
const whileOpen = <R>(
  own: Draft | null,
  act: (draft: Draft | null) => Effect.Effect<typeof FreePageMessage.Type, never, R>
) =>
  Effect.flatMap(readKept(own), (kept): Effect.Effect<typeof FreePageMessage.Type, never, R> =>
    kept._tag === 'Open'
      ? act(kept.draft)
      : Effect.succeed(FreePageMessage.FoundEnded({ draft: kept.draft }))
  )

const ReadDraft = Command.make(
  'ReadDraft',
  { args: { own: OwnJson } },
  Effect.fnUntraced(function* ({ own }) {
    const kept = yield* readKept(own)
    return FreePageMessage.FoundDraft({
      draft: kept._tag === 'Open' ? kept.draft : null,
      now: yield* Clock.currentTimeMillis,
    })
  })
)

// After a session that is over, in one of its own
const AddSets = Command.make(
  'AddSets',
  { args: { choice: Json<Choice>(), typed: TypedJson, own: OwnJson } },
  Effect.fnUntraced(function* ({ choice, typed, own }) {
    const at = instantOf(yield* Clock.currentTimeMillis)
    const kept = yield* readKept(own)
    const draft = kept._tag === 'Open' ? kept.draft : null
    return yield* Result.match(blockOf(typed, { choice, draft, at }), {
      onFailure: (wrong) => Effect.succeed(FreePageMessage.RefusedSets({ wrong, draft })),
      onSuccess: (block) => {
        const next = withBlock(draft, block)
        return Effect.as(
          keep(KeptDraft.Open({ draft: next })),
          FreePageMessage.AddedSets({ draft: next })
        )
      },
    })
  })
)

const RemoveSets = Command.make(
  'RemoveSets',
  { args: { at: InstantSchema, own: OwnJson } },
  ({ at, own }) =>
    whileOpen(own, (draft) => {
      if (draft === null || !Arr.some(draft.blocks, (block) => block.at === at)) {
        return Effect.succeed(FreePageMessage.FoundChanged({ draft }))
      }
      const next = withoutBlock(draft, at)
      return Effect.as(
        keep(KeptDraft.Open({ draft: next })),
        FreePageMessage.RemovedSets({ draft: next, undo: { draft, at } })
      )
    })
)

// As it was, unless something was done since
const PutBack = Command.make(
  'PutBack',
  { args: { undo: UndoJson, own: OwnJson } },
  ({ undo, own }) =>
    whileOpen(own, (draft) =>
      Equal.equals(draft, own)
        ? Effect.as(
            keep(KeptDraft.Open({ draft: undo.draft })),
            FreePageMessage.PutSetsBack({ undo })
          )
        : Effect.succeed(FreePageMessage.FoundChanged({ draft }))
    )
)

// The session the page shows, never another one begun meanwhile
const FindSession = Command.make('FindSession', { args: { own: DraftJson } }, ({ own }) =>
  whileOpen(own, (draft) =>
    Effect.succeed(
      draft?.begun === own.begun
        ? FreePageMessage.FoundSession({ draft })
        : FreePageMessage.FoundChanged({ draft })
    )
  )
)

const KeepEnded = Command.make('KeepEnded', { args: { draft: DraftJson } }, ({ draft }) =>
  Effect.as(keep(KeptDraft.Ended({ draft })), Component.noop)
)

// --- Where the focus goes

const Title = Html.ref('Title', 'h1')
const Undo = Html.ref('Undo', 'button')
const Bin = Html.ref('Bin', 'button')
const Field = Html.ref('Field', 'input')
const silent = () => Component.noop
const inPlace = { preventScroll: true }
// full: the sets are too many too
const FIELD_OF = { sets: 'sets', full: 'sets', amount: 'amount', kg: 'kg' } as const

// --- The view

const PageHead = (
  h: H,
  head: { readonly at: string; readonly title: string; readonly lead: string }
) =>
  h.header
    .key(head.at)
    .class('page-head')
    .children(
      h.div(
        h.h1.ref(Title).attrs({ tabindex: '-1', autofocus: '' }).children(head.title),
        h.p.class('lead').children(head.lead)
      )
    )

const Back = (h: H, words: string, to: string) =>
  h.button
    .attr('type', 'button')
    .class('game-link')
    .on('click', FreePageMessage.ClickedBack({ to }))
    .children(Icon(h, 'arrow-left', 18), words)

const Exercise = (h: H, block: Block) =>
  h.div
    .class('dose-action')
    .children(
      h.span.class('dose-emblem').children(Icon(h, 'dumbbell', 20)),
      h.div.children(h.h3.class('dose-name').children(block.name), h.span(blockWords(block)))
    )

const Removed = (h: H, block: Block) =>
  h.li.key(`undo ${block.at}`).children(
    h.span(`${block.name} retiré.`),
    h.button
      .ref(Undo)
      .attr('type', 'button')
      .class('game-link')
      .on('click', FreePageMessage.ClickedUndo())
      .children(Icon(h, 'undo-2', 18), 'Annuler')
  )

// What the session holds, an exercise a row; the one just taken out keeps its place
const Holds = (
  h: H,
  draft: Draft | null,
  // null: nothing of it can be taken out
  bins: { readonly undo: typeof UndoJson.Type | null; readonly pending: boolean } | null
) => {
  const undo = bins?.undo ?? null
  const blocks = (undo?.draft ?? draft)?.blocks ?? []
  return h.section.class('card gym-card').children(
    h.h2('Dans cette séance'),
    blocks.length === 0
      ? h.p.class('dose-text').children('Ajoute ton premier exercice pour commencer.')
      : h.ul.class('gym-sets').children(
          Arr.map(blocks, (block) =>
            block.at === undo?.at
              ? Removed(h, block)
              : h.li.key(block.at).children(
                  Exercise(h, block),
                  bins !== null &&
                    h.button
                      .ref(Bin.at(block.at))
                      .attrs({
                        type: 'button',
                        'aria-label': `Retirer ${block.name}`,
                        'aria-disabled': held(bins.pending),
                      })
                      .class('icon-button')
                      .on('click', FreePageMessage.ClickedRemove({ at: block.at }))
                      .children(Icon(h, 'trash-2', 18))
                )
          )
        )
  )
}

const nameIn = ({ draft, at }: typeof UndoJson.Type) =>
  Arr.findFirst(draft.blocks, (block) => block.at === at).pipe(
    Option.map(({ name }) => name),
    Option.getOrElse(() => 'Exercice')
  )

const dayOf = (ms: number) => Str.capitalize(longDay(parisWall(ms).day))

const BackToRenfo = (h: H) =>
  h.a
    .class('game-link')
    .attr('href', AppRoute.Strength.href())
    .children(Icon(h, 'arrow-left', 18), 'Retour au renfo')

// Under way: another exercise, or its end; four hours after the last one, its end alone
const Controls = (h: H, stage: Extract<Stage, { readonly _tag: 'Noting' | 'Saving' }>) => {
  const { draft, now } = stage
  const pending = stage._tag === 'Saving'
  const open = takesMore(draft, now)
  return [
    !open &&
      h.p
        .class('gym-note')
        .children(
          Icon(h, 'clock-3', 18),
          'Le dernier ajout remonte à plus de 4\u00A0h. Termine cette séance pour en commencer une nouvelle.'
        ),
    ErrorLine(h, stage._tag === 'Noting' ? stage.refused : null),
    h.div.class('gym-actions').children(
      open &&
        h.a
          .class('cta small')
          .attrs(linkTo(LIST, pending))
          .children(Icon(h, 'plus', 18), 'Ajouter un exercice'),
      draft !== null &&
        h.button
          .attrs({ type: 'button', 'aria-disabled': held(pending) })
          .class(open ? 'secondary' : 'primary', 'small')
          .on('click', FreePageMessage.ClickedEnd())
          .children(Icon(h, 'check', 18), 'Terminer la séance'),
      BackToRenfo(h)
    ),
  ]
}

const Session = (h: H, stage: Stage) => {
  if (stage._tag === 'Restoring') {
    return [
      PageHead(h, { at: SESSION, title: TITLE, lead: '\u00A0' }),
      h.p.class('muted').children('Chargement…'),
    ]
  }
  const isNoted = stage._tag === 'Noted'
  const { draft } = stage
  return [
    PageHead(h, {
      at: SESSION,
      title: TITLE,
      lead: dayOf(
        stage._tag === 'Noting' && draft === null ? stage.now : Date.parse(draft?.begun ?? '')
      ),
    }),
    h.div
      .key('session')
      .class('with-pane gym-pair')
      .children(
        Holds(
          h,
          draft,
          isNoted
            ? null
            : {
                undo: stage._tag === 'Noting' ? stage.undo : null,
                pending: stage._tag === 'Saving',
              }
        ),
        h.div.class('pane').children(
          h.section.class('card gym-card').children(
            // There from the start, for what is said in it to be read out
            h.p
              .key('said')
              .class(isNoted ? 'status' : 'sr-only')
              .attr('role', 'status')
              .children(
                isNoted
                  ? [Icon(h, 'circle-check', 18), 'Séance notée.']
                  : stage._tag === 'Noting' && stage.said
              ),
            ...(isNoted ? [BackToRenfo(h)] : Controls(h, stage))
          )
        )
      ),
  ]
}

const MOST_SHOWN = 20

const List = (h: H, choices: ReadonlyArray<Choice>, text: string) => {
  const found = matching(choices, text)
  const shown = Arr.take(found, MOST_SHOWN)
  return [
    PageHead(h, { at: LIST, title: 'Ajouter un exercice', lead: TITLE }),
    h.section
      .key('list')
      .class('card gym-card gym-slim')
      .children(
        h.h2('Exercices'),
        h.label.class('dose-field').children(
          'Chercher un exercice',
          h.input
            .attrs({ type: 'search', autocomplete: 'off', maxlength: '80' })
            .value(text)
            .on('input', ({ value }) => FreePageMessage.UpdatedSearch({ text: value }))
        ),
        h.p
          .class('sub')
          .attr('role', 'status')
          .children(
            found.length === 0 ? 'Aucun exercice trouvé.' : foundWords(found.length, shown.length)
          ),
        h.ul
          .class('choices')
          .children(
            Arr.map(shown, ({ id, name, needs }) =>
              h.li
                .key(id)
                .children(
                  h.a
                    .attr('href', AppRoute.StrengthFree.href({ search: { exercise: id } }))
                    .children(h.span(name, h.small(needs)), Icon(h, 'plus', 18))
                )
            )
          ),
        Credit(h),
        Back(h, 'Retour', SESSION)
      ),
  ]
}

// The sets of an exercise, filled from its last time
const Sets = (h: H, choice: Choice, stage: Stage) => {
  const draft = stage._tag === 'Restoring' ? null : stage.draft
  const wrong = stage._tag === 'Noting' && stage.wrong !== 'late' ? stage.wrong : null
  const last = choice.last ?? { sets: 3, amount: choice.held ? 30 : 10, weight_kg: null }
  const input = (field: keyof typeof TypedJson.Type, label: string, value: number | null) =>
    h.label.class('dose-field').children(
      label,
      h.input.ref(Field.at(field)).attrs({
        type: 'text',
        name: field,
        inputmode: field === 'kg' ? 'decimal' : 'numeric',
        autocomplete: 'off',
        value: fieldNumber(value),
        'aria-invalid': wrong !== null && FIELD_OF[wrong] === field ? 'true' : undefined,
      })
    )
  return [
    PageHead(h, { at: choice.id, title: choice.name, lead: TITLE }),
    h.div
      .key('sets')
      .class(draft === null ? 'gym-slim' : 'with-pane gym-pair')
      .children(
        h.section.class('card').children(
          h.form
            .key(choice.id)
            .class('gym-card')
            .attr('novalidate', '')
            .on('submit', ({ fields }) =>
              FreePageMessage.SubmittedSets({
                choice,
                typed: {
                  sets: typedNumber(fields['sets'] ?? ''),
                  amount: typedNumber(fields['amount'] ?? ''),
                  kg: typedNumber(fields['kg'] ?? ''),
                },
              })
            )
            .children(
              h.div
                .class('gym-fields')
                .children(
                  input('sets', 'Séries', last.sets),
                  input(
                    'amount',
                    `${choice.held ? 'Secondes' : 'Répétitions'}${choice.one_side ? ' par côté' : ''}`,
                    last.amount
                  )
                ),
              takesLoad(choice) &&
                input(
                  'kg',
                  `Charge par ${perHand(choice.equipment) ? 'main' : 'série'} (kg)`,
                  last.weight_kg
                ),
              ErrorLine(h, wrong === null ? null : wrongWords(wrong, choice)),
              h.div.class('gym-actions').children(
                h.button
                  .attrs({ type: 'submit', 'aria-disabled': held(stage._tag !== 'Noting') })
                  .class('primary small')
                  .children(Icon(h, 'check', 18), 'Ajouter les séries'),
                Back(h, 'Annuler', LIST)
              )
            )
        ),
        draft !== null && h.div.class('pane').children(Holds(h, draft, null))
      ),
  ]
}

const StrengthFreePageNoDeps = Html.component({
  name: 'StrengthFreePage',
  props: Schema.Struct({ route: AppRoute.subset(['StrengthFree']) }),
  model: Schema.Struct({ stage: FreeStage, text: Schema.String }),
  message: FreePageMessage,
  queries: { choices: { query: GetStrengthChoices, args: () => ({}) } },
  // This browser brings the session back, on Back as on a reload
  restore: false,
}).make({
  init: ($) => $.set({ stage: FreeStage.Restoring(), text: '' }).run(ReadDraft.make({ own: null })),
  onPropsChange: () => FreePageMessage.Moved(),
  update: ($, message) => {
    const { route } = $.props
    const { stage, text } = $.model
    const noting = stage._tag === 'Noting' ? stage : null
    const own = noting?.draft ?? null
    // What the page says of one thing goes with the next
    const noted = (
      so: { readonly draft: Draft | null } & Partial<Extract<Stage, { readonly _tag: 'Noting' }>>
    ) =>
      $.evolve({
        stage: FreeStage.Noting({
          now: noting?.now ?? 0,
          undo: null,
          wrong: null,
          refused: null,
          said: '',
          ...so,
        }),
      })
    const home = GoTo.make({ from: route, to: SESSION, replace: true }).pipe(Command.asNoop)
    return FreePageMessage.match(message, {
      // A session being saved waits for its answer; one that is over leaves the place to the next
      Moved: () => {
        const arrived = HtmlCommand.focus(Title, silent)
        if (stage._tag === 'Saving') {
          return $.run(arrived)
        }
        return (
          noting === null ? $.evolve({ stage: FreeStage.Restoring() }) : noted({ draft: own })
        )
          .evolve({ text: AppRoute.print(route) === SESSION ? '' : text })
          .run(ReadDraft.make({ own }), arrived)
      },
      FoundDraft: ({ draft, now }) => (stage._tag === 'Saving' ? $.model : noted({ draft, now })),
      FoundChanged: ({ draft }) => noted({ draft }).run(HtmlCommand.focus(Title, silent, inPlace)),
      FoundEnded: ({ draft }) =>
        $.evolve({ stage: FreeStage.Noted({ draft }) }).run(
          HtmlCommand.focus(Title, silent, inPlace)
        ),
      UpdatedSearch: (search) => $.evolve(search),
      SubmittedSets: ({ choice, typed }) =>
        noting === null ? $.model : $.run(AddSets.make({ choice, typed, own })),
      RefusedSets: ({ wrong, draft }) =>
        wrong === 'late'
          ? noted({ draft }).run(home)
          : noted({ draft, wrong }).run(HtmlCommand.focus(Field.at(FIELD_OF[wrong]), silent)),
      AddedSets: ({ draft }) => noted({ draft }).run(home),
      ClickedRemove: ({ at }) => (noting === null ? $.model : $.run(RemoveSets.make({ at, own }))),
      RemovedSets: ({ draft, undo }) =>
        noted({ draft, undo, said: `${nameIn(undo)} retiré.` }).run(
          HtmlCommand.focus(Undo, silent, inPlace)
        ),
      ClickedUndo: () => (noting?.undo ? $.run(PutBack.make({ undo: noting.undo, own })) : $.model),
      PutSetsBack: ({ undo }) =>
        noted({ draft: undo.draft, said: `${nameIn(undo)} rétabli.` }).run(
          HtmlCommand.focus(Bin.at(undo.at), silent, inPlace)
        ),
      ClickedEnd: () => (own === null ? $.model : $.run(FindSession.make({ own }))),
      FoundSession: ({ draft }) =>
        noting === null
          ? $.model
          : $.evolve({ stage: FreeStage.Saving({ draft, now: noting.now }) }).run(
              SaveSession.make(logOf(draft)).pipe(
                Command.match({
                  onSuccess: () => FreePageMessage.SucceededSaveSession(),
                  onFailure: (error) =>
                    FreePageMessage.FailedSaveSession({ reason: failureOf(error) }),
                })
              )
            ),
      SucceededSaveSession: () =>
        stage._tag === 'Saving'
          ? $.evolve({ stage: FreeStage.Noted({ draft: stage.draft }) }).run(
              KeepEnded.make({ draft: stage.draft }),
              HtmlCommand.focus(Title, silent, inPlace)
            )
          : $.model,
      FailedSaveSession: ({ reason }) =>
        stage._tag === 'Saving'
          ? noted({ draft: stage.draft, now: stage.now, refused: reason })
          : $.model,
      ClickedBack: ({ to }) => $.run(Leave.make({ from: route, to }).pipe(Command.asNoop)),
    })
  },
  head: () => [Head.title(TITLE)],
  view: (h, { stage, text }) => {
    const { step, exercise } = h.props.route.search
    const { choices } = h.queries
    if (step === undefined && exercise === undefined) {
      return h.main.children(...Session(h, stage))
    }
    return h.main.children(
      Option.isNone(AsyncResult.value(choices)) && TitleAlone(h, 'Ajouter un exercice'),
      lastRead(h, choices, 'Les exercices ne se chargent pas.', (every) =>
        pipe(
          Arr.findFirst(every, ({ id }) => id === exercise),
          Option.match({
            onNone: () => List(h, every, text),
            onSome: (choice) => Sets(h, choice, stage),
          })
        )
      )
    )
  },
})

export const StrengthFreePage = StrengthFreePageNoDeps.pipe(
  Component.provide(Layer.mergeAll(SaveSession.layer, Leave.layer, GoTo.layer))
)
