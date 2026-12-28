import { Array as Arr, Layer, Option, Schema } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import { ActionInputJson, doseOf } from '../../goals/goal.ts'
import type { Action } from '../../goals/goal.ts'
import { AskNote } from '../assistant/ask-note.ts'
import { Icon } from '../kit/icons.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { variantWords } from './coach-words.ts'
import { AdaptAction, ProposeVariants } from './commands.ts'
import { ErrorLine, held, KnownFold } from './parts.ts'

// Three other forms of one action, asked of Claude from the method's fold (styles/coach.css). One of
// them is chosen, then applied as an action adapted by hand is: nothing changes before that.

// about: something of « À mon sujet » goes with them (Profile.told('plans'))
const leavesOf = (about: boolean) =>
  `Ton objectif, ses chiffres, ta méthode et celles déjà essayées, ton suivi, tes raisons notées, ta prochaine étape${about ? ', ce que Health te propose d’essayer et ce que tu gardes à ton sujet (sauf la santé)' : ' et ce que Health te propose d’essayer'} partent chez Anthropic.`
const WITHOUT =
  'Pour proposer ici, Health a besoin de ton abonnement Claude. En attendant, demande des variantes à Claude dans son app, il les applique ici une fois que tu es d’accord.'

const VariantJson = Schema.Struct({ to: ActionInputJson, why: Schema.String })
type Variant = typeof VariantJson.Type

const StageJson = UiSchema.TaggedEnum({
  Idle: {},
  // left: the user went on to something else, where the focus stays once Claude has answered
  Asking: { action: InstantSchema, left: Schema.Boolean },
  Choosing: {
    action: InstantSchema,
    variants: Schema.Array(VariantJson),
    chosen: Schema.NullOr(Schema.Int),
    applying: Schema.Boolean,
  },
  Applied: { text: Schema.String },
})
type Stage = typeof StageJson.Type
type Choosing = Extract<Stage, { readonly _tag: 'Choosing' }>

const VariantsMessage = UiSchema.TaggedEnum({
  Toggled: { open: Schema.Boolean },
  ClickedAsk: { action: InstantSchema },
  // left: gone from the button; back on it, not any more
  MovedAsk: { left: Schema.Boolean },
  SucceededAsk: { variants: Schema.Array(VariantJson) },
  Chose: { index: Schema.Int },
  Submitted: {},
  ClickedCancel: {},
  SucceededApply: { text: Schema.String },
  Failed: { reason: Schema.String },
})
type H = Html.H<typeof VariantsMessage.Type>

const VariantsEvents = UiSchema.TaggedEnum({ Applied: {} })

// Where the focus goes: the button asked with, the three once there, what was applied
const Ask = Html.ref('Ask', 'button')
const Legend = Html.ref('Legend', 'legend')
const Done = Html.ref('Done', 'div')
const silent = () => Component.noop
const focusAsk = (action: Instant) => HtmlCommand.focus(Ask.at(action), silent)
const focusLegend = HtmlCommand.focus(Legend, silent)
const focusDone = HtmlCommand.focus(Done, silent)

// The action it is about may have left the method meanwhile
const standing = (stage: Stage, actions: ReadonlyArray<Action>): Stage =>
  'action' in stage && !Arr.some(actions, ({ id }) => id === stage.action)
    ? StageJson.Idle()
    : stage

