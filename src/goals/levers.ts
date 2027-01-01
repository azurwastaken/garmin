import { Array as Arr, Number as Num, Option, Order, Result, String as Str, pipe } from 'effect'

import type { Instant } from '../caffeine/intake.ts'
import { EVENING, lengthWords } from '../day/words.ts'
import { addDays, mondayOf } from '../days.ts'
import { fmt, numberWord, plural } from '../format.ts'
import { clocksIn } from '../memory/clocks.ts'
import { fold } from '../words.ts'

import {
  atHome,
  DAYS_AHEAD,
  daysIn,
  daysOf,
  givenOver,
  isAtHome,
  rateOver,
  ratesOf,
  shareOf,
  shortOf,
  stepDown,
  sumOf,
  volumeOf,
  weakestFirst,
} from './adherence.ts'
import type { ActionAdherence, ActionDay, Judged, Known, Rate, Verdict } from './adherence.ts'
import { amountWords, doseOf, formsOf, inputOf, runOf, SkipReasonJson } from './goal.ts'
import type { Action, ActionInput, Challenge, Dose, Goal, SkipReason } from './goal.ts'

// What to do when an action slips, without I/O: why, asked once a week when its week is lost; then the
// one thing to try, the first of six rules that holds. Each rule reads only the days that say something
// of the action as it is now, at home and well. The sentences are written here, so that the page, the
// week and the MCP server say the same: a fact counted, what to try, what stays. A fact is never called
// a cause.

// Why it slipped

export interface SkipAsk {
  readonly action: Instant
  readonly day: string
}

// The question of the week, for the action furthest from what its week asks, of its last day undone;
// null: every week can still be held, too few of its days are known to judge it, or why is known: said,
// let go by, or a trip
export const skipAskOf = ({ goal, adherence, known }: Judged): SkipAsk | null => {
  const monday = mondayOf(known.today)
  if (Arr.some(goal.skips ?? [], ({ day }) => day >= monday)) {
    return null
  }
  const lost = Arr.flatMap(adherence.actions, ({ action, since, this_week }) => {
    const short = shortOf(this_week)
    if (action.check !== null || !this_week.judged || short <= 0) {
      return []
    }
    const undone = Arr.filter(this_week.days, ({ state }) => state === 'missed' || state === 'free')
    if (Arr.some(undone, ({ day }) => known.away.has(day))) {
      return []
    }
    return Arr.map(
      // An answer is refused of a day before the present run, and takes away what is noted of its day,
      // even the few minutes that saved nothing
      Option.toArray(Arr.findLast(undone, ({ day, amount }) => day >= since && amount === null)),
      ({ day }) => ({ action: action.id, day, short })
    )
  })
  return pipe(
    Arr.sort(
      lost,
      Order.flip(Order.mapInput(Order.Number, ({ short }: { short: number }) => short))
    ),
    Arr.head,
    Option.map(({ action, day }) => ({ action, day })),
    Option.getOrNull
  )
}

export interface Cause {
  readonly why: SkipReason
  readonly times: number
}

// The days a cause counts for
const CAUSE_DAYS = 28

// The causes said of an action as it is now, over the last 28 days, the most said first, then in the
// order they are offered. A day done since, away or excused counts no more
export const causesOf = (
  { goal, method, known }: Pick<Judged, 'goal' | 'known' | 'method'>,
  action: Action
): ReadonlyArray<Cause> => {
  const from = addDays(known.today, -CAUSE_DAYS)
  const span = { from: action.from > from ? action.from : from, to: known.today }
  const days = Arr.map(daysOf(formsOf(method, action), goal.ticks, known, span), atHome(known))
  const missed = new Set(Arr.flatMap(days, ({ day, state }) => (state === 'missed' ? [day] : [])))
  const said = Arr.filter(
    goal.skips ?? [],
    (skip) => skip.action === action.id && missed.has(skip.day)
  )
  const counted = Arr.map(SkipReasonJson.literals, (why) => ({
    why,
    times: Arr.filter(said, (skip) => skip.why === why).length,
  }))
  return Arr.sort(
    Arr.filter(counted, ({ times }) => times > 0),
    Order.flip(Order.mapInput(Order.Number, ({ times }: Cause) => times))
  )
}

