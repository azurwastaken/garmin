import { Array as Arr, DateTime, Option, Order, pipe } from 'effect'

import { DRINKS } from '../caffeine/intake.ts'
import type { DrinkKind, Instant } from '../caffeine/intake.ts'
import { minuteOf, parisWall } from '../days.ts'
import { mealAt, USUAL_CLOCKS } from '../food/food.ts'
import { fmt, hours, sessionName, sport } from '../format.ts'
import { MEAL_LABELS } from '../meals/meal.ts'
import type { MealKind } from '../meals/meal.ts'
import { boardOf } from '../memory/thing.ts'
import type { Thing, Things } from '../memory/thing.ts'
import { AppRoute, goalHref } from '../ui/routes.ts'

import type { DoseToday, Moment, MomentKind, MomentPlace, MomentState } from './day.ts'
import type { WeekActivity } from './week.ts'
import { dayMinute, dayOrder, EVENING, minutesSaid } from './words.ts'

// The day's moments, without I/O: what was done, what is late, what comes, each at its hour when it
// has one, and the one that is now (nowOf). Every list is the caller's: a part of the app that is
// off gives an empty one.

// A session still planned today, as the morning decided it
export interface SessionToDo {
  readonly id: string
  readonly name: string
  readonly sport: string | null
  readonly minutes: number | null
  // Its few words as the morning decided it (« 50 min, en facile », « Repos conseillé »)
  readonly decided: string | null
  // Its page or the player; null without one
  readonly href: string | null
  // The morning rests it (or moves it): it is not to do now
  readonly rest: boolean
}

// A meal of the food diary today: its first food's clock, its totals
interface MealNoted {
  readonly meal: MealKind
  readonly clock: string
  readonly kcal: number
  readonly protein_g: number
}

interface CoffeeTaken {
  readonly time: string
  readonly clock: string
  readonly kind: DrinkKind
  readonly mg: number
}

// An action of an open goal, today
export interface ActionToday {
  readonly goal: Instant
  readonly action: Instant
  readonly text: string
  // When it is done, its goal named before it when it has a dose
  readonly detail: string
  // Its day holds, whole or by its short version
  readonly done: boolean
  // Ticked by hand; one read from the data has no tick
  readonly by_hand: boolean
  readonly dose: DoseToday | null
}

export interface MomentsInput {
  // Now, epoch ms
  readonly at: number
  // When the night ending today ended, and how long it slept
  readonly wake: { readonly clock: string; readonly sleep_s: number | null } | null
  readonly activities: ReadonlyArray<WeekActivity>
  readonly sessions: ReadonlyArray<SessionToDo>
  // Null: the food diary is off
  readonly meals: ReadonlyArray<MealNoted> | null
  readonly coffees: ReadonlyArray<CoffeeTaken>
  // The cut-off's clock while a coffee is still allowed
  readonly last_coffee: string | null
  readonly things: Things
  readonly actions: ReadonlyArray<ActionToday>
  // A scale is connected and nothing came today
  readonly weigh: boolean
  // Tonight's hour to be asleep by, and the wake
  readonly bed: { readonly clock: string; readonly wake: string } | null
  // The sleep plan's hour to have dinner done by; null without a plan
  readonly dinner_by: string | null
}

// --- The one that is now

const NEAR_BEFORE = 120
const NEAR_AFTER = 30
const BED_BEFORE = 90
// On the day's axis: past it, a session left is not one to start
const SESSION_UNTIL = dayMinute(EVENING)

// What nowOf reads of a moment; open: it can be now (a session the morning does not rest, the
// meal whose window it is and not noted)
export interface Candidate {
  readonly id: string
  readonly kind: MomentKind
  readonly clock: string | null
  readonly state: MomentState
  readonly open: boolean
}

type Rule = (candidate: Candidate, now: number) => boolean

const pending = (candidate: Candidate) => candidate.state !== 'done'
const within = (candidate: Candidate, now: number, before: number, after: number) =>
  candidate.clock !== null &&
  dayMinute(candidate.clock) >= now - before &&
  dayMinute(candidate.clock) <= now + after

// In this order: a thing whose hour passed less than two hours ago or comes within thirty
// minutes; from ninety minutes before bedtime, bed; the session planned and not done, unless it is
// after 20:00; the meal whose window it is and that is not noted; a late thing; an action not
// ticked
const RULES: ReadonlyArray<Rule> = [
  (c, now) => c.kind === 'thing' && pending(c) && within(c, now, NEAR_BEFORE, NEAR_AFTER),
  (c, now) => c.kind === 'bed' && within(c, now, Infinity, BED_BEFORE),
  (c, now) => c.kind === 'session' && c.open && now < SESSION_UNTIL,
  (c) => c.kind === 'meal' && c.open,
  (c) => c.kind === 'thing' && c.state === 'late',
  (c) => c.kind === 'action' && pending(c),
]

// The id of the moment that is now, none when nothing is left; now: minutes on the day's axis
export const nowOf = (candidates: ReadonlyArray<Candidate>, now: number): string | null =>
  pipe(
    RULES,
    Arr.findFirst((rule) => Arr.findFirst(candidates, (candidate) => rule(candidate, now))),
    Option.map(({ id }) => id),
    Option.getOrNull
  )

