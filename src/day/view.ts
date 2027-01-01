import { Array as Arr, DateTime, Option, Order, String as Str, pipe } from 'effect'

import { SHORT_NIGHT_H } from '../caffeine/kinetics.ts'
import type { CaffeineToday } from '../caffeine/kinetics.ts'
import { addDays, daysBetween, minuteOf, nightBefore, parisInstant, parisWall } from '../days.ts'
import { clock, hours, longDay, sessionName } from '../format.ts'
import { isAsked, isDone } from '../goals/adherence.ts'
import { amountWords } from '../goals/goal.ts'
import type { Dose } from '../goals/goal.ts'
import type { GoalView } from '../goals/plans.ts'
import type { Things } from '../memory/thing.ts'
import { EASY_SWAP_MIN } from '../morning/decision.ts'
import type { SessionDecision } from '../morning/decision.ts'
import type { Morning, MorningSession } from '../morning/morning.ts'
import type { Eaten } from '../nutrition/eaten.ts'
import type { DayTarget } from '../nutrition/plan.ts'
import type { ListedRace } from '../races/races.ts'
import type { Plan } from '../sleep-insights.ts'
import type { DayFacts, HomeDay, Night } from '../stats.ts'
import { lightSearch } from '../strength/lighter.ts'
import { AppRoute } from '../ui/routes.ts'

import { briefOf, nothingFromTheWatch } from './brief.ts'
import type { Tomorrow } from './brief.ts'
import { partOf } from './day.ts'
import type { CheckIn, DayGarmin, DayGoal, DayNight, DayRace, DayView, Energy } from './day.ts'
import { actionMoment, momentsOf } from './moments.ts'
import type { ActionToday, SessionToDo } from './moments.ts'
import { outingOf } from './outing.ts'
import { painAskOf } from './pain-ask.ts'
import { restSaid } from './rest.ts'
import type { Rested } from './rest.ts'
import { weekOf } from './week.ts'
import { minutesSaid } from './words.ts'

// The home page's day put together from what the services read, without I/O (views.ts's `day`
// reads them). A part of the app that is off comes as null and gives nothing.

export interface DayInput {
  // Now, epoch ms
  readonly at: number
  // The part `today`: the night's verdict, the morning's decision, the sessions, the bedtime
  readonly today_on: boolean
  readonly morning: Morning
  readonly sleep_plan: Plan
  // The dashboard's latest night
  readonly night: Night | null
  // The sleep page's usual night (s), null before the first ones
  readonly sleep_usual_s: number | null
  readonly facts: DayFacts
  readonly load: { readonly last7: number; readonly before7: number }
  readonly notes: HomeDay['notes']
  // The journal's recent notes, their pain when pinned; null: the body map is off
  readonly pain_notes: HomeDay['notes'] | null
  readonly garmin: DayGarmin
  // A scale is connected, and a weigh-in came today
  readonly scale: boolean
  readonly weighed: boolean
  // Null: that part is off
  readonly food: { readonly target: DayTarget; readonly eaten: Eaten } | null
  readonly caffeine: CaffeineToday | null
  readonly things: Things | null
  readonly goals: ReadonlyArray<GoalView> | null
  readonly lantern: DayView['lantern']
  // The day whose evening it is (eveningOf), and the goals as of it
  readonly evening: { readonly day: string; readonly goals: ReadonlyArray<GoalView> | null }
  readonly races: ReadonlyArray<ListedRace> | null
  readonly coach: DayView['coach']
  // The calendar's id of the session kept today, the move the coach proposed declined; null: none
  readonly kept: number | null
}

// The player of the programme's session, lightened as the morning lightens it; null for a
// session that is none of the programme's
const playerOf = (
  morning: Morning,
  decision: Morning['decision']['sessions'][number] | undefined
) => {
  const { strength } = morning
  if (strength?.session === null || strength?.session === undefined) {
    return null
  }
  const light =
    decision?.action === 'lighten' && decision.lighter !== null
      ? lightSearch(Arr.map(decision.lighter.swapped, (swap) => swap.id))
      : {}
  return AppRoute.StrengthSession.href({
    search: {
      source: 'program',
      id: strength.session,
      variant: strength.place?.best === 'home' ? 'maison' : 'gym',
      ...light,
    },
  })
}