// The moment of an action

export type Moment = 'morning' | 'noon' | 'evening'

// In this order: « petit-déjeuner » is not « déjeuner », and the coffee is the one of its meal
const MOMENT_WORDS: ReadonlyArray<readonly [Moment, RegExp]> = [
  ['morning', /\bpetit[- ]dej/u],
  ['noon', /\b(?:dejeuner|sieste)\b/u],
  ['evening', /\bdiner\b|\bcoucher\b|\bau lit\b/u],
  ['morning', /\bcafe\b|\breveil|\blever\b/u],
]

// Until when each one lasts; the evening's, when it is late for one more
const UNTIL: Record<Moment, string> = { morning: '11:00', noon: '17:00', evening: EVENING }

const clockMoment = (clock: string): Moment => {
  if (clock < UNTIL.morning) {
    return 'morning'
  }
  return clock < UNTIL.noon ? 'noon' : 'evening'
}

// The moment a cue names, by its clock first, then by its words; null: it names none
export const momentOf = (cue: string): Moment | null => {
  const said = fold(cue)
  return pipe(
    Arr.head(clocksIn(said, [])),
    Option.map(({ clock }) => clockMoment(clock)),
    Option.orElse(() =>
      Option.map(
        Arr.findFirst(MOMENT_WORDS, ([, words]) => words.test(said)),
        ([moment]) => moment
      )
    ),
    Option.getOrNull
  )
}

// When the moment a cue names is over, never before a clock it says; one that names none has the day
export const cueOver = (cue: string): string => {
  const until = UNTIL[momentOf(cue) ?? 'evening']
  const said = Option.getOrNull(Arr.head(clocksIn(fold(cue), [])))
  return said === null || said.clock < until ? until : said.clock
}

// The moments offered to an action, in this order
export const MOMENT_CUES: ReadonlyArray<readonly [Moment, string]> = [
  ['noon', 'après le déjeuner'],
  ['evening', 'après le dîner'],
  ['morning', 'après le petit-déjeuner'],
]

// The moments any form of an action had
const momentsHad = ({ method }: Judged, action: Action): ReadonlySet<Moment | null> =>
  new Set(Arr.map(formsOf(method, action), (form) => momentOf(form.action.cue)))

// What the goals in front ask

// Those in front ask more minutes a week than they were ever given in one of the last four; on: the
// goal that says it, other: the one it names
export interface Front {
  readonly on: Goal['id']
  readonly other: Pick<Goal, 'id' | 'title'>
  readonly planned: number
  readonly best: number
}

const minutesDoseOf = (action: Pick<Action, 'dose'>): Dose | null => {
  const dose = doseOf(action)
  return dose?.unit === 'min' ? dose : null
}

const plannedOf = ({ method }: Judged) =>
  Num.sumAll(
    Arr.map(method.actions, (action) => action.per_week * (minutesDoseOf(action)?.target ?? 0))
  )

// A week that could hold what a goal asks now: every action that asks minutes was already as it is on
// the Monday, and no day of it was ill or away
const couldHold = ({ method, known }: Judged, week: Arr.NonEmptyReadonlyArray<string>) =>
  Arr.every(
    Arr.filter(method.actions, (action) => minutesDoseOf(action) !== null),
    (action) => action.from <= Arr.headNonEmpty(week)
  ) && Arr.every(week, isAtHome(known))

// Not held, and something can still be tried on it as it is
const isSlipping = (verdict: Verdict | null) =>
  verdict?.kind === 'adapt' || (verdict?.kind === 'change' && verdict.because === 'not-followed')

const isUnder = (rate: Rate, share: number) => (shareOf(rate) ?? 1) < share