// --- The moments

interface Draft extends Moment {
  readonly open: boolean
}

const PLACE: Record<MomentKind, MomentPlace> = {
  wake: 'health',
  bed: 'health',
  session: 'sport',
  activity: 'sport',
  meal: 'meals',
  coffee: 'meals',
  'last-coffee': 'meals',
  'weigh-in': 'meals',
  thing: 'day',
  action: 'ahead',
}

const draft = (
  moment: Omit<Draft, 'detail' | 'href' | 'tick' | 'open' | 'minutes' | 'place' | 'sport'> &
    Partial<Draft>
): Draft => ({
  minutes: null,
  sport: null,
  place: PLACE[moment.kind],
  detail: null,
  href: null,
  tick: null,
  open: false,
  ...moment,
})

const activityDetail = (activity: WeekActivity) =>
  Arr.join(
    [
      minutesSaid(activity.minutes),
      ...(activity.km !== null && activity.km > 0 ? [`${fmt(activity.km, 1)} km`] : []),
    ],
    ', '
  )

const wakeOf = (wake: MomentsInput['wake']): Array<Draft> =>
  wake === null
    ? []
    : [
        draft({
          id: 'wake',
          kind: 'wake',
          clock: wake.clock,
          state: 'done',
          title: 'Réveil',
          detail: wake.sleep_s === null ? null : `${hours(wake.sleep_s)} de sommeil`,
          href: AppRoute.Sleep.href(),
        }),
      ]

const activityOf = (activity: WeekActivity): Draft =>
  draft({
    id: `activity:${activity.id}`,
    kind: 'activity',
    clock: activity.clock,
    state: 'done',
    minutes: Math.round(activity.elapsed_minutes),
    sport: activity.sport,
    title: activity.name === null ? sport(activity.sport) : sessionName(activity.name),
    detail: activityDetail(activity),
    href: AppRoute.Activity.href({ params: { id: String(activity.id) } }),
  })

const sessionOf = (session: SessionToDo): Draft =>
  draft({
    id: `session:${session.id}`,
    kind: 'session',
    clock: null,
    state: 'ahead',
    minutes: session.minutes,
    sport: session.sport,
    title: session.name,
    detail: session.decided,
    href: session.href,
    open: !session.rest,
  })

const mealOf = (meal: MealNoted): Draft =>
  draft({
    id: `meal:${meal.meal}`,
    kind: 'meal',
    clock: meal.clock,
    state: 'done',
    title: MEAL_LABELS[meal.meal],
    detail: `${fmt(meal.kcal)} kcal, ${fmt(meal.protein_g)} g de protéines`,
    href: AppRoute.Food.href(),
  })

// The meals the day expects: a snack is never asked for
const MAIN_MEALS = ['breakfast', 'lunch', 'dinner'] as const
const ORDER: Record<MealKind, number> = { breakfast: 0, lunch: 1, snack: 2, dinner: 3 }

// The sleep plan's dinner, when it is before the usual clock: the dinner still to note stands there
const dinnerClock = (dinnerBy: string | null) =>
  dinnerBy !== null && dinnerBy < USUAL_CLOCKS.dinner && dinnerBy >= '17:00' ? dinnerBy : null

// The next main meal not noted, from the one whose window it is, none once a later one is noted,
// none at night
const nextMealOf = (
  meals: ReadonlyArray<MealNoted>,
  clock: string,
  night: boolean,
  dinnerBy: string | null
): Array<Draft> => {
  const current = mealAt(clock)
  const latest = Math.max(-1, ...Arr.map(meals, (meal) => ORDER[meal.meal]))
  return pipe(
    MAIN_MEALS,
    Arr.findFirst((meal) => ORDER[meal] >= ORDER[current] && ORDER[meal] > latest),
    Option.filter(() => !night),
    Option.match({
      onNone: () => [],
      onSome: (meal) => {
        const early = meal === 'dinner' ? dinnerClock(dinnerBy) : null
        return [
          draft({
            id: `meal:${meal}`,
            kind: 'meal',
            clock: early ?? USUAL_CLOCKS[meal],
            state: 'ahead',
            title: MEAL_LABELS[meal],
            detail: early === null ? 'À noter' : 'À finir avant, pour bien dormir',
            href: AppRoute.Food.href(),
            open: meal === current,
          }),
        ]
      },
    })
  )
}

const COFFEES: ReadonlySet<DrinkKind> = new Set([
  'espresso',
  'double_espresso',
  'double_long',
  'filter',
  'capsule',
  'cappuccino',
])

const coffeeOf = (coffee: CoffeeTaken): Draft =>
  draft({
    id: `coffee:${coffee.time}`,
    kind: 'coffee',
    clock: coffee.clock,
    state: 'done',
    title: COFFEES.has(coffee.kind) ? 'Café' : DRINKS[coffee.kind].label,
    detail: `${fmt(coffee.mg)} mg`,
    href: AppRoute.Caffeine.href(),
  })

