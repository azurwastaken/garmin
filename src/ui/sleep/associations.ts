import { Array as Arr, Option, Order, String as Str, pipe } from 'effect'

import { MIN_NIGHTS, TAG_BEFORE_DAYS } from '../../api/periods.ts'
import { HIGH_MG, MIN_NIGHTS as CAFFEINE_NIGHTS } from '../../caffeine/sleep.ts'
import type { CaffeineVsSleep, MetricKey } from '../../caffeine/sleep.ts'
import { clock, fmt, shortDate } from '../../format.ts'
import type {
  BedtimeBucket,
  Bucket,
  Dinner,
  DurationBucket,
  LoadBucket,
  Measured,
  SleepInsights,
  Tags,
} from '../../sleep-insights.ts'

import { vowelFirst } from './words.ts'

// What goes with a better night, said as sentences: each comparison of the nights (by bedtime, by
// length, by the day before's load, by dinner, by the caffeine left at bedtime, before and after
// the supplements) becomes the best group against the worst on the sleep score, with its strength
// in words and its numbers for whoever asks. Associations, never causes.

export type Strength = 'net' | 'possible' | 'faible'

// One group of nights as drawn: its words, its mean score and the 95 % interval around it (null
// when the source gives none)
export interface Group {
  readonly key: string
  readonly label: string
  readonly nights: number
  readonly score: number
  readonly ci95: number | null
  readonly best: boolean
}

// One line of the numbers behind a sentence: a group and its figures
export interface NumberRow {
  readonly key: string
  readonly label: string
  readonly figures: ReadonlyArray<readonly [name: string, value: string]>
}

type Topic = 'bedtime' | 'duration' | 'load' | 'dinner' | 'caffeine' | 'supplements'

export interface Association {
  readonly key: Topic
  readonly title: string
  // What it is about, after « le lien le plus net est avec »
  readonly about: string
  readonly sentence: string
  readonly strength: Strength
  // The gap against its noise: the strongest first
  readonly weight: number
  readonly groups: ReadonlyArray<Group>
  readonly numbers: ReadonlyArray<NumberRow>
}

// A comparison that cannot be made yet, and why
export interface Waiting {
  readonly key: Topic
  readonly title: string
  readonly reason: string
}

const TITLE: Record<Topic, string> = {
  bedtime: 'Heure d’endormissement',
  duration: 'Durée de la nuit',
  load: 'Entraînement de la veille',
  dinner: 'Heure du dîner',
  caffeine: 'Caféine du soir',
  supplements: 'Compléments',
}
const ABOUT: Record<Topic, string> = {
  bedtime: 'l’heure où tu t’endors',
  duration: 'la durée de tes nuits',
  load: 'l’entraînement de la veille',
  dinner: 'l’heure du dîner',
  caffeine: 'la caféine du soir',
  supplements: 'tes compléments',
}

// « que » before a word, « qu’ » before a vowel
export const thanWords = (phrase: string) => (vowelFirst(phrase) ? `qu’${phrase}` : `que ${phrase}`)