// Today's sessions not done yet, each with the morning's decision, which reads them in that order
export const leftOf = (morning: Morning) =>
  Arr.map(
    Arr.filter(morning.today.sessions, (session) => !session.done),
    (session, index) => ({ session, decided: morning.decision.sessions[index] })
  )

// Today's strength session still to do, in its player: the week's page links it as the home does
export const strengthToday = (morning: Morning) =>
  pipe(
    leftOf(morning),
    Arr.findFirst(({ session }) => session.kind === 'strength'),
    Option.map(({ decided }) => playerOf(morning, decided)),
    Option.getOrNull
  )

type Left = ReturnType<typeof leftOf>[number]

// Kept today by its owner, the move the coach proposed declined (DayInput's `kept`), and the light still
// red: any other advice has come since, and has no answer
const isKept = ({ decided, session }: Left, kept: DayInput['kept']) =>
  kept !== null && session.id === kept && decided?.rule === 'red'

// A session's few words of its own, as the morning decided it (its minutes those it is left with):
// the brief says the decision whole
const sessionDetail = (decided: SessionDecision, minutes: number | null, today: string) => {
  const lasting = minutes === null ? null : minutesSaid(minutes)
  switch (decided.action) {
    case 'rest': {
      const to = decided.move_to
      // Advice: the calendar has it today until the move is confirmed
      return to === null
        ? 'Repos conseillé'
        : `Report conseillé · ${to === addDays(today, 1) ? 'demain' : longDay(to)}`
    }
    case 'swap_easy': {
      return `${Math.round(minutes ?? EASY_SWAP_MIN)} min en facile`
    }
    case 'lighten': {
      return 'Version allégée'
    }
    case 'do': {
      const easy = decided.rule === 'pain-easy'
      if (lasting === null) {
        return easy ? 'En facile' : null
      }
      return easy ? `${lasting}, en facile` : lasting
    }
  }
}

// The day's rows of the sessions left; one the morning swaps for an easy one lasts the swap's
// minutes, in the sentence, the row and the dial; one kept today against the advice is said as planned
const sessionsOf = ({ kept, morning }: DayInput, proposal: boolean): Array<SessionToDo> =>
  Arr.map(
    Arr.filter(leftOf(morning), ({ session }) => proposal || session.from !== 'proposal'),
    (left): SessionToDo => {
      const { decided, session } = left
      const minutes =
        decided?.action === 'swap_easy'
          ? Math.min(session.minutes ?? EASY_SWAP_MIN, EASY_SWAP_MIN)
          : session.minutes
      const said =
        decided !== undefined && isKept(left, kept)
          ? { ...decided, action: 'do' as const }
          : decided
      return {
        id: session.id === null ? 'proposal' : String(session.id),
        name: sessionName(session.name),
        sport: session.sport,
        minutes,
        decided: said === undefined ? null : sessionDetail(said, minutes, morning.day),
        // A strength session opens its player, any other the week, where it is planned
        href: session.kind === 'strength' ? playerOf(morning, decided) : AppRoute.Week.href(),
        rest: decided?.action === 'rest',
      }
    }
  )

// The morning's decision as the home says it: a red light's rest or an illness's, which are every
// session's, in the home's words, anything else in its own
const decisionOf = ({ kept, morning }: DayInput) => {
  const rested = Arr.flatMap(leftOf(morning), (left): ReadonlyArray<Rested> => {
    const { decided, session } = left
    return decided?.rule === 'red' || decided?.rule === 'ill'
      ? [{ ...decided, minutes: session.minutes, kept: isKept(left, kept) }]
      : []
  })
  return Arr.isReadonlyArrayEmpty(rested)
    ? [`${morning.decision.text}.`]
    : restSaid(rested, morning)
}

