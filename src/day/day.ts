import type { Instant } from '../caffeine/intake.ts'
import type { Lantern } from '../game/lantern.ts'
import type { ActionAdherence, ActionDay } from '../goals/adherence.ts'
import type { Dose } from '../goals/goal.ts'
import type { SessionKind } from '../morning/decision.ts'
import type { StatusPeriod } from '../morning/status.ts'
import type { CoachMessage } from '../proactive/words.ts'
import type { Slug } from '../races/slug.ts'
import type { HomeDay, Night } from '../stats.ts'
import type { Light } from '../today.ts'

import type { Tomorrow } from './brief.ts'
import type { Outing } from './outing.ts'
import type { PainAsk } from './pain-ask.ts'

// The home page's day, as one call says it (views.ts's `day`): the coach's words, the day's
// moments in order, the night, the energy, the week, the next race, the open goals. Plain data;
// the pages read these types and nothing of the server.

// The part of the day, from 05:00, 12:00, 18:00 and 23:00 (Paris)
export type Part = 'morning' | 'afternoon' | 'evening' | 'night'

// The figures the home gives beside the prose
export type FigureKey = 'night' | 'energy' | 'week' | 'race'

// A figure in the prose, and the page that tells more about it; `of`: the home's figure it says,
// so that the figure is not given twice
export type Span =
  | string
  | { readonly text: string; readonly href: string; readonly of?: FigureKey }

export interface Brief {
  readonly hello: string
  // One to three sentences
  readonly lines: ReadonlyArray<ReadonlyArray<Span>>
  // The one thing to do now
  readonly action: { readonly label: string; readonly href: string } | null
}

export type MomentKind =
  | 'wake'
  | 'session'
  | 'activity'
  | 'meal'
  | 'coffee'
  | 'last-coffee'
  | 'thing'
  | 'action'
  | 'weigh-in'
  | 'bed'

export type MomentState = 'done' | 'late' | 'now' | 'ahead' | 'missed'

// Whose colour a moment takes on the home page
export type MomentPlace = 'day' | 'sport' | 'meals' | 'health' | 'ahead'

// The dose of a goal's action today: what a time of it asks, how much of it is noted and what that
// makes of the day; since: the first day it can be noted for; ease: on a hard day, why its short
// version is enough; at: when it was read, epoch ms, which a reading that changes nothing else changes
export interface DoseToday extends Pick<ActionDay, 'amount' | 'state'> {
  readonly asked: Dose
  readonly since: string
  readonly ease: string | null
  readonly at: number
}

// What a tap on a moment's box writes: ChangeThing (done), or TickAction (today); dose: null for an
// action without one
export type Tick =
  | { readonly of: 'thing'; readonly id: Instant }
  | {
      readonly of: 'action'
      readonly goal: Instant
      readonly action: Instant
      readonly dose: DoseToday | null
    }

export interface Moment {
  // Stable from one read to the next
  readonly id: string
  readonly kind: MomentKind
  // HH:MM, Paris; null for the day's moments without an hour
  readonly clock: string | null
  readonly state: MomentState
  // How long it lasts: an activity's elapsed time, a planned session's duration; null for the rest
  readonly minutes: number | null
  readonly place: MomentPlace
  // Garmin's sport key (running, cycling, strength_training…) of a session or an activity; null for
  // the rest
  readonly sport: string | null
  readonly title: string
  readonly detail: string | null
  readonly href: string | null
  readonly tick: Tick | null
}

export interface WeekSession {
  readonly name: string
  // The morning's kind for a planned session; null for one done
  readonly kind: SessionKind | null
  readonly sport: string | null
  readonly minutes: number | null
  readonly km: number | null
  readonly state: 'done' | 'planned' | 'missed'
  readonly href: string | null
}

export interface WeekView {
  // Monday to Sunday
  readonly days: ReadonlyArray<{
    readonly day: string
    readonly today: boolean
    readonly sessions: ReadonlyArray<WeekSession>
  }>
  // Garmin's training load, the last 7 days and the 7 before
  readonly load: { readonly last7: number; readonly before7: number }
  // This week's minutes, done and still planned (today's and the days to come)
  readonly done_min: number
  readonly planned_min: number
}