// The actions under 80 % of a method that does not hold, the weakest first; none of one that does
const slippingOf = ({ verdict, adherence }: Judged): ReadonlyArray<ActionAdherence> =>
  isSlipping(verdict)
    ? Arr.filter(weakestFirst(adherence.actions), ({ week }) => isUnder(week, 0.8))
    : []

// An action's last seven counted days, read at home and well: the verdict counts a trip as missed
const weekAtHome = ({ action, days }: ActionAdherence, known: Known): Rate => {
  const states = Arr.map(Arr.map(days, atHome(known)), ({ state }) => state)
  return sumOf(Arr.take(ratesOf(action.per_week, states), 1))
}

const slipsAtHome = (known: Known) => (row: ActionAdherence) => isUnder(weekAtHome(row, known), 0.8)

export const frontOf = (goals: ReadonlyArray<Judged>): Front | null => {
  const asking = Arr.filter(
    goals,
    (one) => one.verdict !== null && one.goal.priority === 'focus' && plannedOf(one) > 0
  )
  const [first] = asking
  if (first === undefined || asking.length < 2) {
    return null
  }
  const monday = mondayOf(first.known.today)
  const weeks = Arr.map([4, 3, 2, 1] as const, (back) =>
    Arr.makeBy(7, (day) => addDays(monday, day - 7 * back))
  )
  const planned = Num.sumAll(Arr.map(asking, plannedOf))
  const best = Arr.max(
    Arr.map(weeks, (week) => Num.sumAll(Arr.map(asking, (one) => givenOver(one, week, 'min')))),
    Order.Number
  )
  const isFair = Arr.some(weeks, (week) => Arr.every(asking, (one) => couldHold(one, week)))
  const on = Arr.findFirst(asking, (one) => Arr.some(slippingOf(one), slipsAtHome(one.known)))
  if (!isFair || planned <= best || Option.isNone(on)) {
    return null
  }
  const { goal } = on.value
  const other = Arr.findFirst(asking, (one) => one.goal.id !== goal.id)
  return Option.getOrNull(
    Option.map(other, ({ goal: { id, title } }) => ({
      on: goal.id,
      other: { id, title },
      planned,
      best,
    }))
  )
}

// What to try

type LeverKind =
  | 'anchor_cue'
  | 'auto_short'
  | 'avoid_heavy_days'
  | 'cut_dose'
  | 'define_next_step'
  | 'lower_target'
  | 'move_slot'
  | 'narrow_focus'
  | 'use_short'

// What it changes in the file: the action, or the place of another goal
type LeverChange =
  | { readonly of: 'action'; readonly to: ActionInput }
  | { readonly of: 'goal'; readonly id: Goal['id']; readonly priority: 'maintain' }

// fact: what was counted; idea: the one thing to try; line: what stays, or how. Change null: nothing
// is written but the seven days that try it
export interface Lever {
  readonly kind: LeverKind
  readonly action: Instant
  readonly fact: string
  readonly idea: string
  readonly line: string
  readonly change: LeverChange | null
}

const inWords = (count: number) => numberWord(count) ?? fmt(count)
export const isSession = (action: Pick<Action, 'dose'>) => minutesDoseOf(action) !== null
// « trois séances », or « trois fois » of what is no session
export const timesWords = (action: Pick<Action, 'dose'>, count: number) => {
  const word = count > 1 ? 'séances' : 'séance'
  return `${inWords(count)} ${isSession(action) ? word : 'fois'}`
}
// « 4 séances sur 5 »
export const outOf = (action: Pick<Action, 'dose'>, { done, due }: Rate) =>
  `${isSession(action) ? plural(done, 'séance') : `${fmt(done)} fois`} sur ${fmt(due)}`

// « 45 minutes », « 1 h 30 », « 10 pages »
const amountSaid = (amount: number, unit: string) => {
  if (unit !== 'min') {
    return amountWords(amount, unit)
  }
  return amount < 60 ? amountWords(amount, amount > 1 ? 'minutes' : 'minute') : lengthWords(amount)
}