// What makes a day hard
type HardDay =
  | { readonly kind: 'red' | 'long' | 'quality' }
  | { readonly kind: 'short-night'; readonly sleep_s: number }

// The first that holds: a red light, a short night, a long or a hard session, done or that the
// morning keeps; none while the part `today` is off
const hardDayOf = (
  { morning, today_on: todayOn }: Pick<DayInput, 'morning' | 'today_on'>,
  sleep_s: number | null
): HardDay | null => {
  if (!todayOn) {
    return null
  }
  const { verdict } = morning
  if (verdict.kind === 'judged' && verdict.light === 'red') {
    return { kind: 'red' }
  }
  if (sleep_s !== null && sleep_s < SHORT_NIGHT_H * 3600) {
    return { kind: 'short-night', sleep_s }
  }
  const kinds = new Set([
    ...Arr.flatMap(morning.today.sessions, ({ done, kind }) => (done ? [kind] : [])),
    ...Arr.flatMap(leftOf(morning), ({ session, decided }) =>
      decided?.action === 'rest' || decided?.action === 'swap_easy' ? [] : [session.kind]
    ),
  ])
  if (kinds.has('long')) {
    return { kind: 'long' }
  }
  return kinds.has('quality') ? { kind: 'quality' } : null
}

// Why the short version of a dose is enough on such a day
const easeWords = (hard: HardDay, { short, unit }: Dose): string => {
  const least = amountWords(short, unit)
  switch (hard.kind) {
    case 'red': {
      return `Feu rouge ce matin. Tu peux te limiter à ${least}.`
    }
    case 'short-night': {
      return `Tu as dormi ${hours(hard.sleep_s)}. ${least} ${short < 2 ? 'suffit' : 'suffisent'} pour aujourd’hui.`
    }
    case 'long': {
      return 'Tu as une sortie longue aujourd’hui. Essaie la version courte.'
    }
    case 'quality': {
      return 'Tu as une séance dure aujourd’hui. Essaie la version courte.'
    }
  }
}

// Each action of the open goals done today, or still asked by its week, the one /semaine counts
const actionsOf = (
  open: ReadonlyArray<GoalView>,
  { today, at }: Pick<DayView, 'today' | 'at'>,
  hard: HardDay | null
): Array<ActionToday> =>
  Arr.flatMap(open, (goal) =>
    Arr.flatMap(
      goal.followed?.adherence.actions ?? [],
      ({ action, since, days, this_week }): Array<ActionToday> =>
        pipe(
          Arr.last(days),
          Option.filter(
            ({ day, state }) => day === today && (isDone(state) || isAsked({ days, this_week }))
          ),
          Option.match({
            onNone: () => [],
            onSome: ({ state, dose, amount }) => [
              {
                goal: goal.id,
                action: action.id,
                text: action.text,
                detail: dose === null ? action.cue : `${goal.title} · ${action.cue}`,
                done: isDone(state),
                by_hand: action.check === null,
                dose: dose && {
                  asked: dose,
                  since,
                  amount,
                  state,
                  ease: hard && easeWords(hard, dose),
                  at,
                },
              },
            ],
          })
        )
    )
  )

const goalOf = (goal: GoalView): DayGoal => {
  const kind = goal.followed?.verdict?.kind
  return {
    id: goal.id,
    title: goal.title,
    done: goal.followed?.adherence.week.done ?? 0,
    due: goal.followed?.adherence.week.due ?? 0,
    verdict: kind === 'keep' || kind === 'adapt' || kind === 'change' ? kind : null,
  }
}

const byDate = Order.mapInput(Order.String, (race: DayRace) => race.date)

export const raceOf = (races: ReadonlyArray<ListedRace>, today: string): DayRace | null =>
  pipe(
    races,
    Arr.flatMap((race): Array<DayRace> =>
      race._tag === 'Race' && race.date >= today
        ? [
            {
              slug: race.slug,
              name: race.name,
              date: race.date,
              days: daysBetween(today, race.date),
              km: race.km,
              predicted_s: race.predicted_s,
            },
          ]
        : []
    ),
    (listed) => Arr.head(Arr.sort(listed, byDate)),
    Option.getOrNull
  )