// Last night as the dashboard gives it, with what is usual for it, each null when unknown: its
// length as the sleep page has it (the median of the 30 nights before), its measures as the
// morning's verdict does (the mean of the 28 nights before, and the HRV under which it is off)
export interface DayNight extends Night {
  // When sleep started and ended, HH:MM in Paris; null when unknown
  readonly from: string | null
  readonly to: string | null
  readonly sleep_usual_s: number | null
  readonly hrv_normal: number | null
  readonly hrv_limit: number | null
  readonly resting_hr_normal: number | null
}

// Today's food against the plan; what is eaten null while nothing is noted
export interface Energy {
  readonly eaten_kcal: number | null
  readonly target_kcal: number
  readonly protein_g: number | null
  readonly protein_target_g: number
  // The totals a food without them leaves a lower bound (« au moins »): what is left is then
  // « environ »
  readonly partial: ReadonlyArray<'kcal' | 'protein_g'>
}

export interface DayRace {
  readonly slug: Slug
  readonly name: string
  readonly date: string
  readonly days: number
  readonly km: number
  readonly predicted_s: number | null
}

// An open goal; verdict: adherence.ts's kinds, null while too early or unknown
export interface DayGoal {
  readonly id: string
  readonly title: string
  readonly done: number
  readonly due: number
  readonly verdict: 'keep' | 'adapt' | 'change' | null
}

export interface DayGarmin {
  readonly connected: boolean
  // What the connection needs a hand for, in French; null when all is well
  readonly trouble: string | null
  readonly syncing: boolean
  // The last sync that succeeded, an ISO instant
  readonly last_ok: string | null
}

// The evening's check-in: what its day still asks, and what comes next
export interface CheckIn {
  // The day it speaks of: past midnight, the one that ends
  readonly day: string
  // The goals' actions ticked by hand that this day asks, the done ones too
  readonly actions: ReadonlyArray<Moment>
  // Why the week was lost, when it is to be asked
  readonly ask: {
    readonly goal: Instant
    readonly row: Pick<ActionAdherence, 'action' | 'days'>
    // The day undone it is about
    readonly day: string
  } | null
  // Tomorrow's main session; null: none, or nobody can say
  readonly next: Tomorrow['session']
}

export interface DayView {
  // Now, epoch ms
  readonly at: number
  readonly today: string
  // '07:42', Paris
  readonly clock: string
  readonly part: Part
  // The night's verdict; null: none yet, or the part `today` is off
  readonly light: Light | null
  readonly brief: Brief
  // Those with an hour, in order
  readonly moments: ReadonlyArray<Moment>
  // The day's others
  readonly anytime: ReadonlyArray<Moment>
  readonly night: DayNight | null
  // The night to come, HH:MM in Paris: its bed and its wake; null while the part `today` is off
  readonly tonight: { readonly from: string; readonly to: string } | null
  readonly energy: Energy | null
  readonly week: WeekView
  // The nearest to come
  readonly race: DayRace | null
  // The open ones
  readonly goals: ReadonlyArray<DayGoal>
  // null: the part `game` is off, or nothing feeds it
  readonly lantern: Lantern | null
  // Ill, injured, away
  readonly status: StatusPeriod | null
  readonly garmin: DayGarmin
  // The journal's last ones (14 days), as the dashboard gives them
  readonly notes: HomeDay['notes']
  // After a session run with a pain, how it is now; null otherwise (pain-ask.ts)
  readonly ask_pain: PainAsk | null
  // The run or the walk still to do outside today, and the weather for it; null: none to do
  readonly outing: Outing | null
  readonly check_in: CheckIn
  // What the coach said today and still holds, one shown at a time (src/proactive/)
  readonly coach: ReadonlyArray<CoachMessage>
}

// The part of the day of a wall clock (HH:MM)
export const partOf = (clock: string): Part => {
  if (clock < '05:00') {
    return 'night'
  }
  if (clock < '12:00') {
    return 'morning'
  }
  if (clock < '18:00') {
    return 'afternoon'
  }
  return clock < '23:00' ? 'evening' : 'night'
}