// What stays of an action: « Garde 45 minutes, cinq fois cette semaine. »
const keptWords = (action: Action) => {
  const dose = doseOf(action)
  const times = `${inWords(action.per_week)} fois cette semaine.`
  return dose === null
    ? `Toujours ${times}`
    : `Garde ${amountSaid(dose.target, dose.unit)}, ${times}`
}

type Tried = Pick<Lever, 'idea' | 'line'> & { readonly change: LeverChange | null }

const changing = (action: Action, to: Partial<ActionInput>): LeverChange => ({
  of: 'action',
  to: { ...inputOf(action), ...to },
})

// A step less of each time; null: there is none
const lessLong = (action: Action): Tried | null => {
  const dose = doseOf(action)
  const down = dose && stepDown(dose)
  return dose === null || down === null
    ? null
    : {
        idea: `Essaie ${amountSaid(down, dose.unit)}.`,
        line: `${Str.capitalize(action.cue)}, ${inWords(action.per_week)} fois cette semaine.`,
        change: changing(action, { dose: { ...dose, target: down } }),
      }
}

// A time less a week; null: it is once a week already
const lessOften = (action: Action): Tried | null => {
  const dose = doseOf(action)
  const kept = dose === null ? 'Toujours' : `Garde ${amountSaid(dose.target, dose.unit)}`
  return action.per_week === 1
    ? null
    : {
        idea: `Essaie ${inWords(action.per_week - 1)} fois par semaine.`,
        line: `${kept} ${action.cue}.`,
        change: changing(action, { per_week: action.per_week - 1 }),
      }
}

// The first moment the action never had; null: it had them all, or nobody can tell which it has
const elsewhere = (action: Action, had: ReadonlySet<Moment | null>): Tried | null =>
  momentOf(action.cue) === null
    ? null
    : pipe(
        Arr.findFirst(MOMENT_CUES, ([moment]) => !had.has(moment)),
        Option.map(([, cue]) => ({
          idea: `Essaie ${cue}.`,
          line: keptWords(action),
          change: changing(action, { cue }),
        })),
        Option.getOrNull
      )

// An evening is given up for the morning, unless it was one before; else only the days are chosen
const lighterDays = (action: Action, had: ReadonlySet<Moment | null>): Tried => {
  const line = keptWords(action)
  return momentOf(action.cue) === 'evening' && !had.has('morning')
    ? {
        idea: 'Essaie le matin, les jours sans sortie longue.',
        line,
        change: changing(action, { cue: 'le matin' }),
      }
    : { idea: 'Choisis les jours sans sortie longue.', line, change: null }
}

// What answers a cause said three times, and how it is said; null: nothing can be changed
const answerTo = (
  { why, times }: Cause,
  action: Action,
  had: ReadonlySet<Moment | null>
): Omit<Lever, 'action'> | null => {
  const often = `${Str.capitalize(inWords(times))} fois en 28 jours`
  const session = isSession(action)
  const lever = (kind: LeverKind, fact: string, tried: Tried | null) =>
    tried && { kind, fact, ...tried }
  switch (why) {
    case 'forgot': {
      return lever('anchor_cue', `En 28 jours, tu as oublié ${timesWords(action, times)}.`, {
        idea: 'Prépare tout la veille, bien en vue.',
        line: `Ton repère reste «\u00A0${action.cue}\u00A0».`,
        change: null,
      })
    }
    case 'no_time': {
      return lever(
        'move_slot',
        `${often}, tu as manqué de temps.`,
        elsewhere(action, had) ?? lessOften(action)
      )
    }
    case 'tired': {
      return lever(
        'avoid_heavy_days',
        `${often}, la fatigue a pris le dessus.`,
        lighterDays(action, had)
      )
    }
    case 'too_long': {
      return lever(
        'cut_dose',
        session
          ? `En 28 jours, ${timesWords(action, times)} t’ont paru trop longues.`
          : `${often}, c’était trop long.`,
        lessLong(action) ?? lessOften(action)
      )
    }
    case 'unclear': {
      return lever('define_next_step', `${often}, tu ne savais pas par où commencer.`, {
        idea: 'Note le premier pas à faire.',
        line: session
          ? 'Choisis-le à la fin de la séance d’avant.'
          : 'Choisis-le dès la fois d’avant.',
        change: null,
      })
    }
  }
}

