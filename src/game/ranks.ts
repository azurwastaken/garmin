import { Array as Arr, Number as Num, Predicate, String as Str } from 'effect'

import { lengthWords } from '../day/words.ts'
import { addDays } from '../days.ts'
import { fmt, numberWord, plural, quoted } from '../format.ts'
import type { Facts } from '../goals/facts.ts'
import type { Goal } from '../goals/goal.ts'
import { minutesOf } from '../goals/practice.ts'
import type { Time } from '../goals/practice.ts'
import type { DatedSession } from '../nutrition/nutrition.ts'
import { maxOrNull, weeklyCounts } from '../strength/history.ts'

import type { Ratio } from './achievements.ts'

// A level from 1 to 10 for each domain on its own, without I/O, worked out from the days it reads: the
// measure that leads it against nine thresholds. The measures beside it move nothing

export interface Metric {
  readonly label: string
  readonly value: string
  readonly unit: string | null
}

const TIERS = ['Débutant', 'Régulier', 'Solide', 'Avancé', 'Maître'] as const

// progress: how far on the way to the next level, from 0 to 0.99, 1 at the tenth; gate: what that level
// asks; done: what was done, null while nothing stands out; window: the days read; metrics: those that
// have data
export interface PillarRank {
  // Its goal, null for a domain of the body
  readonly id: Goal['id'] | null
  readonly kind: 'endurance' | 'goal' | 'recovery' | 'strength'
  readonly label: string
  readonly level: number
  readonly tier: (typeof TIERS)[number]
  readonly progress: number
  readonly gate: string
  readonly done: string | null
  readonly window: string
  readonly metrics: ReadonlyArray<Metric>
}

export const RANK_DAYS = 90
export const RANK_WEEKS = 13
export const NIGHT_DAYS = 28

// What each level asks, from the second to the tenth
export type Steps = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
]

const H = 60
export const ENDURANCE_STEPS: Steps = [
  5 * H,
  10 * H,
  18 * H,
  26 * H,
  36 * H,
  50 * H,
  66 * H,
  84 * H,
  100 * H,
]
export const STRENGTH_STEPS: Steps = [4, 8, 13, 19, 26, 31, 36, 40, 45]
export const NIGHT_STEPS: Steps = [4, 8, 12, 15, 18, 20, 22, 24, 26]
export const PRACTICE_STEPS: Steps = [
  5 * H,
  15 * H,
  22 * H,
  30 * H,
  45 * H,
  70 * H,
  100 * H,
  150 * H,
  200 * H,
]
export const TIMES_STEPS: Steps = [5, 15, 30, 45, 70, 100, 140, 190, 250]
// It goes up by one: a single milestone is ever missing
export const MILESTONE_STEPS: Steps = [0, 1, 2, 3, 3, 4, 4, 5, 5]

export const TOP = 10
const levelOf = (value: number, steps: Steps) => 1 + Arr.countBy(steps, (step) => step <= value)
// null: nothing above the tenth level
const nextOf = (level: number, steps: Steps): number | null => steps[level - 1] ?? null

const outOf = (label: string, value: string, next: string | null): Metric => ({
  label,
  value,
  unit: next === null ? null : `sur ${next}`,
})

// The measure a level follows. value: null before its first day ever, when `first` is said; said:
// « 46 h »; missing: « 4 h d’endurance »
interface Lead {
  readonly label: string
  readonly value: number | null
  readonly steps: Steps
  readonly first: string
  readonly said: (value: number) => string
  readonly missing: (value: number) => string
}

// What the next level asks: some of the measure, a milestone, or both, each null when it is not missing
const gateOf = (level: number, measure: string | null, milestone: string | null): string => {
  if (measure === null) {
    return milestone === null
      ? 'Niveau maximal atteint.'
      : `${milestone} pour passer au niveau suivant.`
  }
  const also = milestone === null ? '' : ' et un jalon'
  return `Encore ${measure}${also} pour atteindre le niveau ${level + 1}.`
}

// How a measure stands at a level, and what it says of itself
const standOf = (
  { label, value, steps, first, said, missing }: Lead,
  level: number,
  milestone: string | null
) => {
  if (value === null) {
    return { progress: 0, gate: first, metric: null }
  }
  const next = nextOf(level, steps)
  return {
    progress: next === null ? 1 : Math.min(0.99, Num.round(value / next, 2)),
    gate: gateOf(level, next !== null && value < next ? missing(next - value) : null, milestone),
    metric: outOf(label, said(value), next === null ? null : said(next)),
  }
}