const energyOf = ({ target, eaten }: NonNullable<DayInput['food']>): Energy => ({
  eaten_kcal: eaten.logged ? eaten.kcal : null,
  target_kcal: target.kcal,
  protein_g: eaten.logged ? eaten.protein_g : null,
  protein_target_g: target.protein_g,
  partial: Arr.filter(eaten.partial, (nutrient) => nutrient === 'kcal' || nutrient === 'protein_g'),
})

const mealsOf = (eaten: Eaten) =>
  Arr.flatMap(eaten.meals, (meal) =>
    pipe(
      Arr.head(meal.entries),
      Option.match({
        onNone: () => [],
        onSome: (first) => [
          {
            meal: meal.meal,
            clock: Str.slice(first.time, 11, 16),
            kcal: meal.kcal,
            protein_g: meal.protein_g,
          },
        ],
      })
    )
  )

// An instant's Paris clock; null for none or one that does not read
const wallClock = (iso: string | null) =>
  pipe(
    Option.fromNullishOr(iso),
    Option.flatMap(DateTime.make),
    Option.map((instant) => parisWall(DateTime.toEpochMillis(instant)).clock),
    Option.getOrNull
  )

// Until 05:00 the night is still the evening before's
const nightBefore = ({ day, clock }: { readonly day: string; readonly clock: string }) =>
  clock < '05:00' ? addDays(day, -1) : day

// The night's bed and wake as instants (the plan counts from noon), so that a night the clocks
// change is as long as it is
const nightInstants = (plan: Extract<Plan, { kind: 'plan' }>, at: number) => {
  const evening = nightBefore(parisWall(at))
  const instant = (minutes: number) =>
    parisInstant(minutes >= 720 ? addDays(evening, 1) : evening, clock(minutes))
  return Option.all([instant(plan.tonight.bed_min), instant(plan.tonight.wake_min)])
}

// Up before 05:00 but within two hours of the wake: a morning that begins early, no night to go
// back to
const upEarly = (plan: Plan, now: string) =>
  plan.kind === 'plan' &&
  now < '05:00' &&
  minuteOf(now) >= minuteOf(clock(plan.tonight.wake_min)) - 120

// The day the check-in speaks of, until 05:00 the one before; up for good, it is the new one's.
// Null: no plan is followed (the part `today` is off)
export const eveningOf = (at: number, plan: Plan | null): string => {
  const wall = parisWall(at)
  return plan !== null && upEarly(plan, wall.clock) ? wall.day : nightBefore(wall)
}

// Tonight's bed, the wake it leads to and the sleep it gives; once its hour is past, the sleep still
// left before the wake
const bedOf = (plan: Plan, at: number) => {
  if (plan.kind !== 'plan') {
    return null
  }
  return pipe(
    nightInstants(plan, at),
    Option.map(([bed, wake]) => {
      const past = at > bed
      return {
        clock: clock(plan.tonight.bed_min),
        wake: clock(plan.tonight.wake_min),
        // The sleep still possible from now, to the minute as the plan is; before the hour, the
        // time from it to the wake
        left_s: Math.round((past ? wake - at : wake - bed) / 60_000) * 60,
        past,
      }
    }),
    Option.getOrNull
  )
}

// The night's clocks, when the latest sleep read is that night's
const clocksOf = (sleep: DayFacts['sleep'], day: string) =>
  sleep?.day === day
    ? { from: wallClock(sleep.start), to: wallClock(sleep.end) }
    : { from: null, to: null }

