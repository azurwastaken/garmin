import { instantOf } from '../../caffeine/intake.ts'
import type { BossAhead, BossKnown, BossSeen } from '../../game/bosses.ts'
import type { GoalHeld, SeasonRecord, SeasonReport } from '../../game/season-report.ts'
import type { BossRef, Choices, Season } from '../../game/season.ts'
import type { SeasonSeen, SeasonsView } from '../../game/seasons.ts'
import { SlugSchema } from '../../races/slug.ts'

// Made-up seasons for the tests of their pages, today Saturday 26 December 2026: one under way with four
// tests, two to come, two over

export const TODAY = '2026-12-26'

const idOn = (day: string) => instantOf(Date.parse(`${day}T09:00:00.000Z`))
export const READING = idOn('2026-10-05')
export const RUNNING = idOn('2026-10-06')

export const QUAYS_REF: BossRef = {
  kind: 'race',
  slug: SlugSchema.make('2027-01-03-10-km-des-quais'),
}
export const BOOK_REF: BossRef = {
  kind: 'milestone',
  goal: READING,
  milestone: idOn('2026-10-07'),
}
const CHAPTER_REF: BossRef = { kind: 'milestone', goal: READING, milestone: idOn('2026-10-08') }
export const WOODS_REF: BossRef = {
  kind: 'race',
  slug: SlugSchema.make('2026-12-06-cross-des-bois'),
}

export const WINTER: Season = {
  id: idOn('2026-11-01'),
  name: 'Cap sur l’hiver',
  from: '2026-11-02',
  to: '2027-01-24',
  focus_goals: [READING, RUNNING],
  bosses: [QUAYS_REF, BOOK_REF, CHAPTER_REF, WOODS_REF],
  note: 'Garder mes matinées pour lire et courir le dimanche.',
  review: null,
}
export const LAKE: Season = {
  ...WINTER,
  id: idOn('2026-12-20'),
  name: 'Retour au lac',
  from: '2027-01-25',
  to: '2027-04-18',
  bosses: [],
  note: null,
}
export const PATHS: Season = {
  ...LAKE,
  id: idOn('2026-12-21'),
  name: 'Sur les sentiers',
  from: '2027-04-19',
  to: '2027-07-11',
}
export const SUMMER: Season = {
  ...LAKE,
  id: idOn('2026-06-28'),
  name: 'Au fil de l’été',
  from: '2026-06-29',
  to: '2026-09-20',
  review: { written_on: '2026-09-22', summary: 'J’ai lu presque chaque soir.' },
}
export const SPRING: Season = {
  ...LAKE,
  id: idOn('2026-03-29'),
  name: 'Un printemps dehors',
  from: '2026-03-30',
  to: '2026-06-21',
}

// Eight days from today, the runs of the calendar with those done
export const QUAYS: BossAhead = {
  ref: QUAYS_REF,
  name: '10 km des quais',
  day: '2027-01-03',
  of: { kind: 'race', km: 10 },
  prep: { state: 'counted', unit: 'runs', done: 18, asked: 21 },
  state: 'ahead',
  in_days: 8,
}
export const BOOK: BossAhead = {
  ref: BOOK_REF,
  name: 'Finir le deuxième livre',
  day: '2027-01-10',
  of: { kind: 'milestone', goal: 'Lire vingt livres' },
  prep: { state: 'counted', unit: 'minutes', done: 840, asked: 1000 },
  state: 'ahead',
  in_days: 15,
}
export const CHAPTER: Extract<BossSeen, { readonly state: 'defeated' }> = {
  ref: CHAPTER_REF,
  name: 'Lire le premier chapitre',
  day: '2026-11-20',
  of: { kind: 'milestone', goal: 'Lire vingt livres' },
  prep: { state: 'counted', unit: 'minutes', done: 480, asked: null },
  state: 'defeated',
  on: '2026-11-20',
  time_s: null,
}
export const WOODS: BossKnown = {
  ref: WOODS_REF,
  name: 'Cross des bois',
  day: '2026-12-06',
  of: { kind: 'race', km: 8 },
  prep: { state: 'counted', unit: 'runs', done: 9, asked: null },
  state: 'missed',
}
export const GONE: BossSeen = { ref: WOODS_REF, state: 'missing' }

export const UNDER_WAY: SeasonSeen = {
  season: WINTER,
  time: { weeks: 12, state: 'active', week: 8, left: 29 },
  focus: ['Lire vingt livres', 'Courir 10 km'],
  bosses: [CHAPTER, WOODS, QUAYS, BOOK],
}

const CHOICES: Choices = {
  goals: [
    { ref: READING, name: 'Lire vingt livres', until: null },
    { ref: RUNNING, name: 'Courir 10 km', until: null },
  ],
  races: [
    { ref: WOODS_REF, name: 'Cross des bois', until: '2026-12-06', day: '2026-12-06' },
    { ref: QUAYS_REF, name: '10 km des quais', until: '2027-01-03', day: '2027-01-03' },
  ],
  milestones: [
    { ref: CHAPTER_REF, name: 'Lire le premier chapitre', until: '2026-11-20', day: '2026-11-20' },
    { ref: BOOK_REF, name: 'Finir le deuxième livre', until: null, day: '2027-01-10' },
  ],
}

export const SEASONS: SeasonsView = {
  today: TODAY,
  head: UNDER_WAY,
  ahead: [LAKE, PATHS],
  past: [SUMMER, SPRING],
  choices: CHOICES,
}

export const NO_SEASON: SeasonsView = { ...SEASONS, head: null, ahead: [], past: [] }

// The same season read on the day after its end: three tests won, one goal held, three records
const formOf = (cue: string, done: number) => ({
  text: 'Lire',
  cue,
  per_week: 5,
  dose: { unit: 'min', target: 20, short: 10, step: 5 },
  check: null,
  rate: { done, due: 10 },
})
export const HELD: GoalHeld = {
  title: 'Lire vingt livres',
  unit: 'sessions',
  rate: { done: 48, due: 60 },
  changes: [{ before: formOf('Après le café', 6), after: formOf('Après le déjeuner', 8) }],
}
export const RAN: GoalHeld = {
  title: 'Courir 10 km',
  unit: 'sessions',
  rate: { done: 30, due: 36 },
  changes: [],
}
export const RECORDS: ReadonlyArray<SeasonRecord> = [
  { kind: 'week', title: 'Lire vingt livres', times: 5, minutes: 200 },
  { kind: 'longest', title: 'Lire vingt livres', minutes: 80 },
  { kind: 'lift', title: 'Presse à cuisses', kg: 82.5 },
]
export const REPORT: SeasonReport = {
  season: WINTER,
  weeks: 12,
  focus: UNDER_WAY.focus,
  held: [HELD, RAN],
  bosses: [
    CHAPTER,
    WOODS,
    { ...QUAYS, state: 'defeated', on: '2027-01-03', time_s: 2978 },
    { ...BOOK, state: 'defeated', on: '2027-01-10', time_s: null },
  ],
  records: RECORDS,
}
