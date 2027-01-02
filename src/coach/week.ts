import { Array as Arr, Number as Num, Option, Order, String as Str, pipe } from 'effect'

import type { Instant } from '../caffeine/intake.ts'
import { painSubject } from '../day/brief.ts'
import { minutesSaid } from '../day/words.ts'
import { addDays, daysBetween, mondayOf } from '../days.ts'
import {
  fmt,
  hours,
  longDay,
  plural,
  sessionName,
  shortDate,
  sport as sportName,
} from '../format.ts'
import type { Rate } from '../goals/adherence.ts'
import { amountWords } from '../goals/goal.ts'
import type { Dose } from '../goals/goal.ts'
import { isSession, outOf } from '../goals/levers.ts'
import { PAIN_CAP } from '../morning/decision.ts'
import { restingOn } from '../morning/status.ts'
import type { Resting, StatusPeriod } from '../morning/status.ts'
import { mean, present, round } from '../numbers.ts'
import { isRun, isStrength, sportFamily } from '../nutrition/day-type.ts'
import type { DoneSession, PlannedSession } from '../nutrition/day-type.ts'
import { SLEEP_MIN_H } from '../nutrition/levers.ts'

// The week as a coach reads it, without I/O: what was planned and what was done day by day, what it
// means in one to three sentences, the figures against the weeks before, and the one thing to
// change next week. The calendar's planned sessions and the activities are matched as the
// nutrition plan matches them (day-type.ts's stillPlanned). Each optional part (strength, body,
// goals, nutrition, races) is read only while it is on: off, its input is null.

// The thresholds, each with its source
// The week's load against the mean of the REFERENCE_WEEKS before: above LOAD_RATIO it rose too
// fast, under LOAD_LOW it fell. The acute:chronic workload ratio's bounds and its four-week chronic
// window (Gabbett 2016, Br J Sports Med 50(5):273-280)
const LOAD_RATIO = 1.3
const LOAD_LOW = 0.8
export const REFERENCE_WEEKS = 4
// A race this close changes the week: the app's own rule (a taper's last days)
const RACE_WITHIN_DAYS = 10
// Nights measured before the week's sleep says anything: the app's own rule
const MIN_NIGHTS = 3
// Missed sessions that ask for a lighter calendar: the app's own rule
const MISSED_LIMIT = 2
// A figure within this share of its reference reads as usual: the app's own rule
const USUAL_SHARE = 0.2
// A week's nights within this many hours of the reference read as usual: the app's own rule
const USUAL_SLEEP_H = 0.5
// Days of the food diary before its protein is read, and the shortfall that asks for more: the
// app's own rule
const MIN_FOOD_DAYS = 3
const PROTEIN_SHORT = 0.1

// How the page reads the week, said from the thresholds themselves
export const METHOD: ReadonlyArray<string> = [
  'Une séance prévue compte comme faite quand une activité du même sport est enregistrée le même jour.',
  `Chaque chiffre du sport et des nuits est comparé à sa moyenne des ${REFERENCE_WEEKS} semaines d’avant. À ${fmt(USUAL_SHARE * 100)} % près, il est comme d’habitude, et les nuits à ${fmt(USUAL_SLEEP_H * 60)} minutes près.`,
  `Une charge au-delà de ${fmt(LOAD_RATIO, 1)} fois sa moyenne monte trop vite, sous ${fmt(LOAD_LOW, 1)} fois elle baisse (Gabbett, 2016).`,
  `Une nuit est courte sous ${SLEEP_MIN_H} h, le minimum conseillé aux adultes (AASM et SRS, 2015).`,
]

// The weeks of the volume's columns, the week read the last
export const VOLUME_WEEKS = 12

export interface WeekActivity extends DoneSession {
  readonly id: number
  readonly day: string
  readonly name: string | null
  readonly load: number | null
  readonly ascent_m: number | null
}

// A calendar entry (planned_workouts)
export interface WeekPlanned extends PlannedSession {
  readonly id: number
  readonly day: string
}

// How much the week did of an action with a dose, and of its times
interface DoseDone {
  readonly name: string
  readonly amount: number
  readonly dose: Dose
  readonly rate: Rate
}