const rankOf = (
  domain: Pick<PillarRank, 'done' | 'id' | 'kind' | 'label' | 'level' | 'window'>,
  lead: Lead,
  milestone: string | null,
  beside: ReadonlyArray<Metric | null>
): PillarRank => {
  const { progress, gate, metric } = standOf(lead, domain.level, milestone)
  const metrics = Arr.filter([metric, ...beside], Predicate.isNotNull)
  return {
    ...domain,
    tier: TIERS[Math.ceil(domain.level / 2) - 1] ?? 'Maître',
    progress,
    gate,
    window: metrics.length === 0 ? 'En attente des premières données.' : domain.window,
    metrics,
  }
}

// A domain of the body: its measure alone makes its level, over the last days
const bodyRank = (
  domain: Pick<PillarRank, 'kind' | 'label'> & { readonly days: number },
  lead: Lead,
  beside: ReadonlyArray<Metric | null>
): PillarRank => {
  const { days, ...named } = domain
  const level = levelOf(lead.value ?? 0, lead.steps)
  const done =
    level === TOP ? `Tu as atteint le niveau ${TOP} en ${Str.uncapitalize(named.label)}.` : null
  const window = `Sur les ${days} derniers jours`
  return rankOf({ ...named, id: null, level, done, window }, lead, null, beside)
}

// The days of the last `count`, today included
const since = (today: string, count: number) => {
  const first = addDays(today, 1 - count)
  return ({ day }: { readonly day: string }) => first <= day
}

// Of the sessions of endurance alone, those of the 90 days and of the 13 weeks; ever: whether there was
// one at all, a long time ago or not
export const enduranceRank = ({
  today,
  ever,
  sessions,
  vo2max,
}: {
  readonly today: string
  readonly ever: boolean
  readonly sessions: ReadonlyArray<Pick<DatedSession, 'day' | 'minutes'>>
  readonly vo2max: number | null
}): PillarRank => {
  const recent = Arr.filter(sessions, since(today, RANK_DAYS))
  const weeks = weeklyCounts(
    Arr.map(sessions, ({ day }) => day),
    today,
    RANK_WEEKS
  )
  const active = Arr.countBy(weeks, (week) => week.sessions > 0)
  return bodyRank(
    { kind: 'endurance', label: 'Endurance', days: RANK_DAYS },
    {
      label: 'Activité aérobie',
      value: ever ? Math.round(Num.sumAll(Arr.map(recent, (one) => one.minutes))) : null,
      steps: ENDURANCE_STEPS,
      first: 'Une première sortie lancera ton suivi.',
      said: lengthWords,
      missing: (minutes) => `${lengthWords(minutes)} d’endurance`,
    },
    [
      active === 0 ? null : outOf('Semaines actives', fmt(active), fmt(RANK_WEEKS)),
      vo2max === null ? null : { label: 'VO₂ max', value: fmt(vo2max, 1), unit: 'ml/kg/min' },
    ]
  )
}

// days: of every session, once each
export const strengthRank = ({
  today,
  days,
  ratios,
}: {
  readonly today: string
  readonly days: ReadonlyArray<string>
  readonly ratios: ReadonlyArray<Ratio>
}): PillarRank => {
  const first = addDays(today, 1 - RANK_DAYS)
  const best = maxOrNull(Arr.map(Arr.filter(ratios, since(today, RANK_DAYS)), ({ ratio }) => ratio))
  return bodyRank(
    { kind: 'strength', label: 'Renfo', days: RANK_DAYS },
    {
      label: 'Séances terminées',
      value: days.length === 0 ? null : Arr.countBy(days, (day) => first <= day),
      steps: STRENGTH_STEPS,
      first: 'Termine ta première séance de renfo.',
      said: fmt,
      missing: (count) => plural(count, 'séance'),
    },
    [best === null ? null : { label: 'Force estimée', value: fmt(best, 2), unit: '× ton poids' }]
  )
}

const LONG_NIGHT_H = 7
const MANY_STEPS = 8000

