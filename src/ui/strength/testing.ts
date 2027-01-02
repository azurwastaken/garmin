import { Array as Arr, Effect, Layer, Option, Schema, Stream, Record as Rec, pipe } from 'effect'

import { painFlags, workedStructures } from '../../strength/pain.ts'
import {
  DEFAULT_PROGRAM as PROGRAM,
  phaseOn,
  placeOf,
  sessionPlan,
} from '../../strength/program.ts'
import type { Variant } from '../../strength/program.ts'
import type { Step } from '../../strength/steps.ts'
import { homeViews, nextOf, proposeWeek } from '../../strength/strength.ts'
import type {
  Choice,
  RunExercise,
  SessionRun,
  StrengthHistory,
  StrengthView,
} from '../../strength/strength.ts'
import type { WeekSets } from '../../strength/week-sets.ts'

import { Device } from './device.ts'

// For the strength pages' tests: a device that keeps in memory what a browser would, with what
// was asked of it, and a made-up session short enough to be run whole

interface TestDevice {
  readonly store: Map<string, string>
  readonly beeps: Array<number>
  readonly buzzes: Array<ReadonlyArray<number>>
  readonly questions: Array<string>
  // How many times a tap allowed the sound, and whether the screen is kept on now
  unlocked: number
  awake: boolean
}

export const deviceOf = (
  options: {
    readonly store?: Readonly<Record<string, string>>
    // The answer to every question
    readonly confirm?: boolean
  } = {}
) => {
  const device: TestDevice = {
    store: new Map(Rec.toEntries(options.store ?? {})),
    beeps: [],
    buzzes: [],
    questions: [],
    unlocked: 0,
    awake: false,
  }
  const layer = Layer.succeed(Device, {
    read: (key) => Effect.sync(() => device.store.get(key) ?? null),
    write: (key, value) =>
      Effect.sync(() => {
        if (value === null) {
          device.store.delete(key)
        } else {
          device.store.set(key, value)
        }
      }),
    unlockSound: Effect.sync(() => {
      device.unlocked += 1
    }),
    beep: (frequency) =>
      Effect.sync(() => {
        device.beeps.push(frequency)
      }),
    buzz: (pattern) =>
      Effect.sync(() => {
        device.buzzes.push(pattern)
      }),
    confirm: (question) =>
      Effect.sync(() => {
        device.questions.push(question)
        return options.confirm ?? true
      }),
    awake: Stream.callback<never>(() =>
      Effect.acquireRelease(
        Effect.sync(() => {
          device.awake = true
        }),
        () =>
          Effect.sync(() => {
            device.awake = false
          })
      )
    ),
  })
  return { device, layer }
}

const encodeJson = Schema.encodeOption(Schema.fromJsonString(Schema.Unknown))

// What a browser's storage holds of a value: its JSON
export const jsonOf = (value: unknown) => Option.getOrThrow(encodeJson(value))

export const stepOf = (step: Pick<Step, 'key' | 'exercise' | 'name'> & Partial<Step>): Step => ({
  block: 'main',
  cue: 'Le dos droit.',
  set: 1,
  sets: 1,
  round: null,
  side: null,
  reps: 10,
  seconds: null,
  tempo: null,
  rest_s: 60,
  logged: true,
  demo: null,
  ...step,
})

export const exerciseOf = (
  exercise: Pick<RunExercise, 'id' | 'name'> &
    Partial<Omit<RunExercise, 'advice'>> & { readonly advice?: Partial<RunExercise['advice']> }
): RunExercise => ({
  cue: 'Le dos droit.',
  load: '2×10 kg',
  muscles: 'Quadriceps, fessiers',
  regression: 'Sans charge.',
  harder: 'Sur une jambe.',
  needs: 'Deux haltères',
  per_side: false,
  video: null,
  best: null,
  machine: null,
  flag: null,
  swap: null,
  demo: { key: null, move: 'wall_sit', note: null, search: '' },
  ...exercise,
  advice: {
    equipment: 'dumbbell',
    per_hand: true,
    step_kg: 2,
    kg: 10,
    reps: 10,
    seconds: null,
    basis: 'hold',
    why: 'Garde 10 kg jusqu’à 10 répétitions à chaque série.',
    last: null,
    ...exercise.advice,
  },
})