export interface WeekInputs {
  // The week's Monday
  readonly week: string
  readonly today: string
  // The first activity's day, the last planned day; null for none
  readonly first_day: string | null
  readonly last_planned: string | null
  // The week's calendar entries
  readonly planned: ReadonlyArray<WeekPlanned>
  // The activities of the VOLUME_WEEKS weeks ending with the week
  readonly activities: ReadonlyArray<WeekActivity>
  // The nights measured over the REFERENCE_WEEKS weeks before and the week
  readonly nights: ReadonlyArray<{ readonly day: string; readonly sleep_s: number }>
  readonly statuses: ReadonlyArray<StatusPeriod>
  // Today's decision (the morning's), when the week holds today
  readonly decision: string | null
  // The address of today's strength session in its player, when that part is on
  readonly player: string | null
  // The strength sessions each week can hold, those of the week done, as the strength history counts
  // them (the watch's and the logbook's, a session logged twice once), and the days at least between
  // two
  readonly strength: {
    readonly target: number
    readonly done: number
    readonly days_apart: number
  } | null
  // The pains pinned over the week, by structure
  readonly pains: ReadonlyArray<{ readonly label: string; readonly worst: number }> | null
  // The goals' actions: the days kept, at most the times a week, and what the week asks; what one of
  // them needs now (null: nothing, or it is another week); those with a dose
  readonly goals:
    | (Rate & {
        readonly lever: {
          readonly goal: Instant
          readonly title: string
          readonly fact: string
          readonly idea: string
        } | null
        readonly figures: ReadonlyArray<DoseDone>
      })
    | null
  // The weight trend, when measured
  readonly weight: { readonly kg_per_week: number } | null
  // The plan's protein a day, and the protein of each day of the week the diary holds
  readonly protein: {
    readonly target_g: number | null
    readonly days: ReadonlyArray<{ readonly day: string; readonly protein_g: number }>
  } | null
  readonly races: ReadonlyArray<{
    readonly slug: string
    readonly name: string
    readonly date: string
  }> | null
}

export type SessionState = 'done' | 'planned' | 'missed' | 'extra'

export interface WeekSession {
  readonly key: string
  readonly state: SessionState
  readonly name: string
  readonly sport: string | null
  // Done: what the watch measured; planned: the calendar's estimate
  readonly minutes: number | null
  readonly km: number | null
  readonly load: number | null
  // The activity that did it
  readonly activity: number | null
  // Its calendar entry, the one a move names
  readonly schedule: number | null
  // Today's strength session: its address in the player
  readonly player: string | null
}

export interface WeekDay {
  readonly day: string
  readonly today: boolean
  readonly sessions: ReadonlyArray<WeekSession>
  readonly decision: string | null
}

export type FigureKey = 'hours' | 'distance' | 'load' | 'ascent' | 'nights'

export interface Figure {
  readonly key: FigureKey
  // null: to come, or unknown (a load no activity measured)
  readonly value: number | null
  // The mean of the weeks before; null without them
  readonly reference: number | null
  readonly word: string
  // A week still going under its usual: how far it is (0.48); null else
  readonly share: number | null
}

// What a goal's action with a dose did of the week, in words
export interface GoalFigure {
  readonly name: string
  readonly value: string
  readonly word: string
}

type ChangeKind = 'load' | 'missed' | 'sleep' | 'goal' | 'strength' | 'protein' | 'go_on'

export interface Change {
  readonly kind: ChangeKind
  readonly text: string
  readonly why: string
  // Where to act: the next week, the nights, the strength programme, the food diary, or one goal
  readonly link: 'next' | 'sleep' | 'strength' | 'food' | { readonly goal: Instant } | null
}

interface VolumeWeek {
  readonly week: string
  readonly run_h: number
  readonly bike_h: number
  readonly other_h: number
}

export interface Week {
  readonly week: string
  readonly today: string
  readonly when: 'past' | 'current' | 'future'
  // The Mondays around; null at the first data and past the last planned day
  readonly previous: string | null
  readonly next: string | null
  readonly says: ReadonlyArray<string>
  // Nothing measured nor planned yet, this week or before it
  readonly empty: boolean
  readonly days: ReadonlyArray<WeekDay>
  // The weeks the figures are compared to (0 to REFERENCE_WEEKS)
  readonly reference_weeks: number
  readonly figures: ReadonlyArray<Figure>
  readonly goal_figures: ReadonlyArray<GoalFigure>
  // None for a week to come
  readonly change: Change | null
  // The days a session still to come can move to: today on, this week and the next
  readonly move_days: ReadonlyArray<string>
  readonly volume: ReadonlyArray<VolumeWeek>
}

const sumOf = (values: ReadonlyArray<number | null>) => Num.sumAll(present(values))
const isOnFoot = (sport: string) => isRun(sport) || /walking/u.test(sport) || sport === 'hiking'
const isBike = (sport: string) => /cycling|biking/u.test(sport)

// The first of a list by an order
const firstBy = <A>(list: ReadonlyArray<A>, order: Order.Order<A>): A | undefined =>
  Option.getOrUndefined(Arr.head(Arr.sort(list, order)))

// mardi
const weekday = (day: string) => pipe(longDay(day), Str.split(' '), Arr.headNonEmpty)