const Request = (
  h: H,
  props: {
    readonly actions: ReadonlyArray<Action>
    readonly assistant: boolean
    readonly about: boolean
    // The one Claude is asked about
    readonly asked: Instant | null
    readonly error: string | null
  }
) => {
  const { actions, assistant, about, asked } = props
  const isAlone = actions.length === 1
  const ask = ({ id }: Action) =>
    h.button
      .ref(Ask.at(id))
      .attrs({ type: 'button', 'aria-disabled': held(asked !== null) })
      .disabled(!assistant)
      .on('click', VariantsMessage.ClickedAsk({ action: id }))
      .on('focusin', VariantsMessage.MovedAsk({ left: false }))
      .on('focusout', VariantsMessage.MovedAsk({ left: true }))
  const words = (action: Action, idle: string) => (asked === action.id ? 'Claude cherche…' : idle)
  return h.div
    .key('request')
    .class('coach-claude')
    .children(
      h.p
        .class('dose-text')
        .children(
          `Claude peut proposer trois variantes ${isAlone ? 'de cette action' : 'd’une action'}. Tu choisis celle à appliquer.`
        ),
      AskNote(h, { assistant, leaves: leavesOf(about), without: WITHOUT }),
      isAlone
        ? h.div.class('coach-actions').children(
            Arr.map(actions, (action) =>
              ask(action)
                .key(action.id)
                .class('primary')
                .children(Icon(h, 'sparkles', 18), words(action, 'Demander trois variantes'))
            )
          )
        : h.ul.class('lines').children(
            Arr.map(actions, (action) =>
              h.li.key(action.id).children(
                h.div.class('line-main').children(action.text),
                ask(action)
                  .class('secondary')
                  .attr('aria-label', words(action, `Demander trois variantes : ${action.text}`))
                  .children(words(action, 'Demander'))
              )
            )
          ),
      ErrorLine(h, props.error)
    )
}

const VariantChoice = (
  h: H,
  { to, why }: Variant,
  props: {
    readonly name: string
    readonly index: number
    readonly now: Action
    readonly stage: Choosing
  }
) => {
  const { index, stage } = props
  const { title, detail } = variantWords(to, props.now)
  return h.label
    .key(String(index))
    .class('coach-choice')
    .children(
      h.input
        .attrs({ type: 'radio', name: props.name, value: String(index) })
        .checked(stage.chosen === index)
        .on('change', VariantsMessage.Chose({ index })),
      h.span(h.b(title), ' ', h.span(detail), ' ', h.small(why))
    )
}

const Choice = (
  h: H,
  stage: Choosing,
  props: {
    readonly goal: Instant
    readonly about: boolean
    readonly now: Action
    readonly isAlone: boolean
    readonly error: string | null
  }
) => {
  const { now, isAlone } = props
  return h.form
    .key('choice')
    .class('coach-claude')
    .on('submit', VariantsMessage.Submitted())
    .children(
      h.fieldset.class('coach-choices').children(
        h.legend
          .ref(Legend)
          .attr('tabindex', '-1')
          .children(
            isAlone
              ? 'Trois variantes de Claude'
              : `Trois variantes de Claude, «\u00A0${now.text}\u00A0»`
          ),
        Arr.map(stage.variants, (variant, index) =>
          VariantChoice(h, variant, { name: `variant ${props.goal}`, index, now, stage })
        )
      ),
      h.p.class('dose-text').children('Rien ne change avant «\u00A0Appliquer\u00A0».'),
      ErrorLine(h, props.error),
      h.div.class('coach-actions').children(
        h.button
          .attrs({ type: 'submit', 'aria-disabled': held(stage.applying) })
          .class('primary')
          .disabled(stage.chosen === null)
          .children('Appliquer'),
        h.button
          .attrs({ type: 'button', 'aria-disabled': held(stage.applying) })
          .class('link')
          .on('click', VariantsMessage.ClickedCancel())
          .children('Annuler')
      ),
      AskNote(h, { assistant: true, leaves: leavesOf(props.about), without: WITHOUT })
    )
}

const Applied = (h: H, text: string) =>
  h.div
    .ref(Done)
    .key('applied')
    .class('coach-trial')
    .attrs({ role: 'group', tabindex: '-1', 'aria-label': 'Variante appliquée' })
    .children(
      h.p.class('kicker').children('Variante appliquée'),
      h.p.class('dose-text').children(`Seule l’action «\u00A0${text}\u00A0» a changé.`)
    )

