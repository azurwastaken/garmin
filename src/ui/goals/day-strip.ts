import { Array as Arr, Option, Result, Schema, String as Str, pipe } from 'effect'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import { dayLetter, longDay, shortDate, spanWords, withYear } from '../../format.ts'
import { isDone, reachedBy } from '../../goals/adherence.ts'
import type { ShownDay } from '../../goals/adherence.ts'
import { amountTyped, amountWords } from '../../goals/goal.ts'
import type { Dose } from '../../goals/goal.ts'
import { fieldNumber } from '../../numbers.ts'
import { Icon } from '../kit/icons.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { TickAction } from './commands.ts'
import { DayDot } from './day-dot.ts'
import { ErrorLine, held } from './parts.ts'
import { notedSaid, otherWords, replacedWords, STATE_WORDS } from './words.ts'

// Seven days of an action as marks, each put right with a tap: ticked at once without a dose, else its
// amount asked under the row. Days read from the data, or before the action, are only said.

const DayStripMessage = UiSchema.TaggedEnum({
  ClickedDay: { day: Schema.String },
  ClickedClose: {},
  ClickedAmount: { amount: Schema.Finite },
  UpdatedTyped: { typed: Schema.String },
  SubmittedTyped: {},
  ClickedRemove: {},
  SucceededWrite: {},
  FailedWrite: { reason: Schema.String },
})
type H = Html.H<typeof DayStripMessage.Type>

const Day = Html.ref('Day', 'button')
const Close = Html.ref('Close', 'button')
const Panel = Html.ref('Panel', 'div')
const silent = () => Component.noop
const inPlace = { preventScroll: true }
const focusDay = (day: string) => HtmlCommand.focus(Day.at(day), silent, inPlace)
// The panel opens under the row, where a phone's edge may hide it
const enterPanel = [
  HtmlCommand.focus(Close, silent, inPlace),
  HtmlCommand.scrollIntoView(Panel, silent, { block: 'nearest' }),
]

// What is said of a day: its date, then what
const DayWordsJson = Schema.Struct({ day: Schema.String, words: Schema.String })
type DayWords = typeof DayWordsJson.Type

const saidOf = ({ day, words }: DayWords, today: string) =>
  `${withYear(shortDate, day, today)}. ${words}`

// The day whose amount is asked: what it asked then, what was noted, and the field over it
interface Opened {
  readonly day: string
  readonly dose: Dose
  readonly amount: number | null
  readonly field: string
}

// The days that can be noted by hand: from a first one on, none when they are read from the data
interface Noted {
  readonly days: ReadonlyArray<ShownDay>
  readonly since: string | null
}
const isNoted = (since: string | null, day: string) => since !== null && day >= since

// None once its action has begun again after it
const openedOf = (
  { days, since }: Noted,
  open: { readonly day: string; readonly typed: string | null } | null
): Opened | null =>
  pipe(
    Arr.findFirst(days, ({ day }) => day === open?.day && isNoted(since, day)),
    Option.flatMap(({ day, dose, amount }) =>
      Option.map(Option.fromNullOr(dose), (asked) => ({
        day,
        dose: asked,
        amount,
        field: open?.typed ?? fieldNumber(amount),
      }))
    ),
    Option.getOrNull
  )

const Cell = (
  h: H,
  { day, state, dose }: ShownDay,
  options: {
    readonly today: string
    readonly noted: boolean
    readonly opened: boolean
    // The day under write, one at a time
    readonly writing: string | null
  }
) => {
  const { today, noted, opened, writing } = options
  const name = `${withYear(longDay, day, today)}, ${STATE_WORDS[state]}`
  const marks = [
    h.span.key('letter').attr('aria-hidden', 'true').children(dayLetter(day)),
    DayDot(h, state),
  ]
  return h.li
    .key(day)
    .attrs({
      'aria-current': day === today ? 'date' : undefined,
      'aria-busy': day === writing ? 'true' : undefined,
    })
    .children(
      noted
        ? h.button
            .ref(Day.at(day))
            .attrs({
              type: 'button',
              'aria-label': name,
              // One without a dose is written by the tap, the other by its panel
              ...(dose === null
                ? { 'aria-disabled': held(writing !== null) }
                : { 'aria-expanded': `${opened}` }),
            })
            .on('click', DayStripMessage.ClickedDay({ day }))
            .children(marks)
        : [...marks, h.span.key('name').class('sr-only').children(name)]
    )
}

