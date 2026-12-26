import { Array as Arr, String as Str } from 'effect'

import type { DayView, FigureKey, Span } from '../../day/day.ts'
import { minutesSaid } from '../../day/words.ts'
import { fmt, hours, plural } from '../../format.ts'
import { countdownOf } from '../map/race-words.ts'
import { AppRoute } from '../routes.ts'

import { eatenSaid } from './figures.ts'

// What the home as a thread says in words: the fold of what is done, and the few quiet figures at
// its end. Pure, so that each case is tested.

// « 4 moments depuis ce matin, une séance pas faite »: what is behind, done or missed (only a
// session is missed); before five, the day began at midnight
export const pastSaid = (done: number, missed: number, clock: string) => {
  const parts = [
    done > 0 && `${plural(done, 'moment')} depuis ${clock < '05:00' ? 'minuit' : 'ce matin'}`,
    missed === 1 && 'une séance pas faite',
    missed > 1 && `${fmt(missed)} séances pas faites`,
  ]
  const said = Arr.join(
    Arr.filter(parts, (part): part is string => part !== false),
    ', '
  )
  return `${Str.toUpperCase(Str.slice(said, 0, 1))}${Str.slice(said, 1)}`
}

export interface Figure {
  readonly key: FigureKey
  readonly label: string
  readonly value: string
  readonly unit: string | null
  readonly sub: string | null
  readonly href: string
}

const nightOf = (night: DayView['night']): Figure | null => {
  const sleep = night?.sleep_s ?? null
  return night === null || sleep === null
    ? null
    : {
        key: 'night',
        label: 'Ta nuit',
        value: hours(sleep),
        unit: null,
        sub: night.from === null || night.to === null ? null : `de ${night.from} à ${night.to}`,
        href: AppRoute.Sleep.href(),
      }
}

// What is left to eat; what was eaten without a plan; what to aim at before the first meal
const energyOf = (energy: DayView['energy']): Figure | null => {
  if (energy === null || (energy.eaten_kcal === null && energy.target_kcal === null)) {
    return null
  }
  const { eaten_kcal: eaten, target_kcal: target } = energy
  const base = {
    key: 'energy' as const,
    label: 'À manger',
    unit: 'kcal',
    href: AppRoute.Food.href(),
  }
  if (eaten === null || target === null) {
    return eaten === null
      ? { ...base, label: 'À viser', value: fmt(target), sub: 'rien de noté encore' }
      : { ...base, label: 'Mangé', value: fmt(eaten), sub: null }
  }
  const left = target - eaten
  const sub = eatenSaid(energy, eaten, target)
  return left >= 0
    ? { ...base, value: fmt(left), sub }
    : { ...base, label: 'Au-delà du plan', value: fmt(-left), sub }
}

const weekOf = (week: DayView['week']): Figure | null =>
  week.done_min + week.planned_min === 0
    ? null
    : {
        key: 'week',
        label: 'Ta semaine',
        value: minutesSaid(week.done_min),
        unit: null,
        sub:
          week.planned_min > 0
            ? `sur ${minutesSaid(week.done_min + week.planned_min)} prévues`
            : 'de sport',
        href: AppRoute.Activities.href(),
      }

const raceOf = (race: DayView['race']): Figure | null => {
  if (race === null) {
    return null
  }
  const { figure, unit } = countdownOf(race.days)
  return {
    key: 'race',
    label: 'Prochaine course',
    value: figure,
    unit: unit === '' ? null : unit,
    sub: race.name,
    href: AppRoute.Race.href({ params: { slug: race.slug } }),
  }
}

// « 2 objectifs en cours », « 3 objectifs, 1 à revoir »: the open goals in one line, null for none
export const goalsSaid = (goals: DayView['goals']) => {
  if (goals.length === 0) {
    return null
  }
  const off = Arr.filter(goals, (goal) => goal.verdict === 'adapt' || goal.verdict === 'change')
  const open = plural(goals.length, 'objectif')
  return off.length === 0 ? `${open} en cours` : `${open}, ${fmt(off.length)} à revoir`
}

// The figures the coach's words already give, by their key
const said = (lines: DayView['brief']['lines']) =>
  new Set(
    Arr.flatMap(Arr.flatten(lines), (span: Span) =>
      typeof span === 'string' || span.of === undefined ? [] : [span.of]
    )
  )

// Night, energy, week, next race: those the day has and the coach's words do not give, each to
// its page
export const figuresOf = (view: DayView) => {
  const given = said(view.brief.lines)
  return Arr.filter(
    [nightOf(view.night), energyOf(view.energy), weekOf(view.week), raceOf(view.race)],
    (figure): figure is Figure => figure !== null && !given.has(figure.key)
  )
}
