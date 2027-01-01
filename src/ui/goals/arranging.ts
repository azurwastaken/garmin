import { Array as Arr, Effect, Equal, Layer, Option, Result, Schema } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import { quoted } from '../../format.ts'
import type { GoalView } from '../../goals/plans.ts'
import { BlocksJson, IdeaJson, idsOf, KindJson, MAX_BLOCKS, takenUp } from '../../goals/screen.ts'
import type { Answer, Block, Blocks, Kind } from '../../goals/screen.ts'
import type { ScreenView } from '../../goals/screens.ts'
import { AskNote } from '../assistant/ask-note.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import { GoTo, Leave, Onward } from '../leave.ts'
import { AppRoute, goalHref, SCREEN_VIEWS, screenHref } from '../routes.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { BlockForm, focusField } from './block-form.ts'
import { Board } from './board.ts'
import { ArrangeScreen, ProposeScreen } from './commands.ts'
import {
  aroundOf,
  blankOf,
  blockOf,
  draftOf,
  FormJson,
  formOf,
  freeBeside,
  isFull,
  kindsOf,
  lost,
  moved,
  nameOf,
  overOf,
  placed,
  timedIn,
  typedOver,
  without,
  writtenIn,
} from './draft.ts'
import type { Around, Draft, Form, Lack } from './draft.ts'
import { anew, ErrorLine, Fold, held, leads, Link, Noted } from './parts.ts'
import { besides } from './path.ts'
import { KINDS, SAID } from './screen-words.ts'

// Arranging a goal's screen (styles/screen.css): what to do, the order of the blocks, a new one, the settings
// of one, how it looks, and back to the app's own card, each at its own address. What is arranged is a draft
// until « Appliquer cet écran »: only that writes, and nothing noted in a block goes with it.

const LackJson = Schema.NullOr(
  Schema.Struct({
    field: Schema.NullOr(Schema.Literals(['action', 'lines', 'title', 'weeks'])),
    words: Schema.String,
  })
)

// One call at a time
const CallJson = UiSchema.TaggedEnum({
  Idle: {},
  Asking: {},
  // Claude proposed nothing this goal can hold
  Empty: {},
  // to: what is written, null for the app's own card
  Writing: { to: Schema.NullOr(BlocksJson) },
  // Said at that stage alone, beside the button that asked
  Failed: { at: Schema.Literals(SCREEN_VIEWS), words: Schema.String },
  // What became of a write once one is at something else: refused, said at that stage alone; done, a moment
  Late: { at: Schema.Literals(SCREEN_VIEWS), words: Schema.String },
  Done: { said: Schema.Literals(['applied', 'replaced']) },
})
const isBusy = ({ _tag }: typeof CallJson.Type) => _tag === 'Asking' || _tag === 'Writing'
const askedAt = (call: typeof CallJson.Type) => {
  if (call._tag !== 'Writing') {
    return 'choix'
  }
  return call.to === null ? 'standard' : 'apercu'
}

const ArrangingMessage = UiSchema.TaggedEnum({
  ClickedMove: { id: InstantSchema, by: Schema.Literals([-1, 1]) },
  ClickedRemove: { id: InstantSchema },
  ClickedKind: { kind: KindJson },
  Typed: { form: FormJson },
  Submitted: {},
  GaveUp: {},
  // Others came while one was asked whether to leave these
  Overtaken: { was: Schema.NullOr(BlocksJson) },
  ClickedPropose: {},
  Proposed: { ideas: Schema.Array(IdeaJson) },
  ClickedApply: {},
  // Over the blocks that came meanwhile, once one has chosen
  ClickedReplace: {},
  ClickedStandard: {},
  // since: the blocks that came meanwhile, nothing written
  Arranged: { since: Schema.NullOr(BlocksJson) },
  Failed: { words: Schema.String },
  Faded: {},
})
type H = Html.H<typeof ArrangingMessage.Type>

// « Écran appliqué. », over the bar, stays a moment, then goes: said again, a whole moment from then
const Fade = Command.make('FadeDone', { mode: 'switch' }, () =>
  Effect.as(Effect.sleep('2500 millis'), ArrangingMessage.Faded())
)