const Entry = (
  h: H,
  { day, dose, amount, field }: Opened,
  options: {
    readonly today: string
    // The day under write, one at a time
    readonly writing: string | null
    readonly error: string | null
  }
) => {
  const { today, writing, error } = options
  const pending = writing !== null
  const { unit } = dose
  const button = (word: string, value: number) =>
    h.button
      .attrs({ type: 'button', 'aria-disabled': held(pending) })
      .on('click', DayStripMessage.ClickedAmount({ amount: value }))
      .children(`${word} (${amountWords(value, unit)})`)
  return h.div
    .key(`panel ${day}`)
    .ref(Panel)
    .class('dose-date')
    .attrs({ role: 'group', 'aria-label': `Saisie du ${withYear(shortDate, day, today)}` })
    .children(
      h.div.class('dose-section-head').children(
        h.strong(Str.capitalize(withYear(longDay, day, today))),
        h.button
          .ref(Close)
          .attrs({ type: 'button', 'aria-label': 'Fermer la saisie' })
          .class('icon-button')
          .on('click', DayStripMessage.ClickedClose())
          .children(Icon(h, 'x', 18))
      ),
      h.p.class('dose-text').children(replacedWords(amount, unit)),
      h.div
        .class('dose-controls')
        .children(
          button('Fait', dose.target).class('primary'),
          button('Court', dose.short).class('secondary')
        ),
      h.form
        .class('dose-pair')
        .on('submit', DayStripMessage.SubmittedTyped())
        .children(
          h.label.class('dose-field').children(
            `${otherWords(unit)} (${unit})`,
            h.input
              .attrs({ type: 'text', inputmode: 'decimal', autocomplete: 'off' })
              .value(field)
              .attr('readonly', writing === day ? '' : undefined)
              .on('input', ({ value }) => DayStripMessage.UpdatedTyped({ typed: value }))
          ),
          h.button
            .attrs({ type: 'submit', 'aria-disabled': held(pending) })
            .class('secondary')
            .children('Noter')
        ),
      amount !== null &&
        h.button
          .attrs({ type: 'button', 'aria-disabled': held(pending) })
          .class('link')
          .on('click', DayStripMessage.ClickedRemove())
          .children('Retirer cette saisie'),
      ErrorLine(h, error)
    )
}