// A night counts on the day it ends; no line for the steps nor the meals while no day of them is known.
// ever: whether a night was ever measured
export const recoveryRank = ({
  today,
  ever,
  facts,
}: {
  readonly today: string
  readonly ever: boolean
  readonly facts: Facts
}): PillarRank => {
  const first = addDays(today, 1 - NIGHT_DAYS)
  const known = (metric: 'meals_logged' | 'sleep_h' | 'steps') =>
    Arr.flatMap([...(facts.get(metric) ?? [])], ([day, value]) => (first <= day ? [value] : []))
  const steps = known('steps')
  const meals = Arr.countBy(known('meals_logged'), (count) => count > 0)
  const daysOf = (label: string, count: number): Metric => ({
    label,
    value: fmt(count),
    unit: count > 1 ? 'jours' : 'jour',
  })
  return bodyRank(
    { kind: 'recovery', label: 'Récupération', days: NIGHT_DAYS },
    {
      label: 'Nuits de 7 h ou plus',
      value: ever ? Arr.countBy(known('sleep_h'), (hours) => hours >= LONG_NIGHT_H) : null,
      steps: NIGHT_STEPS,
      first: 'Tes premières nuits apparaîtront ici.',
      said: fmt,
      missing: (count) => `${plural(count, 'nuit')} de 7 h ou plus`,
    },
    [
      steps.length === 0
        ? null
        : daysOf(
            `${fmt(MANY_STEPS)} pas ou plus`,
            Arr.countBy(steps, (count) => count >= MANY_STEPS)
          ),
      meals === 0 ? null : daysOf('Repas notés', meals),
    ]
  )
}

// What a goal's first day waits for
const firstDayOf = ({ method }: Pick<Goal, 'method'>) => {
  if (method === null) {
    return 'Choisis une méthode pour commencer.'
  }
  return Arr.some(method.actions, ({ check }) => check === null)
    ? 'Note ta première séance.'
    : 'Tes premiers jours apparaîtront ici.'
}

// The measure of a goal's practice, and what it says of what was done
const practiceOf = (
  goal: Pick<Goal, 'method' | 'title'>,
  times: ReadonlyArray<Time>
): { readonly lead: Lead; readonly done: string | null } => {
  const first = firstDayOf(goal)
  const name = quoted(goal.title)
  const minutes = minutesOf(times)
  if (minutes !== null) {
    return {
      lead: {
        label: 'Durée cumulée',
        value: minutes,
        steps: PRACTICE_STEPS,
        first,
        said: lengthWords,
        missing: (left) => `${lengthWords(left)} de pratique`,
      },
      done: `Tu as cumulé ${lengthWords(minutes)} sur ${name}.`,
    }
  }
  const count = times.length
  return {
    lead: {
      label: 'Nombre de fois',
      value: count === 0 ? null : count,
      steps: TIMES_STEPS,
      first,
      said: fmt,
      missing: (left) => `${fmt(left)} fois`,
    },
    done:
      count === 0 ? null : `Tu as pratiqué ${numberWord(count) ?? fmt(count)} fois pour ${name}.`,
  }
}

// « un jalon », « trois jalons », « tes trois jalons » when none is left
const milestonesWords = (reached: number, all: number) => {
  if (reached === 1) {
    return 'un jalon'
  }
  return `${reached === all ? 'tes ' : ''}${numberWord(reached) ?? fmt(reached)} jalons`
}

// A goal climbs with enough practice and enough milestones reached, those it has not added too
export const goalRank = (
  goal: Pick<Goal, 'id' | 'method' | 'milestones' | 'title'>,
  times: ReadonlyArray<Time>
): PillarRank => {
  const milestones = goal.milestones ?? []
  const reached = Arr.countBy(milestones, ({ done }) => done !== null)
  const { lead, done } = practiceOf(goal, times)
  const practised = levelOf(lead.value ?? 0, lead.steps)
  const level = Math.min(practised, levelOf(reached, MILESTONE_STEPS))
  // The first level asks for none, the last for no more
  const asked = nextOf(level, MILESTONE_STEPS) ?? 0
  const missing = reached < milestones.length ? 'Valide un jalon' : 'Ajoute un jalon à cet objectif'
  const doneWords = () => {
    if (level === TOP) {
      return `Tu as atteint le niveau ${TOP} sur ${quoted(goal.title)}.`
    }
    // Its milestones are ahead of its practice
    return reached > 0 && reached >= asked && practised === level
      ? `Tu as validé ${milestonesWords(reached, milestones.length)} pour ${quoted(goal.title)}.`
      : done
  }
  return rankOf(
    {
      id: goal.id,
      kind: 'goal',
      label: goal.title,
      level,
      done: doneWords(),
      window: 'Depuis le début de l’objectif',
    },
    lead,
    reached < asked ? missing : null,
    [
      reached + asked === 0
        ? null
        : outOf('Jalons validés', fmt(reached), asked === 0 ? null : fmt(asked)),
    ]
  )
}