// The dashboard's latest night when it is last night, with its clocks and today's normals
const nightOf = (input: DayInput, today: string): DayNight | null => {
  const { night } = input
  if (night === null || night.day !== today) {
    return null
  }
  const { verdict } = input.morning
  const judged = verdict.kind === 'judged' ? verdict : null
  return {
    ...night,
    ...clocksOf(input.facts.sleep, night.day),
    sleep_usual_s: input.sleep_usual_s,
    hrv_normal: judged?.hrv?.normal ?? null,
    hrv_limit: judged?.hrv?.limit ?? null,
    resting_hr_normal: judged?.resting_hr?.normal ?? null,
  }
}

const caffeineOf = (caffeine: CaffeineToday | null) => ({
  coffees: caffeine?.intakes ?? [],
  // The last moment one more is still fine, what is drunk already counted
  last_coffee:
    caffeine === null || caffeine.over_day_limit ? null : (caffeine.one_more?.clock ?? null),
})

const openGoals = (goals: ReadonlyArray<GoalView> | null) =>
  Arr.filter(goals ?? [], (goal) => goal.state.kind === 'open')

// The rank a session takes in tomorrow's words: the one that weighs most is said
const WEIGHT: Record<MorningSession['kind'], number> = { long: 0, quality: 1, easy: 2, strength: 3 }

// Tomorrow as the calendar has it: its heaviest session, or rest; nothing when nobody plans (no session
// tomorrow nor this week in the calendar), on a day an illness or an injury covers, nor on a free one
// the decision advises moving a session to: it is not there yet, and the day is no rest either
const tomorrowOf = ({ facts, kept, morning }: DayInput): Tomorrow | null => {
  const tomorrow = addDays(morning.day, 1)
  const isAdvised = Arr.some(
    leftOf(morning),
    (left) => left.decided?.move_to === tomorrow && !isKept(left, kept)
  )
  if (morning.tomorrow.blocked || isAdvised) {
    return null
  }
  const sessions = Arr.sort(
    morning.tomorrow.sessions,
    Order.mapInput(Order.Number, (session: MorningSession) => WEIGHT[session.kind])
  )
  return pipe(
    Arr.head(sessions),
    Option.match({
      onNone: () => (Arr.isReadonlyArrayEmpty(facts.planned) ? null : { session: null }),
      onSome: ({ name, kind, sport, minutes }) => ({
        session: { name: sessionName(name), kind, sport, minutes },
      }),
    })
  )
}

// Five days in a row at least: a streak worth saying
const STREAK_SAID = 5

// The longest streak of an action of the open goals, from STREAK_SAID days
const streakOfGoals = (open: ReadonlyArray<GoalView>) =>
  pipe(
    Arr.flatMap(open, (goal) =>
      Arr.map(goal.followed?.adherence.actions ?? [], (row) => ({
        text: row.action.text,
        days: row.streak,
      }))
    ),
    Arr.filter((streak) => streak.days >= STREAK_SAID),
    (streaks) =>
      Arr.head(
        Arr.sort(
          streaks,
          Order.mapInput(Order.Number, (streak: { readonly days: number }) => -streak.days)
        )
      ),
    Option.getOrNull
  )

// The plan's dinner hour (noon axis), a clock
const dinnerBy = (plan: Plan) => (plan.kind === 'plan' ? clock(plan.meal_timing.dinner_by) : null)

// The coach's question after a session run with a pain, while the body map is on
const painAsked = (input: DayInput, activities: DayFacts['activities']) =>
  painAskOf({
    body: input.pain_notes !== null,
    pains: input.morning.pains,
    activities,
    notes: input.pain_notes ?? [],
  })

// Why a week is lost, asked once a week: the first goal, as created, whose card asks it
const weekAskOf = (open: ReadonlyArray<GoalView>): CheckIn['ask'] =>
  pipe(
    open,
    Arr.findFirst(({ id, followed }) => {
      const nudge = followed?.nudge
      return followed !== null && nudge?.kind === 'ask'
        ? Option.map(
            Arr.findFirst(followed.adherence.actions, ({ action }) => action.id === nudge.action),
            ({ action, days }) => ({ goal: id, row: { action, days }, day: nudge.day })
          )
        : Option.none()
    }),
    Option.getOrNull
  )

