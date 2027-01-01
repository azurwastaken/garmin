import { Array as Arr, Option, String as Str } from 'effect'
import type { Html } from 'effect/ui/html'

import { addDays, mondayOf } from '../../days.ts'
import { dayLabel, spanWords, unbroken } from '../../format.ts'
import { isDone, weeksOf } from '../../goals/adherence.ts'
import type {
  ActionAdherence,
  DoseAdvice,
  Series,
  ShownDay,
  ShownState,
  ShownWeek,
  Volume,
} from '../../goals/adherence.ts'
import { doseOf, meets } from '../../goals/goal.ts'
import type { Dose } from '../../goals/goal.ts'
import type { Nudge } from '../../goals/nudge.ts'
import type { GoalView } from '../../goals/plans.ts'
import { TickControl } from '../day/tick.ts'
import { Icon } from '../kit/icons.ts'

import { DayDot } from './day-dot.ts'
import { DayStrip } from './day-strip.ts'
import { DoseEntry } from './dose-entry.ts'
import { ActionNudge, nudgeAbout } from './nudge.ts'
import { ErrorLine, Fold, held, Words } from './parts.ts'
import {
  adviceWords,
  nowWords,
  rateWords,
  readWords,
  regularLine,
  regularWords,
  seriesWords,
  standingWords,
  STATE_WORDS,
  volumeWords,
} from './words.ts'

// An action on its goal's card. With a dose: today's entry, the last seven days and their volume, the
// step to propose, the finished weeks folded. Without one: its box or the watch, its days folded. Both:
// what the card says to do next about it.

interface Block<M> {
  readonly goal: GoalView['id']
  readonly row: ActionAdherence
  // When it was read, epoch ms
  readonly at: number
  readonly today: string
  // What the card says to do next, about this action or another
  readonly nudge: Nudge | null
  // The step of its dose to propose, taken with `message`
  readonly step: {
    readonly advice: DoseAdvice
    readonly message: M
    readonly pending: boolean
    readonly error: string | null
  } | null
}

const Strip = <M>(
  h: Html.H<M>,
  { goal, row, today }: Pick<Block<M>, 'goal' | 'row' | 'today'>,
  week: 'last' | 'now',
  days: ReadonlyArray<ShownDay>
) =>
  DayStrip(h, {
    key: `${week} ${row.action.id}`,
    props: {
      goal,
      action: row.action.id,
      days,
      today,
      since: row.action.check === null ? row.since : null,
    },
  })

// A figure of the last seven days, said again when a day of them is put right
const Metric = <M>(h: Html.H<M>, label: string, { figure, of }: ReturnType<typeof regularWords>) =>
  h.div
    .class('dose-metric')
    .attrs({ 'aria-live': 'polite', 'aria-atomic': 'true' })
    .children(h.span(label), ' ', of === null ? h.b(figure) : h.b(figure, ' ', h.small(of)))

const VolumeMetric = <M>(h: Html.H<M>, volume: Volume) => {
  const share = Math.round((Math.min(volume.done, volume.due) / volume.due) * 100)
  return h.div(
    Metric(h, 'Volume', volumeWords(volume)),
    volume.due > 0 &&
      h.div
        .class('bar')
        .attr('aria-hidden', 'true')
        .children(h.i.style({ '--share': `${share}%` }))
  )
}

const Measures = <M>(h: Html.H<M>, block: Block<M>, week: ShownWeek) => {
  const { action, week_volume: volume } = block.row
  return h.section
    .class('dose-measures')
    .attr('aria-label', `Les sept derniers jours, ${action.text}`)
    .children(
      h.div(
        Metric(h, 'Régularité · 7 j', regularWords(week.rate)),
        Strip(h, block, 'now', week.days)
      ),
      volume !== null && VolumeMetric(h, volume)
    )
}

const Step = <M>(h: Html.H<M>, step: NonNullable<Block<M>['step']>, dose: Dose) => {
  const { why, act } = adviceWords(step.advice, dose)
  return h.div.class('dose-suggestion').children(
    h.p.class('dose-text').children(unbroken(why)),
    h.button
      .attrs({ type: 'button', 'aria-disabled': held(step.pending) })
      .class('secondary')
      .on('click', step.message)
      .children(Icon(h, step.advice.way === 'up' ? 'arrow-up' : 'arrow-down', 18), act),
    ErrorLine(h, step.error)
  )
}

// Between its days and the weeks gone by
const Next = <M>(h: Html.H<M>, { goal, row, today, nudge }: Block<M>) => {
  const { action, days } = row
  return ActionNudge(h, {
    key: `nudge ${action.id}`,
    props: { goal, row: { action, days }, nudge: nudgeAbout(nudge, action.id), today },
  })
}

const LEGEND: ReadonlyArray<ShownState> = ['kept', 'saved', 'missed', 'free', 'unknown']

