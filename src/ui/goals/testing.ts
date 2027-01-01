import { Array as Arr, Clock, Effect, Result } from 'effect'

import { Refused } from '../../api/rpcs.ts'
import type { GoalsView } from '../../api/views.ts'
import { instantOf } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import { addDays } from '../../days.ts'
import { daysIn } from '../../goals/adherence.ts'
import type { Known } from '../../goals/adherence.ts'
import { startedChallenge } from '../../goals/challenges.ts'
import {
  changedGoal,
  createdGoal,
  dayNoteOf,
  editedGoal,
  goalOf,
  METRICS,
  notedOn,
  openOf,
  withAction,
  withMethod,
  withMilestone,
  withState,
  withTick,
  withValue,
} from '../../goals/goal.ts'
import type { Goal, GoalList, OpenGoal, Plan } from '../../goals/goal.ts'
import { acceptedLever, goalViews } from '../../goals/plans.ts'
import type { ActionVariant, GoalView } from '../../goals/plans.ts'
import { goalView } from '../../goals/testing.ts'
import type { apiOf } from '../testing.ts'

import { keptOf, MINUTE, StageJson } from './guided.ts'
import type { Stage } from './guided.ts'

// Made-up goals for the pages' tests, and a tracker answering their writes with the core's own
// functions, as the server does: on Thursday 24 December 2026, at noon in Paris.

export const TODAY = '2026-12-24'
const AT = Date.parse(`${TODAY}T11:00:00.000Z`)

const idOf = (day: string, n: number) => instantOf(Date.parse(`${day}T07:00:00.000Z`) + n)

export const GOAL = idOf('2026-11-30', 0)
export const READ = idOf('2026-12-01', 1)
export const PHONE = idOf('2026-12-01', 2)
const BED = idOf('2026-12-01', 3)
export const WALK = idOf('2026-12-10', 0)
const SUGAR = idOf('2026-10-31', 0)
const TEA = idOf('2026-11-01', 1)
export const PIANO = idOf('2026-11-16', 0)
export const PLAY = idOf('2026-11-16', 1)

const ticks = (action: Instant, days: ReadonlyArray<string>) =>
  Arr.map(days, (day) => ({ action, day }))

const every = (from: string, to: string, but: ReadonlyArray<string> = []) =>
  Arr.filter(daysIn({ from, to }), (day) => !but.includes(day))

// Three weeks in: reading holds (6 of 7), the phone does not (3 of 7), the bedtime is read
// from the watch (4 of 6, one night unknown): « adapt », on the phone
export const READING: Goal = {
  id: GOAL,
  title: 'Lire tous les soirs',
  why: 'je dors mieux sans écran',
  obstacle: 'le téléphone au lit',
  by: '2027-03-01',
  state: { kind: 'open' },
  measure: {
    label: 'Livres finis',
    unit: '',
    start: 0,
    target: 4,
    values: [{ day: '2026-12-20', value: 1 }],
  },
  method: {
    name: 'Le soir sans écran',
    why: null,
    from: '2026-12-01',
    actions: [
      {
        id: READ,
        from: '2026-12-01',
        text: 'Lire dix pages',
        cue: 'après m’être brossé les dents',
        per_week: 7,
        check: null,
      },
      {
        id: PHONE,
        from: '2026-12-01',
        text: 'Téléphone hors de la chambre',
        cue: 'quand je mets le réveil',
        per_week: 7,
        check: null,
      },
      {
        id: BED,
        from: '2026-12-01',
        text: 'Couché avant 23:30',
        cue: 'd’après la montre',
        per_week: 7,
        check: { metric: 'bedtime', before: '23:30' },
      },
    ],
    former: [],
  },
  past: [],
  ticks: [
    ...ticks(READ, every('2026-12-01', '2026-12-23', ['2026-12-10', '2026-12-20'])),
    ...ticks(PHONE, ['2026-12-03', '2026-12-09', '2026-12-19', '2026-12-22', TODAY]),
  ],
}

// No method yet
export const WALKING: Goal = {
  id: WALK,
  title: 'Marcher après le déjeuner',
  why: null,
  by: null,
  state: { kind: 'open' },
  measure: null,
  method: null,
  past: [],
  ticks: [],
}

// Reached at the end of November
export const SUGAR_FREE: Goal = {
  id: SUGAR,
  title: 'Plus de sucre le soir',
  why: null,
  by: null,
  state: { kind: 'reached', on: '2026-11-30' },
  measure: null,
  method: {
    name: 'La tisane',
    why: null,
    from: '2026-11-01',
    actions: [
      {
        id: TEA,
        from: '2026-11-01',
        text: 'Une tisane à la place du dessert',
        cue: 'après le dîner',
        per_week: 7,
        check: null,
      },
    ],
    former: [],
  },
  past: [],
  ticks: ticks(TEA, every('2026-11-01', '2026-11-30')),
}