// « 2 séances manquées », agreeing with the count
const counted = (count: number, noun: string, adjective: string) =>
  `${plural(count, noun)} ${adjective}${count > 1 ? 's' : ''}`

// --- The seven days

const plannedSession = (
  entry: WeekPlanned,
  state: 'planned' | 'missed',
  player: string | null
): WeekSession => ({
  key: `planned:${entry.id}`,
  state,
  name: entry.name,
  sport: entry.sport,
  minutes: round(entry.minutes),
  km: round(entry.km, 1),
  load: null,
  activity: null,
  schedule: entry.id,
  player: state === 'planned' && isStrength(entry.sport) ? player : null,
})

const doneSession = ({ entry, activity }: Pair): WeekSession => ({
  key: `planned:${entry.id}`,
  state: 'done',
  name: entry.name,
  sport: activity.sport,
  minutes: round(activity.minutes),
  km: round(activity.km ?? entry.km, 1),
  load: round(activity.load),
  activity: activity.id,
  schedule: null,
  player: null,
})

const extraSession = (activity: WeekActivity): WeekSession => ({
  key: `activity:${activity.id}`,
  state: 'extra',
  name: activity.name ?? sportName(activity.sport),
  sport: activity.sport,
  minutes: round(activity.minutes),
  km: round(activity.km, 1),
  load: round(activity.load),
  activity: activity.id,
  schedule: null,
  player: null,
})

// A planned session and the activity that stands for it
interface Pair {
  readonly entry: WeekPlanned
  readonly activity: WeekActivity
}

// The nearest in length to the session planned; the longest when its length is not known
const nearest = ({ minutes }: WeekPlanned) =>
  Order.mapInput(Order.Number, (activity: WeekActivity) =>
    minutes === null ? -activity.minutes : Math.abs(activity.minutes - minutes)
  )

// Each planned session with an activity of its sport family (any for a session of unknown sport:
// stillPlanned's rule), none twice while another is left: a warm-up is not the race after it. A
// session with none of its family is not in it
const pairsOf = (
  done: ReadonlyArray<WeekActivity>,
  planned: ReadonlyArray<WeekPlanned>
): ReadonlyArray<Pair> =>
  Arr.reduce(planned, Arr.empty<Pair>(), (pairs, entry) => {
    const family = Arr.filter(
      done,
      (activity) => entry.sport === null || sportFamily(activity.sport) === sportFamily(entry.sport)
    )
    const free = Arr.filter(
      family,
      (activity) => !Arr.some(pairs, (pair) => pair.activity === activity)
    )
    const left = Arr.isReadonlyArrayNonEmpty(free) ? free : family
    return Option.match(Arr.head(Arr.sort(left, nearest(entry))), {
      onNone: () => pairs,
      onSome: (activity) => [...pairs, { entry, activity }],
    })
  })

const dayOf = (inputs: WeekInputs, day: string): WeekDay => {
  const done = Arr.filter(inputs.activities, (activity) => activity.day === day)
  const planned = Arr.filter(inputs.planned, (entry) => entry.day === day)
  const pairs = pairsOf(done, planned)
  const state = day < inputs.today ? 'missed' : 'planned'
  return {
    day,
    today: day === inputs.today,
    sessions: [
      ...Arr.map(planned, (entry) =>
        Option.match(
          Arr.findFirst(pairs, (pair) => pair.entry === entry),
          {
            onNone: () => plannedSession(entry, state, day === inputs.today ? inputs.player : null),
            onSome: doneSession,
          }
        )
      ),
      ...Arr.map(
        Arr.filter(done, (activity) => !Arr.some(pairs, (pair) => pair.activity === activity)),
        extraSession
      ),
    ],
    decision: day === inputs.today && inputs.decision !== null ? stopped(inputs.decision) : null,
  }
}

// The morning's decision as the home says it, with its full stop
const stopped = (sentence: string) => (Str.endsWith('.')(sentence) ? sentence : `${sentence}.`)

// --- The figures

interface Totals {
  readonly count: number
  readonly hours: number
  readonly distance: number
  // null when activities were done and none has a load
  readonly load: number | null
  readonly ascent: number
}

const totalsOf = (activities: ReadonlyArray<WeekActivity>): Totals => {
  const loads = present(Arr.map(activities, (activity) => activity.load))
  return {
    count: activities.length,
    hours: sumOf(Arr.map(activities, (activity) => activity.minutes)) / 60,
    distance: sumOf(
      Arr.map(activities, (activity) => (isOnFoot(activity.sport) ? activity.km : null))
    ),
    load: activities.length > 0 && loads.length === 0 ? null : Num.sumAll(loads),
    ascent: sumOf(Arr.map(activities, (activity) => activity.ascent_m)),
  }
}

