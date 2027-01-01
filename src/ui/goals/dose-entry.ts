import { Clock, Effect, Result, Schema, Stream, String as Str } from 'effect'
import { Command, Component, Subscription, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import type { DoseToday } from '../../day/day.ts'
import { longDay } from '../../format.ts'
import { reachedBy } from '../../goals/adherence.ts'
import { actionWords, amountTyped, amountWords } from '../../goals/goal.ts'
import type { Dose } from '../../goals/goal.ts'
import { Icon } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'
import { Device } from '../strength/device.ts'

import { TickAction } from './commands.ts'
import { DayDot } from './day-dot.ts'
import { LeftJson, leftOf, sessionKey } from './guided.ts'
import { ErrorLine, held } from './parts.ts'
import { notedSaid, notedWords, otherWords } from './words.ts'

// An action with a dose, today: the same on the home and on its goal's card. A tap notes its target
// or its short version, « … » opens another amount and the way to its session (guided-player.ts); once
// something is noted, what it makes of the day and the way to take it back. A session left in this
// browser is said until its minutes are noted.

const StageJson = UiSchema.TaggedEnum({
  Idle: {},
  // « … » is open; the day what is typed is for
  More: { day: Schema.String, typed: Schema.String },
})

const DoseEntryMessage = UiSchema.TaggedEnum({
  ClickedAmount: { amount: Schema.Finite },
  ClickedUndo: {},
  ToggledMore: {},
  UpdatedTyped: { typed: Schema.String },
  SubmittedTyped: {},
  SucceededWrite: {},
  FailedWrite: { reason: Schema.String },
  MovedFocus: { away: Schema.Boolean },
  FoundSession: { left: Schema.NullOr(LeftJson) },
  // The day read again
  SawDay: {},
})
type H = Html.H<typeof DoseEntryMessage.Type>

// What a session left in this browser still asks for, until its action begins again. Looked at each second:
// its clock comes to its end, its answer comes, another window takes it up, under this row
const sessionLeft = ([action, since]: readonly [Instant, string]) =>
  Stream.tick('1 second').pipe(
    Stream.mapEffect(() =>
      Effect.gen(function* () {
        const device = yield* Device
        const kept = yield* device.read(sessionKey(action))
        const now = yield* Clock.currentTimeMillis
        return DoseEntryMessage.FoundSession({ left: leftOf(kept, since, now) })
      })
    )
  )

// The control a tap takes away leaves the focus to the one that comes in its place
const First = Html.ref('First', 'button')
const Undo = Html.ref('Undo', 'button')
const Field = Html.ref('Field', 'input')
const silent = () => Component.noop
const inPlace = { preventScroll: true }
const focusFirst = HtmlCommand.focus(First, silent, inPlace)
const focusUndo = HtmlCommand.focus(Undo, silent, inPlace)
// Brought into view: it may be under the edge of a phone
const focusField = HtmlCommand.focus(Field, silent)

// « … » opened by hand and still empty asks nothing: it goes with the day drawn
type Asked = Extract<typeof StageJson.Type, { readonly _tag: 'More' }>
const askedDay = (stage: typeof StageJson.Type, today: string) =>
  stage._tag === 'More' && stage.typed !== '' ? stage.day : today

const Name = (
  h: H,
  props: {
    readonly words: string
    readonly detail: string
    readonly href: string | null
  }
) =>
  h.div
    .class('dose-action')
    .children(
      h.span.class('dose-emblem').children(Icon(h, 'target', 20)),
      h.div.children(
        props.href === null
          ? h.h3.class('dose-name').children(props.words)
          : h.a.class('dose-name').attr('href', props.href).children(props.words),
        h.span(props.detail)
      )
    )

const Noted = (
  h: H,
  props: {
    readonly state: DoseToday['state']
    readonly amount: number
    readonly asked: Dose
    readonly pending: boolean
    // A question is still open under it: its cross closes it
    readonly asks: boolean
  }
) => {
  const { title, note } = notedWords(props.state, props.amount, props.asked)
  return h.div
    .key('noted')
    .class('dose-state')
    .children(
      h.div
        .class('dose-complete')
        .children(DayDot(h, props.state), h.div(h.b(title), h.small(note))),
      h.button
        .ref(Undo)
        .attrs({ type: 'button', 'aria-disabled': held(props.pending) })
        .class('link')
        .on('click', DoseEntryMessage.ClickedUndo())
        .children('Annuler'),
      props.asks &&
        h.button
          .attrs({
            type: 'button',
            'aria-disabled': held(props.pending),
            'aria-label': 'Fermer la saisie',
          })
          .class('icon-button')
          .on('click', DoseEntryMessage.ToggledMore())
          .children(Icon(h, 'x', 18))
    )
}

interface Asking {
  readonly open: boolean
  readonly pending: boolean
  // The way to its session is under « … »
  readonly timer: boolean
}

const Toggle = (h: H, unit: string, model: Asking) =>
  h.button
    .attrs({
      type: 'button',
      'aria-expanded': `${model.open}`,
      'aria-disabled': held(model.pending),
      'aria-label': model.timer ? 'Autre durée ou minuteur' : otherWords(unit),
    })
    .class('icon-button')
    .on('click', DoseEntryMessage.ToggledMore())
    .children(Icon(h, 'ellipsis', 18))

// The target first, or its short version on a hard day: the first of the two is the one to take
const Buttons = (h: H, { asked, ease }: DoseToday, model: Asking) => {
  const whole = { word: 'Fait', amount: asked.target }
  const short = { word: 'Court', amount: asked.short }
  const button = (one: typeof whole) =>
    h.button
      .attrs({ type: 'button', 'aria-disabled': held(model.pending) })
      .on('click', DoseEntryMessage.ClickedAmount({ amount: one.amount }))
      .children(`${one.word} (${amountWords(one.amount, asked.unit)})`)
  return h.div
    .key('controls')
    .class('dose-controls')
    .children(
      button(ease === null ? whole : short)
        .ref(First)
        .class('primary'),
      button(ease === null ? short : whole).class('secondary'),
      Toggle(h, asked.unit, model)
    )
}

// The way to its session, at the same place whatever it is for
const SESSION = {
  new: { icon: 'timer', words: 'Démarrer le minuteur' },
  held: { icon: 'play', words: 'Reprendre la séance' },
  over: { icon: 'check', words: 'Noter la séance' },
} as const

const SessionLink = (h: H, href: string, { icon, words }: (typeof SESSION)[keyof typeof SESSION]) =>
  h.a
    .class('cta quiet')
    .attr('href', href)
    .children(Icon(h, icon, 18), words)

const More = (
  h: H,
  stage: Asked,
  options: {
    readonly unit: string
    readonly today: string
    readonly pending: boolean
    // The way to its session; null when it has none, or when it is said already
    readonly session: string | null
  }
) => {
  const { unit, today, pending, session } = options
  const other = `${otherWords(unit)} (${unit})`
  const day = askedDay(stage, today)
  return h.div
    .key('more')
    .class('dose-commands')
    .children(
      session !== null && SessionLink(h, session, SESSION.new),
      h.form
        .class('dose-pair')
        .on('submit', DoseEntryMessage.SubmittedTyped())
        .children(
          h.label.class('dose-field').children(
            day === today ? other : `${other}, ${longDay(day)}`,
            h.input
              .ref(Field)
              .attrs({ type: 'text', inputmode: 'decimal', autocomplete: 'off' })
              .value(stage.typed)
              .attr('readonly', pending ? '' : undefined)
              .on('input', ({ value }) => DoseEntryMessage.UpdatedTyped({ typed: value }))
          ),
          h.button
            .attrs({ type: 'submit', 'aria-disabled': held(pending) })
            .class('primary')
            .children('Valider')
        )
    )
}

const DoseEntryNoDeps = Html.component({
  name: 'DoseEntry',
  props: Schema.Struct({
    goal: InstantSchema,
    action: InstantSchema,
    text: Schema.String,
    detail: Schema.String,
    // Its goal's page, from the home; null on the goal's card, where its name is a heading
    href: Schema.NullOr(Schema.String),
    today: Schema.String,
    dose: Json<DoseToday>(),
  }),
  model: Schema.Struct({
    stage: StageJson,
    // The write under way, shown at once; null for its amount: taken back. read: today's, as it was read then
    pending: Schema.NullOr(
      Schema.Struct({
        day: Schema.String,
        amount: Schema.NullOr(Schema.Finite),
        read: Schema.NullOr(Schema.Finite),
      })
    ),
    // Today's amount as it was written here, while the reading after it is late or cut
    written: Schema.NullOr(Schema.Struct({ amount: Schema.NullOr(Schema.Finite) })),
    error: Schema.NullOr(Schema.String),
    // What was just done, for a screen reader; shown when it is about another day than the one drawn
    said: Schema.Struct({ words: Schema.String, shown: Schema.Boolean }),
    // The focus went elsewhere in the page: a late answer leaves it there
    away: Schema.Boolean,
    left: Schema.NullOr(LeftJson),
  }),
  message: DoseEntryMessage,
  // Back starts it anew: a write is not under way any more
  restore: false,
}).make({
  init: ($) =>
    $.set({
      stage: StageJson.Idle(),
      pending: null,
      written: null,
      error: null,
      said: { words: '', shown: false },
      away: false,
      left: null,
    }),
  update: ($, message) => {
    const { goal, action, today, dose } = $.props
    const { stage, pending, written } = $.model
    const { unit } = dose.asked
    const isNoted = (written ?? dose).amount !== null
    const silently = { words: '', shown: false }
    const asked = askedDay(stage, today)
    // The day's amount, or null to take it back. The stage stays under it, for the case it is refused
    const write = (over: typeof stage, day: string, amount: number | null) => {
      const tick = {
        id: goal,
        action,
        day,
        done: amount !== null,
        ...(amount === null ? {} : { amount }),
      }
      const sent = { day, amount, read: dose.amount }
      return $.evolve({ stage: over, pending: sent, error: null, said: silently }).run(
        TickAction.make(tick).pipe(
          Command.match({
            onSuccess: () => DoseEntryMessage.SucceededWrite(),
            onFailure: (error) => DoseEntryMessage.FailedWrite({ reason: failureOf(error) }),
          }),
          Command.afterRefetch(REFETCH_BUDGET)
        ),
        // « Annuler » is there once today is noted, by this write or before
        amount === null || (day !== today && !isNoted) ? focusFirst : focusUndo
      )
    }
    return DoseEntryMessage.match(message, {
      // One write at a time: a double tap never sends two
      ClickedAmount: ({ amount }) => (pending === null ? write(stage, asked, amount) : $.model),
      ClickedUndo: () => (pending === null ? write(stage, today, null) : $.model),
      ToggledMore: () => {
        if (pending !== null) {
          return $.model
        }
        return stage._tag === 'More'
          ? $.evolve({ stage: StageJson.Idle(), error: null, said: silently }).run(
              // Under « Fait », the cross goes with the question it closes
              ...(isNoted ? [focusUndo] : [])
            )
          : $.evolve({
              stage: StageJson.More({ day: today, typed: '' }),
              error: null,
              said: silently,
            })
      },
      UpdatedTyped: ({ typed }) =>
        stage._tag === 'More' ? $.evolve({ stage: { ...stage, day: asked, typed } }) : $.model,
      SubmittedTyped: () => {
        if (stage._tag !== 'More' || pending !== null) {
          return $.model
        }
        return Result.match(amountTyped(stage.typed, otherWords(unit)), {
          onFailure: (error) => $.evolve({ error }),
          onSuccess: (amount) => write(stage, asked, amount),
        })
      },
      SucceededWrite: () => {
        if (pending === null) {
          return $.model
        }
        const { day, amount, read } = pending
        // Another day is judged by its own dose, not by today's
        const said =
          amount !== null && day !== today
            ? {
                words: `${Str.capitalize(longDay(day))}. ${amountWords(amount, unit)}`,
                shown: true,
              }
            : {
                words:
                  amount === null
                    ? 'Saisie annulée.'
                    : notedSaid(reachedBy(dose.asked, amount) ?? 'open', amount, unit),
                shown: false,
              }
        // The question it answers goes; any stays once today is taken back
        const asking = stage._tag === 'More' && stage.typed !== '' && amount === null
        return $.evolve({
          stage: asking ? stage : StageJson.Idle(),
          pending: null,
          written: day === today && dose.amount === read ? { amount } : written,
          said,
        })
      },
      // The way back to where it was asked from, what was typed still there
      FailedWrite: ({ reason }) => {
        const refused = $.evolve({ pending: null, error: reason })
        if ($.model.away) {
          return refused
        }
        if (pending?.amount === null) {
          return refused.run(focusUndo)
        }
        return refused.run(stage._tag === 'More' ? focusField : focusFirst)
      },
      MovedFocus: ({ away }) => $.evolve({ away }),
      FoundSession: ({ left }) => $.evolve({ left }),
      SawDay: () => $.evolve({ written: null }),
    })
  },
  onPropsChange: () => DoseEntryMessage.SawDay(),
  subscriptions: ({ props: { action, dose } }) => [
    dose.asked.unit === 'min' && Subscription.make('session', [action, dose.since], sessionLeft),
  ],
  view: (h, model) => {
    const { goal, action, dose, today, text, detail, href } = h.props
    const { stage, said, left } = model
    const session = AppRoute.Guided.href({ search: { goal, action } })
    // One left is said by the row itself
    const timer = dose.asked.unit === 'min' && left === null
    const pending = model.pending !== null
    const isWriting = model.pending?.day === today
    // What this row wrote of today, over what was read of it
    const mine = isWriting ? model.pending : model.written
    const { amount } = mine ?? dose
    const state =
      mine === null || amount === null ? dose.state : (reachedBy(dose.asked, amount) ?? 'open')
    const words = actionWords(text, dose.asked)
    // Today noted meanwhile from its row of days: what was typed stays
    const asks = stage._tag === 'More' && !isWriting && (amount === null || stage.typed !== '')
    return h.div
      .class('dose-today')
      .attrs({ role: 'group', 'aria-label': words })
      .on('focusin', () => DoseEntryMessage.MovedFocus({ away: false }))
      .on('focusout', ({ within }) => DoseEntryMessage.MovedFocus({ away: !within }))
      .children(
        Name(h, { words, detail, href }),
        ...(amount === null
          ? [
              dose.ease !== null && h.p.key('ease').class('dose-hint').children(dose.ease),
              Buttons(h, dose, { open: stage._tag === 'More', pending, timer }),
            ]
          : [Noted(h, { state, amount, asked: dose.asked, pending, asks })]),
        left !== null &&
          h.div
            .key('session')
            .class('dose-commands')
            .children(SessionLink(h, session, SESSION[left])),
        asks &&
          More(h, stage, {
            unit: dose.asked.unit,
            today,
            pending,
            session: timer ? session : null,
          }),
        ErrorLine(h, model.error),
        // There from the start: a screen reader says what comes into it, not what it is mounted with
        h.p
          .key('said')
          .class(said.shown ? 'dose-hint' : 'sr-only')
          .attr('role', 'status')
          .children(said.words)
      )
  },
})

export const DoseEntry = DoseEntryNoDeps.pipe(Component.provide(TickAction.layer))