// Where the focus goes once a block has moved: its line
const RowLink = Html.ref('RowLink', 'a')
const RowText = Html.ref('RowText', 'span')
// What takes the place of « Appliquer » once others came: a second press on it chooses nothing
const Changed = Html.ref('Changed', 'h2')
// Once the choice is made and goes, its two buttons with it
const Title = Html.ref('Title', 'h1')
const silent = () => Component.noop
const focusRow = (blocks: Blocks, id: Instant) =>
  Arr.some(blocks, (block) => block.id === id && block.kind === 'other')
    ? HtmlCommand.focus(RowText.at(id), silent)
    : HtmlCommand.focus(RowLink.at(id), silent)

// What one is at: its address, and what that names while it is there
type Stage =
  | { readonly kind: 'choosing' }
  | { readonly kind: 'arranging' }
  | { readonly kind: 'adding' }
  | {
      readonly kind: 'setting'
      readonly id: Instant
      // Null: a new one
      readonly was: Block | null
      readonly form: Form
      readonly lack: Lack | null
    }
  | { readonly kind: 'previewing' }
  // The same, once others came: now, those on file
  | { readonly kind: 'conflicting'; readonly now: Blocks }
  | { readonly kind: 'resetting' }

type ScreenRoute = Extract<AppRoute, { readonly _tag: 'Screen' }>
// Of one block: opened for another, the form never takes it
interface Typed {
  readonly id: Instant
  readonly form: Form
  readonly lack: Lack | null
}

const settingOf = (
  { block: id, kind }: ScreenRoute['search'],
  blocks: Blocks,
  typed: Typed | null,
  around: Around
): Stage => {
  const was = Option.getOrNull(Arr.findFirst(blocks, (block) => block.id === id))
  const begun = () => {
    if (was !== null) {
      return was.kind === 'other' ? null : formOf(was, around)
    }
    return kind === undefined || isFull(blocks) ? null : blankOf(kind, around)
  }
  const form = begun()
  if (id === undefined || form === null) {
    return { kind: 'arranging' }
  }
  // Of the same kind too: two new blocks begun one after the other have the same id
  return typed?.id === id && typed.form.kind === form.kind
    ? { kind: 'setting', was, ...typed }
    : { kind: 'setting', was, id, form, lack: null }
}

const stageOf = (
  { params, search }: ScreenRoute,
  { since, blocks }: Draft,
  typed: Typed | null,
  around: Around
): Stage => {
  switch (params.view) {
    case 'choix': {
      return { kind: 'choosing' }
    }
    case 'ordre': {
      return { kind: 'arranging' }
    }
    case 'ajout': {
      return { kind: isFull(blocks) ? 'arranging' : 'adding' }
    }
    case 'bloc': {
      return settingOf(search, blocks, typed, around)
    }
    case 'apercu': {
      return since === null ? { kind: 'previewing' } : { kind: 'conflicting', now: since }
    }
    case 'standard': {
      return { kind: 'resetting' }
    }
  }
}

const NOTHING =
  'Claude n’a rien proposé pour cet objectif. Tu peux réessayer ou choisir les blocs toi-même.'
const LEAVES =
  'Si tu continues, le nom de cet objectif, son échéance, ses actions et ses jalons seront envoyés à Anthropic. Claude proposera des blocs et leur ordre. Tu pourras tout relire avant de les appliquer.'
const WITHOUT = 'Claude est indisponible. Tu peux toujours composer cet écran à la main.'

// « Mes repères, 2 sur 7. »
const rankSaid = (blocks: Blocks, id: Instant) =>
  Option.match(
    Arr.findFirstWithIndex(blocks, (block) => block.id === id),
    {
      onNone: () => '',
      onSome: ([block, index]) => ` ${nameOf(block)}, ${index + 1} sur ${blocks.length}.`,
    }
  )

