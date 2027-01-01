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
import { failureOf } from '../rpc.ts'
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
//
// What the row says of today is the last thing it knows:
// - its own write from the tap on, one at a time (a double tap is one), and once it is answered until
//   the day is read again;
// - refused or never answered, what it said before, and why, until the next tap or a reading that
//   changes it: one that reads what was asked is its answer;
// - what is read, whoever wrote it: another device, its row of days, « Dis-moi », Claude. A write's end
//   has the day read anew, so a reading that comes after it began after it; late or cut, it changes
//   nothing;
// - the next day, once it is read. A write on its way is for its own day, and so is what is typed.
// What is typed stays until an amount of its day is written here, that very one is read, or it is closed
// by hand. Erased, its field stays to be typed in again, for the same day until the day turns; it asks
// nothing meanwhile: « Fait » is for today. The focus goes from what is gone to what takes its place. The
// row of days, the count and the lantern say the last reading: the row is ahead of them from its own write
// to the next one, no longer.

const StageJson = UiSchema.TaggedEnum({
  Idle: {},
  // « … » is open; the day it is for once something is typed in it, null until then: the day drawn
  More: { day: Schema.NullOr(Schema.String), typed: Schema.String },
})

// So much of a day; null: nothing
const DayAmountJson = Schema.Struct({ day: Schema.String, amount: Schema.NullOr(Schema.Finite) })
type DayAmount = typeof DayAmountJson.Type

// A place of the row: what goes once the day is noted or taken back, or the question; null: neither
const PlaceJson = Schema.NullOr(Schema.Literals(['day', 'question']))

const DoseEntryMessage = UiSchema.TaggedEnum({
  ClickedAmount: { amount: Schema.Finite },
  ClickedUndo: {},
  ToggledMore: {},
  UpdatedTyped: { typed: Schema.String },
  SubmittedTyped: {},
  SucceededWrite: {},
  FailedWrite: { reason: Schema.String },
  MovedFocus: { to: PlaceJson },
  FoundSession: { left: Schema.NullOr(LeftJson) },
  // The day read again; was: as it was read before
  SawDay: { was: DayAmountJson },
  Settled: {},
})
type H = Html.H<typeof DoseEntryMessage.Type>

// The second of a double tap is over by then: 300 ms at most from one to the other, as phones count
// them, and the time to press
const Settle = Command.make('Settle', {}, () =>
  Effect.as(Effect.sleep('400 millis'), DoseEntryMessage.Settled())
)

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

type Stage = typeof StageJson.Type
type Asked = Extract<Stage, { readonly _tag: 'More' }>
// « … » with nothing in it asks nothing: what is written is for the day drawn
const askedDay = (stage: Stage, today: string) =>
  stage._tag === 'More' && stage.typed !== '' ? (stage.day ?? today) : today
// Never typed in, it folds once the day drawn is noted. Typed in, it stays, for its own day, though it is
// erased: another amount may come
const isBegun = (stage: Stage): stage is Asked => stage._tag === 'More' && stage.day !== null
const isAsking = (stage: Stage, amount: number | null): stage is Asked =>
  stage._tag === 'More' && (amount === null || isBegun(stage))