// The marks in words; each day already says its own
const Legend = <M>(h: Html.H<M>) =>
  h.div
    .class('dose-legend')
    .attr('aria-hidden', 'true')
    .children(
      Arr.map(LEGEND, (state) =>
        h.span.key(state).children(DayDot(h, state), Str.capitalize(STATE_WORDS[state]))
      )
    )

const NOT_COUNTED = { shown: 'Non comptée', said: 'Semaine non comptée' }

// The last finished week, named by its Monday and its Sunday; no total when it does not count
const LastWeek = <M>(h: Html.H<M>, block: Block<M>, last: NonNullable<Series['last']>) => {
  const monday = addDays(mondayOf(block.today), -7)
  const total = last.stands === 'passed' ? NOT_COUNTED : rateWords(last.rate)
  return h.div(
    h.div
      .class('dose-metric')
      .children(
        h.span(Str.capitalize(spanWords(dayLabel, monday, addDays(monday, 6), block.today))),
        ' ',
        total !== null && h.strong(Words(h, total))
      ),
    Strip(h, block, 'last', last.days)
  )
}

// The finished weeks in a row, and the last of them to put right; before the first one, what it waits for
const Weeks = <M>(h: Html.H<M>, block: Block<M>, { unit }: Dose) => {
  const { last, weeks } = block.row.series
  if (last === null) {
    return h.p
      .class('dose-new-week')
      .children('Ta série commencera après une première semaine complète.')
  }
  return Fold(h, { icon: 'flag', words: seriesWords(weeks) }, [
    LastWeek(h, block, last),
    h.p.class('dose-text').children(standingWords({ weeks, last }, unit)),
    Legend(h),
    h.p
      .class('dose-text')
      .children(
        'La série compte les semaines terminées, du lundi au dimanche. Une version courte compte pour la régularité. Le volume garde la durée réelle.'
      ),
  ])
}

// What the data say of today, in the colour of a check met
const Read = <M>(h: Html.H<M>, { action, now }: ActionAdherence) => {
  if (action.check === null || now === null) {
    return false
  }
  const met = meets(action.check, now)
  return h.strong
    .class(met && 'good')
    .children(met && Icon(h, 'check', 15), nowWords(action.check.metric, now))
}

const Compact = <M>(h: Html.H<M>, block: Block<M>, week: ShownWeek) => {
  const { goal, row, today } = block
  const { action, series } = row
  const { check } = action
  return h.div
    .key(action.id)
    .class('dose-other')
    .children(
      h.div.class('dose-other-head').children(
        check === null
          ? TickControl(h, {
              key: action.id,
              props: {
                tick: { of: 'action', goal, action: action.id, dose: null },
                title: action.text,
                done: Option.exists(Arr.last(row.days), (day) => isDone(day.state)),
                today,
                look: 'square',
              },
            })
          : h.span
              .class('dose-auto')
              .children(
                Icon(h, readWords(check.metric).icon, 21),
                h.span.class('sr-only').children(readWords(check.metric).said)
              ),
        h.div(h.h3(action.text), h.span(Str.capitalize(action.cue)), Read(h, row))
      ),
      Fold(h, { icon: null, words: regularLine(week.rate, series.weeks) }, [
        Strip(h, block, 'now', week.days),
        h.p
          .class('dose-text')
          .children(
            check === null
              ? 'Touche un jour pour le cocher ou retirer la coche.'
              : readWords(check.metric).note
          ),
      ]),
      Next(h, block)
    )
}

const Dosed = <M>(h: Html.H<M>, block: Block<M>, week: ShownWeek, dose: Dose) => {
  const { goal, row, at, today, step } = block
  const { action } = row
  const now = Arr.last(row.days)
  const { amount, state } = Option.getOrElse(now, () => ({ amount: null, state: 'open' as const }))
  return h.div
    .key(action.id)
    .class('dose-one')
    .children(
      DoseEntry(h, {
        key: `${action.id} ${dose.unit}`,
        props: {
          goal,
          action: action.id,
          text: action.text,
          detail: `${action.per_week} fois par semaine · ${Str.capitalize(action.cue)}`,
          href: null,
          today,
          dose: { asked: dose, since: row.since, amount, state, ease: null, at },
        },
      }),
      Measures(h, block, week),
      // Once today is noted, the target it was noted against stays for the day
      step !== null && amount === null && Step(h, step, dose),
      Next(h, block),
      Weeks(h, block, dose)
    )
}

const NO_WEEK: ShownWeek = { days: [], rate: { done: 0, due: 0 } }

export const ActionBlock = <M>(h: Html.H<M>, block: Block<M>) => {
  const { action, days } = block.row
  const dose = doseOf(action)
  const week = Option.getOrElse(Arr.last(weeksOf(action.per_week, days)), () => NO_WEEK)
  return dose === null ? Compact(h, block, week) : Dosed(h, block, week, dose)
}
