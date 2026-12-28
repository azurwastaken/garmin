import { Clock, Effect, Layer, Result, Schema, Stream, String as Str } from 'effect'
import { Command, Component, Subscription, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import type { DoseToday } from '../../day/day.ts'
import { duration, longDay } from '../../format.ts'
import { reachedBy } from '../../goals/adherence.ts'
import { actionWords, amountTyped, amountWords } from '../../goals/goal.ts'
import type { Dose } from '../../goals/goal.ts'
import { fieldNumber } from '../../numbers.ts'
import { Icon } from '../kit/icons.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'
import { Device } from '../strength/device.ts'

import { NoteTimed, TickAction } from './commands.ts'
import { DayDot } from './day-dot.ts'
import { ErrorLine, held } from './parts.ts'
import { startOf, stopped, timerKey } from './timer.ts'
import { notedSaid, notedWords, otherWords } from './words.ts'

// An action with a dose, today: the same on the home and on its goal's card. A tap notes its target
// or its short version, « … » opens another amount and the timer; once something is noted, what it
// makes of the day and the way to take it back.

const StageJson = UiSchema.TaggedEnum({
  Idle: {},
  // « … » is open. The day its amount is for: today, or the day the timer was started on
  More: {
    day: Schema.String,
    typed: Schema.String,
    // Why the timer asks for it (timed: it measured it, and its start is still kept); null by hand
    why: Schema.NullOr(Schema.Literals(['timed', 'short', 'forgotten'])),
  },
  // The timer's start and the clock, epoch ms
  Running: { at: Schema.Finite, now: Schema.Finite },
})

const DoseEntryMessage = UiSchema.TaggedEnum({
  RestoredTimer: { at: Schema.NullOr(Schema.Finite), now: Schema.Finite },
  ClickedAmount: { amount: Schema.Finite },
  ClickedUndo: {},
  ToggledMore: {},
  UpdatedTyped: { typed: Schema.String },
  SubmittedTyped: {},
  ClickedStart: {},
  StartedTimer: { at: Schema.Finite },
  Ticked: { now: Schema.Finite },
  ClickedStop: {},
  StoppedTimer: { now: Schema.Finite },
  LostStart: {},
  SucceededWrite: {},
  FailedWrite: { reason: Schema.String },
  MovedFocus: { away: Schema.Boolean },
})
type H = Html.H<typeof DoseEntryMessage.Type>

const ofAction = { args: { action: InstantSchema } }

// The timer goes on from a page to the next: its start is in this browser, read once the page is live
const RestoreTimer = Command.make(
  'RestoreTimer',
  ofAction,
  Effect.fnUntraced(function* ({ action }) {
    const device = yield* Device
    return DoseEntryMessage.RestoredTimer({
      at: startOf(yield* device.read(timerKey(action))),
      now: yield* Clock.currentTimeMillis,
    })
  })
)

const StartTimer = Command.make(
  'StartTimer',
  ofAction,
  Effect.fnUntraced(function* ({ action }) {
    const device = yield* Device
    const at = yield* Clock.currentTimeMillis
    yield* device.write(timerKey(action), String(at))
    return DoseEntryMessage.StartedTimer({ at })
  })
)

const StopTimer = Command.make(
  'StopTimer',
  {},
  Effect.fnUntraced(function* () {
    return DoseEntryMessage.StoppedTimer({ now: yield* Clock.currentTimeMillis })
  })
)

// Once a duration is asked for, or what it measured is given up (NoteTimed, once it is written)
const ForgetTimer = Command.make(
  'ForgetTimer',
  ofAction,
  Effect.fnUntraced(function* ({ action }) {
    const device = yield* Device
    yield* device.write(timerKey(action), null)
    return Component.noop
  })
)

const seconds = Stream.tick('1 second').pipe(
  Stream.mapEffect(() => Clock.currentTimeMillis),
  Stream.map((now) => DoseEntryMessage.Ticked({ now }))
)

// Says when the start this entry counts from is gone: the page left before had its minutes written,
// and was answered once this one was drawn. A browser that keeps nothing never had one
const lostStart = (action: Instant) =>
  Stream.tick('1 second').pipe(
    Stream.mapEffect(() => Effect.flatMap(Device, (device) => device.read(timerKey(action)))),
    Stream.dropWhile((kept) => kept === null),
    Stream.filter((kept) => kept === null),
    Stream.map(() => DoseEntryMessage.LostStart())
  )

// The control a tap takes away leaves the focus to the one that comes in its place
const First = Html.ref('First', 'button')
const Undo = Html.ref('Undo', 'button')
const Stop = Html.ref('Stop', 'button')
const Field = Html.ref('Field', 'input')
const silent = () => Component.noop
const inPlace = { preventScroll: true }
const focusFirst = HtmlCommand.focus(First, silent, inPlace)
const focusUndo = HtmlCommand.focus(Undo, silent, inPlace)
const focusStop = HtmlCommand.focus(Stop, silent, inPlace)
// Brought into view: it may be under the edge of a phone
const focusField = HtmlCommand.focus(Field, silent)

// « … » opened by hand and still empty asks nothing: it goes with the day drawn
type Asked = Extract<typeof StageJson.Type, { readonly _tag: 'More' }>
const isEmpty = ({ why, typed }: Asked) => why === null && typed === ''
const askedDay = (stage: typeof StageJson.Type, today: string) =>
  stage._tag === 'More' && !isEmpty(stage) ? stage.day : today

const WHY = {
  timed: null,
  short: 'Moins d’une minute. Indique une durée en minutes.',
  forgotten: 'Plus de quatre heures. Indique une durée en minutes.',
} as const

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

const Running = (h: H, seconds: number) =>
  h.div
    .key('running')
    .class('dose-running')
    .children(
      h.span(
        Icon(h, 'timer', 22),
        h.time.attrs({ role: 'timer', 'aria-label': 'Temps écoulé' }).children(duration(seconds))
      ),
      h.button
        .ref(Stop)
        .attr('type', 'button')
        .class('primary')
        .on('click', DoseEntryMessage.ClickedStop())
        .children(Icon(h, 'square', 18), 'Terminer')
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

const Toggle = (h: H, unit: string, model: { readonly open: boolean; readonly pending: boolean }) =>
  h.button
    .attrs({
      type: 'button',
      'aria-expanded': `${model.open}`,
      'aria-disabled': held(model.pending),
      'aria-label': unit === 'min' ? 'Autre durée ou minuteur' : otherWords(unit),
    })
    .class('icon-button')
    .on('click', DoseEntryMessage.ToggledMore())
    .children(Icon(h, 'ellipsis', 18))

// The target first, or its short version on a hard day: the first of the two is the one to take
const Buttons = (
  h: H,
  { asked, ease }: DoseToday,
  model: { readonly open: boolean; readonly pending: boolean }
) => {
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

const More = (
  h: H,
  stage: Asked,
  options: { readonly unit: string; readonly today: string; readonly pending: boolean }
) => {
  const { unit, today, pending } = options
  const other = `${otherWords(unit)} (${unit})`
  const day = askedDay(stage, today)
  const why = stage.why === null ? null : WHY[stage.why]
  return h.div
    .key('more')
    .class('dose-commands')
    .children(
      why !== null && h.p.class('dose-hint').children(why),
      unit === 'min' &&
        h.button
          .attrs({ type: 'button', 'aria-disabled': held(pending) })
          .class('secondary')
          .on('click', DoseEntryMessage.ClickedStart())
          .children(Icon(h, 'play', 18), 'Démarrer le minuteur'),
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
    // The write under way, shown at once; null for its amount: taken back
    pending: Schema.NullOr(
      Schema.Struct({ day: Schema.String, amount: Schema.NullOr(Schema.Finite) })
    ),
    error: Schema.NullOr(Schema.String),
    // What was just done, for a screen reader; shown when it is about another day than the one drawn
    said: Schema.Struct({ words: Schema.String, shown: Schema.Boolean }),
    // The focus went elsewhere in the page: a late answer leaves it there
    away: Schema.Boolean,
  }),
  message: DoseEntryMessage,
  // Back starts it anew: a write is not under way any more, a timer is read again
  restore: false,
}).make({
  init: ($) =>
    $.set({
      stage: StageJson.Idle(),
      pending: null,
      error: null,
      said: { words: '', shown: false },
      away: false,
    }).run(
      ...($.props.dose.asked.unit === 'min' ? [RestoreTimer.make({ action: $.props.action })] : [])
    ),
  update: ($, message) => {
    const { goal, action, today, dose } = $.props
    const { stage, pending } = $.model
    const { unit } = dose.asked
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
      const settled = Command.match({
        onSuccess: () => DoseEntryMessage.SucceededWrite(),
        onFailure: (error: { readonly _tag: string; readonly message: string }) =>
          DoseEntryMessage.FailedWrite({ reason: failureOf(error) }),
      })
      const timed = amount !== null && over._tag === 'More' && over.why === 'timed'
      return $.evolve({ stage: over, pending: { day, amount }, error: null, said: silently }).run(
        timed
          ? NoteTimed.make(tick).pipe(settled, Command.afterRefetch(REFETCH_BUDGET))
          : TickAction.make(tick).pipe(settled, Command.afterRefetch(REFETCH_BUDGET)),
        // « Annuler » is there once today is noted, by this write or before
        amount === null || (day !== today && dose.amount === null) ? focusFirst : focusUndo
      )
    }
    return DoseEntryMessage.match(message, {
      RestoredTimer: ({ at, now }) =>
        at === null || stage._tag !== 'Idle'
          ? $.model
          : $.evolve({ stage: StageJson.Running({ at, now }) }),
      // One write at a time: a double tap never sends two
      ClickedAmount: ({ amount }) => (pending === null ? write(stage, asked, amount) : $.model),
      ClickedUndo: () => (pending === null ? write(stage, today, null) : $.model),
      ToggledMore: () => {
        if (pending !== null) {
          return $.model
        }
        return stage._tag === 'More'
          ? $.evolve({ stage: StageJson.Idle(), error: null, said: silently }).run(
              ...(stage.why === 'timed' ? [ForgetTimer.make({ action })] : []),
              // Under « Fait », the cross goes with the question it closes
              ...(dose.amount === null ? [] : [focusUndo])
            )
          : $.evolve({
              stage: StageJson.More({ day: today, typed: '', why: null }),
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
      ClickedStart: () => (pending === null ? $.run(StartTimer.make({ action })) : $.model),
      StartedTimer: ({ at }) =>
        $.evolve({
          stage: StageJson.Running({ at, now: at }),
          error: null,
          said: { words: 'Minuteur démarré.', shown: false },
        }).run(focusStop),
      Ticked: ({ now }) =>
        stage._tag === 'Running' ? $.evolve({ stage: { ...stage, now } }) : $.model,
      ClickedStop: () => $.run(StopTimer.make()),
      StoppedTimer: ({ now }) => {
        if (stage._tag !== 'Running') {
          return $.model
        }
        const end = stopped(stage.at, now)
        return end.kind === 'timed'
          ? write(
              StageJson.More({ day: end.day, typed: fieldNumber(end.minutes), why: 'timed' }),
              end.day,
              end.minutes
            )
          : $.evolve({
              stage: StageJson.More({ day: end.day, typed: '', why: end.kind }),
              said: { words: WHY[end.kind], shown: false },
            }).run(ForgetTimer.make({ action }), focusField)
      },
      SucceededWrite: () => {
        if (pending === null) {
          return $.model
        }
        const { day, amount } = pending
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
        const asking = stage._tag === 'More' && !isEmpty(stage) && amount === null
        return $.evolve({ stage: asking ? stage : StageJson.Idle(), pending: null, said })
      },
      // The way back to where it was asked from, what was measured or typed still there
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
      LostStart: () => (stage._tag === 'Running' ? $.evolve({ stage: StageJson.Idle() }) : $.model),
      MovedFocus: ({ away }) => $.evolve({ away }),
    })
  },
  subscriptions: ({ model, props }) => [
    model.stage._tag === 'Running' && Subscription.make('seconds', seconds),
    model.stage._tag === 'Running' && Subscription.make('start', props.action, lostStart),
  ],
  view: (h, model) => {
    const { dose, today, text, detail, href } = h.props
    const { stage, said } = model
    const pending = model.pending !== null
    const writing = model.pending?.day === today ? model.pending : null
    const amount = writing === null ? dose.amount : writing.amount
    const state =
      writing === null || amount === null ? dose.state : (reachedBy(dose.asked, amount) ?? 'open')
    const words = actionWords(text, dose.asked)
    // Today noted meanwhile from its row of days: what the timer asks and what was typed stay
    const asks = stage._tag === 'More' && writing === null && (amount === null || !isEmpty(stage))
    const now = () => {
      if (stage._tag === 'Running') {
        return [Running(h, Math.max(0, stage.now - stage.at) / 1000)]
      }
      return [
        ...(amount === null
          ? [
              dose.ease !== null && h.p.key('ease').class('dose-hint').children(dose.ease),
              Buttons(h, dose, { open: stage._tag === 'More', pending }),
            ]
          : [Noted(h, { state, amount, asked: dose.asked, pending, asks })]),
        asks && More(h, stage, { unit: dose.asked.unit, today, pending }),
      ]
    }
    return h.div
      .class('dose-today')
      .attrs({ role: 'group', 'aria-label': words })
      .on('focusin', () => DoseEntryMessage.MovedFocus({ away: false }))
      .on('focusout', ({ within }) => DoseEntryMessage.MovedFocus({ away: !within }))
      .children(
        Name(h, { words, detail, href }),
        ...now(),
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

export const DoseEntry = DoseEntryNoDeps.pipe(
  Component.provide(Layer.mergeAll(TickAction.layer, NoteTimed.layerForgetting))
)
