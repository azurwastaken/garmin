import { Array as Arr, Option, Result, Schema, String as Str } from 'effect'
import { Component, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { dayWords, fmt, longDay, nearDay, shortDate, withYear } from '../../format.ts'
import { reachedBy } from '../../goals/adherence.ts'
import type { DayState } from '../../goals/adherence.ts'
import { amountTyped, amountWords, SKIP_WORDS, SkipReasonJson } from '../../goals/goal.ts'
import type { Dose } from '../../goals/goal.ts'
import { fieldNumber, typedNumber } from '../../numbers.ts'
import { GoalLogJson, GoalValueJson, logDraft, valueDraft } from '../../say/goals.ts'
import type { GoalLogDraft, GoalValueDraft } from '../../say/goals.ts'
import type { Draft } from '../../say/said.ts'
import { DayDot } from '../goals/day-dot.ts'
import { ErrorLine } from '../goals/parts.ts'
import { measureFieldWords, replacedWords, withUnit } from '../goals/words.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'

import type { Kept } from './commands.ts'

// A goal's draft in « Dis-moi »: its words, and the correction that takes their place until it is
// validated or given up. What cannot be is refused there by the rules that made the draft.

const GoalDraftJson = Schema.Union([GoalLogJson, GoalValueJson])
type GoalDraft = GoalLogDraft | GoalValueDraft

export const isGoal = (draft: Draft): draft is GoalDraft =>
  draft.kind === 'goal_log' || draft.kind === 'goal_value'

const entryOf = ({ goal, action = '' }: { readonly goal: string; readonly action?: string }) =>
  `${goal} ${action}`

// Why a draft cannot be kept after these: a second entry of its day would write over the first
export const secondOf = (draft: Draft, first: ReadonlyArray<Draft | Kept>) =>
  isGoal(draft) &&
  Arr.some(
    first,
    (one) => 'goal' in one && one.day === draft.day && entryOf(one) === entryOf(draft)
  )
    ? 'Un jour n’a qu’une saisie.'
    : null

export const goalKind = (draft: GoalDraft) => {
  if (draft.kind === 'goal_value') {
    return 'Objectif · Résultat'
  }
  if (!draft.said.done) {
    return 'Objectif · Absence'
  }
  return draft.dose === null ? 'Objectif · Action' : 'Objectif · Séance'
}

// What a draft says: when, what was done, and what that makes, under its mark
interface GoalWords {
  readonly when: string
  readonly what: string
  readonly mark: { readonly dot: DayState } | { readonly icon: IconName }
  readonly line: string
  // What keeping the draft writes over
  readonly warning: string | null
}

// What the draft's own day holds already, whichever day it was corrected to
const notedOn = <A extends { readonly day: string }>(draft: {
  readonly day: string
  readonly noted: ReadonlyArray<A>
}): A | null => Option.getOrNull(Arr.findFirst(draft.noted, ({ day }) => day === draft.day))

// « Hier · 23 décembre », « Samedi 19 décembre »
const dateWords = (day: string, today: string) => {
  const near = nearDay(day, today)
  return Str.capitalize(
    near === null ? withYear(longDay, day, today) : `${near} · ${withYear(shortDate, day, today)}`
  )
}

const warningWords = (draft: GoalLogDraft) => {
  const noted = notedOn(draft)
  if (noted === null) {
    return null
  }
  const { amount } = noted
  const { dose, said } = draft
  const isCounted = amount !== null && dose !== null
  if (!said.done) {
    return `Tu as noté ${isCounted ? amountWords(amount, dose.unit) : 'cette action'} ce jour-là. Cette absence remplace cette saisie.`
  }
  return isCounted ? replacedWords(amount, dose.unit) : 'Déjà noté ce jour-là.'
}

const REACHED = {
  kept: () => 'Cible atteinte.',
  saved: () => 'Sauvé · La séance compte pour la régularité.',
  open: ({ short, unit }: Dose) => `Sous le minimum de ${amountWords(short, unit)}.`,
}

// A session when it has a dose, as goalKind says it
const skippedWords = ({ dose }: GoalLogDraft) => (dose === null ? 'Action sautée' : 'Séance sautée')

const logWords = (draft: GoalLogDraft, today: string): GoalWords => {
  const { text, cue, day, dose, said } = draft
  const warning = warningWords(draft)
  if (!said.done || dose === null) {
    return {
      when: dateWords(day, today),
      what: text,
      warning,
      ...(said.done
        ? { mark: { dot: 'kept' }, line: 'Fait' }
        : {
            mark: { icon: 'skip-forward' },
            line: `${skippedWords(draft)} · ${SKIP_WORDS[said.why]}`,
          }),
    }
  }
  const amount = said.amount ?? dose.target
  const dot = reachedBy(dose, amount) ?? 'open'
  return {
    when: `${Str.capitalize(dayWords(day, today))} · ${Str.capitalize(cue)}`,
    what: `${text} · ${amountWords(amount, dose.unit)} sur ${fmt(dose.target, 2)}`,
    mark: { dot },
    line: REACHED[dot](dose),
    warning,
  }
}

const valueWords = (draft: GoalValueDraft, today: string): GoalWords => {
  const { label, unit, target, day, value } = draft
  const noted = notedOn(draft)
  // One a day, the oldest first
  const last = Option.getOrNull(Arr.last(draft.noted))
  const before = noted === null ? '' : `Tu as noté ${withUnit(noted.value, unit)} ce jour-là. `
  return {
    when: Str.capitalize(dayWords(day, today)),
    what: `${label} · ${withUnit(value, unit)} sur ${fmt(target, 2)}`,
    mark: { icon: 'gauge' },
    // A first number, or one of a day before the last, takes the place of none
    line:
      noted !== null || (last !== null && last.day < day)
        ? `${before}Ce nombre remplace le précédent.`
        : `${measureFieldWords(draft)}.`,
    warning: null,
  }
}

export const GoalMain = <M>(h: Html.H<M>, draft: GoalDraft, today: string) => {
  const { when, what, mark, line, warning } =
    draft.kind === 'goal_log' ? logWords(draft, today) : valueWords(draft, today)
  return h.div
    .class('draft-main')
    .children(
      h.p(draft.title),
      h.small(when),
      h.strong.class('draft-amount').children(what),
      h.div
        .class('draft-hint')
        .children('dot' in mark ? DayDot(h, mark.dot) : Icon(h, mark.icon, 20), h.span(line)),
      warning !== null && h.small(warning)
    )
}

// --- Its correction

const TypedJson = Schema.Struct({
  amount: Schema.String,
  day: Schema.String,
  why: Schema.NullOr(SkipReasonJson),
})
type Typed = typeof TypedJson.Type

const typedOf = (draft: GoalDraft): Typed => {
  if (draft.kind === 'goal_value') {
    return { amount: fieldNumber(draft.value), day: draft.day, why: null }
  }
  const { day, said } = draft
  return said.done
    ? { amount: fieldNumber(said.amount ?? null), day, why: null }
    : { amount: '', day, why: said.why }
}

const amountLabel = ({ unit }: Dose) => (unit === 'min' ? 'Durée' : 'Quantité')

// The dose of the day typed: an action may have had none then
const doseOn = ({ days, dose }: GoalLogDraft, day: string) =>
  Option.match(
    Arr.findFirst(days, (one) => one.day === day),
    { onNone: () => dose, onSome: (one) => one.dose }
  )

// What a correction asks before the day: a number, or none, and then the action is named
const askedOf = (
  draft: GoalDraft,
  day: string
): { readonly number: string } | { readonly name: string } => {
  if (draft.kind === 'goal_value') {
    return { number: measureFieldWords(draft) }
  }
  if (!draft.said.done) {
    return { name: `${draft.text} · ${skippedWords(draft)}` }
  }
  const dose = doseOn(draft, day)
  return dose === null
    ? { name: `${draft.text} · Fait` }
    : { number: `${amountLabel(dose)} (${dose.unit})` }
}

const correctedBy = (
  draft: GoalDraft,
  { amount, day, why }: Typed,
  today: string
): Result.Result<GoalDraft, string> => {
  if (draft.kind === 'goal_value') {
    const value = typedNumber(amount)
    return value === null
      ? Result.fail('Écris un nombre : 71,5.')
      : valueDraft(draft, { day, value }, today)
  }
  const { done } = draft.said
  const dose = done ? doseOn(draft, day) : null
  return Result.flatMap(
    dose === null ? Result.succeed(null) : amountTyped(amount, amountLabel(dose)),
    (noted) => logDraft(draft, { day, done, amount: noted, why }, today)
  )
}

const CorrectionMessage = UiSchema.TaggedEnum({
  ChangedTyped: { typed: TypedJson },
  SubmittedCorrection: {},
  ClickedCancel: {},
})

const Amount = Html.ref('Amount', 'input')
const Day = Html.ref('Day', 'input')

export const Correction = Html.component({
  name: 'Correction',
  props: Schema.Struct({ draft: GoalDraftJson, today: Schema.String }),
  model: Schema.Struct({ typed: TypedJson, error: Schema.NullOr(Schema.String) }),
  message: CorrectionMessage,
  events: UiSchema.TaggedEnum({ Corrected: { draft: GoalDraftJson }, Closed: {} }),
  restore: false,
}).make({
  init: ($) => {
    const { draft } = $.props
    const first = 'number' in askedOf(draft, draft.day) ? Amount : Day
    return $.set({ typed: typedOf(draft), error: null }).run(
      HtmlCommand.focus(first, () => Component.noop)
    )
  },
  update: {
    ChangedTyped: ($, { typed }) => $.evolve({ typed }),
    SubmittedCorrection: ($) =>
      Result.match(correctedBy($.props.draft, $.model.typed, $.props.today), {
        onFailure: (error) => $.evolve({ error }),
        onSuccess: (draft) => $.emit({ _tag: 'Corrected', draft }),
      }),
    ClickedCancel: ($) => $.emit({ _tag: 'Closed' }),
  },
  view: (h, { typed, error }) => {
    const { draft, today } = h.props
    // An action's days are read no further back
    const from = draft.kind === 'goal_log' ? draft.days[0]?.day : undefined
    const asked = askedOf(draft, typed.day)
    const changed = (over: Partial<Typed>) =>
      CorrectionMessage.ChangedTyped({ typed: { ...typed, ...over } })
    return h.form
      .class('draft-edit')
      .on('submit', CorrectionMessage.SubmittedCorrection())
      .children(
        'name' in asked
          ? h.strong(asked.name)
          : h.label.class('dose-field').children(
              asked.number,
              h.input
                .ref(Amount)
                .attrs({ type: 'text', inputmode: 'decimal', autocomplete: 'off' })
                .value(typed.amount)
                .on('input', ({ value }) => changed({ amount: value }))
            ),
        h.label.class('dose-field').children(
          'Jour',
          h.input
            .ref(Day)
            .attrs({ type: 'date', min: from, max: today, required: '' })
            .value(typed.day)
            .on('input', ({ value }) => changed({ day: value }))
        ),
        typed.why !== null &&
          h.label.class('dose-field').children(
            'Raison',
            h.select
              .value(typed.why)
              .on('change', ({ value }) => {
                const found = Arr.findFirst(SkipReasonJson.literals, (why) => why === value)
                return Option.isSome(found) ? changed({ why: found.value }) : undefined
              })
              .children(
                Arr.map(SkipReasonJson.literals, (why) =>
                  h.option.key(why).attr('value', why).children(SKIP_WORDS[why])
                )
              )
          ),
        ErrorLine(h, error),
        h.div
          .class('draft-actions')
          .children(
            h.button.attr('type', 'submit').class('primary').children('Valider la correction'),
            h.button
              .attr('type', 'button')
              .class('link')
              .on('click', CorrectionMessage.ClickedCancel())
              .children('Annuler')
          )
      )
  },
})
