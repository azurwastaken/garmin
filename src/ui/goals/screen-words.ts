import { Array as Arr, Number as Num } from 'effect'

import { lengthWords } from '../../day/words.ts'
import { fmt, shortDate } from '../../format.ts'
import type { Rate } from '../../goals/adherence.ts'
import { amountWords } from '../../goals/goal.ts'
import type { Numbers, WeekCount } from '../../goals/numbers.ts'
import type { GoalView } from '../../goals/plans.ts'
import type { Figure, Kind, Series } from '../../goals/screen.ts'
import { share } from '../day/figures.ts'
import type { IconName } from '../kit/icons.ts'
import type { ScreenSaid } from '../routes.ts'

import { dated, estimateWords, reaches } from './coach-words.ts'
import { percentWords, withUnit } from './words.ts'

// What a goal's own screen says, in French: its kinds of blocks, its figures and its weeks

export const KINDS: Readonly<
  Record<Kind, { readonly name: string; readonly hint: string; readonly icon: IconName }>
> = {
  session: { name: 'Séance guidée', hint: 'Une action de ta méthode', icon: 'timer' },
  figures: { name: 'Chiffres', hint: 'De 1 à 4 indicateurs', icon: 'activity' },
  chart: { name: 'Évolution', hint: 'De 4 à 16 semaines', icon: 'chart-column' },
  milestones: { name: 'Jalons', hint: 'Les étapes de ton objectif', icon: 'flag' },
  list: { name: 'Liste à cocher', hint: 'Jusqu’à 20 lignes', icon: 'list-checks' },
  question: { name: 'Question', hint: 'Chaque jour ou chaque semaine', icon: 'message-square' },
  note: { name: 'Note', hint: 'Un texte à garder sous les yeux', icon: 'notebook-pen' },
}

export const FIGURES: Readonly<Record<Figure, string>> = {
  regularity_7d: 'Régularité · 7 j',
  regularity_28d: 'Régularité · 28 j',
  volume_7d: 'Volume · 7 j',
  volume_28d: 'Volume · 28 j',
  weeks_held: 'Semaines tenues',
  measure: 'Mesure',
  pace: 'Rythme vers la date',
}

export const SERIES: Readonly<Record<Series, string>> = {
  regularity: 'Régularité',
  volume: 'Volume',
  measure: 'Mesure',
}

// What was just done to a goal's screen, from where it is arranged
export const SAID: Readonly<
  Record<ScreenSaid, { readonly words: string; readonly icon: IconName }>
> = {
  applied: { words: 'Écran appliqué.', icon: 'circle-check' },
  replaced: { words: 'Écran remplacé.', icon: 'circle-check' },
  changed: { words: 'Cet écran a changé ailleurs.', icon: 'circle-alert' },
}

type Counted = Pick<GoalView, 'by' | 'measure' | 'pace'>
type Measure = NonNullable<GoalView['measure']>

const rateSaid = (rate: Rate) => `${percentWords(rate)}\u00A0%`
const givenSaid = (amount: number, unit: string) =>
  unit === 'min' ? lengthWords(amount) : amountWords(amount, unit)
// « 6 / 10 »
const outOf = (value: number, { target, unit }: Measure) =>
  `${fmt(value, 2)} / ${withUnit(target, unit)}`

// A figure as its tile has it; said null: not known yet
export interface Tile {
  readonly name: string
  readonly said: string | null
}

// An estimate says so, and for when
const paceTile = ({ pace, by, measure }: Counted, today: string): Tile => {
  const name = FIGURES.pace
  if (pace === null || by === null) {
    return { name, said: null }
  }
  const day = dated(shortDate, by, today)
  if (pace.kind === 'volume' || measure === null) {
    return {
      name: `Volume estimé d’ici au ${day}`,
      said: estimateWords(pace.amount, pace.unit),
    }
  }
  return reaches(measure, pace.amount)
    ? { name, said: 'Dans les temps' }
    : { name: `Estimation au ${day}`, said: outOf(pace.amount, measure) }
}

const figureSaid = (
  figure: Exclude<Figure, 'pace'>,
  { week, month, held, given }: Numbers,
  { measure }: Counted
): string | null => {
  switch (figure) {
    case 'regularity_7d': {
      return week && rateSaid(week)
    }
    case 'regularity_28d': {
      return month && rateSaid(month)
    }
    case 'volume_7d': {
      return given && given.week !== null ? givenSaid(given.week, given.unit) : null
    }
    case 'volume_28d': {
      return given && given.month !== null ? givenSaid(given.month, given.unit) : null
    }
    case 'weeks_held': {
      return held === null ? null : fmt(held)
    }
    case 'measure': {
      return measure?.progress ? outOf(measure.progress.now, measure) : null
    }
  }
}

export const tileOf = (figure: Figure, numbers: Numbers, goal: Counted, today: string): Tile =>
  figure === 'pace'
    ? paceTile(goal, today)
    : { name: FIGURES[figure], said: figureSaid(figure, numbers, goal) }

// A week of a chart: its height, from 1 to 100, or 0 for nothing at all, and its value; null: too little is
// known of it
export interface Bar {
  readonly height: number
  readonly said: string
}

const valueOf = (series: Series, week: WeekCount): number | null => {
  switch (series) {
    case 'regularity': {
      return week.rate && share(week.rate.done, week.rate.due)
    }
    case 'volume':
    case 'measure': {
      return week[series]
    }
  }
}

// The oldest first, this week last; a share out of all of it, the others out of the most of them
export const barsOf = (
  { series, weeks }: { readonly series: Series; readonly weeks: number },
  numbers: Numbers,
  { measure }: Pick<Counted, 'measure'>
): ReadonlyArray<Bar | null> => {
  const values = Arr.map(Arr.takeRight(numbers.weeks, weeks), (week) => valueOf(series, week))
  const said = (value: number) => {
    if (series === 'regularity') {
      return `${fmt(value)}\u00A0%`
    }
    return series === 'volume'
      ? givenSaid(value, numbers.given?.unit ?? '')
      : withUnit(value, measure?.unit ?? '')
  }
  const most = Arr.reduce(values, series === 'regularity' ? 100 : 0, (top, value) =>
    Num.max(top, value ?? 0)
  )
  return Arr.map(values, (value) =>
    value === null
      ? null
      : { height: value === 0 ? 0 : Num.max(share(value, most), 1), said: said(value) }
  )
}
