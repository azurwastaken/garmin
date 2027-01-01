import { Array as Arr, Layer, Schema, String as Str } from 'effect'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import type { ActionAdherence } from '../../goals/adherence.ts'
import type { ChallengeSeen, Comeback } from '../../goals/challenges.ts'
import { SKIP_WORDS, SkipReasonJson } from '../../goals/goal.ts'
import type { Action } from '../../goals/goal.ts'
import type { Lever } from '../../goals/levers.ts'
import type { Nudge } from '../../goals/nudge.ts'
import { Icon } from '../kit/icons.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import {
  answeredWords,
  askWords,
  challengeWords,
  comebackWords,
  weeksCompared,
} from './coach-words.ts'
import { StartChallenge, TickAction } from './commands.ts'
import { Compare, Track } from './compare.ts'
import { ErrorLine, held } from './parts.ts'

// The one thing a goal's card says to do next about an action (styles/coach.css): why it was missed,
// asked once a week and never insisted on; what to try, on a line that opens; then the seven days that
// try it, up to how they ended. Of the whole goal, that its rhythm is found again.

// What is said of one action, not of the whole goal
type AboutAction = Extract<Nudge, { readonly kind: 'ask' | 'challenge' | 'lever' }>

// The part of it that is about this action, if any is
export const nudgeAbout = (nudge: Nudge | null, action: Instant): AboutAction | null => {
  if (nudge === null) {
    return null
  }
  switch (nudge.kind) {
    case 'ask': {
      return nudge.action === action ? nudge : null
    }
    case 'challenge': {
      return nudge.challenge.action === action ? nudge : null
    }
    case 'lever': {
      return nudge.lever.action === action ? nudge : null
    }
    case 'comeback':
    case 'step': {
      return null
    }
  }
}

// A day missed and why; null: the question was let go by
const AnswerJson = Schema.Struct({ day: Schema.String, why: Schema.NullOr(SkipReasonJson) })
type Answer = typeof AnswerJson.Type
// revising: its question is open again
const SaidJson = Schema.Struct({ ...AnswerJson.fields, revising: Schema.Boolean })
type Said = typeof SaidJson.Type

const WriteJson = UiSchema.TaggedEnum({ Answer: { answer: AnswerJson }, Start: {} })

const ModelJson = Schema.Struct({
  // What was answered here, said until the page is left
  answered: Schema.NullOr(SaidJson),
  // The line of what to try
  open: Schema.Boolean,
  // The two weeks of a challenge that is over
  compared: Schema.Boolean,
  // The write under way, one at a time
  pending: Schema.NullOr(WriteJson),
  // Said where it was pressed; refused by the server, still said once that is gone
  error: Schema.NullOr(
    Schema.Struct({
      at: Schema.Literals(['Answer', 'Start']),
      message: Schema.String,
      refused: Schema.Boolean,
    })
  ),
})
type Model = typeof ModelJson.Type

const ActionNudgeMessage = UiSchema.TaggedEnum({
  ClickedAnswer: { why: Schema.NullOr(SkipReasonJson) },
  SucceededAnswer: { answer: AnswerJson },
  ClickedRevise: {},
  ToggledLever: { open: Schema.Boolean },
  ClickedLater: {},
  ClickedStart: {},
  SucceededStart: {},
  ToggledWeeks: {},
  FailedWrite: { reason: Schema.String, refused: Schema.Boolean },
  // Its days read again
  SawDays: {},
})
type H = Html.H<typeof ActionNudgeMessage.Type>

// Where the focus goes: what takes the place of the button just pressed
const Question = Html.ref('Question', 'h4')
const Answered = Html.ref('Answered', 'p')
const Trial = Html.ref('Trial', 'div')
const Idea = Html.ref('Idea', 'summary')
const silent = () => Component.noop
const focusQuestion = HtmlCommand.focus(Question, silent)
const focusAnswered = HtmlCommand.focus(Answered, silent)
const focusTrial = HtmlCommand.focus(Trial, silent)
const focusIdea = HtmlCommand.focus(Idea, silent)

// What was answered, while another cause can be said of its day: once something is noted of it, that
// would take it away; once the action has another form, the day is one of before
const standing = (answered: Said | null, days: ActionAdherence['days']): Said | null =>
  Arr.some(
    days,
    ({ day, state, amount }) => day === answered?.day && state === 'missed' && amount === null
  )
    ? answered
    : null

// The day the question is about; null: it is not asked
const askedDay = (
  nudge: AboutAction | null,
  answered: Said | null,
  pending: Model['pending']
): string | null => {
  if (pending?._tag === 'Answer') {
    return pending.answer.day
  }
  if (answered?.revising === true) {
    return answered.day
  }
  return nudge?.kind === 'ask' && nudge.day !== answered?.day ? nudge.day : null
}

