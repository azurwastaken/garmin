import { Array as Arr, Option, Order, String as Str, pipe } from 'effect'

import type { Moment } from '../../day/day.ts'
import { minutesSaid } from '../../day/words.ts'
import { fmt, hours, plural } from '../../format.ts'
import { round } from '../../numbers.ts'
import { asUsual } from '../sleep/words.ts'

import { isDosed, momentWhen } from './moment-look.ts'

// What the board's tiles say beside their figure, without I/O: each figure held against what is
// usual for it, in words, and the day said whole for whoever does not see the band.

// « 23 min de plus que d’habitude, 7 h 26 », the usual night and its test the sleep page's; null
// without either
export const nightAgainst = (sleep_s: number | null, usual_s: number | null) => {
  if (sleep_s === null || usual_s === null) {
    return null
  }
  const gap = sleep_s - usual_s
  const usual = hours(usual_s)
  if (asUsual(gap)) {
    return `Comme d’habitude, ${usual}`
  }
  return `${minutesSaid(Math.abs(gap) / 60)} de ${gap > 0 ? 'plus' : 'moins'} que d’habitude, ${usual}`
}

// Under this many minutes, no sleep debt
const NO_DEBT_MIN = 10

export interface Band {
  readonly lo: number
  readonly hi: number
}

// The HRV's usual band as the morning's verdict has it: its normal, give or take the spread under
// which it calls the HRV off; null without a verdict
export const hrvBand = (normal: number | null, limit: number | null): Band | null =>
  normal === null || limit === null
    ? null
    : { lo: Math.round(limit), hi: Math.round(2 * normal - limit) }

// « Sous ta normale, 9 de moins que d’habitude, 40 » at or under the verdict's limit
export const hrvAgainst = (value: number | null, normal: number | null, limit: number | null) => {
  const said = restingAgainst(value, normal)
  return said !== null && value !== null && limit !== null && value <= limit
    ? `Sous ta normale, ${Str.uncapitalize(said)}`
    : said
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
  return debt_h * 60 < NO_DEBT_MIN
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

// What can be ticked today, what is still to do first; an action with a dose keeps its place, its
// « Annuler » with it
export const toTick = (moments: ReadonlyArray<Moment>) =>
  pipe(
    moments,
    Arr.filter((moment) => moment.tick !== null),
    Arr.sortWith((moment) => (moment.state === 'done' && !isDosed(moment) ? 1 : 0), Order.Number)
  )

// The day said in words, for whoever does not see the band: the night, what is done, what is now,
// what comes next
export const daySaid = (options: {
  readonly night: { readonly from: string | null; readonly to: string | null } | null
  readonly moments: ReadonlyArray<Moment>
  // Something is left that is not among them (check-in.ts)
  readonly asking: boolean
}) => {
  const { night, moments, asking } = options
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
      ...(moments.length === 0 && !asking ? ['Rien de prévu.'] : []),
    ],
    ' '
  )
}
