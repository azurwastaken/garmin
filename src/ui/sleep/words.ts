import { Array as Arr, Number as Num, String as Str, pipe } from 'effect'

import { MIN_NIGHTS } from '../../api/periods.ts'
import { addDays } from '../../days.ts'
import { clock, fmt, hours, longDay } from '../../format.ts'
import { median } from '../../numbers.ts'
import type { Regularity } from '../../sleep-insights.ts'
import type { SleepAverages, SleepNight, SleepSpan } from '../../stats.ts'

// The sleep page's sentences, built from the nights: the lead (the night against the usual one,
// and what it asks of today), the night's name, the schedule and the period against the one before

// How many nights before the last one make « d'habitude »
const USUAL_NIGHTS = 30
// Under this gap, a night is as long as the usual one
const SAME_S = 10 * 60
// A night this much under the usual one is short
const SHORT_S = 45 * 60

// The usual night: the median length, bedtime and wake time of the 30 nights measured before the
// last one, null where none is known
export const usualNight = (nights: ReadonlyArray<SleepNight>, last: SleepNight) => {
  const before = pipe(
    nights,
    Arr.filter((night) => night.day < last.day && night.sleep_s !== null),
    Arr.takeRight(USUAL_NIGHTS)
  )
  const middle = (pick: (night: SleepNight) => number | null) =>
    median(Arr.filter(Arr.map(before, pick), (value) => value !== null))
  return {
    nights: before.length,
    sleep_s: middle((night) => night.sleep_s),
    bed_min: middle((night) => night.bed_min),
    wake_min: middle((night) => night.wake_min),
  }
}
export type UsualNight = ReturnType<typeof usualNight>

// The usual night in one line, under the night's figure: « D’habitude 7 h 26, de 22:46 à 06:23. »
export const usualWords = (usual: UsualNight) => {
  if (usual.sleep_s === null) {
    return null
  }
  const when =
    usual.bed_min === null || usual.wake_min === null
      ? ''
      : `, de ${clock(usual.bed_min)} à ${clock(usual.wake_min)}`
  return `D’habitude ${hours(usual.sleep_s)}${when}.`
}

// A gap as said: « 12 min », « une demi-heure », « une heure », « 1 h 20 »
export const gapWords = (seconds: number) => {
  const minutes = Math.round(Math.abs(seconds) / 60)
  if (Num.between(minutes, { minimum: 28, maximum: 32 })) {
    return 'une demi-heure'
  }
  if (Num.between(minutes, { minimum: 56, maximum: 64 })) {
    return 'une heure'
  }
  return minutes < 60 ? `${minutes} min` : hours(minutes * 60)
}

// Whether a phrase starts with a vowel, accented or not: « que » and « de » elide before it
export const vowelFirst = (phrase: string) => /^[aeiouy]/iu.test(Str.normalize('NFD')(phrase))

// « de 12 min », « d’une heure »
const ofWords = (phrase: string) => (vowelFirst(phrase) ? `d’${phrase}` : `de ${phrase}`)

// The night's length against the usual one
const lengthSentence = (slept: number, usual: number | null) => {
  if (usual === null) {
    return `Tu as dormi ${hours(slept)}.`
  }
  const gap = slept - usual
  if (Math.abs(gap) < SAME_S) {
    return `Tu as dormi ${hours(slept)}, comme d’habitude.`
  }
  return `Tu as dormi ${hours(slept)}, ${gapWords(gap)} de ${gap > 0 ? 'plus' : 'moins'} que d’habitude.`
}

// Where the night's HRV sits against Garmin's usual range: under it, the body is still tired
export type Heart = 'calm' | 'tired' | null
export const heartOf = (night: SleepNight): Heart => {
  const { hrv, hrv_baseline_low: low, hrv_baseline_high: high } = night
  if (hrv === null || low === null || high === null) {
    return null
  }
  return hrv < low ? 'tired' : 'calm'
}

// What the night asks of today, from the heart and the length
const todaySentence = (heart: Heart, short: boolean) => {
  if (heart === 'tired') {
    return 'Ton cœur est encore fatigué, garde la journée facile.'
  }
  if (heart === 'calm') {
    return short
      ? 'Ton cœur est calme, mais la nuit a été courte. Vas-y doucement.'
      : 'Ton cœur est calme, tu peux y aller.'
  }
  return short ? 'La nuit a été courte, couche-toi un peu plus tôt ce soir.' : null
}

