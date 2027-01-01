import { Array as Arr, Option, String as Str, pipe } from 'effect'

import { addDays, daysBetween } from '../../days.ts'
import { dayMonth, fmt, plural, shortDate, spanWords, withYear } from '../../format.ts'
import type { Rate } from '../../goals/adherence.ts'
import { isOutOfReach } from '../../goals/challenges.ts'
import type { ChallengeSeen, Comeback } from '../../goals/challenges.ts'
import { amountWords, doseOf, SKIP_WORDS } from '../../goals/goal.ts'
import type { Action, ActionInput, Milestone, SkipReason } from '../../goals/goal.ts'
import { isSession, percentOf, timesWords } from '../../goals/levers.ts'
import type { FormSeen, GoalView } from '../../goals/plans.ts'

import { checkWords, percentWords, reachWords, wholeWords, withUnit } from './words.ts'

// What a goal's card says when an action slips, in French: why, asked once a week; seven days of trying
// something else; a rhythm found again; two forms of an action side by side; and where the pace leads.
// Facts beside one another, never one as the cause of the other.

// An action, for how its times are called: a séance when it has a duration
type Timed = Pick<Action, 'dose'>

export const askWords = (action: Timed) =>
  isSession(action) ? 'Pourquoi as-tu sauté une séance\u00A0?' : 'Qu’est-ce qui a bloqué ?'

// Once it is answered, or let go by
export const answeredWords = (why: SkipReason | null) =>
  why === null
    ? 'Tu peux reprendre dès la prochaine fois.'
    : `Tu as répondu «\u00A0${SKIP_WORDS[why]}\u00A0».`

const spanSaid = (from: string, to: string, today: string) =>
  Str.capitalize(spanWords(shortDate, from, to, today))

// Seven days of trying

const TITLES: Readonly<Record<ChallengeSeen['state'], string>> = {
  active: 'Défi en cours',
  won: 'Défi réussi',
  expired: 'Défi terminé',
}

// Beside a figure: 5 séances, 3 jours
const countWords = (challenge: ChallengeSeen, action: Timed, count: number) =>
  `${plural(count, isSession(action) ? 'séance' : 'jour')}${wholeWords(challenge, action, count)}`

const leftWords = (challenge: ChallengeSeen, action: Timed, today: string) => {
  const { state, until, rate } = challenge
  if (state === 'active') {
    const days = daysBetween(today, until)
    return days === 0 ? 'Dernier jour' : `Encore ${plural(days, 'jour')}`
  }
  const lacking = rate.due - rate.done
  return lacking > 0 ? `Il manquait ${countWords(challenge, action, lacking)}` : 'Objectif atteint'
}

// What is tried, and once the first day is on its way, how many times are left; once they no longer fit
// in the days left, that each still counts
const activeWords = (challenge: ChallengeSeen, action: Timed, today: string) => {
  const { idea, from, rate } = challenge
  const left = rate.due - rate.done
  if (isOutOfReach(challenge)) {
    return `Tu ne peux plus ${reachWords(action, rate.due)}${wholeWords(challenge, action, rate.due)} dans ce défi. Chaque ${isSession(action) ? 'séance' : 'fois'} compte encore dans ton suivi.`
  }
  return rate.done === 0 && from === today
    ? idea
    : `${idea} Encore ${timesWords(action, left)}${wholeWords(challenge, action, left)} pour tenir ton défi.`
}

// Against the seven days before, when they asked as much
const overWords = ({ before, rate }: ChallengeSeen, action: Timed) => {
  if (before === null || before.due !== rate.due) {
    return null
  }
  const gap = rate.done - before.done
  return gap === 0
    ? 'Tu en as tenu autant que la semaine précédente.'
    : `Tu as tenu ${timesWords(action, Math.abs(gap))} de ${gap > 0 ? 'plus' : 'moins'} que la semaine précédente.`
}

export const challengeWords = (challenge: ChallengeSeen, action: Timed, today: string) => ({
  title: TITLES[challenge.state],
  of: `sur ${countWords(challenge, action, challenge.rate.due)}`,
  dates: spanSaid(challenge.from, challenge.until, today),
  left: leftWords(challenge, action, today),
  line:
    challenge.state === 'active'
      ? activeWords(challenge, action, today)
      : overWords(challenge, action),
})