const DayStripNoDeps = Html.component({
  name: 'DayStrip',
  props: Schema.Struct({
    goal: InstantSchema,
    action: InstantSchema,
    // Seven, the oldest first
    days: Json<ReadonlyArray<ShownDay>>(),
    today: Schema.String,
    // The first day that can be noted by hand; null: read from the data
    since: Schema.NullOr(Schema.String),
  }),
  model: Schema.Struct({
    // The day whose amount is asked, and what was typed for it: null until then
    open: Schema.NullOr(Schema.Struct({ day: Schema.String, typed: Schema.NullOr(Schema.String) })),
    // The day under write, and what to say of it once it is
    pending: Schema.NullOr(DayWordsJson),
    error: Schema.NullOr(DayWordsJson),
    said: Schema.String,
  }),
  message: DayStripMessage,
  // Back never brings a write in flight, nor an entry half made
  restore: false,
}).make({
  init: () => ({ open: null, pending: null, error: null, said: '' }),
  update: ($, message) => {
    const { goal, action, days, today } = $.props
    const { open, pending } = $.model
    const opened = openedOf($.props, open)
    // One write at a time; amount null: ticked whole, or not done
    const write = (day: string, done: boolean, amount: number | null, words: string) =>
      pending === null
        ? $.evolve({ pending: { day, words }, error: null, said: '' }).run(
            TickAction.make({
              id: goal,
              action,
              day,
              done,
              ...(amount === null ? {} : { amount }),
            }).pipe(
              Command.match({
                onSuccess: () => DayStripMessage.SucceededWrite(),
                onFailure: (error) => DayStripMessage.FailedWrite({ reason: failureOf(error) }),
              }),
              Command.afterRefetch(REFETCH_BUDGET)
            )
          )
        : $.model
    const note = ({ day, dose }: Opened, amount: number) =>
      write(day, true, amount, notedSaid(reachedBy(dose, amount) ?? 'open', amount, dose.unit))
    return DayStripMessage.match(message, {
      ClickedDay: ({ day }) => {
        const shown = Arr.findFirst(days, (one) => one.day === day)
        if (Option.isNone(shown)) {
          return $.model
        }
        const { dose, state } = shown.value
        if (dose === null) {
          return isDone(state)
            ? write(day, false, null, 'Coche retirée.')
            : write(day, true, null, 'Fait.')
        }
        return open?.day === day
          ? $.evolve({ open: null, error: null })
          : $.evolve({ open: { day, typed: null }, error: null, said: '' }).run(...enterPanel)
      },
      ClickedClose: () =>
        open === null ? $.model : $.evolve({ open: null, error: null }).run(focusDay(open.day)),
      ClickedAmount: ({ amount }) => (opened === null ? $.model : note(opened, amount)),
      UpdatedTyped: ({ typed }) =>
        open === null ? $.model : $.evolve({ open: { ...open, typed } }),
      SubmittedTyped: () =>
        opened === null
          ? $.model
          : Result.match(amountTyped(opened.field, otherWords(opened.dose.unit)), {
              onFailure: (words) => $.evolve({ error: { day: opened.day, words } }),
              onSuccess: (amount) => note(opened, amount),
            }),
      ClickedRemove: () =>
        opened === null ? $.model : write(opened.day, false, null, 'Saisie retirée.'),
      SucceededWrite: () => {
        if (pending === null) {
          return $.model
        }
        const said = saidOf(pending, today)
        // Closed, or another day opened meanwhile: the focus stays where it went
        return open?.day === pending.day
          ? $.evolve({ open: null, pending: null, said }).run(focusDay(pending.day))
          : $.evolve({ pending: null, said })
      },
      FailedWrite: ({ reason }) =>
        pending === null
          ? $.model
          : $.evolve({ pending: null, error: { day: pending.day, words: reason } }),
    })
  },
  view: (h, model) => {
    const { days, today, since } = h.props
    const opened = openedOf(h.props, model.open)
    const writing = model.pending?.day ?? null
    const { error } = model
    const inPanel = error !== null && error.day === opened?.day
    const edge = (day: Option.Option<ShownDay>) =>
      Option.match(day, { onNone: () => today, onSome: (one) => one.day })
    return h.div.children(
      h.ol
        .key('days')
        .class('dose-week')
        .attr(
          'aria-label',
          Str.capitalize(spanWords(shortDate, edge(Arr.head(days)), edge(Arr.last(days)), today))
        )
        .children(
          Arr.map(days, (day) =>
            Cell(h, day, {
              today,
              noted: isNoted(since, day.day),
              opened: day.day === opened?.day,
              writing,
            })
          )
        ),
      opened !== null && Entry(h, opened, { today, writing, error: inPanel ? error.words : null }),
      ErrorLine(h, error === null || inPanel ? null : saidOf(error, today)),
      h.p.key('said').class('sr-only').attr('role', 'status').children(model.said)
    )
  },
})

export const DayStrip = DayStripNoDeps.pipe(Component.provide(TickAction.layer))