const inWeek = (activities: ReadonlyArray<WeekActivity>, monday: string) =>
  Arr.filter(activities, (activity) => activity.day >= monday && activity.day <= addDays(monday, 6))

// The REFERENCE_WEEKS Mondays before, from the first activity's week on
const referenceMondays = (week: string, firstDay: string | null): Array<string> =>
  firstDay === null
    ? []
    : pipe(
        Arr.range(1, REFERENCE_WEEKS),
        Arr.map((back) => addDays(week, -7 * back)),
        Arr.filter((monday) => monday >= mondayOf(firstDay)),
        Arr.reverse
      )

// The mean of the reference weeks' totals: one figure's
const meanOf = (weeks: ReadonlyArray<Totals>, pick: (totals: Totals) => number | null) =>
  mean(present(Arr.map(weeks, pick)))

// -1 under the reference, 0 as usual, 1 over it
type Side = -1 | 0 | 1

const byShare = (low: number, high: number) => (value: number, reference: number) => {
  if (reference === 0) {
    return value === 0 ? 0 : 1
  }
  const ratio = value / reference
  if (ratio > high) {
    return 1
  }
  return ratio < low ? -1 : 0
}

const byHours = (value: number, reference: number): Side => {
  if (value - reference > USUAL_SLEEP_H) {
    return 1
  }
  return reference - value > USUAL_SLEEP_H ? -1 : 0
}

const SIDES: Record<FigureKey, (value: number, reference: number) => Side> = {
  hours: byShare(1 - USUAL_SHARE, 1 + USUAL_SHARE),
  distance: byShare(1 - USUAL_SHARE, 1 + USUAL_SHARE),
  load: byShare(LOAD_LOW, LOAD_RATIO),
  ascent: byShare(1 - USUAL_SHARE, 1 + USUAL_SHARE),
  nights: byHours,
}

// How a figure stands: its word, and for a week still going under its usual the share it has
// reached. Such a week is not « moins » before its end (its nights are a mean, so they may be)
const standingOf = (
  key: FigureKey,
  value: number | null,
  reference: number | null,
  when: Week['when']
): Pick<Figure, 'word' | 'share'> => {
  const plain = (word: string) => ({ word, share: null })
  if (value === null) {
    return plain(when === 'future' ? 'à venir' : 'inconnue')
  }
  if (reference === null) {
    return plain('sans référence')
  }
  const side = SIDES[key](value, reference)
  if (side === 0) {
    return plain('comme d’habitude')
  }
  if (side === 1) {
    return plain('plus que d’habitude')
  }
  if (when !== 'current' || key === 'nights') {
    return plain('moins que d’habitude')
  }
  const share = value / reference
  return { word: `${fmt(share * 100)} % de l’habitude`, share }
}

interface Measured {
  readonly week: Totals
  readonly reference: ReadonlyArray<Totals>
  readonly nights: ReadonlyArray<number>
  readonly referenceNights: ReadonlyArray<number>
}

const figuresOf = (measured: Measured, when: Week['when']): Array<Figure> => {
  const known = when !== 'future'
  const values: Record<FigureKey, readonly [number | null, number | null]> = {
    hours: [measured.week.hours, meanOf(measured.reference, (totals) => totals.hours)],
    distance: [measured.week.distance, meanOf(measured.reference, (totals) => totals.distance)],
    load: [measured.week.load, meanOf(measured.reference, (totals) => totals.load)],
    ascent: [measured.week.ascent, meanOf(measured.reference, (totals) => totals.ascent)],
    nights: [mean(measured.nights), mean(measured.referenceNights)],
  }
  // Hours to the ten-thousandth (0.36 s): written to the minute, they fall on the minute the raw
  // seconds give, as every other page writes them. The totals are summed exact, rounded here once
  const digits: Record<FigureKey, number> = { hours: 4, distance: 1, load: 0, ascent: 0, nights: 4 }
  return Arr.map(['hours', 'distance', 'load', 'ascent', 'nights'] as const, (key) => {
    const [value, reference] = values[key]
    const shown = known ? round(value, digits[key]) : null
    const usual = round(reference, digits[key])
    return { key, value: shown, reference: usual, ...standingOf(key, shown, usual, when) }
  })
}

// Jouer, 1 h 40, 3 séances sur 5
const goalFigure = ({ name, amount, dose, rate }: DoseDone): GoalFigure => ({
  name,
  value: isSession({ dose }) ? minutesSaid(amount) : amountWords(amount, dose.unit),
  word: outOf({ dose }, rate),
})

// --- What the week says

interface Facts {
  readonly inputs: WeekInputs
  readonly when: Week['when']
  readonly sunday: string
  readonly sessions: ReadonlyArray<WeekSession & { readonly day: string }>
  readonly measured: Measured
  readonly referenceWeeks: number
  // The week's load over the reference's; null when either is unknown
  readonly ratio: number | null
}