// What leaves, said before it does: asked again after nothing came, it is the same
const Choosing = (
  h: H,
  goal: Instant,
  props: {
    readonly assistant: boolean
    readonly call: typeof CallJson.Type
    readonly error: string | null
  }
) => {
  const { assistant, call, error } = props
  const isAsking = call._tag === 'Asking'
  const isEmpty = assistant && call._tag === 'Empty'
  return h.section
    .key('choosing')
    .class('card screen-slim')
    .children(
      h.h2('Mon écran'),
      h.p.class('dose-text').children('Choisis les blocs à afficher sur la fiche de cet objectif.'),
      Link(
        h,
        { to: screenHref(goal, 'ordre'), words: 'Ranger les blocs', icon: 'layout-list' },
        'cta quiet'
      ),
      Fold(h, { icon: 'sparkles', words: 'Avec Claude', open: true }, [
        isEmpty
          ? h.p.key('nothing').class('dose-text').children(NOTHING)
          : AskNote(h, { assistant, leaves: LEAVES, without: WITHOUT }),
        assistant &&
          !isEmpty &&
          h.p
            .key('check')
            .class('dose-text')
            .children(
              'Vérifie les informations avant de continuer. Tu peux aussi poursuivre sans Claude.'
            ),
        assistant &&
          h.button
            .key('ask')
            .attrs({ type: 'button', 'aria-disabled': held(isBusy(call)) })
            .class('primary')
            .on('click', ArrangingMessage.ClickedPropose())
            .children(
              Icon(h, 'sparkles', 18),
              isAsking && 'Claude cherche…',
              isEmpty && 'Réessayer',
              !isAsking && !isEmpty && 'Proposer un écran'
            ),
        ErrorLine(h, error),
      ]),
      Link(h, { to: goalHref(goal), words: 'Retour à la fiche', icon: 'arrow-left' })
    )
}

const Row = (
  h: H,
  block: Block,
  props: {
    readonly goal: Instant
    readonly isLost: boolean
    readonly rank: number
    readonly count: number
  }
) => {
  const { goal, isLost, rank, count } = props
  const name = nameOf(block)
  const move = (words: string, icon: IconName, clicked: typeof ArrangingMessage.Type) =>
    h.button
      .key(icon)
      .attrs({ type: 'button', 'aria-label': `${words} ${name}` })
      .class('icon-button')
      .on('click', clicked)
      .children(Icon(h, icon, 18))
  return h.li
    .key(block.id)
    .class('screen-row')
    .children(
      block.kind === 'other'
        ? h.span
            .ref(RowText.at(block.id))
            .class('screen-later')
            .attr('tabindex', '-1')
            .children(name)
        : h.a
            .ref(RowLink.at(block.id))
            .class('screen-pick')
            .attr('href', screenHref(goal, 'bloc', { block: block.id }))
            .children(
              h.span(name, h.small(isLost ? 'Action à remplacer' : KINDS[block.kind].name)),
              Icon(h, 'pencil', 18)
            ),
      h.div.class('screen-moves').children(
        // At an end the place of its arrow stays
        rank === 1
          ? h.span.key('arrow-up')
          : move('Monter', 'arrow-up', ArrangingMessage.ClickedMove({ id: block.id, by: -1 })),
        rank === count
          ? h.span.key('arrow-down')
          : move('Descendre', 'arrow-down', ArrangingMessage.ClickedMove({ id: block.id, by: 1 })),
        count > 1 && move('Enlever', 'trash-2', ArrangingMessage.ClickedRemove({ id: block.id }))
      )
    )
}

// What goes with the blocks taken away, a line each
const Losses = (h: H, gone: Blocks) =>
  Arr.map(gone, (block) => {
    const what =
      block.kind === 'other' ? 'ce bloc d’une autre version' : `le bloc ${quoted(nameOf(block))}`
    return h.div
      .key(`gone ${block.id}`)
      .class('screen-loss')
      .attr('role', 'status')
      .children(
        Noted(
          h,
          'circle-alert',
          `Si tu appliques cet écran, ${what} et son contenu seront effacés.`
        )
      )
  })

const Order = (
  h: H,
  blocks: Blocks,
  props: {
    readonly goal: Instant
    readonly around: Around
    readonly writing: boolean
    readonly gone: Blocks
    // Whether one is there to leave, and it is the one it began from
    readonly shown: boolean
  }
) => {
  const { goal, around, writing, shown } = props
  const count = blocks.length
  const isLost = (block: Block) =>
    block.kind === 'session' && !Arr.some(timedIn(around), ({ id }) => id === block.action)
  return h.div
    .key('order')
    .class('screen-panes')
    .children(
      h.section.class('card').children(
        h.div
          .class('screen-line')
          .children(h.h2('Ordre des blocs'), ' ', h.span(`${count} sur ${MAX_BLOCKS}`)),
        h.ol
          .class('screen-rows')
          .children(
            Arr.map(blocks, (block, index) =>
              Row(h, block, { goal, isLost: isLost(block), rank: index + 1, count })
            )
          ),
        isFull(blocks)
          ? Noted(h, 'info', 'Huit blocs maximum. Enlève un bloc pour en ajouter un autre.')
          : h.a
              .key('add')
              .class('cta quiet')
              .attr('href', screenHref(goal, 'ajout'))
              .children(Icon(h, 'plus', 18), 'Ajouter un bloc')
      ),
      h.section.class('card').children(
        h.h2('Avant d’appliquer'),
        h.p
          .class('dose-text')
          .children(
            'Le premier bloc apparaît en haut de la fiche. Tu peux modifier chaque bloc avec le crayon.'
          ),
        ...Losses(h, props.gone),
        h.div
          .class('screen-actions')
          .children(
            h.a.class('cta').attr('href', screenHref(goal, 'apercu')).children('Voir l’aperçu'),
            Link(h, { to: writing ? null : goalHref(goal), words: 'Annuler' })
          ),
        shown &&
          Link(h, {
            to: screenHref(goal, 'standard'),
            words: 'Revenir à l’écran standard',
            icon: 'rotate-ccw',
          })
      )
    )
}

