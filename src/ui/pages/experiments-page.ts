import { Array as Arr, Effect, Layer, Option, Schema, String as Str } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Head, Router, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema, isInstant } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import { DecidedJson, leavesNoTrace } from '../../experiments/experiment.ts'
import type { ExperimentInput } from '../../experiments/experiment.ts'
import type { ExperimentsView, ExperimentView } from '../../experiments/experiments.ts'
import type { Idea } from '../../experiments/ideas.ts'
import type { Move } from '../../experiments/linked.ts'
import type { State } from '../../experiments/state.ts'
import { unbroken } from '../../format.ts'
import { AskNote } from '../assistant/ask-note.ts'
import {
  DecideExperiment,
  ProposeExperiments,
  ReadExperiments,
  SaveExperiment,
} from '../experiments/commands.ts'
import { Decided, Ending, EndLine, KeepOn, ToDecide } from '../experiments/decision.ts'
import type { Writing } from '../experiments/decision.ts'
import { screenOf, titleOf } from '../experiments/screens.ts'
import type { Proposal, Screen, Search } from '../experiments/screens.ts'
import { TrialForm } from '../experiments/trial-form.ts'
import {
  Comparison,
  Cover,
  Foreseen,
  IdeaCards,
  Progress,
  Text,
  TrialRows,
  ViewLink,
} from '../experiments/trial.ts'
import { leadOf, leavesWords } from '../experiments/words.ts'
import { AdaptAction } from '../goals/commands.ts'
import { ErrorLine, Fold, held } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { GetExperiments } from '../queries/get-experiments.ts'
import { AppRoute } from '../routes.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

// One change tried on oneself: the trial to look at first, what its days say once they are over, what
// one decides of it; a new one, written or proposed by Claude; those decided. A view each on its own
// address (experiments/screens.ts). The experiments part's (see features.ts).

const WITHOUT =
  'Pour obtenir des idées ici, connecte ton abonnement Claude à Health. Tu peux aussi demander trois idées à Claude dans son app, puis saisir ici celle que tu veux essayer.'

const ExperimentsMessage = UiSchema.TaggedEnum({
  ClickedAsk: {},
  Proposed: { ideas: Json<ReadonlyArray<Idea>>() },
  Submitted: { input: Json<ExperimentInput>() },
  Saved: { id: InstantSchema, form: Schema.String },
  TypedNote: { id: InstantSchema, note: Schema.String },
  AskedEnd: { id: InstantSchema },
  KeptOn: {},
  ClickedDecision: { id: InstantSchema, to: DecidedJson },
  Recorded: { id: InstantSchema, isErased: Schema.Boolean },
  Settled: {},
  ClickedChange: { id: InstantSchema, move: Json<Move>() },
  Followed: { said: Schema.String },
  Failed: { of: Schema.String, reason: Schema.String, isRefused: Schema.Boolean },
  Reread: { id: InstantSchema, experiments: Json<ExperimentsView['experiments']>() },
  Moved: { left: Schema.optional(InstantSchema) },
})
type Message = typeof ExperimentsMessage.Type
type H = Html.H<Message>

// Claude's answer takes minutes, a write does not wait for it: one of each at a time. A failure stays
// beside what it was of: a trial, a form, or the ideas. isRefused: by the server
const CallJson = UiSchema.TaggedEnum({
  Idle: {},
  Sent: {},
  Failed: { of: Schema.String, reason: Schema.String, isRefused: Schema.Boolean },
})
const IDEAS = 'ideas'
// Each idea has a form of its own, and each visit: one opened again holds other words
const formOf = ({ view, idea }: Search, visit: number) => `${view ?? ''} ${idea ?? 0} ${visit}`

const ModelJson = Schema.Struct({
  // Until a trial is saved
  proposal: Json<Proposal>(),
  // As typed, by trial: one left for another keeps its own
  notes: Schema.Record(Schema.String, Schema.String),
  // The trial whose end is being asked
  ending: Schema.NullOr(InstantSchema),
  // Decided here, and what became of its goal; null: not answered yet
  fresh: Schema.NullOr(
    Schema.Struct({ id: InstantSchema, followed: Schema.NullOr(Schema.String) })
  ),
  // What was just done
  said: Schema.String,
  // The changes of address so far
  visit: Schema.Int,
  asked: CallJson,
  write: CallJson,
})
type Model = typeof ModelJson.Type
const BLANK: Model = {
  proposal: { ideas: [], among: [] },
  notes: {},
  ending: null,
  fresh: null,
  said: '',
  visit: 0,
  asked: CallJson.Idle(),
  write: CallJson.Idle(),
}