// An action with a dose: four weeks held, which earned a joker, then one at 4 of 5 that took it. This
// week, a whole one on Monday, a short one on Tuesday and nothing on Wednesday
export const PLAYING: Goal = {
  id: PIANO,
  title: 'Apprendre le piano',
  why: 'je veux jouer pour les autres',
  by: '2027-06-30',
  state: { kind: 'open' },
  measure: null,
  method: {
    name: 'Un peu chaque jour',
    why: null,
    from: '2026-11-16',
    actions: [
      {
        id: PLAY,
        from: '2026-11-16',
        text: 'Jouer',
        cue: 'après le café',
        per_week: 5,
        check: null,
        dose: { unit: 'min', target: 45, short: 10, step: 5 },
      },
    ],
    former: [],
  },
  past: [],
  ticks: [
    // Monday to Friday, four weeks in a row, whole
    ...Arr.flatMap(['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07'], (monday) =>
      ticks(PLAY, every(monday, addDays(monday, 4)))
    ),
    ...Arr.map(
      [
        ['2026-12-14', 45],
        ['2026-12-15', 45],
        ['2026-12-16', 10],
        ['2026-12-17', 45],
        ['2026-12-21', 45],
        ['2026-12-22', 10],
      ] as const,
      ([day, amount]) => ({ action: PLAY, day, amount })
    ),
  ],
}

// As the browser keeps a session, its sound on
const keptAs = (stage: Stage): string =>
  keptOf({ work: 45 * MINUTE, rest: 0, cycle: null, chime: true, moves: null, stage }) ?? ''

// Twenty minutes of that day's evening, over and not noted
export const overOn = (day: string): string =>
  keptAs(
    StageJson.Ended({
      started: Date.parse(`${day}T19:00:00.000Z`),
      done: 20 * MINUTE,
      sent: null,
    })
  )

// Begun at ten to midnight that day, held eight minutes later
export const heldOn = (day: string): string =>
  keptAs(
    StageJson.Paused({
      started: Date.parse(`${day}T22:50:00.000Z`),
      part: 'work',
      done: 8 * MINUTE,
    })
  )

// What the watch says: the bedtimes in minutes from noon (690 is 23:30), none on the 21st
const known: Known = {
  today: TODAY,
  facts: new Map([
    [
      'bedtime',
      new Map([
        ['2026-12-18', 690],
        ['2026-12-19', 720],
        ['2026-12-20', 680],
        ['2026-12-22', 700],
        ['2026-12-23', 650],
        [TODAY, 672],
      ]),
    ],
  ]),
  resting: new Set(),
  away: new Map(),
  hard: new Map(),
}

// A goal as its page reads it, over what the watch says and `over`
export const viewOf = (goal: Goal, over: Partial<Known> = {}): GoalView =>
  goalView(goal, { ...known, ...over })

export const PLANS: ReadonlyArray<Plan> = [
  {
    name: 'Le livre sur l’oreiller',
    why: 'L’objet te rappelle l’action.',
    actions: [
      { text: 'Poser le livre sur l’oreiller', cue: 'en faisant le lit', per_week: 7, check: null },
    ],
  },
  {
    name: 'La lecture du matin',
    why: null,
    actions: [
      {
        text: 'Lire',
        cue: 'pendant le café',
        per_week: 5,
        check: null,
        dose: { unit: 'min', target: 20, short: 5, step: 5 },
      },
    ],
  },
  {
    name: 'Au lit tôt',
    why: 'Fatigué, tu ne lis pas.',
    actions: [
      {
        text: 'Éteindre à 23:00',
        cue: 'après la tisane',
        per_week: 7,
        check: { metric: 'bedtime', before: '23:00' },
      },
    ],
  },
]

// Three ways to play, as Claude proposes them: another moment, less at a time, another action
export const VARIANTS: ReadonlyArray<ActionVariant> = [
  {
    to: {
      text: 'Jouer',
      cue: 'après le déjeuner',
      per_week: 5,
      check: null,
      dose: { unit: 'min', target: 45, short: 10, step: 5 },
    },
    why: 'Laisse tes matinées libres.',
  },
  {
    to: {
      text: 'Jouer',
      cue: 'après le café',
      per_week: 5,
      check: null,
      dose: { unit: 'min', target: 35, short: 10, step: 5 },
    },
    why: 'Raccourcis chaque séance de dix minutes.',
  },
  {
    to: { text: 'Faire ses gammes', cue: 'après le café', per_week: 4, check: null },
    why: 'Commence par le plus simple.',
  },
]

type Calls = NonNullable<Parameters<typeof apiOf>[0]>

const refused = (message: string) => new Refused({ status: 400, message })