// The levers a rule finds for an action, the best first
type Rule = (row: ActionAdherence, judged: Judged, front: Front | null) => ReadonlyArray<Lever>

const TRIP_DAYS = 4

// Away today, and for most of the seven days from it: the short version holds them
const away: Rule = ({ action }, { known }) => {
  const way = known.away.get(known.today)
  const dose = doseOf(action)
  const ahead = daysIn({ from: known.today, to: addDays(known.today, DAYS_AHEAD) })
  const gone = Arr.filter(ahead, (day) => known.away.has(day))
  if (way === undefined || gone.length < TRIP_DAYS || dose === null) {
    return []
  }
  const short = amountSaid(dose.short, dose.unit)
  const stays = `pour la régularité. La cible reste à ${amountSaid(dose.target, dose.unit)}.`
  return [
    {
      kind: 'use_short',
      action: action.id,
      fact: `Tu es en ${way === 'travel' ? 'déplacement' : 'vacances'} cette semaine.`,
      idea: isSession(action)
        ? `Essaie les séances de ${short}.`
        : `Essaie la version courte, ${short}.`,
      line: isSession(action) ? `Elles comptent ${stays}` : `Elle compte ${stays}`,
      change: null,
    },
  ]
}

const CAUSE_TIMES = 3

const sameCause: Rule = ({ action }, judged) => {
  const had = momentsHad(judged, action)
  return pipe(
    causesOf(judged, action),
    Arr.filter(({ times }) => times >= CAUSE_TIMES),
    Arr.flatMap((cause) => {
      const answer = answerTo(cause, action, had)
      return answer === null ? [] : [{ ...answer, action: action.id }]
    })
  )
}

const HELD_DAYS = 14

// The times are held and the amount is not: a step less, never a time less, which is what holds
const heldShort: Rule = ({ action }, { goal, method, known }) => {
  const dose = doseOf(action)
  const down = dose && stepDown(dose)
  const from = addDays(known.today, -HELD_DAYS)
  if (dose === null || down === null || action.from > from) {
    return []
  }
  const days = Arr.map(
    daysOf(formsOf(method, action), goal.ticks, known, { from, to: addDays(known.today, -1) }),
    atHome(known)
  )
  const held = rateOver(
    action.per_week,
    Arr.map(days, (day) => day.state)
  )
  const volume = volumeOf(action.per_week, days)
  if ((shareOf(held) ?? 0) < 0.7 || volume === null || (shareOf(volume) ?? 1) >= 0.55) {
    return []
  }
  const spent = (amount: number) =>
    dose.unit === 'min' ? lengthWords(amount) : amountWords(amount, dose.unit)
  return [
    {
      kind: 'lower_target',
      action: action.id,
      fact: `Tu as tenu ${outOf(action, held)} et fait ${spent(volume.done)} sur ${spent(volume.due)}.`,
      idea: `Essaie ${amountSaid(down, dose.unit)} ${action.cue}.`,
      line: `Garde ${timesWords(action, action.per_week)} par semaine.`,
      change: changing(action, { dose: { ...dose, target: down } }),
    },
  ]
}

const tooMuchAsked: Rule = (row, { goal, known }, front) =>
  front === null || front.on !== goal.id || !slipsAtHome(known)(row)
    ? []
    : [
        {
          kind: 'narrow_focus',
          action: row.action.id,
          fact: `Tu prévois ${lengthWords(front.planned)} par semaine. Ton maximum sur les quatre dernières est de ${lengthWords(front.best)}.`,
          idea: `Passe «\u00A0${front.other.title}\u00A0» en entretien.`,
          line: 'Garde juste le minimum pour laisser du temps à celui-ci.',
          change: { of: 'goal', id: front.other.id, priority: 'maintain' },
        },
      ]