const countOf = (facts: Facts, state: SessionState) =>
  Arr.filter(facts.sessions, (session) => session.state === state).length

const plannedCount = (facts: Facts) => facts.inputs.planned.length

// The kind of each day the week has been ill or injured, up to today (a week to come: all of them);
// a day both cover is the heavier's
const restingDays = (facts: Facts): ReadonlyArray<Resting['kind']> => {
  const last = facts.when === 'current' ? facts.inputs.today : facts.sunday
  return present(
    Arr.map(
      Arr.range(0, daysBetween(facts.inputs.week, last)),
      (offset) => restingOn(facts.inputs.statuses, addDays(facts.inputs.week, offset))?.kind ?? null
    )
  )
}

const isEmpty = (facts: Facts) =>
  facts.when !== 'future' &&
  facts.measured.week.count === 0 &&
  facts.measured.nights.length === 0 &&
  plannedCount(facts) === 0 &&
  (facts.inputs.first_day === null || facts.inputs.first_day > facts.sunday)

const RESTING: Record<Resting['kind'], string> = { ill: 'malade', injured: 'blessé' }

// Ill or injured today: the week, this one or the next, is read from there
const restingSays = (facts: Facts, status: Resting): Array<string> => {
  const waiting = countOf(facts, 'planned')
  return [
    `Tu es ${RESTING[status.kind]} depuis le ${shortDate(status.from)}.`,
    ...(waiting > 0
      ? [
          `${plural(waiting, 'séance')} ${waiting > 1 ? 'prévues attendent' : 'prévue attend'} que tu ailles mieux.`,
        ]
      : []),
  ]
}

const futureSays = (facts: Facts): Array<string> => {
  const count = plannedCount(facts)
  if (count === 0) {
    return ['Aucune séance prévue sur la montre pour cette semaine.']
  }
  const minutes = sumOf(Arr.map(facts.inputs.planned, (entry) => entry.minutes))
  return [
    `${counted(count, 'séance', 'prévue')}${minutes > 0 ? `, ${hours(minutes * 60)} au total` : ''}.`,
  ]
}

// The longest session still to come: the one to drop when the load ran ahead
const longestToCome = (facts: Facts) =>
  firstBy(
    Arr.filter(facts.sessions, (session) => session.state === 'planned'),
    Order.flip(Order.mapInput(Order.Number, (session: WeekSession) => session.minutes ?? 0))
  )

const aheadSays = (facts: Facts, ratio: number): Array<string> => {
  const reference = meanOf(facts.measured.reference, (totals) => totals.load)
  const weeks =
    facts.referenceWeeks === 1
      ? 'de la semaine d’avant'
      : `des ${facts.referenceWeeks} semaines d’avant`
  const said = `Ta charge est de ${fmt(facts.measured.week.load)}, ${fmt(ratio, 1)} fois ta moyenne ${weeks} (${fmt(reference)}).`
  if (facts.when !== 'current') {
    return [said]
  }
  const drop = longestToCome(facts)
  const left = daysBetween(facts.inputs.today, facts.sunday)
  if (drop !== undefined) {
    const minutes = drop.minutes === null ? '' : `, ${fmt(drop.minutes)} min`
    return [
      said,
      `Retire ou raccourcis « ${sessionName(drop.name)} » de ${weekday(drop.day)}${minutes}.`,
    ]
  }
  return left > 0 ? [said, `Garde les ${plural(left, 'jour')} restants faciles.`] : [said]
}

const behindSays = (facts: Facts, missed: number): Array<string> => {
  const toCome = countOf(facts, 'planned')
  return [
    `${counted(missed, 'séance', 'manquée')} sur ${plannedCount(facts)} ${plannedCount(facts) > 1 ? 'prévues' : 'prévue'}.`,
    ...(facts.when === 'current' && toCome > 0 ? [`Il en reste ${toCome} d’ici dimanche.`] : []),
  ]
}

const unplannedSays = (facts: Facts): string => {
  const count = facts.measured.week.count
  if (count === 0) {
    return 'Aucune séance prévue sur la montre cette semaine.'
  }
  return `Rien n’était prévu sur la montre, tu as fait ${plural(count, 'séance')}.`
}

// Nothing missed: what is done of the plan, and what is still to come
const planSaid = (planned: number, done: number, toCome: number) => {
  if (toCome === 0) {
    return planned > 1
      ? `Les ${planned} séances prévues sont faites.`
      : 'La séance prévue est faite.'
  }
  if (done === 0) {
    return `${counted(toCome, 'séance', 'prévue')} d’ici dimanche.`
  }
  return `${counted(done, 'séance', 'faite')} sur ${planned}, ${toCome} encore à venir.`
}

