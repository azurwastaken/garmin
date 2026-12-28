import { Array as Arr, Option, Order, pipe, Schema } from 'effect'

import { lengthWords } from '../../day/words.ts'
import {
  fmt,
  nearDay,
  numberWord,
  ofWords,
  onDay,
  quoted,
  shortDate,
  withYear,
} from '../../format.ts'
import type { Feat } from '../../game/achievements.ts'
import type { GameView } from '../../game/game.ts'
import { TOP } from '../../game/ranks.ts'
import type { PillarRank } from '../../game/ranks.ts'
import type { GoalRecords } from '../../game/records.ts'

// What the /progression page says: its first sentence follows the button chosen

export const TabJson = Schema.Literals(['domains', 'records', 'feats'])
export type Tab = typeof TabJson.Type
export const TAB_WORDS: Record<Tab, string> = {
  domains: 'Domaines',
  records: 'Records',
  feats: 'Hauts faits',
}

const FIRST_DAY = 'Tes domaines prendront forme au fil des jours.'

// Nothing is measured yet
export const isFirstDay = (pillars: ReadonlyArray<PillarRank>) =>
  Arr.every(pillars, ({ metrics }) => metrics.length === 0)

// What stands out: a tenth level reached, else what was done for the first goal
const domainsLead = (pillars: ReadonlyArray<PillarRank>) =>
  pipe(
    Arr.findFirst(pillars, ({ level }) => level === TOP),
    Option.orElse(() => Arr.findFirst(pillars, ({ done }) => done !== null)),
    Option.flatMapNullishOr(({ done }) => done),
    Option.getOrElse(() =>
      isFirstDay(pillars)
        ? FIRST_DAY
        : 'Retrouve les chiffres qui déterminent ton niveau dans chaque domaine.'
    )
  )

// The goal whose best week is the latest, the first of two alike
export const latestWeek = (records: ReadonlyArray<GoalRecords>): Option.Option<GoalRecords> =>
  pipe(
    records,
    Arr.sortWith(({ best_week }) => best_week.week, Order.flip(Order.String)),
    Arr.head
  )

const weekLead = ({ title, best_week: { times, minutes } }: GoalRecords) =>
  minutes === null
    ? `Ta meilleure semaine pour ${quoted(title)} compte ${numberWord(times) ?? fmt(times)} ${times === 1 ? 'action validée' : 'actions validées'}.`
    : `Ta meilleure semaine sur ${quoted(title)} a duré ${lengthWords(minutes)}.`

const recordsLead = ({ pillars, records: { goals, lifts } }: GameView) =>
  pipe(
    Option.map(latestWeek(goals), weekLead),
    Option.orElse(() =>
      Option.map(
        Arr.head(lifts),
        ({ name, top_kg }) =>
          `Ton record de charge sur ${quoted(name)} est de ${fmt(top_kg, 1)} kg.`
      )
    ),
    Option.getOrElse(() => (isFirstDay(pillars) ? FIRST_DAY : 'Tes records s’afficheront ici.'))
  )

const TO_COME = [
  { feat: 'first_boss', shown: 'la meilleure semaine de chaque objectif en cours' },
  { feat: 'strength_15bw', shown: 'la charge la plus lourde de chaque exercice' },
] as const

// What they will be, by the parts that are on: true before the first one as once the only goal is reached
export const recordsToCome = (feats: ReadonlyArray<Feat>): string => {
  const parts = Arr.filter(TO_COME, ({ feat }) => Arr.some(feats, ({ id }) => id === feat))
  return `Tu verras ici ${Arr.join(
    Arr.map(parts, ({ shown }) => shown),
    ' et '
  )}.`
}

export type Earned = Extract<Feat, { readonly state: 'earned' }>

// The latest first
export const earnedOf = (feats: ReadonlyArray<Feat>): ReadonlyArray<Earned> =>
  pipe(
    feats,
    Arr.filter((feat): feat is Earned => feat.state === 'earned'),
    Arr.sortWith(({ on }) => on, Order.flip(Order.String))
  )

const featsLead = ({ pillars, feats, today }: GameView) =>
  Arr.match(earnedOf(feats), {
    onEmpty: () =>
      isFirstDay(pillars) ? FIRST_DAY : 'Voici comment obtenir ton premier haut fait.',
    onNonEmpty: (earned) => {
      const [{ on }] = earned
      if (earned.length === 1) {
        return `Tu as obtenu un haut fait ${onDay(on, today)}.`
      }
      const near = nearDay(on, today)
      const day = near === null ? `du ${withYear(shortDate, on, today)}` : ofWords(near)
      return `Tu as obtenu ${numberWord(earned.length) ?? fmt(earned.length)} hauts faits. Le dernier date ${day}.`
    },
  })

// « 4 h 10 », else « 5 fois »
export const weekFigure = ({
  times,
  minutes,
}: Pick<GoalRecords['best_week'], 'minutes' | 'times'>) =>
  minutes === null
    ? { value: fmt(times), unit: 'fois' }
    : { value: lengthWords(minutes), unit: null }

export const leadOf = (view: GameView, tab: Tab): string => {
  switch (tab) {
    case 'domains': {
      return domainsLead(view.pillars)
    }
    case 'records': {
      return recordsLead(view)
    }
    case 'feats': {
      return featsLead(view)
    }
  }
}