const VariantsNoDeps = Html.component({
  name: 'Variants',
  props: Schema.Struct({
    goal: InstantSchema,
    actions: Json<ReadonlyArray<Action>>(),
    assistant: Schema.Boolean,
    about: Schema.Boolean,
  }),
  model: Schema.Struct({
    open: Schema.Boolean,
    stage: StageJson,
    error: Schema.NullOr(Schema.String),
  }),
  message: VariantsMessage,
  events: VariantsEvents,
  // Back brings the three proposed, never a call in flight
  restore: (model) =>
    UiStruct.evolve(model, {
      stage: StageJson.match(model.stage, {
        Idle: (stage) => stage,
        Asking: () => StageJson.Idle(),
        Choosing: (stage) => ({ ...stage, applying: false }),
        Applied: () => StageJson.Idle(),
      }),
    }),
}).make({
  init: () => ({ open: false, stage: StageJson.Idle(), error: null }),
  update: ($, message) => {
    const { goal, actions, about } = $.props
    const stage = standing($.model.stage, actions)
    const failed = (error: { readonly _tag: string; readonly message: string }) =>
      VariantsMessage.Failed({ reason: failureOf(error) })
    return VariantsMessage.match(message, {
      Toggled: ({ open }) => $.evolve({ open }),
      ClickedAsk: ({ action }) =>
        stage._tag === 'Asking'
          ? $.model
          : $.evolve({ stage: StageJson.Asking({ action, left: false }), error: null }).run(
              // A tap gives a button no focus on every device, and only a focus can leave
              focusAsk(action),
              ProposeVariants.make({ id: goal, action, about }).pipe(
                Command.match({
                  onSuccess: (variants) => VariantsMessage.SucceededAsk({ variants }),
                  onFailure: failed,
                })
              )
            ),
      MovedAsk: ({ left }) =>
        stage._tag === 'Asking' ? $.evolve({ stage: { ...stage, left } }) : $.model,
      SucceededAsk: ({ variants }) =>
        stage._tag === 'Asking'
          ? $.evolve({
              stage: StageJson.Choosing({
                action: stage.action,
                variants,
                chosen: null,
                applying: false,
              }),
            }).run(...(stage.left ? [] : [focusLegend]))
          : $.model,
      Chose: ({ index }) =>
        stage._tag === 'Choosing' && !stage.applying
          ? $.evolve({ stage: { ...stage, chosen: index } })
          : $.model,
      Submitted: () => {
        if (stage._tag !== 'Choosing' || stage.applying) {
          return $.model
        }
        return Option.match(Arr.get(stage.variants, stage.chosen ?? -1), {
          onNone: () => $.model,
          onSome: ({ to }) =>
            $.evolve({ stage: { ...stage, applying: true }, error: null }).run(
              AdaptAction.make({
                id: goal,
                action: stage.action,
                to: { ...to, dose: doseOf(to) },
              }).pipe(
                Command.match({
                  onSuccess: () => VariantsMessage.SucceededApply({ text: to.text }),
                  onFailure: failed,
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
        })
      },
      ClickedCancel: () =>
        stage._tag === 'Choosing' && !stage.applying
          ? $.evolve({ stage: StageJson.Idle(), error: null }).run(focusAsk(stage.action))
          : $.model,
      SucceededApply: ({ text }) =>
        $.evolve({ stage: StageJson.Applied({ text }) })
          .run(focusDone)
          .emit(VariantsEvents.Applied()),
      Failed: ({ reason }) =>
        $.evolve({
          stage: stage._tag === 'Choosing' ? { ...stage, applying: false } : StageJson.Idle(),
          error: reason,
        }),
    })
  },
  view: (h, model) => {
    const { goal, actions, assistant, about } = h.props
    const { open, error } = model
    const stage = standing(model.stage, actions)
    const now = Arr.findFirst(actions, ({ id }) => 'action' in stage && id === stage.action)
    return KnownFold(
      h,
      {
        icon: 'sparkles',
        words: 'Avec Claude',
        open,
        toggled: (isOpen) => VariantsMessage.Toggled({ open: isOpen }),
      },
      [
        h.p
          .key('said')
          .class('sr-only')
          .attr('role', 'status')
          .children(stage._tag === 'Choosing' ? 'Claude propose trois variantes.' : ''),
        stage._tag === 'Applied' && Applied(h, stage.text),
        stage._tag === 'Choosing' && Option.isSome(now)
          ? Choice(h, stage, { goal, about, now: now.value, isAlone: actions.length === 1, error })
          : Request(h, {
              actions,
              assistant,
              about,
              asked: stage._tag === 'Asking' ? stage.action : null,
              error,
            }),
      ]
    )
  },
})

export const Variants = VariantsNoDeps.pipe(
  Component.provide(Layer.mergeAll(AdaptAction.layer, ProposeVariants.layer))
)