const onPlanSays = (facts: Facts): Array<string> => {
  const extra = countOf(facts, 'extra')
  return [
    planSaid(plannedCount(facts), countOf(facts, 'done'), countOf(facts, 'planned')),
    ...(extra > 0 ? [`Tu en as ajouté ${extra} en dehors du plan.`] : []),
  ]
}

// The first sentences: the first case that applies
const headline = (facts: Facts): Array<string> => {
  if (isEmpty(facts)) {
    return ['Aucune séance ni nuit enregistrée pour cette semaine.']
  }
  const resting = restingOn(facts.inputs.statuses, facts.inputs.today)
  if (
    resting !== null &&
    facts.when !== 'past' &&
    Arr.isReadonlyArrayNonEmpty(restingDays(facts))
  ) {
    return restingSays(facts, resting)
  }
  if (facts.when === 'future') {
    return futureSays(facts)
  }
  if (facts.ratio !== null && facts.ratio > LOAD_RATIO) {
    return aheadSays(facts, facts.ratio)
  }
  const missed = countOf(facts, 'missed')
  if (missed > 0) {
    return behindSays(facts, missed)
  }
  if (facts.when === 'past' && facts.measured.week.count === 0 && plannedCount(facts) === 0) {
    return ['Semaine de repos, aucune séance faite ni prévue.']
  }
  return plannedCount(facts) === 0 ? [unplannedSays(facts)] : onPlanSays(facts)
}

// Well again, or a week gone: what the days ill or injured took from it
const restedSays = (facts: Facts) => {
  const days = restingDays(facts)
  if (
    !Arr.isReadonlyArrayNonEmpty(days) ||
    facts.when === 'future' ||
    (facts.when === 'current' && restingOn(facts.inputs.statuses, facts.inputs.today) !== null)
  ) {
    return null
  }
  const each = Arr.map(
    Arr.dedupe(days),
    (kind) =>
      `${RESTING[kind]} ${plural(
        Arr.countBy(days, (one) => one === kind),
        'jour'
      )}`
  )
  return `Tu as été ${Arr.join(each, ' et ')} cette semaine.`
}

const firstWeekSays = (facts: Facts) =>
  facts.when !== 'future' && facts.referenceWeeks === 0 && facts.measured.week.count > 0
    ? 'C’est ta première semaine avec des données, pas encore de moyenne pour comparer.'
    : null

// The nearest race within RACE_WITHIN_DAYS of today (of its Monday, for a week to come)
const raceSays = (facts: Facts) => {
  if (facts.when === 'past') {
    return null
  }
  const from = facts.when === 'future' ? facts.inputs.week : facts.inputs.today
  const race = firstBy(
    Arr.filter(
      facts.inputs.races ?? [],
      (one) => one.date >= from && daysBetween(from, one.date) <= RACE_WITHIN_DAYS
    ),
    Order.mapInput(Order.String, (one: { readonly date: string }) => one.date)
  )
  if (race === undefined) {
    return null
  }
  const days = daysBetween(facts.inputs.today, race.date)
  return days === 0
    ? `« ${race.name} » est aujourd’hui.`
    : `« ${race.name} » est dans ${plural(days, 'jour')}, garde la semaine légère.`
}

const nightsSays = (facts: Facts) => {
  const { nights } = facts.measured
  const average = mean(nights)
  return average !== null &&
    nights.length >= MIN_NIGHTS &&
    Arr.every(nights, (night) => night < SLEEP_MIN_H)
    ? `Tes ${nights.length} nuits font ${hours(average * 3600)} en moyenne, toutes sous ${SLEEP_MIN_H} h.`
    : null
}

const painSays = (facts: Facts) => {
  const pain = firstBy(
    Arr.filter(facts.inputs.pains ?? [], (one) => one.worst >= PAIN_CAP),
    Order.flip(Order.mapInput(Order.Number, (one: { readonly worst: number }) => one.worst))
  )
  if (pain === undefined) {
    return null
  }
  // « Ton mollet droit est à 3 sur 10 », as the home page says it; a week gone « a été »
  const subject = painSubject(pain.label)
  const said =
    facts.when === 'past'
      ? pipe(subject, Str.replace(/ est$/u, ' a été'), Str.replace(/ sont$/u, ' ont été'))
      : subject
  return `${said} à ${fmt(pain.worst)} sur 10.`
}

const goalsSays = (facts: Facts) => {
  const goals = facts.inputs.goals
  // Nothing kept yet, the week still going: no « 0 action »
  return goals === null || goals.due === 0 || (goals.done === 0 && facts.when === 'current')
    ? null
    : `Tu as tenu ${plural(goals.done, 'action')} de tes objectifs sur ${goals.due}.`
}