// Of a goal, its actions together
export const comebackWords = (
  { since, before, weeks: [first, second] }: Comeback,
  actions: ReadonlyArray<Timed>,
  today: string
) => {
  const times = Arr.every(actions, isSession) ? plural(first.done, 'séance') : `${first.done} fois`
  const one = `${times} sur ${first.due}`
  const isSame = first.done === second.done && first.due === second.due
  return {
    title: `Depuis le ${withYear(shortDate, since, today)}`,
    line: `Deux semaines de suite${isSame ? ` à ${one}` : `, à ${one} puis ${second.done} sur ${second.due}`}. Avant le changement, c’était ${before.done} sur ${before.due}.`,
  }
}

// Periods side by side

export interface Period {
  readonly title: string
  readonly note: string
  readonly rate: Rate
  readonly said: string
}

// A challenge and the seven days before it; none when these say too little
export const weeksCompared = (
  { from, until, rate, before }: ChallengeSeen,
  today: string
): ReadonlyArray<Period> =>
  before === null
    ? []
    : [
        {
          title: 'La semaine d’avant',
          note: spanSaid(addDays(from, -7), addDays(from, -1), today),
          rate: before,
          said: `${percentWords(before)} %`,
        },
        {
          title: 'Pendant le défi',
          note: spanSaid(from, until, today),
          rate,
          said: `${percentWords(rate)} %`,
        },
      ]

const FORMS_SHOWN = 3

type FormTold = FormSeen & { readonly last: NonNullable<FormSeen['last']> }

const isTold = (form: FormSeen): form is FormTold => form.last !== null

const pointsWords = (then: Rate, now: Rate) => {
  const gap = percentOf(now) - percentOf(then)
  return gap === 0
    ? 'Pareil aujourd’hui'
    : `Aujourd’hui, ${gap > 0 ? '+' : '−'}${plural(Math.abs(gap), 'point')}`
}

// The forms one action had, over their last fourteen days, three at most, the present one last; none
// unless it and another can be told. Named by what they ask when it changed, else by their moment; what
// else changed is said beside, so that asking for less is not read as doing better
export const formsCompared = (
  forms: ReadonlyArray<FormSeen>,
  today: string
): ReadonlyArray<Period> => {
  const told = Arr.takeRight(Arr.filter(forms, isTold), FORMS_SHOWN)
  return pipe(
    Arr.last(told),
    Option.filter(({ until }) => until === null && told.length > 1),
    Option.match({
      onNone: () => [],
      onSome: (now) => {
        const isRenamed = Arr.some(told, ({ text }) => text !== now.text)
        const isMoved = isRenamed && Arr.some(told, ({ cue }) => cue !== now.cue)
        const isPaced = Arr.some(told, (form) => form.per_week !== now.per_week)
        const isShortened = Arr.some(told, ({ dose }) => dose?.short !== now.dose?.short)
        return Arr.map(told, ({ text, cue, dose, per_week, until, last }) => {
          const asked = Arr.join(
            [
              ...(isMoved ? [cue] : []),
              ...(dose === null ? [] : [amountWords(dose.target, dose.unit)]),
              ...(dose === null || isPaced ? [`${per_week} fois par semaine`] : []),
              ...(dose !== null && isShortened
                ? [`version courte ${amountWords(dose.short, dose.unit)}`]
                : []),
            ],
            ' · '
          )
          const percent = `${percentWords(last.rate)} %`
          return {
            title: Str.capitalize(isRenamed ? text : cue),
            note: `${spanSaid(last.from, last.to, today)} · ${asked}`,
            rate: last.rate,
            said:
              until === null
                ? `Forme actuelle · ${percent}`
                : `${percent} · ${pointsWords(last.rate, now.last.rate)}`,
          }
        })
      },
    })
  )
}