// A read that answers once, then is refused: the read again after a write fails
export const readOnce = <A, E>(read: () => Effect.Effect<A, E>) => {
  let reads = 0
  return () =>
    Effect.suspend((): Effect.Effect<A, E | Refused> => {
      reads += 1
      return reads === 1 ? read() : Effect.fail(refused('The server could not answer.'))
    })
}

// The goals behind the page's writes, each call and its payload kept in order
export const goalsTrackerOf = (initial: GoalList, over: Partial<GoalsView> = {}) => {
  let goals = initial
  const called: Array<readonly [string, unknown]> = []
  const answer = (
    changed: Result.Result<{ readonly next: GoalList; readonly answer: Goal }, string>
  ) =>
    Result.match(changed, {
      onFailure: (message) => Effect.fail(refused(message)),
      onSuccess: ({ next, answer: goal }) => {
        goals = next
        return Effect.succeed(goal)
      },
    })
  const change = (id: Instant, apply: (goal: Goal) => Result.Result<Goal, string>) =>
    Effect.suspend(() => answer(changedGoal(goals, id, apply)))
  const ofOpen = (apply: (goal: OpenGoal) => Result.Result<Goal, string>) => (goal: Goal) =>
    Result.flatMap(openOf(goal), apply)
  // With what `heldIn` finds in the goal before the change
  const replacing = <A>(
    id: Instant,
    heldIn: (goal: Goal) => A | null,
    apply: (goal: OpenGoal) => Result.Result<Goal, string>
  ) =>
    Effect.suspend(() => {
      const before = Result.map(goalOf(goals, id), heldIn)
      return Effect.map(change(id, ofOpen(apply)), (saved) => ({
        saved,
        replaced: Result.getOrElse(before, () => null),
      }))
    })
  const record =
    <P, A>(tag: string, handle: (payload: P) => A) =>
    (payload: P) => {
      called.push([tag, payload])
      return handle(payload)
    }
  const view = (at: number): GoalsView => ({
    at,
    today: TODAY,
    goals: [...goalViews(goals, () => ({ ...known, today: over.today ?? TODAY }))],
    metrics: METRICS,
    progression: false,
    season: null,
    screens: { kind: 'read', screens: [] },
    assistant: true,
    about: false,
    ...over,
  })
  const calls = {
    Goals: () => Effect.map(Clock.currentTimeMillis, view),
    CreateGoal: record('CreateGoal', (input: Parameters<NonNullable<Calls['CreateGoal']>>[0]) =>
      Effect.suspend(() => answer(createdGoal(goals, input, AT)))
    ),
    EditGoal: record('EditGoal', ({ id, ...edit }: Parameters<NonNullable<Calls['EditGoal']>>[0]) =>
      change(
        id,
        ofOpen((open) => editedGoal(open, edit, AT))
      )
    ),
    SetGoalState: record(
      'SetGoalState',
      ({ id, to }: Parameters<NonNullable<Calls['SetGoalState']>>[0]) =>
        change(id, (goal) => withState(goal, to, AT))
    ),
    StartMethod: record(
      'StartMethod',
      ({ id, plan }: Parameters<NonNullable<Calls['StartMethod']>>[0]) =>
        change(
          id,
          ofOpen((open) => Result.succeed(withMethod(open, plan, AT)))
        )
    ),
    AdaptAction: record(
      'AdaptAction',
      ({ id, action, to }: Parameters<NonNullable<Calls['AdaptAction']>>[0]) =>
        change(
          id,
          ofOpen((open) => withAction(open, action, to, AT))
        )
    ),
    TickAction: record(
      'TickAction',
      ({ id, ...tick }: Parameters<NonNullable<Calls['TickAction']>>[0]) =>
        replacing(
          id,
          (goal) => dayNoteOf(goal, tick),
          (open) => withTick(open, tick, AT)
        )
    ),
    NoteValue: record(
      'NoteValue',
      ({ id, ...noted }: Parameters<NonNullable<Calls['NoteValue']>>[0]) =>
        replacing(
          id,
          (goal) => notedOn(goal, noted.day),
          (open) => withValue(open, noted, AT)
        )
    ),
    SetMilestone: record(
      'SetMilestone',
      ({ id, change: to }: Parameters<NonNullable<Calls['SetMilestone']>>[0]) =>
        change(
          id,
          ofOpen((open) => withMilestone(open, to, AT))
        )
    ),
    StartChallenge: record(
      'StartChallenge',
      ({ id, ...asked }: Parameters<NonNullable<Calls['StartChallenge']>>[0]) =>
        Effect.suspend(() =>
          answer(
            Result.flatMap(
              acceptedLever(goals, () => known, id, asked),
              (lever) => startedChallenge(goals, id, lever, AT)
            )
          )
        )
    ),
    ProposePlans: record('ProposePlans', () => Effect.succeed(PLANS)),
    ProposeVariants: record('ProposeVariants', () => Effect.succeed(VARIANTS)),
  } satisfies Calls
  return { called, calls }
}
