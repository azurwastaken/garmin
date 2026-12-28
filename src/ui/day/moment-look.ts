import { Array as Arr, Option, String as Str } from 'effect'

import type { Moment, MomentKind } from '../../day/day.ts'
import type { IconName } from '../kit/icons.ts'

// How a moment of the day is drawn and what its page is opened for, the same on the dial and in the
// day's thread.

const ICON: Record<MomentKind, IconName> = {
  wake: 'sunrise',
  session: 'activity',
  activity: 'activity',
  meal: 'utensils',
  coffee: 'coffee',
  'last-coffee': 'coffee',
  thing: 'bell',
  action: 'target',
  'weigh-in': 'scale',
  bed: 'bed-double',
}

// A sport's own drawing, from what its Garmin key holds
const SPORTS: ReadonlyArray<readonly [string, IconName]> = [
  ['cycling', 'bike'],
  ['biking', 'bike'],
  ['running', 'footprints'],
  ['walking', 'footprints'],
  ['hiking', 'mountain'],
  ['strength', 'dumbbell'],
  ['swimming', 'waves'],
  ['breathwork', 'wind'],
  ['yoga', 'person-standing'],
]

export const sportIcon = (sport: string): IconName =>
  Option.match(
    Arr.findFirst(SPORTS, ([part]) => Str.includes(sport, part)),
    { onNone: () => 'activity', onSome: ([, icon]) => icon }
  )

export const momentIcon = (moment: Moment): IconName =>
  moment.sport === null ? ICON[moment.kind] : sportIcon(moment.sport)

// An action with a dose has its own buttons in the day's lists (dose-row.ts), wherever it stands
export const isDosed = ({ tick }: Moment) => tick?.of === 'action' && tick.dose !== null

// What opening it is for
const VERB: Record<MomentKind, string> = {
  wake: 'Voir ma nuit',
  session: 'Voir la séance',
  activity: 'Voir la séance',
  meal: 'Noter',
  coffee: 'Noter un café',
  'last-coffee': 'Noter un café',
  thing: 'Ouvrir',
  action: 'Voir l’objectif',
  'weigh-in': 'Voir mon poids',
  bed: 'Voir mon sommeil',
}
export const momentVerb = (moment: Moment) =>
  moment.kind === 'meal' && moment.state === 'done' ? 'Voir le repas' : VERB[moment.kind]

// « 14:05 », « maintenant », « en retard »: when it is, as the page says it
export const momentWhen = (moment: Moment) => {
  switch (moment.state) {
    case 'now': {
      return 'Maintenant'
    }
    case 'late': {
      return moment.clock === null ? 'En retard' : `En retard, ${moment.clock}`
    }
    case 'missed': {
      return 'Pas fait'
    }
    case 'done': {
      return moment.clock ?? 'Fait'
    }
    case 'ahead': {
      return moment.clock ?? 'Aujourd’hui'
    }
  }
}