// Another form of an action, as it is chosen: by its moment, or by what it asks when that changes, then
// all it asks, so that nothing else of it changes unsaid
export const variantWords = (to: ActionInput, now: ActionInput) => {
  const [dose, was] = [doseOf(to), doseOf(now)]
  // In another unit nothing is the same
  const before = dose === null || was?.unit === dose.unit ? was : null
  const isRenamed = to.text !== now.text
  return {
    title: Str.capitalize(isRenamed ? to.text : to.cue),
    detail: pipe(
      [
        isRenamed ? to.cue : null,
        dose === null ? null : amountWords(dose.target, dose.unit),
        dose === null && before !== null ? 'sans durée' : null,
        `${to.per_week} fois par semaine`,
        dose === null || dose.short === before?.short
          ? null
          : `version courte ${amountWords(dose.short, dose.unit)}`,
        dose === null || dose.step === before?.step
          ? null
          : `pas de ${amountWords(dose.step, dose.unit)}`,
        to.check === null ? null : checkWords(to.check),
        to.check === null && now.check !== null ? 'à cocher' : null,
      ],
      Arr.filter((part) => part !== null),
      Arr.join(' · ')
    ),
  }
}

// Milestones

// From a year away with its year, since the day alone would say the nearest one
export const dated = (write: (day: string) => string, day: string, today: string) =>
  Math.abs(daysBetween(today, day)) < 365 ? write(day) : `${write(day)} ${Str.slice(day, 0, 4)}`

// 15 févr.
export const markDate = (day: string, today: string) => dated(dayMonth, day, today)

type Marks = ReadonlyArray<Pick<Milestone, 'done'>>

const reached = (marks: Marks) => Arr.countBy(marks, ({ done }) => done !== null)

export const marksWords = (marks: Marks) => `${reached(marks)} sur ${marks.length}`

// Said once one is ticked, added, changed or gone
export const marksSaid = (marks: Marks) =>
  marks.length === 0 ? 'Aucun jalon.' : `${plural(reached(marks), 'jalon')} sur ${marks.length}.`

// Where the pace leads

// An estimate: 62 h, never to the minute from an hour up
export const estimateWords = (amount: number, unit: string) =>
  unit === 'min' && amount >= 60
    ? `${fmt(Math.round(amount / 60))} h`
    : amountWords(Math.round(amount), unit)

type Aimed = Pick<GoalView, 'pace' | 'by' | 'measure'>

// « livres finis », and « VO2 max » as it is
const insideWords = (label: string) =>
  /^\p{Lu}[\p{Lu}\d]/u.test(label) ? label : Str.uncapitalize(label)

// Whether so much of a measure is its target or past it
export const reaches = (
  { start, target }: Pick<NonNullable<Aimed['measure']>, 'start' | 'target'>,
  amount: number
) => (target >= start ? amount >= target : amount <= target)

// The measure on that day, or its target once the trend goes past it
const measureWords = (
  { amount, unit }: { readonly amount: number; readonly unit: string },
  measure: NonNullable<Aimed['measure']>,
  day: string
) => {
  const { label, target } = measure
  const isPast = reaches(measure, amount)
  const when = `${isPast ? 'avant le' : 'le'} ${day}.`
  return {
    figure: withUnit(isPast ? target : amount, unit),
    rest: unit === '' ? `${insideWords(label)} ${when}` : when,
    source: `La tendance de tes mesures est prolongée jusqu’au ${day}.`,
  }
}

const volumeWords = (
  { amount, unit }: { readonly amount: number; readonly unit: string },
  day: string
) => {
  const counted =
    unit === 'min' ? 'La durée réelle de chaque séance' : 'La quantité réelle de chaque jour'
  return {
    figure: estimateWords(amount, unit),
    rest: `d’ici le ${day}.`,
    source: `Le rythme des 28 derniers jours est prolongé jusqu’au ${day}. ${counted} compte, y compris les versions courtes. Les jours où tu étais malade ou en déplacement ne comptent pas.`,
  }
}

// « À ce rythme, » its figure, then the rest, and where the estimate comes from; null: nothing to say
export const paceWords = ({ pace, by, measure }: Aimed, today: string) => {
  if (pace === null || by === null) {
    return null
  }
  const day = dated(shortDate, by, today)
  return pace.kind === 'measure' && measure !== null
    ? measureWords(pace, measure, day)
    : volumeWords(pace, day)
}