const lastCoffeeOf = (clock: string | null): Array<Draft> =>
  clock === null
    ? []
    : [
        draft({
          id: 'last-coffee',
          kind: 'last-coffee',
          clock,
          state: 'ahead',
          title: 'Dernier café',
          detail: 'Après, plus de caféine pour bien dormir',
          href: AppRoute.Caffeine.href(),
        }),
      ]

const thingOf =
  (state: MomentState, clock: (thing: Thing) => string | null) =>
  (thing: Thing): Draft =>
    draft({
      id: `thing:${thing.id}`,
      kind: 'thing',
      clock: clock(thing),
      state,
      title: thing.text,
      href: AppRoute.Memory.href(),
      tick: { of: 'thing', id: thing.id },
    })

const dayOfInstant = (instant: string) =>
  parisWall(DateTime.toEpochMillis(DateTime.makeUnsafe(instant))).day

// Due today, late (today's at their clock, the days before without one), done today
const thingsOf = (things: Things, at: number): Array<Draft> => {
  const board = boardOf(things, at)
  const today = parisWall(at).day
  const todayClock = (thing: Thing) => (thing.due?.day === today ? thing.due.clock : null)
  const doneToday = Arr.filter(
    board.done,
    (thing) => thing.done !== null && dayOfInstant(thing.done) === today && thing.due?.day === today
  )
  return [
    ...Arr.map(board.late, thingOf('late', todayClock)),
    ...Arr.map(board.today, thingOf('ahead', todayClock)),
    ...Arr.map(doneToday, thingOf('done', todayClock)),
  ]
}

const actionOf = (action: ActionToday): Draft =>
  draft({
    id: `action:${action.goal}:${action.action}`,
    kind: 'action',
    clock: null,
    state: action.done ? 'done' : 'ahead',
    title: action.text,
    detail: action.detail,
    href: goalHref(action.goal),
    tick: action.by_hand
      ? { of: 'action', goal: action.goal, action: action.action, dose: action.dose }
      : null,
  })

const weighOf = (weigh: boolean): Array<Draft> =>
  weigh
    ? [
        draft({
          id: 'weigh-in',
          kind: 'weigh-in',
          clock: null,
          state: 'ahead',
          title: 'Se peser',
          href: AppRoute.Nutrition.href(),
        }),
      ]
    : []

const bedOf = (bed: MomentsInput['bed'], now: number): Array<Draft> =>
  bed === null
    ? []
    : [
        draft({
          id: 'bed',
          kind: 'bed',
          clock: bed.clock,
          state: now > dayMinute(bed.clock) ? 'late' : 'ahead',
          title: 'Dormir',
          detail: `lever à ${bed.wake}`,
          href: AppRoute.Sleep.href(),
        }),
      ]

const byClock = Order.mapInput(Order.Number, (moment: Draft) =>
  moment.clock === null ? 0 : dayOrder(minuteOf(moment.clock), moment.state)
)
// Anytime: the late first, then as listed
const lateFirst = Order.mapInput(Order.Number, (moment: Draft) => (moment.state === 'late' ? 0 : 1))

// missed: the sessions still to do are too late for today
const settled = (moment: Draft, now: string | null, missed: boolean): Moment => {
  const { open, ...shown } = moment
  if (moment.id === now) {
    return { ...shown, state: 'now' }
  }
  return moment.kind === 'session' && open && missed ? { ...shown, state: 'missed' } : shown
}

// An action alone, never the one that is now: the evening's check-in lists it
export const actionMoment = (action: ActionToday): Moment => settled(actionOf(action), null, false)

export const momentsOf = (
  input: MomentsInput
): { readonly moments: ReadonlyArray<Moment>; readonly anytime: ReadonlyArray<Moment> } => {
  const wall = parisWall(input.at)
  const now = dayMinute(wall.clock)
  const drafts = [
    ...wakeOf(input.wake),
    ...Arr.map(input.activities, activityOf),
    ...Arr.map(input.sessions, sessionOf),
    ...(input.meals === null
      ? []
      : [
          ...Arr.map(input.meals, mealOf),
          ...nextMealOf(input.meals, wall.clock, now >= dayMinute('23:00'), input.dinner_by),
        ]),
    ...Arr.map(input.coffees, coffeeOf),
    ...lastCoffeeOf(input.last_coffee),
    ...thingsOf(input.things, input.at),
    ...Arr.map(input.actions, actionOf),
    ...weighOf(input.weigh),
    ...bedOf(input.bed, now),
  ]
  const chosen = nowOf(drafts, now)
  // From 18:00 to midnight (after it, they are the new day's), unless one of them is now: the others
  // still follow it
  const missed =
    wall.clock >= '18:00' &&
    !Arr.some(drafts, (moment) => moment.kind === 'session' && moment.id === chosen)
  const timed = Arr.filter(drafts, (moment) => moment.clock !== null)
  const untimed = Arr.filter(drafts, (moment) => moment.clock === null)
  return {
    moments: Arr.map(Arr.sort(timed, byClock), (moment) => settled(moment, chosen, missed)),
    anytime: Arr.map(Arr.sort(untimed, lateFirst), (moment) => settled(moment, chosen, missed)),
  }
}