const Adding = (h: H, goal: Instant, kinds: ReadonlyArray<Kind>) =>
  h.div
    .key('adding')
    .class('screen-slim')
    .children(
      h.section.class('card').children(
        h.h2('Ajouter un bloc'),
        h.ul.class('screen-rows').children(
          Arr.map(kinds, (kind) =>
            h.li.key(kind).children(
              h.button
                .attr('type', 'button')
                .class('screen-pick')
                .on('click', ArrangingMessage.ClickedKind({ kind }))
                .children(
                  h.span(KINDS[kind].name, h.small(KINDS[kind].hint)),
                  Icon(h, KINDS[kind].icon, 18)
                )
            )
          )
        )
      ),
      Link(h, { to: screenHref(goal, 'ordre'), words: 'Retour au rangement', icon: 'arrow-left' })
    )

interface Weighed {
  readonly writing: boolean
  readonly error: string | null
  readonly gone: Blocks
}

const Preview = (h: H, goal: Instant, props: Weighed & { readonly shown: boolean }) =>
  h.section
    .key('preview')
    .class('card')
    .children(
      h.p
        .class('kicker')
        .attrs({ role: 'heading', 'aria-level': '2' })
        .children(Icon(h, 'sparkles', 16), 'Aperçu · Rien n’est enregistré'),
      ...Losses(h, props.gone),
      ErrorLine(h, props.error),
      h.div.class('screen-actions').children(
        h.button
          .attrs({ type: 'button', 'aria-disabled': held(props.writing) })
          .class('primary')
          .on('click', ArrangingMessage.ClickedApply())
          .children(Icon(h, 'check', 18), 'Appliquer cet écran'),
        Link(h, { to: screenHref(goal, 'ordre'), words: 'Ranger les blocs' }, 'cta quiet'),
        props.shown &&
          Link(h, { to: screenHref(goal, 'standard'), words: 'Revenir à l’écran standard' })
      )
    )

// The blocks that came meanwhile, and the one choice there is to make between them and the draft
const Conflict = (
  h: H,
  goal: Instant,
  props: Weighed & { readonly now: Blocks; readonly answers: ReadonlyArray<Answer> }
) =>
  h.section
    .key('conflict')
    .class('card screen-slim')
    .children(
      h.p.class('kicker').children(Icon(h, 'history', 16), 'Version plus récente'),
      h.h2.ref(Changed).attr('tabindex', '-1').children(SAID.changed.words),
      h.p
        .class('dose-text')
        .children('Ton brouillon est intact. Vérifie la version actuelle avant de la remplacer.'),
      Fold(
        h,
        { icon: null, words: 'Voir l’écran actuel' },
        Arr.map(props.now, (block, index) => {
          const written = writtenIn(block, props.answers)
          return h.div
            .key(block.id)
            .class('screen-now')
            .children(
              h.h3.class('card-title').children(`${index + 1} · ${nameOf(block)}`),
              written !== null && h.p.class('dose-text').children(written)
            )
        })
      ),
      ...Losses(h, props.gone),
      ErrorLine(h, props.error),
      h.div.class('screen-actions screen-choice').children(
        h.a
          .class('cta quiet')
          .attrs({ ...leads(props.writing ? null : goalHref(goal)), autofocus: '' })
          .children('Garder l’écran actuel'),
        h.button
          .attrs({ type: 'button', 'aria-disabled': held(props.writing) })
          .class('game-link')
          .on('click', ArrangingMessage.ClickedReplace())
          .children(Icon(h, 'rotate-ccw', 18), 'Remplacer l’écran actuel')
      ),
      Link(h, { to: screenHref(goal, 'ordre'), words: 'Revoir mon brouillon', icon: 'pencil' })
    )

