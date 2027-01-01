// cspell:ignore interieur -- typed without its accent, as the name of a session may be
import { describe, expect, test } from 'vitest'

import type { ListedRace } from '../races/races.ts'
import { SlugSchema } from '../races/slug.ts'

import type { Outing } from './outing.ts'
import { activity, DAY, dayInput, pain, readings, session } from './testing.ts'
import type { Situation } from './testing.ts'
import { dayViewOf } from './view.ts'

const RUN = session('Sortie facile')
const HARD = session('Seuil', { kind: 'quality' })
const WALK = session('Marche', { sport: 'walking' })
const STRENGTH = session('Renfo', { sport: 'strength_training', kind: 'strength' })
const race = (date: string): ListedRace => ({
  _tag: 'Race',
  slug: SlugSchema.make('ronde'),
  name: 'Ronde des Cratères',
  date,
  km: 26.3,
  d_plus: 1100,
  d_minus: 1100,
  km_effort: 37,
  planned: true,
  predicted_s: 10_560,
})
const away = (kind: 'travel' | 'holiday') => ({
  statuses: [{ from: DAY, kind, note: 'Chez des amis' }],
})

const none = null
// What the day holds beside a run planned, at seven in the morning, and what is still to do outside
const cases: ReadonlyArray<readonly [string, Partial<Situation>, Outing['kind'] | null]> = [
  ['a run left', {}, 'run'],
  ['a trail', { planned: [session('Côtes', { sport: 'trail_running' })] }, 'run'],
  ['a walk left', { planned: [WALK] }, 'walk'],
  ['a hike', { planned: [session('Balade', { sport: 'hiking' })] }, 'walk'],
  ['a walk, then a run', { planned: [WALK, RUN] }, 'walk'],
  ['a run, then a walk', { planned: [RUN, WALK] }, 'run'],
  ['strength first, a run after', { planned: [STRENGTH, RUN] }, 'run'],
  ['a run tomorrow alone', { planned: [session('Sortie', { day: '2026-12-08' })] }, none],
  ['no session', { planned: [] }, none],
  ['strength alone', { planned: [STRENGTH] }, none],
  ['a ride', { planned: [session('Vélo', { sport: 'cycling' })] }, none],
  ['a sport nobody named', { planned: [session('Sortie', { sport: null })] }, none],
  ['a treadmill, by its sport', { planned: [session('30', { sport: 'treadmill_running' })] }, none],
  ['a treadmill by its name, a walk after', { planned: [session('Tapis 30 min'), WALK] }, 'walk'],
  ['a walk on one, by its name', { planned: [session('Treadmill', { sport: 'walking' })] }, none],
  ['a run indoors, by its name', { planned: [session('Footing en salle')] }, none],
  ['a run inside, by its name', { planned: [session('Footing en INTÉRIEUR')] }, none],
  ['a run inside, its accent left out', { planned: [session('Footing interieur')] }, none],
  ['a run indoors, by its sport', { planned: [session('30', { sport: 'indoor_running' })] }, none],
  ['a virtual run', { planned: [session('30', { sport: 'virtual_run' })] }, none],
  ['the run done', { clock: '10:00', activities: [activity(1, '08:00')] }, none],
  ['ill', { statuses: [{ from: DAY, kind: 'ill', note: 'Rhume' }] }, none],
  ['hurt', { statuses: [{ from: DAY, kind: 'injured', note: 'Entorse' }] }, none],
  ['a red morning', { readings: readings({ hrv: 20, resting_hr: 70 }) }, none],
  ['an orange one, the run kept easy', { planned: [HARD], readings: readings({ hrv: 33 }) }, 'run'],
  ['a pain that stops the run, a walk after', { planned: [RUN, WALK], pains: [pain(7)] }, 'walk'],
  ['away', away('travel'), none],
  ['on holiday', away('holiday'), none],
  ['the day of a race', { races: [race(DAY)] }, none],
  ['the eve of a race', { races: [race('2026-12-08')] }, 'run'],
  ['three in the afternoon', { clock: '15:00' }, 'run'],
  ['half past seven in the evening', { clock: '19:30' }, 'run'],
  ['too late for today', { clock: '21:30' }, none],
  ['after midnight', { clock: '01:30' }, none],
  ['the part « Aujourd’hui » off', { today_on: false }, none],
]

describe('the outing the weather is told for', () => {
  test.for(cases)('%s', ([, situation, expected]) => {
    const day = dayInput({ clock: '07:00', planned: [RUN], ...situation })
    expect(dayViewOf(day).outing?.kind ?? null).toBe(expected)
  })
})