const weightSays = (facts: Facts) => {
  const weight = facts.inputs.weight
  if (weight === null) {
    return null
  }
  const size = Math.abs(weight.kg_per_week)
  if (size < 0.05) {
    return 'Ton poids est stable, moins de 0,1 kg par semaine.'
  }
  return `Ton poids ${weight.kg_per_week < 0 ? 'baisse' : 'monte'} de ${fmt(size, 1)} kg par semaine.`
}

const saysOf = (facts: Facts): Array<string> =>
  Arr.take(
    [
      ...headline(facts),
      ...present([
        restedSays(facts),
        firstWeekSays(facts),
        raceSays(facts),
        nightsSays(facts),
        painSays(facts),
        goalsSays(facts),
        weightSays(facts),
      ]),
    ],
    3
  )

// --- The one thing to change next week

// The strength sessions the week's days left still hold
const stillHolds = (facts: Facts, apart: number) =>
  facts.when === 'current'
    ? Math.ceil((daysBetween(facts.inputs.today, facts.sunday) + 1) / apart)
    : 0

const goalChange = (facts: Facts): Change | null => {
  const lever = facts.inputs.goals?.lever ?? null
  return (
    lever && {
      kind: 'goal',
      text: `Pour «\u00A0${lever.title}\u00A0», ${Str.uncapitalize(lever.idea)}`,
      why: lever.fact,
      link: { goal: lever.goal },
    }
  )
}

const strengthChange = (facts: Facts): Change | null => {
  const { strength } = facts.inputs
  if (strength === null) {
    return null
  }
  // Done (the watch's and the logbook's), and still planned on the watch
  const count =
    strength.done +
    Arr.filter(
      facts.sessions,
      (session) => isStrength(session.sport) && session.state === 'planned'
    ).length
  return count + stillHolds(facts, strength.days_apart) >= strength.target
    ? null
    : {
        kind: 'strength',
        text: `Cale ${plural(strength.target, 'séance')} de renfo la semaine prochaine.`,
        why: `${fmt(count)} sur ${strength.target} cette semaine.`,
        link: 'strength',
      }
}

const proteinChange = (facts: Facts): Change | null => {
  const { protein } = facts.inputs
  const target = protein?.target_g ?? null
  // The days over: today's meals are not all eaten
  const days = Arr.filter(protein?.days ?? [], (day) => day.day < facts.inputs.today)
  const eaten = mean(Arr.map(days, (day) => day.protein_g))
  if (target === null || eaten === null || days.length < MIN_FOOD_DAYS) {
    return null
  }
  return eaten >= target * (1 - PROTEIN_SHORT)
    ? null
    : {
        kind: 'protein',
        text: `Ajoute des protéines, vise ${fmt(target)} g par jour.`,
        why: `${fmt(eaten)} g par jour en moyenne sur ${days.length} jours notés.`,
        link: 'food',
      }
}

// The sessions missed on a day no illness nor injury covered: those that say the plan asked too much
const missedWhileWell = (facts: Facts) =>
  Arr.filter(
    facts.sessions,
    (session) =>
      session.state === 'missed' && restingOn(facts.inputs.statuses, session.day) === null
  ).length

const changeOf = (facts: Facts): Change | null => {
  if (facts.when === 'future' || isEmpty(facts)) {
    return null
  }
  const missed = countOf(facts, 'missed')
  const nights = mean(facts.measured.nights)
  const load = facts.measured.week.load
  if (facts.ratio !== null && facts.ratio > LOAD_RATIO) {
    return {
      kind: 'load',
      text: `Allège la semaine prochaine, vise une charge vers ${fmt(meanOf(facts.measured.reference, (totals) => totals.load))}.`,
      why: `Cette semaine ${fmt(load)}, ${fmt(facts.ratio, 1)} fois ta moyenne.`,
      link: 'next',
    }
  }
  if (missedWhileWell(facts) >= MISSED_LIMIT) {
    return {
      kind: 'missed',
      text: 'Prévois moins de séances la semaine prochaine, et tiens-les.',
      why: `${counted(missed, 'séance', 'manquée')} sur ${plannedCount(facts)}.`,
      link: 'next',
    }
  }
  if (nights !== null && facts.measured.nights.length >= MIN_NIGHTS && nights < SLEEP_MIN_H) {
    return {
      kind: 'sleep',
      text: `Couche-toi plus tôt pour viser ${SLEEP_MIN_H} h par nuit.`,
      why: `Tes nuits font ${hours(nights * 3600)} en moyenne cette semaine.`,
      link: 'sleep',
    }
  }
  return (
    goalChange(facts) ??
    strengthChange(facts) ??
    proteinChange(facts) ?? {
      kind: 'go_on',
      text: 'Rien à changer, continue sur ce rythme.',
      why: `${missed === 0 ? 'Aucune séance manquée' : counted(missed, 'séance', 'manquée')}${facts.ratio === null ? '' : `, charge à ${fmt(facts.ratio, 1)} fois ta moyenne`}.`,
      link: null,
    }
  )
}