const Ask = (
  h: H,
  action: Action,
  props: {
    readonly about: string | undefined
    readonly pending: boolean
    readonly error: string | null
  }
) => {
  const { about, pending, error } = props
  const question = askWords(action)
  const answer = (why: Answer['why']) =>
    h.button
      .attrs({ type: 'button', 'aria-disabled': held(pending) })
      .on('click', ActionNudgeMessage.ClickedAnswer({ why }))
  return h.div
    .key('ask')
    .class('coach-ask')
    .attrs({ role: 'group', 'aria-label': question })
    .children(
      (about === undefined ? h.h4 : h.h2).ref(Question).attr('tabindex', '-1').children(question),
      about !== undefined && h.p.class('sub').children(about),
      h.div
        .class('coach-chips')
        .children(
          Arr.map(SkipReasonJson.literals, (why) =>
            answer(why).key(why).class('secondary').children(SKIP_WORDS[why])
          )
        ),
      h.div
        .class('coach-pass')
        .children(
          answer(null).class('link').children('Passer'),
          h.p.class('dose-text').children('Une fois par semaine au maximum.')
        ),
      ErrorLine(h, error)
    )
}

const AnswerLine = (h: H, { why }: Answer, pending: boolean) =>
  h.div
    .key('answer')
    .class('coach-answer')
    .children(
      why !== null && Icon(h, 'check', 18),
      h.p.ref(Answered).attr('tabindex', '-1').children(answeredWords(why)),
      why !== null &&
        h.button
          .attrs({
            type: 'button',
            'aria-label': 'Modifier la réponse',
            'aria-disabled': held(pending),
          })
          .class('link')
          .on('click', ActionNudgeMessage.ClickedRevise())
          .children('Modifier')
    )

const Proposal = (
  h: H,
  { fact, idea, line }: Lever,
  props: { readonly open: boolean; readonly pending: boolean; readonly error: string | null }
) =>
  h.details
    .key('lever')
    .class('dose-fold')
    .open(props.open)
    .on('toggle', ({ open }) => ActionNudgeMessage.ToggledLever({ open }))
    .children(
      h.summary.ref(Idea).children(Icon(h, 'flag', 18), Str.replace(/\.$/u, '')(idea)),
      h.div.class('dose-inside').children(
        h.p.class('dose-text').children(`${fact} ${line}`),
        h.div.class('coach-actions').children(
          h.button
            .attrs({ type: 'button', 'aria-disabled': held(props.pending) })
            .class('primary')
            .on('click', ActionNudgeMessage.ClickedStart())
            .children(Icon(h, 'flag', 18), 'Lancer le défi 7 jours'),
          h.button
            .attrs({ type: 'button', 'aria-disabled': held(props.pending) })
            .class('link')
            .on('click', ActionNudgeMessage.ClickedLater())
            .children('Plus tard')
        ),
        ErrorLine(h, props.error)
      )
    )

// Under way it says what is left to do; over, it opens on the seven days before it
const Challenge = (
  h: H,
  challenge: ChallengeSeen,
  props: { readonly action: Action; readonly today: string; readonly compared: boolean }
) => {
  const { title, of, dates, left, line } = challengeWords(challenge, props.action, props.today)
  const { done } = challenge.rate
  const weeks = challenge.state === 'active' ? [] : weeksCompared(challenge, props.today)
  return h.div
    .ref(Trial)
    .key('trial')
    .class('coach-trial')
    .attrs({
      role: 'group',
      tabindex: '-1',
      'aria-label': `${title}, ${done} ${of}, ${Str.uncapitalize(left)}`,
    })
    .children(
      h.p.class('kicker').children(title),
      h.div
        .class('coach-score')
        .children(h.strong(String(done), ' ', h.small(of)), Track(h, challenge.rate)),
      h.div
        .class('coach-foot')
        .children(h.p.class('dose-text').children(dates), ' ', h.strong(left)),
      line !== null && h.p.class('dose-text').children(line),
      weeks.length > 0 &&
        h.div.class('coach-actions').children(
          h.button
            .attrs({ type: 'button', 'aria-expanded': `${props.compared}` })
            .class('secondary')
            .on('click', ActionNudgeMessage.ToggledWeeks())
            .children(Icon(h, 'history', 18), 'Comparer les semaines')
        ),
      props.compared && weeks.length > 0 && Compare(h, weeks)
    )
}

// Under the actions: two weeks in a row, and what they were before the change
export const FoundAgain = <M>(
  h: Html.H<M>,
  comeback: Comeback,
  actions: ReadonlyArray<Action>,
  today: string
) => {
  const { title, line } = comebackWords(comeback, actions, today)
  return h.div
    .key('comeback')
    .class('coach-trial')
    .children(
      h.p.class('kicker').children(title),
      h.p.class('coach-idea').children('Tu as retrouvé ton rythme.'),
      h.p.class('dose-text').children(line)
    )
}

