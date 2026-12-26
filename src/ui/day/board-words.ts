import { Array as Arr, Option, Order, pipe } from 'effect'

import type { Moment } from '../../day/day.ts'
import { fmt, hours, plural } from '../../format.ts'
import { mean, present, round, spread } from '../../numbers.ts'

import { momentWhen } from './moment-look.ts'

// What the board's tiles say beside their figure, without I/O: each figure held against what is
// usual for it, in words, and the day said whole for whoever does not see the band.

// Under this many minutes a night is as long as usual
const SAME_NIGHT_MIN = 10

// « 23 min de plus que ta moyenne de 28 nuits »; null without a night or a mean
export const nightAgainst = (
  sleep_s: number | null,
  nights: ReadonlyArray<{ readonly sleep_s: number | null }>
) => {
  const usual = mean(present(Arr.map(nights, (night) => night.sleep_s)))
  if (sleep_s === null || usual === null) {
    return null
  }
  const diff = Math.round((sleep_s - usual) / 60)
  const count = plural(nights.length, 'nuit')
  if (Math.abs(diff) < SAME_NIGHT_MIN) {
    return `Comme ta moyenne de ${count}`
  }
  const size = Math.abs(diff) < 60 ? `${Math.abs(diff)} min` : hours(Math.abs(diff) * 60)
  return `${size} de ${diff > 0 ? 'plus' : 'moins'} que ta moyenne de ${count}`
}

// A usual band takes a week of values
const BAND_MIN = 7

export interface Band {
  readonly lo: number
  readonly hi: number
}

// What is usual for a measure: the mean of the values before the last, give or take one standard
// deviation; null with fewer than a week of them
export const usualBand = (values: ReadonlyArray<number | null>): Band | null => {
  const before = present(Arr.dropRight(values, 1))
  const middle = mean(before)
  const width = spread(before)
  return before.length < BAND_MIN || middle === null || width === null
    ? null
    : { lo: Math.round(middle - width), hi: Math.round(middle + width) }
}

// « Dans ta plage habituelle, 55 à 68 »
export const bandAgainst = (value: number | null, band: Band | null) => {
  if (value === null || band === null) {
    return null
  }
  const range = `${fmt(band.lo)} à ${fmt(band.hi)}`
  if (value < band.lo) {
    return `Sous ta plage habituelle, ${range}`
  }
  return value > band.hi
    ? `Au-dessus de ta plage habituelle, ${range}`
    : `Dans ta plage habituelle, ${range}`
}

// « 2 de moins que d’habitude »; the same within one beat
export const restingAgainst = (value: number | null, normal: number | null) => {
  if (value === null || normal === null) {
    return null
  }
  const diff = Math.round(value - normal)
  if (Math.abs(diff) <= 1) {
    return `Comme d’habitude, ${fmt(normal)}`
  }
  return `${Math.abs(diff)} de ${diff > 0 ? 'plus' : 'moins'} que d’habitude, ${fmt(normal)}`
}

// « 8 % de plus que les 7 jours d’avant »
export const loadAgainst = (last7: number, before7: number) => {
  if (before7 <= 0) {
    return last7 > 0 ? 'Rien les 7 jours d’avant' : null
  }
  const change = Math.round(((last7 - before7) / before7) * 100)
  if (Math.abs(change) < 5) {
    return 'Comme les 7 jours d’avant'
  }
  return `${Math.abs(change)} % de ${change > 0 ? 'plus' : 'moins'} que les 7 jours d’avant`
}

// « Dette de sommeil 1 h 40 sur 7 nuits »; none below ten minutes
export const debtSaid = (debt_h: number | null) => {
  if (debt_h === null) {
    return null
  }
  return debt_h * 60 < SAME_NIGHT_MIN
    ? 'Pas de dette de sommeil sur 7 nuits'
    : `Dette de sommeil ${hours(debt_h * 3600)} sur 7 nuits`
}

// « −0,3 kg par semaine »; null while the weigh-ins are too few for a trend
export const weightAgainst = (kg_per_week: number | null) => {
  if (kg_per_week === null) {
    return null
  }
  const size = round(Math.abs(kg_per_week), 1) ?? 0
  if (size === 0) {
    return 'Stable ces 4 semaines'
  }
  return `${kg_per_week > 0 ? '+' : '−'}${fmt(size, 1)} kg par semaine`
}

// What can be ticked today, what is still to do first
export const tickable = (moments: ReadonlyArray<Moment>) =>
  pipe(
    moments,
    Arr.filter((moment) => moment.tick !== null),
    Arr.sortWith((moment) => (moment.state === 'done' ? 1 : 0), Order.Number)
  )

// The day said in words, for whoever does not see the band: the night, what is done, what is now,
// what comes next
export const daySaid = (options: {
  readonly night: { readonly from: string | null; readonly to: string | null } | null
  readonly moments: ReadonlyArray<Moment>
}) => {
  const { night, moments } = options
  const done = Arr.filter(moments, (moment) => moment.state === 'done').length
  const now = Option.getOrUndefined(Arr.findFirst(moments, (moment) => moment.state === 'now'))
  const next = Option.getOrUndefined(
    Arr.findFirst(moments, (moment) => moment.state === 'ahead' && moment.clock !== null)
  )
  const [from, to] = [night?.from ?? null, night?.to ?? null]
  return Arr.join(
    [
      'Ta journée en 24 heures.',
      ...(from === null || to === null ? [] : [`Nuit de ${from} à ${to}.`]),
      ...(done > 0 ? [`${plural(done, 'moment')} ${done > 1 ? 'faits' : 'fait'}.`] : []),
      ...(now === undefined ? [] : [`Maintenant, ${now.title}.`]),
      ...(next === undefined ? [] : [`Ensuite, ${next.title} à ${momentWhen(next)}.`]),
      ...(moments.length === 0 ? ['Rien de prévu.'] : []),
    ],
    ' '
  )
}
