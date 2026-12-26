import { Array as Arr, String as Str, pipe } from 'effect'

import type { DayView, Span } from '../../day/day.ts'
import { fmt, hours, plural } from '../../format.ts'
import { AppRoute } from '../routes.ts'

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

// « 9 h 05 », « 45 g »: a figure and its unit kept on one line in the letter
export const unbroken = (text: string) =>
  pipe(
    text,
    Str.replaceAll(/(\d) (h|kcal|g|min|km|ms|bpm)(?!\p{L})/gu, '$1\u00A0$2'),
    Str.replaceAll(/(\d\u00A0h) (\d\d)(?!\d)/gu, '$1\u00A0$2')
  )

export interface Figure {
  readonly key: 'night' | 'energy' | 'week' | 'race'
  readonly label: string
  readonly value: string
  readonly unit: string | null
  readonly sub: string | null
  readonly href: string
}

const minutesSaid = (minutes: number) => hours(minutes * 60)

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
  return left >= 0
    ? { ...base, value: fmt(left), sub: `${fmt(eaten)} sur ${fmt(target)}` }
    : {
        ...base,
        label: 'Au-delà du plan',
        value: fmt(-left),
        sub: energy.at_least ? 'c’est bien, un jour long' : `${fmt(eaten)} sur ${fmt(target)}`,
      }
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

const raceOf = (race: DayView['race']): Figure | null =>
  race === null
    ? null
    : {
        key: 'race',
        label: 'Prochaine course',
        value: fmt(race.days),
        unit: race.days === 1 ? 'jour' : 'jours',
        sub: race.name,
        href: AppRoute.Race.href({ params: { slug: race.slug } }),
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

// The figures the coach's words already give are not given twice
const said = (lines: DayView['brief']['lines']) =>
  new Set(
    pipe(
      Arr.flatten(lines),
      Arr.filter((span: Span) => typeof span !== 'string'),
      Arr.map((span) => (typeof span === 'string' ? span : span.text))
    )
  )

// Night, energy, week, next race: those the day has, each to its page
export const figuresOf = (view: DayView) => {
  const given = said(view.brief.lines)
  return Arr.filter(
    [nightOf(view.night), energyOf(view.energy), weekOf(view.week), raceOf(view.race)],
    (figure): figure is Figure => figure !== null && !given.has(figure.value)
  )
}