// Once decided, the goal's change or the next trial's « Garder » may come in the place of the button: the
// page writes nothing more until a press there can no longer be the second of a double one
const SETTLES_IN = '500 millis'
const Settle = Command.make('Settle', {}, () =>
  Effect.as(Effect.sleep(SETTLES_IN), ExperimentsMessage.Settled())
)

const writingOf = (call: Model['write'], of: string): Writing => ({
  pending: call._tag === 'Sent',
  error: call._tag === 'Failed' && call.of === of ? call.reason : null,
})

// Why the last write of a trial was refused. One cut was not: it may have been done all the same
const refusalOf = (write: Model['write'], id: Instant) =>
  write._tag === 'Failed' && write.of === id && write.isRefused ? write.reason : null

// Refused since another decision came first
const isTooLate = ({ write, fresh }: Model, { id, state }: ExperimentView) =>
  state.kind === 'decided' && fresh?.id !== id && refusalOf(write, id) !== null

const ToNew = (h: H) =>
  h.a
    .class('cta')
    .attr('href', AppRoute.Experiments.href({ search: { view: 'new' } }))
    .children(Icon(h, 'plus', 18), 'Créer un essai')

const ToStart = (h: H) =>
  ViewLink(h, { icon: 'arrow-left', words: 'Retour aux essais', search: {} })

const ToDecided = (h: H) =>
  ViewLink(h, { icon: 'history', words: 'Essais décidés', search: { view: 'decided' } })

const Start = (h: H, view: ExperimentsView, { pending, error }: Writing, hasDecided: boolean) => [
  h.div.class('trial-grid').children(
    h.section
      .class('card game-paper trial-part')
      .children(
        h.p
          .class('kicker')
          .children(
            Icon(h, 'flask-conical', 16),
            hasDecided ? 'Ton prochain essai' : 'Ton premier essai'
          ),
        h.h2.class('trial-name').children('Qu’aimerais-tu essayer\u00A0?'),
        Text(
          h,
          'Choisis ce que tu vas changer pendant 14 ou 28 jours et la mesure à comparer aux semaines précédentes.'
        ),
        ToNew(h)
      ),
    h.section.class('card trial-part').children(
      h.h2('Besoin d’une idée\u00A0?'),
      Text(h, 'Claude peut te proposer trois essais à partir de tes habitudes.'),
      // Open on what one waits for, and on why it did not come: one may have been elsewhere meanwhile
      Fold(h, { icon: 'sparkles', words: 'Avec Claude', open: pending || error !== null }, [
        h.div.class('coach-claude').children(
          AskNote(h, {
            assistant: view.assistant,
            leaves: leavesWords(view.leaves),
            without: WITHOUT,
          }),
          view.assistant &&
            h.button
              .attrs({ type: 'button', 'aria-disabled': held(pending) })
              .class('secondary')
              .on('click', ExperimentsMessage.ClickedAsk())
              .children(
                Icon(h, 'sparkles', 18),
                pending ? 'Claude cherche…' : 'Demander trois idées'
              ),
          ErrorLine(h, error)
        ),
      ])
    )
  ),
  hasDecided && ToDecided(h),
]

type OfTrial = Extract<Screen, { readonly kind: 'trial' }>

const Links = (h: H, { hasDecided }: OfTrial) =>
  h.div
    .class('coach-actions')
    .children(
      hasDecided && ToDecided(h),
      ViewLink(h, { icon: 'plus', words: 'Créer un essai', search: { view: 'new' } })
    )

const Others = (h: H, { others }: OfTrial, today: string) =>
  others.length > 0 &&
  h.section
    .key('others')
    .class('card trial-part trial-others')
    .children(
      h.h2(others.length > 1 ? 'Tes autres essais' : 'Ton autre essai'),
      TrialRows(h, others, today)
    )

// Under way or to come
const Live = (h: H, { today }: ExperimentsView, model: Model, screen: OfTrial) => {
  const { trial, others } = screen
  const { id } = trial
  return [
    h.div
      .class('trial-grid')
      .children(
        h.div.class('trial-part').children(Cover(h, trial, today), Progress(h, trial)),
        h.div
          .class('trial-part')
          .children(
            h.section.class('card trial-part').children(...Foreseen(h, trial), Links(h, screen)),
            Others(h, screen, today)
          )
      ),
    Ending(h, trial.title, {
      ...writingOf(model.write, id),
      erases: leavesNoTrace(trial, today),
      isNamed: others.length > 0,
      isAsked: model.ending === id,
      asked: ExperimentsMessage.AskedEnd({ id }),
      kept: ExperimentsMessage.KeptOn(),
      ended: ExperimentsMessage.ClickedDecision({ id, to: 'dropped' }),
    }),
  ]
}