// What a free session notes: with a bar, a dumbbell a hand and a side at a time, held
export const ROW: Choice = {
  id: 'barbell_bent_over_row',
  name: 'Tirage à la barre',
  needs: 'Barre',
  equipment: 'barbell',
  one_side: false,
  held: false,
  last: null,
}
export const LUNGE: Choice = {
  ...ROW,
  id: 'dumbbell_reverse_lunge',
  name: 'Fente arrière avec haltères',
  needs: 'Deux haltères',
  equipment: 'dumbbell',
  one_side: true,
  last: { sets: 4, amount: 8, weight_kg: 12.5 },
}
export const PLANK: Choice = {
  ...ROW,
  id: 'plank',
  name: 'Planche',
  needs: 'Poids du corps',
  equipment: 'bodyweight',
  held: true,
}

// A warm-up drill of 30 s, then two sets of squats with dumbbells
export const SESSION: SessionRun = {
  source: 'program',
  session: 'A',
  title: 'Séance A',
  subtitle: 'Phase 1 · force',
  variant: 'gym',
  place: { best: 'gym', why: 'Les charges y sont.' },
  minutes: 12,
  light: null,
  note: null,
  steps: [
    stepOf({
      key: 'warmup-0',
      block: 'warmup',
      exercise: 'warmup-0',
      name: 'Montées sur pointes',
      cue: 'Deux pieds, souple sur les chevilles.',
      reps: null,
      seconds: 30,
      rest_s: 5,
      logged: false,
    }),
    stepOf({ key: 'squat-0-1', exercise: 'squat', name: 'Squat gobelet', set: 1, sets: 2 }),
    stepOf({
      key: 'squat-0-2',
      exercise: 'squat',
      name: 'Squat gobelet',
      set: 2,
      sets: 2,
      rest_s: 0,
    }),
  ],
  exercises: { squat: exerciseOf({ id: 'squat', name: 'Squat gobelet' }) },
  replacements: {},
}

// --- The Renfo page's answer on a made-up Thursday, over the default programme, nothing done yet

const TODAY = '2026-12-10'

export const LABELS = { rectus_femoris_r: 'droit fémoral, côté droit' }

export const KNEE_PAIN = { structure: 'rectus_femoris_r', day: '2026-12-08', pain: 4 }

export const NO_SETS: WeekSets = { from: '2026-12-07', to: '2026-12-13', groups: [], unknown: 0 }

const NO_HISTORY: StrengthHistory = {
  target: PROGRAM.sessions_per_week,
  sets: NO_SETS,
  weeks: [],
  total: 0,
  progressions: [],
  last: null,
  logged: [],
}

// As the server builds it, from the programme's own helpers
export const viewOf = (variant: Variant, change: Partial<StrengthView> = {}): StrengthView => {
  const pains = change.pains === undefined ? [] : [KNEE_PAIN]
  const week = (monday: string) =>
    proposeWeek({
      program: PROGRAM,
      week: monday,
      today: TODAY,
      variant,
      days: [],
      lastBefore: () => null,
      pains,
      labelOf: (id) => id,
    })
  const weeks = [week('2026-12-07'), week('2026-12-14')] as const
  const plans = Arr.flatMapNullishOr(PROGRAM.sessions, (session) =>
    sessionPlan(PROGRAM, session.id, TODAY, variant)
  )
  const exercises = Arr.flatMap(plans, (plan) => plan.exercises)
  return {
    today: TODAY,
    variant,
    program: PROGRAM,
    saved: false,
    phase: phaseOn(PROGRAM.phases, TODAY),
    plans,
    weeks,
    calendar: [],
    next: nextOf(
      [],
      pipe(
        weeks,
        Arr.flatMap((proposal) => proposal.sessions),
        Arr.findFirst((session) => session.day >= TODAY),
        Option.getOrUndefined
      )
    ),
    history: NO_HISTORY,
    pains: [],
    pins: [],
    flags: painFlags(exercises, pains, PROGRAM.pain_rule.threshold),
    worked: Arr.map([...workedStructures(exercises)], ([structure, role]) => ({ structure, role })),
    labels: LABELS,
    loads: {},
    places: Rec.fromEntries(
      Arr.map(PROGRAM.sessions, (session) => [
        session.id,
        placeOf(
          session,
          sessionPlan(PROGRAM, session.id, TODAY, 'gym'),
          sessionPlan(PROGRAM, session.id, TODAY, 'maison')
        ),
      ])
    ),
    home: homeViews(pains, PROGRAM.pain_rule.threshold),
    logged: [],
    imported: 0,
    machines: {},
    ...change,
  }
}