const noNextStep: Rule = (row, { goal, known }) => {
  const { action } = row
  const week = weekAtHome(row, known)
  if (
    (goal.milestones ?? []).length === 0 ||
    (goal.next_step ?? null) !== null ||
    !isUnder(week, 0.6)
  ) {
    return []
  }
  return [
    {
      kind: 'define_next_step',
      action: action.id,
      fact: `Tu as tenu ${outOf(action, week)} ces sept derniers jours. La prochaine étape reste à définir.`,
      idea: 'Choisis un premier pas précis.',
      line: 'Note-le dans «\u00A0Prochaine étape\u00A0».',
      change: null,
    },
  ]
}

const COMPARED_DAYS = 56
const GROUP_DAYS = 8
const GROUP_GAP = 30

export const percentOf = (rate: Rate) => Math.round(100 * (shareOf(rate) ?? 0))

// Whether a hard day is held less: over the last 56 days that can tell, eight of each kind at least and
// thirty points apart
const hardDays: Rule = ({ action, since }, { goal, method, known }) => {
  const dose = doseOf(action)
  if (dose === null) {
    return []
  }
  const canTell = ({ day, state }: ActionDay) =>
    state !== 'unknown' && state !== 'before' && known.hard.has(day)
  const span = { from: since, to: addDays(known.today, -1) }
  const days = pipe(
    daysOf(runOf(formsOf(method, action)), goal.ticks, known, span),
    Arr.map(atHome(known)),
    Arr.filter(canTell),
    Arr.takeRight(COMPARED_DAYS)
  )
  const [hard, others] = Arr.partition(days, (day) =>
    known.hard.get(day.day) === true ? Result.succeed(day) : Result.fail(day)
  )
  if (days.length < COMPARED_DAYS || Math.min(others.length, hard.length) < GROUP_DAYS) {
    return []
  }
  const heldOn = (group: ReadonlyArray<ActionDay>) =>
    rateOver(
      action.per_week,
      Arr.map(group, (day) => day.state)
    )
  const [onHard, onOthers] = [heldOn(hard), heldOn(others)]
  if (percentOf(onOthers) - percentOf(onHard) < GROUP_GAP) {
    return []
  }
  return [
    {
      kind: 'auto_short',
      action: action.id,
      fact: `Sur ${COMPARED_DAYS} jours, tu as tenu ${outOf(action, onHard)} les jours de nuit courte ou de grosse séance de sport, et ${onOthers.done} sur ${onOthers.due} les autres jours.`,
      idea: `Commence par ${amountSaid(dose.short, dose.unit)} les jours difficiles.`,
      line: `La version courte passe en premier. Ta cible reste à ${amountSaid(dose.target, dose.unit)}.`,
      change: null,
    },
  ]
}

// In their order; always: read of every action, even while the method holds, else only of those under
// 80 % of a method that does not
const RULES: ReadonlyArray<{ readonly rule: Rule; readonly always: boolean }> = [
  { rule: away, always: false },
  { rule: sameCause, always: false },
  { rule: heldShort, always: true },
  { rule: tooMuchAsked, always: false },
  { rule: noNextStep, always: false },
  { rule: hardDays, always: false },
]

// The first rule that holds, for the weakest action it holds for, but what was tried lately (see
// triedLately); null: nothing to try, or nothing to say yet
export const leverOf = (
  judged: Judged,
  front: Front | null,
  tried: ReadonlyArray<Pick<Challenge, 'action' | 'lever'>>
): Lever | null => {
  const { verdict, adherence } = judged
  if (!isSlipping(verdict) && verdict?.kind !== 'keep') {
    return null
  }
  const every = weakestFirst(adherence.actions)
  const slipping = slippingOf(judged)
  return pipe(
    RULES,
    Arr.flatMap(({ rule, always }) =>
      Arr.flatMap(always ? every : slipping, (row) => rule(row, judged, front))
    ),
    Arr.findFirst(
      ({ kind, action }) => !Arr.some(tried, (one) => one.action === action && one.lever === kind)
    ),
    Option.getOrNull
  )
}