// Its last day over: to decide, or decided
const Over = (
  h: H,
  { today, goals }: ExperimentsView,
  model: Model,
  screen: OfTrial,
  state: Extract<State, { readonly kind: 'decided' | 'over' }>
) => {
  const { trial } = screen
  const { id, measure } = trial
  const writing = writingOf(model.write, id)
  const goal = 'goal' in measure ? measure.goal : null
  // Kept just now, by a goal it can still change
  const follow =
    state.kind === 'decided' &&
    state.to === 'kept' &&
    model.fresh?.id === id &&
    goal !== null &&
    Arr.some(goals, (one) => one.id === goal)
      ? {
          ...writing,
          goal,
          followed: model.fresh.followed,
          changed: (move: Move) => ExperimentsMessage.ClickedChange({ id, move }),
          later: ExperimentsMessage.Followed({ said: 'Ton objectif reste inchangé.' }),
        }
      : null
  const side = h.div.class('trial-part trial-side').children(
    state.kind === 'decided'
      ? Decided(h, trial, {
          note: state.note,
          isTooLate: isTooLate(model, trial),
          refusal: model.fresh?.id === id ? refusalOf(model.write, id) : null,
          follow,
        })
      : ToDecide(h, state.result, {
          ...writing,
          note: model.notes[id],
          typed: (note) => ExperimentsMessage.TypedNote({ id, note }),
          decided: (to) => ExperimentsMessage.ClickedDecision({ id, to }),
        }),
    state.kind === 'over' && Links(h, screen),
    state.kind === 'over' && Others(h, screen, today)
  )
  const figures = Comparison(h, trial, state.result, today)
  // On a phone too, what its goal asked is read before one decides
  const isAsked = state.result.kind === 'compared' && state.result.asked !== null
  return [
    h.div
      .class('trial-grid trial-results')
      .children(Cover(h, trial, today), ...(isAsked ? [figures, side] : [side, figures])),
    state.kind === 'decided' && ToStart(h),
  ]
}

// What an address shows: its first sentence, then the rest
const drawn = (h: H, view: ExperimentsView, model: Model, screen: Screen, form: string) => {
  switch (screen.kind) {
    case 'start': {
      return {
        lead: 'Essaie un seul changement à la fois.',
        body: Start(h, view, writingOf(model.asked, IDEAS), screen.hasDecided),
      }
    }
    case 'trial': {
      const { id, state } = screen.trial
      return {
        lead: leadOf(screen.trial, view.today, model.fresh?.id === id),
        body:
          state.kind === 'planned' || state.kind === 'running'
            ? Live(h, view, model, screen)
            : Over(h, view, model, screen, state),
      }
    }
    case 'new': {
      const { write } = model
      return {
        lead:
          screen.idea === null
            ? 'Quelle habitude veux-tu tester\u00A0?'
            : 'Vérifie la proposition de Claude avant de l’enregistrer.',
        body: [
          TrialForm(h, {
            props: {
              idea: screen.idea,
              view,
              pending: write._tag === 'Sent',
              failure: write._tag === 'Failed' && write.of === form ? write : null,
            },
            onEmit: { Submitted: ({ input }) => ExperimentsMessage.Submitted({ input }) },
          }),
        ],
      }
    }
    case 'ideas': {
      return {
        lead: 'Choisis une idée pour la relire et l’adapter. Rien n’est encore enregistré.',
        body: [IdeaCards(h, screen.ideas), ToStart(h)],
      }
    }
    case 'decided': {
      return {
        lead: 'Retrouve ce que tu as choisi de garder ou d’abandonner.',
        body: [
          h.div
            .class('trial-grid')
            .children(
              h.section.class('card').children(TrialRows(h, screen.trials, view.today)),
              h.div.class('coach-actions').children(ToNew(h), ToStart(h))
            ),
        ],
      }
    }
  }
}

const Title = Html.ref('Title', 'h1')
const silent = () => Component.noop

