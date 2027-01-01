import { Array as Arr, Option } from 'effect'

import type { Instant } from '../caffeine/intake.ts'
import { leftOf, raceOf } from '../day/view.ts'
import type { DayInput } from '../day/view.ts'
import { EVENING } from '../day/words.ts'
import { parisWall } from '../days.ts'
import { isAsked, shortOf } from '../goals/adherence.ts'
import type { ActionAdherence, Rate, ShownDay } from '../goals/adherence.ts'
import type { Action } from '../goals/goal.ts'
import { cueOver } from '../goals/levers.ts'
import type { GoalView } from '../goals/plans.ts'
import type { MorningSession } from '../morning/morning.ts'
import type { Light } from '../today.ts'

// What is worth a word right now, without I/O: the day's facts and the clock in, events out, in the order
// they are said. Nothing here knows what was sent, nor what the owner chose.

// The morning's light holds back a session of the calendar still to do, one event each; move_to: the
// day it goes to, when the decision names one
export interface MorningEvent {
  readonly reason: 'morning'
  readonly light: Exclude<Light, 'green'>
  readonly day: string
  readonly session: Pick<MorningSession, 'kind' | 'minutes' | 'name'> & { readonly id: number }
  readonly move_to: string | null
  // No other session is left today
  readonly alone: boolean
}

// A goal in front whose week needs each of the days left, today first
interface PriorityEvent {
  readonly reason: 'priority'
  readonly goal: Instant
  readonly action: Action
  readonly rate: Rate
  readonly left: number
}

// What is still to tick this evening
interface EveningEvent {
  readonly reason: 'evening'
  readonly day: string
  readonly actions: Arr.NonEmptyReadonlyArray<string>
}

export type CoachEvent = EveningEvent | MorningEvent | PriorityEvent
export type Reason = CoachEvent['reason']

export type CoachFacts = Pick<DayInput, 'at' | 'goals' | 'morning' | 'races' | 'today_on'>

// The day of a race, its own plan is the decision: the morning does not know of it (day/brief.ts)
const isRaceDay = ({ morning, races }: Pick<CoachFacts, 'morning' | 'races'>) =>
  raceOf(races ?? [], morning.day)?.days === 0

const morningEvents = (facts: CoachFacts): ReadonlyArray<MorningEvent> => {
  const { morning, today_on: todayOn } = facts
  const { day, verdict } = morning
  if (!todayOn || verdict.kind !== 'judged' || verdict.light === 'green' || isRaceDay(facts)) {
    return []
  }
  const { light } = verdict
  const left = leftOf(morning)
  return Arr.flatMap(left, ({ session: { id, kind, minutes, name }, decided }) =>
    id === null || decided === undefined || decided.action === 'do'
      ? []
      : [
          {
            reason: 'morning' as const,
            light,
            day,
            session: { id, kind, minutes, name },
            move_to: decided.move_to,
            alone: left.length === 1,
          },
        ]
  )
}

const isOpen = ({ state }: Pick<ShownDay, 'state'>) => state === 'open'

interface Row extends ActionAdherence {
  readonly goal: Instant
}

const rowsOf = (goals: ReadonlyArray<GoalView>) =>
  Arr.flatMap(goals, ({ followed, id: goal }) =>
    Arr.map(followed?.adherence.actions ?? [], (row): Row => ({ ...row, goal }))
  )

// Ticked by hand and still asked by its week: what the check-in has left
const isToTick = (row: ActionAdherence) => row.action.check === null && isAsked(row)

// And its own moment of the day is over
const isLate = (clock: string) => (row: ActionAdherence) =>
  isToTick(row) && clock >= cueOver(row.action.cue)

// A day went by undone, and every one left is needed
const isLastChance = ({ this_week: week }: ActionAdherence) =>
  week.judged && shortOf(week) === 0 && Arr.some(week.days, ({ state }) => state === 'free')

const priorityEvent = (late: ReadonlyArray<Row>): Option.Option<PriorityEvent> =>
  Option.map(Arr.findFirst(late, isLastChance), ({ action, goal, this_week: week }) => ({
    reason: 'priority',
    goal,
    action,
    rate: week.rate,
    left: Arr.filter(week.days, isOpen).length,
  }))

const eveningEvent = (
  day: string,
  left: ReadonlyArray<ActionAdherence>
): Option.Option<EveningEvent> =>
  Arr.match(
    Arr.map(left, ({ action }) => action.text),
    {
      onEmpty: () => Option.none(),
      onNonEmpty: (actions) => Option.some({ reason: 'evening', day, actions }),
    }
  )

// Ill, nothing is asked; injured, nothing of the goals that need the body
export const eventsOf = (facts: CoachFacts): ReadonlyArray<CoachEvent> => {
  const { goals, morning } = facts
  const { clock, day } = parisWall(facts.at)
  const status = morning.status?.kind
  if (status === 'ill') {
    return []
  }
  const open = Arr.filter(goals ?? [], ({ state }) => state.kind === 'open')
  const asked = Arr.filter(open, ({ needs_body: body }) => !(body && status === 'injured'))
  const lateOf = (some: ReadonlyArray<GoalView>) => Arr.filter(rowsOf(some), isLate(clock))
  const isEvening = clock >= EVENING
  const others: ReadonlyArray<Option.Option<CoachEvent>> = [
    priorityEvent(lateOf(Arr.filter(asked, ({ priority }) => priority === 'focus'))),
    // One late is enough to speak; the message then counts what the check-in does
    isEvening && lateOf(asked).length > 0
      ? eveningEvent(day, Arr.filter(rowsOf(open), isToTick))
      : Option.none(),
  ]
  return [...(isEvening ? [] : morningEvents(facts)), ...Arr.getSomes(others)]
}