// 7 h, 6 h 30
const hm = (seconds: number) => {
  const minutes = Math.round(seconds / 60)
  const rest = minutes % 60
  return rest === 0 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 60)} h ${rest}`
}

// Each source's group, said as the circumstance of the nights
const bedtimeWhen = (b: BedtimeBucket) => {
  if (b.from_min === null) {
    return b.to_min === null ? 'endormi à toute heure' : `endormi avant ${clock(b.to_min)}`
  }
  return b.to_min === null
    ? `endormi après ${clock(b.from_min)}`
    : `endormi entre ${clock(b.from_min)} et ${clock(b.to_min)}`
}
const durationWhen = (b: DurationBucket) => {
  if (b.from_s === null) {
    return b.to_s === null ? 'à toute durée' : `après moins de ${hm(b.to_s)} de sommeil`
  }
  return b.to_s === null
    ? `après ${hm(b.from_s)} de sommeil ou plus`
    : `après ${hm(b.from_s)} à ${hm(b.to_s)} de sommeil`
}
const loadWhen = (b: LoadBucket) => {
  if (b.from === null) {
    return 'sans entraînement la veille'
  }
  if (b.to === null) {
    return `après une charge de ${fmt(b.from)} ou plus la veille`
  }
  return b.from <= 1
    ? `après une charge de moins de ${fmt(b.to)} la veille`
    : `après une charge de ${fmt(b.from)} à ${fmt(b.to)} la veille`
}
const dinnerWhen = (b: DurationBucket) => {
  if (b.from_s === null) {
    return b.to_s === null ? 'après un dîner' : `quand tu dînes moins de ${hm(b.to_s)} avant`
  }
  return b.to_s === null
    ? `quand tu dînes ${hm(b.from_s)} ou plus avant`
    : `quand tu dînes ${hm(b.from_s)} à ${hm(b.to_s)} avant`
}

// The sentence: the best group's mean score, and how far above the worst one it is
export const sentenceOf = (
  best: { readonly when: string; readonly score: number },
  worst: { readonly when: string; readonly score: number }
) => {
  const gap = Math.round(best.score - worst.score)
  if (gap === 0) {
    return `${Str.capitalize(best.when)} ou ${worst.when}, ton score de sommeil est le même, ${fmt(best.score)} en moyenne.`
  }
  return `${Str.capitalize(best.when)}, ton score de sommeil est de ${fmt(best.score)} en moyenne, ${gap === 1 ? 'un point' : `${fmt(gap)} points`} de plus ${thanWords(worst.when)}.`
}

// From the gap against its noise (the two intervals together): past the noise, net; half of it,
// possible; under, weak. A gap under 2 points is never net, under 1 always weak.
export const strengthOf = (gap: number, noise: number): Strength => {
  const ratio = noise > 0 ? gap / noise : 0
  if (ratio >= 1 && gap >= 2) {
    return 'net'
  }
  return ratio >= 0.5 && gap >= 1 ? 'possible' : 'faible'
}

// A mean ± its interval, or a dash under 5 nights
const measured = (value: Measured) =>
  value.kind === 'few' ? '–' : `${fmt(value.mean, 1)} ± ${fmt(value.ci95, 1)}`

const bucketRow = (bucket: Bucket, label: string, mark: boolean): NumberRow => ({
  key: bucket.label,
  label: `${label}${mark ? ', le plateau' : ''}`,
  figures: [
    [
      'Nuits',
      bucket.nights > 0 && bucket.recovery.score.kind === 'few'
        ? `${bucket.nights}, trop peu`
        : String(bucket.nights),
    ],
    ['Score', measured(bucket.recovery.score)],
    ['HRV', measured(bucket.recovery.hrv)],
    ['Cœur au repos', measured(bucket.recovery.resting_hr)],
    ['Body Battery', measured(bucket.recovery.body_battery)],
    ['Disponibilité', measured(bucket.recovery.readiness)],
  ],
})

// The groups measured, best first marked, or why there is nothing to compare yet
const compared = <B extends Bucket>(
  key: Topic,
  buckets: ReadonlyArray<B>,
  when: (bucket: B) => string,
  mark?: string
): Association | Waiting => {
  const scored = Arr.flatMap(buckets, (bucket) =>
    bucket.recovery.score.kind === 'measured'
      ? [{ bucket, score: bucket.recovery.score.mean, ci95: bucket.recovery.score.ci95 }]
      : []
  )
  const sorted = Arr.sort(
    scored,
    Order.mapInput(Order.Number, (s: (typeof scored)[number]) => -s.score)
  )
  const best = sorted[0]
  const worst = Option.getOrUndefined(Arr.last(sorted))
  if (best === undefined || worst === undefined || sorted.length < 2) {
    return {
      key,
      title: TITLE[key],
      reason: `Il faut ${MIN_NIGHTS} nuits au moins dans deux tranches. ${scored.length === 1 ? 'Une seule les a.' : 'Aucune ne les a.'}`,
    }
  }
  const gap = best.score - worst.score
  const noise = Math.hypot(best.ci95, worst.ci95)
  return {
    key,
    title: TITLE[key],
    about: ABOUT[key],
    sentence: sentenceOf(
      { when: when(best.bucket), score: best.score },
      { when: when(worst.bucket), score: worst.score }
    ),
    strength: strengthOf(gap, noise),
    weight: noise > 0 ? gap / noise : 0,
    groups: Arr.map(scored, ({ bucket, score, ci95 }) => ({
      key: bucket.label,
      label: bucket.label,
      nights: bucket.nights,
      score,
      ci95,
      best: bucket === best.bucket,
    })),
    numbers: Arr.map(buckets, (bucket) => bucketRow(bucket, bucket.label, bucket.label === mark)),
  }
}

const METRIC: Record<MetricKey, readonly [string, string]> = {
  sleep_score: ['Score', ''],
  hrv: ['HRV', ' ms'],
  resting_hr: ['Cœur au repos', ' bpm'],
  deep_min: ['Sommeil profond', ' min'],
}
const signed = (value: number, unit: string) =>
  `${value > 0 ? '+' : ''}${value < 0 ? '−' : ''}${fmt(Math.abs(value), 1)}${unit}`

const HIGH = `avec plus de ${HIGH_MG} mg de caféine au coucher`
const LOW = `avec ${HIGH_MG} mg ou moins au coucher`

// The nights with more than 50 mg left at sleep onset against the others. Its means come without
// their spread: shortcut: never net, a gap of 3 points possible; upgrade when caffeine/sleep.ts
// gives an interval
const caffeineOf = (sleep: CaffeineVsSleep): Association | Waiting => {
  if (sleep.kind === 'too-few') {
    return {
      key: 'caffeine',
      title: TITLE.caffeine,
      reason: `Il faut ${sleep.needed} nuits de chaque côté. Tu en as ${sleep.high} avec plus de ${HIGH_MG} mg au coucher et ${sleep.low} avec ${HIGH_MG} mg ou moins. Les nuits comptent à partir du surlendemain de ton premier café noté.`,
    }
  }
  const gap = Option.getOrUndefined(
    Arr.findFirst(sleep.metrics, (metric) =>
      metric.key === 'sleep_score' && metric.kind === 'compared'
        ? Option.some(metric)
        : Option.none()
    )
  )
  if (gap === undefined) {
    return {
      key: 'caffeine',
      title: TITLE.caffeine,
      reason: `Pas assez de nuits avec un score de sommeil, ${CAFFEINE_NIGHTS} de chaque côté au moins.`,
    }
  }
  const high = { when: HIGH, score: gap.high.mean }
  const low = { when: LOW, score: gap.low.mean }
  const highBest = gap.diff > 0
  const size = Math.abs(gap.diff)
  return {
    key: 'caffeine',
    title: TITLE.caffeine,
    about: ABOUT.caffeine,
    sentence: highBest ? sentenceOf(high, low) : sentenceOf(low, high),
    strength: size >= 3 ? 'possible' : 'faible',
    weight: Math.min(size / 6, 0.99),
    groups: [
      {
        key: 'high',
        label: `plus de ${HIGH_MG} mg`,
        nights: gap.high.n,
        score: gap.high.mean,
        ci95: null,
        best: highBest,
      },
      {
        key: 'low',
        label: `${HIGH_MG} mg ou moins`,
        nights: gap.low.n,
        score: gap.low.mean,
        ci95: null,
        best: !highBest,
      },
    ],
    numbers: Arr.map(sleep.metrics, (metric) => {
      const [label, unit] = METRIC[metric.key]
      return metric.kind === 'too-few'
        ? {
            key: metric.key,
            label,
            figures: [
              ['Nuits', `${metric.high_n} et ${metric.low_n} sur ${CAFFEINE_NIGHTS}, trop peu`],
            ],
          }
        : {
            key: metric.key,
            label,
            figures: [
              [
                `Plus de ${HIGH_MG} mg (${metric.high.n} nuits)`,
                `${fmt(metric.high.mean, 1)}${unit}`,
              ],
              [
                `${HIGH_MG} mg ou moins (${metric.low.n} nuits)`,
                `${fmt(metric.low.mean, 1)}${unit}`,
              ],
              ['Écart', signed(metric.diff, unit)],
            ],
          }
    }),
  }
}

// Before and after are said from now, whichever is the better
const sinceSentence = (before: number, after: number) => {
  const points = Math.round(Math.abs(after - before))
  const than = `${points === 1 ? 'un point' : `${fmt(points)} points`} de ${after > before ? 'plus' : 'moins'} qu’avant`
  return `Depuis tes compléments, ton score de sommeil est de ${fmt(after)} en moyenne, ${points === 0 ? 'comme avant' : than}.`
}

// The nights since the first supplement against the 28 days before it
const supplementsOf = (tags: Tags): Association | Waiting | null => {
  const since = tags.supplements
  if (since === null) {
    return null
  }
  const first = shortDate(since.first_night)
  if (since.kind === 'too-few') {
    return {
      key: 'supplements',
      title: TITLE.supplements,
      reason: `Il faut ${since.needed} nuits avant et après la nuit du ${first}. Tu en as ${since.before} avant et ${since.after} après.`,
    }
  }
  const sides = [
    {
      key: 'before',
      label: `${TAG_BEFORE_DAYS} jours avant`,
      side: since.before,
    },
    {
      key: 'after',
      label: `depuis le ${first}`,
      side: since.after,
    },
  ] as const
  const [before, after] = sides
  if (before.side.score.kind === 'few' || after.side.score.kind === 'few') {
    return {
      key: 'supplements',
      title: TITLE.supplements,
      reason: `Depuis la nuit du ${first}, pas encore ${MIN_NIGHTS} nuits avec un score de chaque côté.`,
    }
  }
  const b = before.side.score
  const a = after.side.score
  const afterBest = a.mean > b.mean
  const gap = Math.abs(a.mean - b.mean)
  const noise = Math.hypot(a.ci95, b.ci95)
  return {
    key: 'supplements',
    title: TITLE.supplements,
    about: ABOUT.supplements,
    sentence: sinceSentence(b.mean, a.mean),
    strength: strengthOf(gap, noise),
    weight: noise > 0 ? gap / noise : 0,
    groups: [
      {
        key: 'before',
        label: before.label,
        nights: before.side.nights,
        score: b.mean,
        ci95: b.ci95,
        best: !afterBest,
      },
      {
        key: 'after',
        label: after.label,
        nights: after.side.nights,
        score: a.mean,
        ci95: a.ci95,
        best: afterBest,
      },
    ],
    numbers: Arr.map(sides, ({ key, label, side }) => ({
      key,
      label,
      figures: [
        ['Nuits', String(side.nights)],
        ['Score', measured(side.score)],
        ['HRV', measured(side.hrv)],
        ['Cœur au repos', measured(side.resting_hr)],
      ],
    })),
  }
}

// The nights by the gap from dinner to sleep, once a dinner is logged
const dinnerOf = (dinner: Dinner): Association | Waiting =>
  dinner.nights.length === 0
    ? {
        key: 'dinner',
        title: TITLE.dinner,
        reason:
          'Aucun dîner noté sur la période. « J’ai dîné » sur la page Sommeil, ou un mot à Claude, et chaque dîner vient ici à côté de la nuit qui le suit.',
      }
    : compared('dinner', dinner.gap, dinnerWhen)

const isAssociation = (found: Association | Waiting): found is Association => 'sentence' in found

// Every comparison the nights allow, the strongest first, and those that wait for more nights.
// Caffeine is there while its part is on (null otherwise).
export const associationsOf = (insights: SleepInsights, caffeine: CaffeineVsSleep | null) => {
  const plateau = insights.plan.kind === 'plan' ? insights.plan.window.plateau.label : undefined
  const all = pipe(
    [
      compared('bedtime', insights.bedtime, bedtimeWhen),
      compared('duration', insights.duration, durationWhen, plateau),
      compared('load', insights.load, loadWhen),
      dinnerOf(insights.dinner),
      caffeine === null ? null : caffeineOf(caffeine),
      supplementsOf(insights.tags),
    ],
    Arr.filter((found) => found !== null)
  )
  return {
    found: Arr.sort(
      Arr.filter(all, isAssociation),
      Order.mapInput(Order.Number, (found: Association) => -found.weight)
    ),
    waiting: Arr.filter(all, (found): found is Waiting => !isAssociation(found)),
  }
}

const STRENGTH: Record<Strength, string> = {
  net: 'Lien net',
  possible: 'Lien possible',
  faible: 'Lien faible',
}
export const strengthWords = (strength: Strength) => STRENGTH[strength]

// The analyses' lead: what the strongest link is about, or that none stands out yet
export const analysesLead = (nights: number, found: ReadonlyArray<Association>) => {
  const strongest = found[0]
  const over = `Sur tes ${nights} dernières nuits`
  if (strongest === undefined || strongest.strength === 'faible') {
    return `${over}, aucun lien ne ressort encore.`
  }
  return `${over}, le lien le plus ${strongest.strength === 'net' ? 'net' : 'marqué'} est avec ${strongest.about}.`
}