// After a write of a trial that failed: the trials as it left them, once the page shows them
const reread = (id: Instant) =>
  ReadExperiments.make().pipe(
    Command.match({
      onSuccess: ({ experiments }) => ExperimentsMessage.Reread({ id, experiments }),
      onFailure: silent,
    }),
    Command.afterRefetch(REFETCH_BUDGET)
  )

const Loaded = (h: H, view: ExperimentsView, model: Model, search: Search) => {
  const screen = screenOf(search, view.experiments, model.proposal)
  const { lead, body } = drawn(h, view, model, screen, formOf(search, model.visit))
  // Said to a screen reader anywhere; a trial erased, shown on the start too: nothing else tells it
  const isShown = screen.kind === 'start' && model.fresh === null && model.said !== ''
  return [
    h.header
      .key('head')
      .class('page-head')
      .children(
        h.div(
          // Where a link from one view to another leads: a hidden field of « Dis-moi » would take it
          h.h1.ref(Title).attrs({ tabindex: '-1', autofocus: '' }).children(titleOf(screen)),
          h.p.class('lead').children(unbroken(lead))
        )
      ),
    h.p
      .key('said')
      .class(isShown ? 'trial-status' : 'sr-only')
      .attr('role', 'status')
      .children(isShown && Icon(h, 'circle-check', 17), model.said),
    h.div
      .key(`${screen.kind} ${search.idea ?? 0}`)
      .class('trial-body')
      .children(...body),
  ]
}