// The day holds the very amount a question asks for
const isAnswered = (stage: Stage, { day, amount }: DayAmount) =>
  stage._tag === 'More' &&
  stage.day === day &&
  Result.getOrUndefined(amountTyped(stage.typed, '')) === amount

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
    .on('focusin', DoseEntryMessage.MovedFocus({ to: 'day' }))
    .on('focusout', DoseEntryMessage.MovedFocus({ to: null }))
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
    .on('focusin', DoseEntryMessage.MovedFocus({ to: 'day' }))
    .on('focusout', DoseEntryMessage.MovedFocus({ to: null }))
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
  const day = stage.day ?? today
  return h.div
    .key('more')
    .class('dose-commands')
    .on('focusin', DoseEntryMessage.MovedFocus({ to: 'question' }))
    .on('focusout', DoseEntryMessage.MovedFocus({ to: null }))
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
    // The write under way, shown at once; null for its amount: taken back
    pending: Schema.NullOr(DayAmountJson),
    // Where a write or the cross was tapped a moment ago: the second of a double tap may come
    tapped: PlaceJson,
    // Today's amount as it was written here, until the day is read again
    written: Schema.NullOr(Schema.Struct({ amount: Schema.NullOr(Schema.Finite) })),
    error: Schema.NullOr(Schema.String),
    // What was just done, for a screen reader; shown when it is about another day than the one drawn
    said: Schema.Struct({ words: Schema.String, shown: Schema.Boolean }),
    // Where it is, null for anywhere else, where a late answer or a reading leaves it
    focus: PlaceJson,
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
      tapped: null,
      written: null,
      error: null,
      said: { words: '', shown: false },
      focus: null,
      left: null,
    }),
  update: ($, message) => {
    const { goal, action, today, dose } = $.props
    const { stage, pending, tapped, written, focus } = $.model
    const { unit } = dose.asked
    // What the row says of today, but for a write on its way
    const { amount: known } = written ?? dose
    const silently = { words: '', shown: false }
    const asked = askedDay(stage, today)
    // One write at a time, and a double tap is one: its second falls on what takes the place of the first,
    // as « Annuler » over the end of « Court », or over the cross
    const isHeld = pending !== null || tapped !== null
    // The day's amount, or null to take it back. The stage stays under it, for the case it is refused
    const write = (day: string, amount: number | null, place: 'day' | 'question') => {
      const tick = {
        id: goal,
        action,
        day,
        done: amount !== null,
        ...(amount === null ? {} : { amount }),
      }
      return $.evolve({
        pending: { day, amount },
        tapped: place,
        error: null,
        said: silently,
      }).run(
        Settle.make(),
        TickAction.make(tick).pipe(
          Command.match({
            onSuccess: () => DoseEntryMessage.SucceededWrite(),
            onFailure: (error) => DoseEntryMessage.FailedWrite({ reason: failureOf(error) }),
          })
        ),
        // « Annuler » is there once today is noted, by this write or before
        amount === null || (day !== today && known === null) ? focusFirst : focusUndo
      )
    }
    // The focus goes from what is gone to « Annuler », or to the first button. next, amount: what the row
    // says now; isTurned: « Annuler » took the place of the buttons, or they of it
    const refocused = (next: Stage, amount: number | null, isTurned: boolean) => {
      const asks = isAsking(next, amount)
      // Under an amount, a question goes with its cross
      const isGone = focus === 'question' ? !asks : isTurned || (amount !== null && !asks)
      return focus !== null && isGone ? [amount === null ? focusFirst : focusUndo] : []
    }
    // What was asked is written
    const answered = ({ day, amount }: DayAmount) => {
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
      // The question it answers goes; what is typed stays once today is taken back
      const isOver = asked === day && (amount !== null || !isBegun(stage))
      const next = isOver ? StageJson.Idle() : stage
      const kept = day === today ? { amount } : written
      // One about another day stays in view while it is written
      return $.evolve({ stage: next, pending: null, written: kept, said }).run(
        ...refocused(next, (kept ?? dose).amount, false)
      )
    }
    return DoseEntryMessage.match(message, {
      ClickedAmount: ({ amount }) => (isHeld ? $.model : write(asked, amount, 'day')),
      ClickedUndo: () => (isHeld ? $.model : write(today, null, 'day')),
      ToggledMore: () => {
        if (isHeld) {
          return $.model
        }
        return stage._tag === 'More'
          ? $.evolve({
              stage: StageJson.Idle(),
              tapped: known === null ? null : 'day',
              error: null,
              said: silently,
            }).run(
              // Under « Fait », the cross goes with the question it closes: « Annuler » takes its place
              ...(known === null ? [] : [Settle.make(), focusUndo])
            )
          : $.evolve({
              stage: StageJson.More({ day: null, typed: '' }),
              error: null,
              said: silently,
            })
      },
      UpdatedTyped: ({ typed }) =>
        stage._tag === 'More'
          ? $.evolve({ stage: { ...stage, day: stage.day ?? today, typed } })
          : $.model,
      SubmittedTyped: () => {
        if (stage._tag !== 'More' || isHeld) {
          return $.model
        }
        return Result.match(amountTyped(stage.typed, otherWords(unit)), {
          onFailure: (error) => $.evolve({ error }),
          onSuccess: (amount) => write(asked, amount, 'question'),
        })
      },
      SucceededWrite: () => (pending === null ? $.model : answered(pending)),
      // The way back to where it was asked from, what was typed still there
      FailedWrite: ({ reason }) => {
        // Read so while it was on its way: its answer alone was lost
        if (pending?.day === today && pending.amount === known) {
          return answered(pending)
        }
        const refused = $.evolve({ pending: null, error: reason })
        if (focus === null) {
          return refused
        }
        if (pending?.amount === null) {
          return refused.run(focusUndo)
        }
        return refused.run(stage._tag === 'More' ? focusField : focusFirst)
      },
      Settled: () => $.evolve({ tapped: null }),
      MovedFocus: ({ to }) => $.evolve({ focus: to }),
      FoundSession: ({ left }) => $.evolve({ left }),
      SawDay: ({ was }) => {
        // A write on its way stays over what is read
        const shownOf = (read: DayAmount) => (pending?.day === read.day ? pending : read).amount
        const before = shownOf({ ...was, ...written })
        const now = shownOf({ day: today, amount: dose.amount })
        if (was.day === today && before === now) {
          return $.evolve({ written: null })
        }
        // Left empty, it goes with the day that turns
        const isLeft = was.day !== today && stage._tag === 'More' && stage.typed === ''
        const turned = isLeft ? { ...stage, day: null } : stage
        const next = isAnswered(stage, { day: today, amount: now }) ? StageJson.Idle() : turned
        return $.evolve({ stage: next, written: null, error: null, said: silently }).run(
          ...refocused(next, now, (before === null) !== (now === null))
        )
      },
    })
  },
  onPropsChange: (_props, { today, dose }) =>
    DoseEntryMessage.SawDay({ was: { day: today, amount: dose.amount } }),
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
    const asks = !isWriting && isAsking(stage, amount)
    return h.div
      .class('dose-today')
      .attrs({
        role: 'group',
        'aria-label': words,
        // Its question gone, the page takes no tap until a double one is over (styles/dose.css)
        'data-settling': model.tapped === 'question' ? '' : undefined,
      })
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