// --- The week

const volumeOf = (activities: ReadonlyArray<WeekActivity>, week: string): Array<VolumeWeek> =>
  Arr.map(Arr.range(1 - VOLUME_WEEKS, 0), (back) => {
    const monday = addDays(week, 7 * back)
    const within = inWeek(activities, monday)
    const hoursOf = (keep: (sport: string) => boolean) =>
      round(
        sumOf(Arr.map(within, (activity) => (keep(activity.sport) ? activity.minutes : null))) / 60,
        1
      ) ?? 0
    return {
      week: monday,
      run_h: hoursOf(isRun),
      bike_h: hoursOf(isBike),
      other_h: hoursOf((sport) => !isRun(sport) && !isBike(sport)),
    }
  })

const whenOf = (week: string, today: string): Week['when'] => {
  if (addDays(week, 6) < today) {
    return 'past'
  }
  return week > today ? 'future' : 'current'
}

// The days a session still to come can move to: from today (the week's Monday, for a week to
// come) to the next week's Sunday
const moveDaysOf = (week: string, today: string): Array<string> => {
  const from = week > today ? week : today
  const last = addDays(week, 13)
  return from > last
    ? []
    : Arr.map(Arr.range(0, daysBetween(from, last)), (offset) => addDays(from, offset))
}

export const weekOf = (inputs: WeekInputs): Week => {
  const { week, today } = inputs
  const sunday = addDays(week, 6)
  const when = whenOf(week, today)
  const earlier = referenceMondays(week, inputs.first_day)
  const nightsWithin = (from: string, to: string) =>
    Arr.map(
      Arr.filter(inputs.nights, (night) => night.day >= from && night.day <= to),
      (night) => night.sleep_s / 3600
    )
  const measured: Measured = {
    week: totalsOf(inWeek(inputs.activities, week)),
    reference: Arr.map(earlier, (monday) => totalsOf(inWeek(inputs.activities, monday))),
    nights: nightsWithin(week, sunday),
    referenceNights: nightsWithin(addDays(week, -7 * REFERENCE_WEEKS), addDays(week, -1)),
  }
  const referenceLoad = meanOf(measured.reference, (totals) => totals.load)
  const days = Arr.map(Arr.range(0, 6), (offset) => dayOf(inputs, addDays(week, offset)))
  const facts: Facts = {
    inputs,
    when,
    sunday,
    sessions: Arr.flatMap(days, (day) =>
      Arr.map(day.sessions, (session) => ({ ...session, day: day.day }))
    ),
    measured,
    referenceWeeks: earlier.length,
    ratio:
      measured.week.load !== null && referenceLoad !== null && referenceLoad > 0
        ? measured.week.load / referenceLoad
        : null,
  }
  // The last week to go to: today's, or the last planned day's when later
  const planned = inputs.last_planned === null ? null : mondayOf(inputs.last_planned)
  const lastWeek = planned !== null && planned > mondayOf(today) ? planned : mondayOf(today)
  return {
    week,
    today,
    when,
    previous:
      inputs.first_day !== null && mondayOf(inputs.first_day) < week ? addDays(week, -7) : null,
    next: addDays(week, 7) <= lastWeek ? addDays(week, 7) : null,
    says: saysOf(facts),
    empty: isEmpty(facts),
    days,
    reference_weeks: earlier.length,
    figures: figuresOf(measured, when),
    goal_figures: Arr.map(inputs.goals?.figures ?? [], goalFigure),
    change: changeOf(facts),
    move_days: moveDaysOf(week, today),
    volume: volumeOf(inputs.activities, week),
  }
}

// Why a move is refused, in French; null when it can go to Garmin. `taken`: the calendar entries
// already on its new day
export const moveRefusal = (move: {
  readonly today: string
  readonly from: string
  readonly to: string
  readonly taken: number
}): string | null => {
  if (move.from < move.today) {
    return 'Cette séance est passée, elle ne se déplace plus.'
  }
  if (move.to < move.today) {
    return 'Ce jour est passé. Choisis aujourd’hui ou un jour à venir.'
  }
  if (move.to === move.from) {
    return 'La séance est déjà ce jour-là.'
  }
  if (move.to > addDays(mondayOf(move.from), 13)) {
    return 'Choisis un jour de cette semaine ou de la suivante.'
  }
  return move.taken > 0 ? `Le ${longDay(move.to)} a déjà une séance. Choisis un autre jour.` : null
}
