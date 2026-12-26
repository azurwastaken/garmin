import { Array as Arr, Number as Num, Option, String as Str } from 'effect'

import type { Figure, FigureKey, Week, WeekSession } from '../../coach/week.ts'
import { addDays } from '../../days.ts'
import { dayLabel, fmt, hours, shortDate } from '../../format.ts'
import { present } from '../../numbers.ts'

// What the week's page writes that is not the coach's: its dates, its hero, a session's figures.
// coach/week.ts says what the week means; these only write its numbers.

// « Du 21 au 27 décembre », « Du 28 décembre au 3 janvier », the year when it is not today's
export const weekSpan = (week: string, today: string) => {
  const sunday = addDays(week, 6)
  const year = (day: string) =>
    Str.slice(day, 0, 4) === Str.slice(today, 0, 4) ? '' : ` ${Str.slice(day, 0, 4)}`
  if (Str.slice(week, 0, 4) !== Str.slice(sunday, 0, 4)) {
    return `Du ${shortDate(week)}${year(week)} au ${shortDate(sunday)}${year(sunday)}`
  }
  const sameMonth = Str.slice(week, 0, 7) === Str.slice(sunday, 0, 7)
  const from = sameMonth ? Str.replace(/^0/u, '')(Str.slice(week, 8, 10)) : shortDate(week)
  return `Du ${from} au ${shortDate(sunday)}${year(sunday)}`
}

// A day of the strip: « lun. » and « 21 »
export const dayParts = (day: string) => {
  const parts = Str.split(dayLabel(day), ' ')
  return { name: parts[0], date: parts[1] ?? '' }
}

// How each figure's value is written
export const FIGURES: Record<
  FigureKey,
  { readonly name: string; readonly write: (value: number) => string }
> = {
  hours: { name: 'Heures', write: (value) => hours(value * 3600) },
  distance: { name: 'Distance à pied', write: (value) => `${fmt(value, 1)} km` },
  load: { name: 'Charge', write: (value) => fmt(value) },
  ascent: { name: 'Dénivelé', write: (value) => `${fmt(value)} m` },
  nights: { name: 'Nuits', write: (value) => hours(value * 3600) },
}

export interface Hero {
  readonly label: string
  readonly value: string
  // What it is held against: the usual, and the word on it
  readonly against: string | null
}

// The one figure: the hours of the week against the usual; for a week to come, those planned
const hoursFigure = (week: Week) =>
  Option.getOrUndefined(Arr.findFirst(week.figures, (figure) => figure.key === 'hours'))

const usual = (figure: Figure | undefined) =>
  figure?.reference === null || figure === undefined
    ? null
    : `Moyenne ${hours(figure.reference * 3600)}`

export const heroOf = (week: Week): Hero | null => {
  const figure = hoursFigure(week)
  if (week.when === 'future') {
    const minutes = present(
      Arr.flatMap(week.days, (day) => Arr.map(day.sessions, (session) => session.minutes))
    )
    return minutes.length === 0
      ? null
      : {
          label: 'Prévues sur la montre',
          value: hours(Num.sumAll(minutes) * 60),
          against: usual(figure),
        }
  }
  if (figure === undefined) {
    return null
  }
  const reference = usual(figure)
  // A week still going under its usual: how far it is, « 48 % de tes 6 h 17 habituelles »
  const share =
    figure.value !== null &&
    figure.reference !== null &&
    figure.reference > 0 &&
    Str.endsWith('% de l’habitude')(figure.word)
      ? `${fmt((figure.value / figure.reference) * 100)} % de tes ${hours(figure.reference * 3600)} habituelles`
      : null
  return {
    label: week.when === 'current' ? 'En mouvement cette semaine' : 'En mouvement',
    value: figure.value === null ? '–' : hours(figure.value * 3600),
    against: share ?? (reference === null ? figure.word : `${reference}, ${figure.word}`),
  }
}

// « 67 min », « 13,4 km », « charge 167 »: each a fact that never breaks
export const sessionFigures = (session: WeekSession): Array<string> =>
  present([
    session.minutes === null ? null : `${fmt(session.minutes)} min`,
    session.km === null || session.km === 0 ? null : `${fmt(session.km, 1)} km`,
    session.load === null ? null : `charge ${fmt(session.load)}`,
  ])