const ExperimentsPageNoDeps = Html.component({
  name: 'ExperimentsPage',
  props: Schema.Struct({ route: AppRoute.subset(['Experiments']) }),
  model: ModelJson,
  message: ExperimentsMessage,
  queries: { experiments: { query: GetExperiments, args: () => ({}) } },
  // Back from another page, reloaded there or not: what Claude proposed and what was typed alone. The rest
  // may have changed since, and a call under way was cut
  restore: ({ proposal, notes }) => ({ ...BLANK, proposal, notes }),
}).make({
  init: () => BLANK,
  onPropsChange: (_, { route }) => ExperimentsMessage.Moved({ left: route.search.trial }),
  update: ($, message) => {
    const { model, props } = $
    const { search } = props.route
    const form = formOf(search, model.visit)
    const isSent = model.write._tag === 'Sent'
    const at = (patch: Router.SearchPatch<typeof props.route>) =>
      Router.patchSearch(AppRoute, props.route, patch).pipe(Command.asNoop)
    const focusTitle = HtmlCommand.focus(Title, silent)
    // A write over: the title takes the focus, unless one went to another view meanwhile
    const isStill = (id: Instant | undefined) => search.trial === id
    const failed = (of: string) => (error: { readonly _tag: string; readonly message: string }) =>
      ExperimentsMessage.Failed({
        of,
        reason: failureOf(error),
        isRefused: error._tag === 'Refused',
      })
    return ExperimentsMessage.match(message, {
      ClickedAsk: () =>
        model.asked._tag === 'Sent'
          ? model
          : $.evolve({ said: '', asked: CallJson.Sent() }).run(
              // The start has other addresses, of ideas or a trial since gone: its own first, where Back
              // leads from the ideas
              at({ view: undefined, trial: undefined }),
              ProposeExperiments.make().pipe(
                Command.match({
                  onSuccess: (ideas) => ExperimentsMessage.Proposed({ ideas }),
                  onFailure: failed(IDEAS),
                })
              )
            ),
      // Dropped once the page no longer shows the start: another view, or a trial saved meanwhile
      Proposed: ({ ideas }) =>
        Option.match(
          Option.filter(
            AsyncResult.value($.queries.experiments),
            ({ experiments }) => screenOf(search, experiments, model.proposal).kind === 'start'
          ),
          {
            onNone: () => $.evolve({ asked: CallJson.Idle() }),
            onSome: ({ experiments }) =>
              $.evolve({
                proposal: { ideas, among: Arr.map(experiments, ({ id }) => id) },
                asked: CallJson.Idle(),
              }).run(
                Router.patchSearch(
                  AppRoute,
                  props.route,
                  { view: 'ideas' },
                  { history: 'push' }
                ).pipe(Command.asNoop),
                focusTitle
              ),
          }
        ),
      Submitted: ({ input }) =>
        $.evolve({ said: '', write: CallJson.Sent() }).run(
          SaveExperiment.make(input).pipe(
            Command.match({
              onSuccess: ({ id }) => ExperimentsMessage.Saved({ id, form }),
              onFailure: failed(form),
            }),
            Command.afterRefetch(REFETCH_BUDGET)
          )
        ),
      // In place of its form, for Back not to open it again, unless one left it meanwhile
      Saved: ({ id, form: its }) =>
        $.evolve({
          proposal: BLANK.proposal,
          said: 'Ton essai est enregistré.',
          write: CallJson.Idle(),
        }).run(
          ...(form === its ? [at({ view: undefined, idea: undefined, trial: id }), focusTitle] : [])
        ),
      TypedNote: ({ id, note }) => $.evolve({ notes: { ...model.notes, [id]: note } }),
      AskedEnd: ({ id }) =>
        isSent
          ? model
          : $.evolve({ ending: id, write: CallJson.Idle() }).run(HtmlCommand.focus(KeepOn, silent)),
      KeptOn: () =>
        isSent ? model : $.evolve({ ending: null }).run(HtmlCommand.focus(EndLine, silent)),
      ClickedDecision: ({ id, to }) => {
        const note = Str.trim(model.notes[id] ?? '')
        return isSent
          ? model
          : $.evolve({ said: '', write: CallJson.Sent() }).run(
              // Its own address alone, first: once decided, no other shows it
              at({ view: undefined, trial: id }),
              DecideExperiment.make({ id, to, note: note === '' ? null : note }).pipe(
                Command.match({
                  onSuccess: ({ decision, ...one }) =>
                    ExperimentsMessage.Recorded({
                      id,
                      isErased: decision?.to === 'dropped' && leavesNoTrace(one, decision.on),
                    }),
                  onFailure: failed(id),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            )
      },
      Recorded: ({ id, isErased }) =>
        $.evolve({
          fresh: isErased ? null : { id, followed: null },
          said: isErased ? 'Essai supprimé.' : 'Décision enregistrée.',
        }).run(
          Settle.make(),
          ...(isStill(id) ? [at({ trial: isErased ? undefined : id }), focusTitle] : [])
        ),
      Settled: () => $.evolve({ write: CallJson.Idle() }),
      ClickedChange: ({ id, move: { goal, action, to } }) =>
        isSent
          ? model
          : $.evolve({ said: '', write: CallJson.Sent() }).run(
              AdaptAction.make({ id: goal, action: action.id, to }).pipe(
                Command.match({
                  onSuccess: () =>
                    ExperimentsMessage.Followed({ said: 'Ton objectif a été mis à jour.' }),
                  onFailure: failed(id),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
      Followed: ({ said }) =>
        $.evolve({
          write: CallJson.Idle(),
          fresh: model.fresh === null ? null : { ...model.fresh, followed: said },
          said,
        }).run(...(isStill(model.fresh?.id) ? [focusTitle] : [])),
      Failed: (failure) => {
        const { of } = failure
        return of === IDEAS
          ? $.evolve({ asked: failure })
          : $.evolve({ write: failure }).run(...(isInstant(of) ? [reread(of)] : []))
      },
      // What was pressed may be gone: another device came first, or the write was done all the same
      Reread: ({ id, experiments }) => {
        const isFresh = model.fresh?.id === id
        const isOffered = Arr.some(
          experiments,
          (one) => one.id === id && (isFresh ? one.move !== null : one.state.kind !== 'decided')
        )
        return isOffered || !isStill(id) ? model : $.run(focusTitle)
      },
      // That a decision came too late is said until one leaves its trial
      Moved: ({ left }) =>
        $.evolve({
          visit: model.visit + 1,
          write: Option.exists(AsyncResult.value($.queries.experiments), ({ experiments }) =>
            Arr.some(experiments, (one) => one.id === left && isTooLate(model, one))
          )
            ? CallJson.Idle()
            : model.write,
        }),
    })
  },
  head: ({ model, props, queries }) => [
    Head.title(
      Option.match(AsyncResult.value(queries.experiments), {
        onNone: () => 'Essais',
        onSome: ({ experiments }) =>
          titleOf(screenOf(props.route.search, experiments, model.proposal)),
      })
    ),
  ],
  view: (h, model) =>
    h.main.children(
      Option.isNone(AsyncResult.value(h.queries.experiments)) && TitleAlone(h, 'Essais'),
      lastRead(h, h.queries.experiments, 'Les essais ne se chargent pas.', (view) =>
        Loaded(h, view, model, h.props.route.search)
      )
    ),
})

export const ExperimentsPage = ExperimentsPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      AdaptAction.layer,
      DecideExperiment.layer,
      ProposeExperiments.layer,
      ReadExperiments.layer,
      SaveExperiment.layer
    )
  )
)