// What is left of the evening's day, and what comes after it. Past midnight the new day has its own
// session and its own light: they are not this one's
const checkInOf = (
  { day, goals }: DayInput['evening'],
  now: {
    readonly at: number
    readonly today: string
    readonly hard: HardDay | null
    readonly race: DayRace | null
    readonly tomorrow: Tomorrow | null
  }
): CheckIn => {
  const open = openGoals(goals)
  const isToday = day === now.today
  return {
    day,
    actions: pipe(
      actionsOf(open, { today: day, at: now.at }, isToday ? now.hard : null),
      Arr.filter((action) => action.by_hand),
      Arr.map(actionMoment)
    ),
    ask: weekAskOf(open),
    // The eve of a race, which the coach's words say: its warm-up is not what comes next
    next: isToday && now.race?.days !== 1 ? (now.tomorrow?.session ?? null) : null,
  }
}

export const dayViewOf = (input: DayInput): DayView => {
  const { at, morning, today_on: todayOn } = input
  const wall = parisWall(at)
  const today = wall.day
  const early = todayOn && upEarly(input.sleep_plan, wall.clock)
  const part = early ? 'morning' : partOf(wall.clock)
  const { sleep } = input.facts
  const sleep_s = input.night?.day === today ? input.night.sleep_s : null
  const activities = Arr.filter(input.facts.activities, (activity) => activity.day === today)
  const bed = todayOn && !early ? bedOf(input.sleep_plan, at) : null
  const wake = sleep?.day === today ? wallClock(sleep.end) : null
  const open = openGoals(input.goals)
  const hard = hardDayOf(input, sleep_s)
  const tomorrow = todayOn ? tomorrowOf(input) : null
  const verdict = todayOn ? morning.verdict : null
  // Nothing from the watch yet: the programme's proposal, which nobody chose, is no session of the day
  const noWatch = nothingFromTheWatch({ garmin: input.garmin, verdict, sleep_s })
  const sessions = todayOn ? sessionsOf(input, !noWatch) : []
  const { moments, anytime } = momentsOf({
    at,
    wake: wake === null ? null : { clock: wake, sleep_s },
    activities,
    sessions,
    meals: input.food === null ? null : mealsOf(input.food.eaten),
    ...caffeineOf(input.caffeine),
    things: input.things ?? [],
    actions: actionsOf(open, { today, at }, hard),
    weigh: input.scale && !input.weighed,
    bed,
    dinner_by: todayOn ? dinnerBy(input.sleep_plan) : null,
  })
  const energy = input.food === null ? null : energyOf(input.food)
  const race = input.races === null ? null : raceOf(input.races, today)
  return {
    at,
    today,
    clock: wall.clock,
    part,
    light: todayOn && morning.verdict.kind === 'judged' ? morning.verdict.light : null,
    brief: briefOf({
      part,
      verdict,
      sleep_s,
      decision: todayOn ? decisionOf(input) : null,
      status: morning.status,
      pains: todayOn ? morning.pains : [],
      activities,
      energy,
      bed,
      moments: [...moments, ...anytime],
      race,
      garmin: input.garmin,
      tomorrow,
      streak: streakOfGoals(open),
      lit: input.lantern !== null,
    }),
    moments,
    anytime,
    night: nightOf(input, today),
    tonight: bed === null ? null : { from: bed.clock, to: bed.wake },
    energy,
    week: weekOf({
      today,
      activities: input.facts.activities,
      planned: input.facts.planned,
      load: input.load,
    }),
    race,
    goals: Arr.map(open, goalOf),
    lantern: input.lantern,
    status: morning.status,
    garmin: input.garmin,
    notes: input.notes,
    ask_pain: todayOn ? painAsked(input, activities) : null,
    outing: outingOf({ part, status: morning.status, race, sessions, anytime }),
    check_in: checkInOf(input.evening, { at, today, hard, race, tomorrow }),
    coach: input.coach,
  }
}