const ActionNudgeNoDeps = Html.component({
  name: 'ActionNudge',
  props: Schema.Struct({
    goal: InstantSchema,
    row: Json<Pick<ActionAdherence, 'action' | 'days'>>(),
    nudge: Json<AboutAction | null>(),
    today: Schema.String,
    // Away from its goal's card, the question is a title of the page, over the day it is about
    about: Schema.optional(Schema.String),
  }),
  model: ModelJson,
  message: ActionNudgeMessage,
  restore: false,
}).make({
  init: () => ({
    answered: null,
    open: false,
    compared: false,
    pending: null,
    error: null,
  }),
  update: ($, message) => {
    const { goal, row, nudge } = $.props
    const { answered, compared, pending } = $.model
    const failed = (error: { readonly _tag: string; readonly message: string }) =>
      ActionNudgeMessage.FailedWrite({
        reason: failureOf(error),
        refused: error._tag === 'Refused',
      })
    return ActionNudgeMessage.match(message, {
      ClickedAnswer: ({ why }) => {
        const day = askedDay(nudge, answered, pending)
        if (pending !== null || day === null) {
          return $.model
        }
        const answer = { day, why }
        return $.evolve({ pending: WriteJson.Answer({ answer }), error: null }).run(
          TickAction.make({ id: goal, action: row.action.id, day, done: false, why }).pipe(
            Command.match({
              onSuccess: () => ActionNudgeMessage.SucceededAnswer({ answer }),
              onFailure: failed,
            }),
            Command.afterRefetch(REFETCH_BUDGET)
          )
        )
      },
      SucceededAnswer: ({ answer }) =>
        $.evolve({
          answered: standing({ ...answer, revising: false }, row.days),
          pending: null,
        }).run(focusAnswered),
      ClickedRevise: () =>
        answered === null || pending !== null
          ? $.model
          : $.evolve({ answered: { ...answered, revising: true }, error: null }).run(focusQuestion),
      ToggledLever: ({ open }) => $.evolve({ open }),
      ClickedLater: () =>
        pending === null ? $.evolve({ open: false, error: null }).run(focusIdea) : $.model,
      ClickedStart: () => {
        if (pending !== null || nudge?.kind !== 'lever') {
          return $.model
        }
        const { action, kind, idea } = nudge.lever
        return $.evolve({ pending: WriteJson.Start(), error: null }).run(
          StartChallenge.make({ id: goal, action, lever: kind, idea }).pipe(
            Command.match({
              onSuccess: () => ActionNudgeMessage.SucceededStart(),
              onFailure: failed,
            }),
            Command.afterRefetch(REFETCH_BUDGET)
          )
        )
      },
      // One thing at a time: what was answered gives way to what is tried
      SucceededStart: () =>
        $.evolve({ answered: null, open: false, pending: null }).run(focusTrial),
      ToggledWeeks: () => $.evolve({ compared: !compared }),
      SawDays: () => $.evolve({ answered: standing(answered, row.days) }),
      FailedWrite: ({ reason, refused }) =>
        $.evolve({
          pending: null,
          error: pending && { at: pending._tag, message: reason, refused },
        }),
    })
  },
  onPropsChange: () => ActionNudgeMessage.SawDays(),
  view: (h, model) => {
    const { row, nudge, today, about } = h.props
    const { action } = row
    const { answered, open, compared, error } = model
    const isAsked = askedDay(nudge, answered, model.pending) !== null
    const pending = model.pending !== null
    const errorAt = (at: 'Answer' | 'Start') => (error?.at === at ? error.message : null)
    // Refused because its question or its proposal went meanwhile: said in their place
    const isGone = isAsked ? error?.at === 'Start' : nudge?.kind !== 'lever'
    const refusal = isGone && error?.refused === true ? error.message : null
    return h.div
      .class('coach-nudge')
      .children(
        isAsked && Ask(h, action, { about, pending, error: errorAt('Answer') }),
        !isAsked && answered !== null && AnswerLine(h, answered, pending),
        !isAsked &&
          nudge?.kind === 'lever' &&
          Proposal(h, nudge.lever, { open, pending, error: errorAt('Start') }),
        !isAsked &&
          nudge?.kind === 'challenge' &&
          Challenge(h, nudge.challenge, { action, today, compared }),
        ErrorLine(h, refusal)
      )
  },
})

export const ActionNudge = ActionNudgeNoDeps.pipe(
  Component.provide(Layer.mergeAll(StartChallenge.layer, TickAction.layer))
)