const Reset = (h: H, props: Omit<Weighed, 'gone'>) =>
  h.section
    .key('reset')
    .class('card screen-slim')
    .children(
      h.h2('Revenir à l’écran standard ?'),
      h.p
        .class('dose-text')
        .children(
          'Les blocs personnalisés ne seront plus affichés. Tes séances et tes jalons resteront disponibles.'
        ),
      ErrorLine(h, props.error),
      h.div.class('screen-actions').children(
        h.button
          .attrs({ type: 'button', 'aria-disabled': held(props.writing) })
          .class('secondary')
          .on('click', ArrangingMessage.GaveUp())
          .children('Annuler'),
        h.button
          .attrs({ type: 'button', 'aria-disabled': held(props.writing) })
          .class('game-link')
          .on('click', ArrangingMessage.ClickedStandard())
          .children('Revenir à l’écran standard')
      )
    )

const ArrangingNoDeps = Html.component({
  name: 'Arranging',
  props: Schema.Struct({
    route: AppRoute.subset(['Screen']),
    goal: Json<GoalView>(),
    screen: Json<ScreenView>(),
    today: Schema.String,
    // When the goals were read: the ids of what is new follow it
    at: Schema.Finite,
    assistant: Schema.Boolean,
  }),
  model: Schema.Struct({
    // Null until something is changed
    draft: Schema.NullOr(
      Schema.Struct({
        was: Schema.NullOr(BlocksJson),
        since: Schema.NullOr(BlocksJson),
        blocks: BlocksJson,
      })
    ),
    typed: Schema.NullOr(Schema.Struct({ id: InstantSchema, form: FormJson, lack: LackJson })),
    call: CallJson,
    said: Schema.String,
  }),
  message: ArrangingMessage,
  restore: (model) => UiStruct.evolve(model, { call: CallJson.Idle(), said: '' }),
}).make({
  init: () => ({ draft: null, typed: null, call: CallJson.Idle(), said: '' }),
  // The question shows no block: it is about those that were there when one came to it
  onPropsChange: ({ route, screen }, previous) =>
    route.params.view === 'standard' && !Equal.equals(screen.blocks, previous.screen.blocks)
      ? ArrangingMessage.Overtaken({ was: previous.screen.blocks })
      : undefined,
  update: ($, message) => {
    const { route, screen, at } = $.props
    const { id } = $.props.goal
    const { call } = $.model
    const { view } = route.params
    const around = aroundOf($.props.goal)
    const draft = draftOf($.model.draft, screen.blocks, around)
    const { blocks } = draft
    const stage = stageOf(route, draft, $.model.typed, around)
    const leave = Leave.make({ from: route, to: screenHref(id, 'ordre') }).pipe(Command.asNoop)
    const onward = (to: string, replace: boolean) =>
      Onward.make({ from: route, to, replace }).pipe(Command.asNoop)
    // To the goal's card: what was pressed here is done
    const goTo = (to: string) => GoTo.make({ to }).pipe(Command.asNoop)
    const failed = (error: { readonly _tag: string; readonly message: string }) =>
      ArrangingMessage.Failed({ words: failureOf(error) })
    // At another stage of this page, what comes of a call moves nobody
    const isThere = view === askedAt(call)
    // What was looked at is a draft from then on: the page is read again before the answer comes. What was
    // asked of Claude before it is let go
    const writing = (to: Blocks | null) =>
      call._tag === 'Writing'
        ? $.model
        : $.evolve({
            draft: to === null ? $.model.draft : draft,
            call: CallJson.Writing({ to }),
            said: '',
          }).run(
            Command.interrupt(ProposeScreen),
            ArrangeScreen.make({ goal: id, was: overOf(draft), to }).pipe(
              Command.match({
                onSuccess: (since) => ArrangingMessage.Arranged({ since }),
                onFailure: failed,
              }),
              Command.afterRefetch(REFETCH_BUDGET)
            )
          )
    const rearranged = (next: Blocks, shown: Instant | null, rank = '') =>
      $.evolve({
        draft: { ...draft, blocks: next },
        said: anew($.model.said, `Ordre mis à jour.${rank}`),
      }).run(...(shown === null ? [] : [focusRow(next, shown)]))
    // What is wrong with it is said each time it is asked
    const typing = ({ lack, ...typed }: Typed): Typed => ({
      ...typed,
      lack: lack && { ...lack, words: anew($.model.typed?.lack?.words, lack.words) },
    })
    return ArrangingMessage.match(message, {
      ClickedMove: ({ id: block, by }) => {
        const next = moved(blocks, block, by)
        return rearranged(next, block, rankSaid(next, block))
      },
      ClickedRemove: ({ id: block }) =>
        blocks.length > 1 ? rearranged(without(blocks, block), besides(blocks, block)) : $.model,
      ClickedKind: ({ kind }) => {
        const [block] = freeBeside(idsOf(blocks), at)
        return $.run(onward(screenHref(id, 'bloc', { kind, block }), true))
      },
      // Held with the blocks it is typed in: its own may leave the file meanwhile
      Typed: ({ form }) =>
        stage.kind === 'setting'
          ? $.evolve({ draft, typed: typing({ id: stage.id, ...typedOver(stage.form, form) }) })
          : $.model,
      Submitted: () => {
        if (stage.kind !== 'setting') {
          return $.model
        }
        const { form, was } = stage
        const ids = freeBeside([...idsOf(blocks), stage.id], at)
        return Result.match(blockOf(form, { id: stage.id, was, ids }), {
          onFailure: (lack) =>
            $.evolve({ typed: typing({ id: stage.id, form, lack }) }).run(
              ...(lack.field === null ? [] : [focusField(lack.field)])
            ),
          onSuccess: (block) =>
            $.evolve({
              draft: { ...draft, blocks: placed(blocks, block) },
              typed: null,
              said: '',
            }).run(leave),
        })
      },
      // With nothing changed, what is on file is followed again. What is being written is not given up
      GaveUp: () =>
        stage.kind === 'resetting' && call._tag === 'Writing'
          ? $.model
          : $.evolve({
              typed: null,
              draft: Equal.equals(blocks, overOf(draft)) ? null : $.model.draft,
            }).run(leave),
      Overtaken: ({ was }) => $.evolve({ draft: $.model.draft ?? draftOf(null, was, around) }),
      ClickedPropose: () =>
        isBusy(call)
          ? $.model
          : $.evolve({ call: CallJson.Asking() }).run(
              ProposeScreen.make({ goal: id }).pipe(
                Command.match({
                  onSuccess: (ideas) => ArrangingMessage.Proposed({ ideas }),
                  onFailure: failed,
                })
              )
            ),
      Proposed: ({ ideas }) => {
        // Left meanwhile, it is not taken up
        if (stage.kind !== 'choosing') {
          return $.evolve({ call: CallJson.Idle() })
        }
        if (ideas.length === 0) {
          return $.evolve({ call: CallJson.Empty(), said: anew($.model.said, NOTHING) })
        }
        const own = $.model.draft?.blocks ?? screen.blocks ?? []
        return $.evolve({
          call: CallJson.Idle(),
          draft: { ...draft, blocks: takenUp(own, ideas, at) },
        }).run(onward(screenHref(id, 'apercu'), false))
      },
      ClickedApply: () => (stage.kind === 'previewing' ? writing(blocks) : $.model),
      ClickedReplace: () => (stage.kind === 'conflicting' ? writing(blocks) : $.model),
      ClickedStandard: () => (stage.kind === 'resetting' ? writing(null) : $.model),
      Arranged: ({ since }) => {
        if (call._tag !== 'Writing') {
          return $.model
        }
        const { to } = call
        const own = $.model.draft
        if (since !== null) {
          // Nothing was written: the draft is against what came; the screen one was to leave stays, as it came
          const against = to === null ? own : own && { ...own, since }
          return isThere
            ? $.evolve({ draft: against, call: CallJson.Idle() }).run(
                to === null ? goTo(goalHref(id, 'changed')) : HtmlCommand.focus(Changed, silent)
              )
            : $.evolve({
                draft: against,
                call: CallJson.Late({ at: view, words: SAID.changed.words }),
              })
        }
        if (to === null) {
          const back = $.evolve({ call: CallJson.Idle() })
          return isThere ? back.run(goTo(goalHref(id))) : back
        }
        const said = own !== null && own.since !== null ? 'replaced' : 'applied'
        // What was moved while it was written stays a draft, begun from it
        const begun = own && { was: to, since: null, blocks: own.blocks }
        // From what was written, on to the card; from anything else, one stays there, and it is said
        return isThere && (own === null || Equal.equals(own.blocks, to))
          ? $.evolve({ draft: begun, call: CallJson.Idle() }).run(goTo(goalHref(id, said)))
          : $.evolve({ draft: begun, call: CallJson.Done({ said }) }).run(
              Fade.make(),
              ...(stage.kind === 'conflicting' ? [HtmlCommand.focus(Title, silent)] : [])
            )
      },
      Faded: () => (call._tag === 'Done' ? $.evolve({ call: CallJson.Idle() }) : $.model),
      Failed: ({ words }) => {
        if (isThere) {
          return $.evolve({ call: CallJson.Failed({ at: view, words }) })
        }
        // Left meanwhile, what Claude could not do is not said
        return $.evolve({
          call: call._tag === 'Writing' ? CallJson.Late({ at: view, words }) : CallJson.Idle(),
        })
      },
    })
  },
  view: (h, model) => {
    const { route, goal, screen, today, assistant } = h.props
    const { id, title } = goal
    const { call } = model
    const around = aroundOf(goal)
    const draft = draftOf(model.draft, screen.blocks, around)
    const { blocks } = draft
    const stage = stageOf(route, draft, model.typed, around)
    const error = call._tag === 'Failed' && call.at === route.params.view ? call.words : null
    const weighed = { writing: call._tag === 'Writing', error, gone: lost(draft, screen.answers) }
    const shown = screen.shown && draft.since === null
    const board = Board(h, {
      key: 'board',
      props: {
        goal,
        screen: { ...screen, blocks },
        today,
        arrange: screenHref(id, 'ordre'),
        preview: true,
      },
    })
    const body = () => {
      switch (stage.kind) {
        case 'choosing': {
          return [Choosing(h, id, { assistant, call, error })]
        }
        case 'arranging': {
          return [Order(h, blocks, { ...weighed, goal: id, around, shown })]
        }
        case 'adding': {
          return [Adding(h, id, kindsOf(around))]
        }
        case 'setting': {
          const on = {
            typed: (form: Form) => ArrangingMessage.Typed({ form }),
            submitted: ArrangingMessage.Submitted(),
            gaveUp: ArrangingMessage.GaveUp(),
          }
          return [BlockForm(h, { ...stage, around }, on)]
        }
        case 'previewing': {
          return [Preview(h, id, { ...weighed, shown }), board]
        }
        case 'conflicting': {
          return [
            Conflict(h, id, { ...weighed, now: stage.now, answers: screen.answers }),
            h.p
              .key('draft')
              .class('kicker')
              .attrs({ role: 'heading', 'aria-level': '2' })
              .children(Icon(h, 'layout-list', 16), 'Ton brouillon'),
            board,
          ]
        }
        case 'resetting': {
          return [Reset(h, weighed)]
        }
      }
    }
    const isLooked = stage.kind === 'previewing' || stage.kind === 'conflicting'
    return h.div.class('screen-page').children(
      h.header
        .key('head')
        .class('page-head')
        .children(
          h.div(
            h.h1
              .ref(Title)
              // Come back to a choice left open, one is at it
              .attrs({
                tabindex: '-1',
                autofocus: stage.kind === 'conflicting' ? undefined : '',
              })
              .children(isLooked ? 'Aperçu de l’écran' : 'Mon écran'),
            h.p.class('lead').children(title)
          )
        ),
      ...body(),
      h.p.key('said').class('sr-only').attr('role', 'status').children(model.said),
      // Over the bar, as the settings say how a change went: seen wherever one is on the page
      h.div
        .key('done')
        .class('save-live')
        .attr('role', 'status')
        .children(
          call._tag === 'Done' &&
            h.p
              .class('toast')
              .children(Icon(h, SAID[call.said].icon, 18), h.span(SAID[call.said].words))
        ),
      call._tag === 'Late' &&
        call.at === route.params.view &&
        h.p.key('late').class('toast failed').attr('role', 'alert').children(call.words)
    )
  },
})

export const Arranging = ArrangingNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ArrangeScreen.layerLasting,
      ProposeScreen.layer,
      Leave.layer,
      GoTo.layer,
      Onward.layer
    )
  )
)