// The page's lead: last night against the usual one and what it asks of today; an older night
// only says it is the last one measured
export const nightLead = (night: SleepNight, usual: UsualNight, today: string) => {
  if (night.sleep_s === null) {
    return 'Ta montre n’a pas mesuré la nuit.'
  }
  if (night.day !== today) {
    return `Pas de nuit mesurée cette nuit. La dernière, ${dayWords(night.day, today)}, a duré ${hours(night.sleep_s)}.`
  }
  const short = usual.sleep_s !== null && night.sleep_s < usual.sleep_s - SHORT_S
  return pipe(
    [lengthSentence(night.sleep_s, usual.sleep_s), todaySentence(heartOf(night), short)],
    Arr.filter((part) => part !== null),
    Arr.join(' ')
  )
}

// A day as said: « hier », « avant-hier », else « jeudi 24 décembre »
export const dayWords = (day: string, today: string) => {
  if (day === addDays(today, -1)) {
    return 'hier'
  }
  return day === addDays(today, -2) ? 'avant-hier' : longDay(day)
}

// The night's name over its figure: « Cette nuit », or « Nuit du mercredi au jeudi 24 décembre »
export const nightName = (day: string, today: string) =>
  day === today
    ? 'Cette nuit'
    : `Nuit du ${Arr.headNonEmpty(Str.split(longDay(addDays(day, -1)), ' '))} au ${longDay(day)}`

// Under this spread of the bedtimes, the schedule is regular
const REGULAR_MIN = 30

// The schedule over the period: when, and how regular
export const scheduleSentence = (averages: SleepAverages) => {
  const { bed_min: bed, wake_min: wake, bed_spread_min: spread } = averages
  if (bed === null || wake === null) {
    return 'Pas encore d’heure de coucher sur la période.'
  }
  const when = `Tu t’endors vers ${clock(bed)} et tu te lèves vers ${clock(wake)}.`
  if (spread === null) {
    return when
  }
  return `${when} ${
    spread <= REGULAR_MIN
      ? `Ton coucher est régulier, à ${fmt(spread)} min près.`
      : `Ton coucher varie de ${fmt(spread)} min d’un soir à l’autre.`
  }`
}

const BEFORE: Record<SleepSpan, string | null> = {
  30: 'les 30 nuits d’avant',
  90: 'les 90 nuits d’avant',
  365: 'l’année d’avant',
  all: null,
}

// The period's mean length, against the period before when there is one
export const periodSentence = (span: SleepSpan, now: SleepAverages, before: SleepAverages) => {
  if (now.sleep_s === null) {
    return 'Aucune nuit mesurée sur la période.'
  }
  const mean = `${hours(now.sleep_s)} par nuit en moyenne`
  const against = BEFORE[span]
  if (against === null || before.sleep_s === null) {
    return `${Str.capitalize(mean)}, sur ${now.nights} nuit${now.nights > 1 ? 's' : ''}.`
  }
  const gap = now.sleep_s - before.sleep_s
  if (Math.abs(gap) < 60) {
    return `${Str.capitalize(mean)}, autant que ${against}.`
  }
  return `${Str.capitalize(mean)}, ${gapWords(gap)} de ${gap > 0 ? 'plus' : 'moins'} que ${against}.`
}

// How regular the nights are: the spreads of falling asleep and waking, then the weekend's shift
export const regularityWords = (regularity: Regularity) => {
  const { bed_sd: bed, wake_sd: wake, social_jetlag: jetlag } = regularity
  const spreads =
    bed.kind === 'measured' && wake.kind === 'measured'
      ? `Tu t’endors à ${bed.minutes} min près et tu te lèves à ${wake.minutes} min près.`
      : `Il faut ${MIN_NIGHTS} nuits pour dire si tes horaires sont réguliers, tu en as ${Math.min(bed.nights, wake.nights)}.`
  if (jetlag.kind === 'few') {
    return `${spreads} Trop peu de nuits pour comparer le week-end.`
  }
  if (Math.abs(jetlag.minutes) < 10) {
    return `${spreads} Le week-end, tes nuits restent à la même heure.`
  }
  return `${spreads} Le vendredi et le samedi, ta nuit se décale ${ofWords(gapWords(jetlag.minutes * 60))} ${jetlag.minutes < 0 ? 'plus tôt' : 'plus tard'}.`
}
