import { Array as Arr, Number as Num, String as Str, pipe } from 'effect'

import { fmt, plural } from '../../format.ts'
import { EQUIPMENT_LABEL, kgLabel } from '../../strength/loads.ts'
import type { LoggedSet } from '../../strength/log.ts'
import type { Step } from '../../strength/steps.ts'
import type { RunExercise } from '../../strength/strength.ts'

// The player's words for a step: which set it is, what it asks, the load to put on

const SIDE = { left: 'côté gauche', right: 'côté droit' } as const
const BLOCK = { warmup: 'Échauffement', main: 'Séance', cooldown: 'Étirements' } as const

const joined = (parts: ReadonlyArray<string | null>) =>
  pipe(
    parts,
    Arr.filter((part) => part !== null),
    Arr.join(' · ')
  )

// "Série 2 sur 3 · côté gauche", a circuit's "Tour 2 sur 3"; a drill's block
export const setLabel = (step: Step) =>
  step.block === 'main'
    ? joined([
        step.round === null
          ? `Série ${step.set} sur ${step.sets}`
          : `Tour ${step.round} sur ${step.sets}`,
        step.side === null ? null : SIDE[step.side],
      ])
    : BLOCK[step.block]

// A hold or a drill's time: « 30 s », whole minutes as such (« 5 min »)
export const holdWords = (seconds: number) =>
  seconds >= 120 && seconds % 60 === 0 ? `${fmt(seconds / 60)} min` : `${fmt(seconds)} s`

// "10 répétitions · tempo 3-0-3", "30 s"
export const targetLabel = (step: Step, exercise: RunExercise | undefined) => {
  const reps = exercise?.advice.reps ?? step.reps
  const seconds = exercise?.advice.seconds ?? step.seconds
  return joined([
    reps === null ? holdWords(seconds ?? 0) : `${reps} répétitions`,
    step.tempo === null ? null : `tempo ${step.tempo}`,
  ])
}

// "3 × 10 par côté · tempo 3-0-3", the sets and the repetitions held together by no-break spaces
export const doseText = (step: Step, exercise: RunExercise) => {
  const reps = exercise.advice.reps ?? step.reps
  const seconds = exercise.advice.seconds ?? step.seconds
  return joined([
    `${step.sets}\u00A0×\u00A0${reps ?? `${seconds ?? 0}\u00A0s`}${step.side === null ? '' : ' par côté'}`,
    step.tempo === null ? null : `tempo ${step.tempo}`,
  ])
}

// "12 kg par main · haltères", the equipment alone without a load
export const loadLabel = (exercise: RunExercise, kg: number | null) =>
  kg === null
    ? EQUIPMENT_LABEL[exercise.advice.equipment]
    : `${kgLabel(kg)}${exercise.advice.per_hand ? ' par main' : ''} · ${EQUIPMENT_LABEL[exercise.advice.equipment]}`

// --- Where the run is, what the session holds, what it did

// « Exercice 3 sur 6 », counted over the session's own exercises; a drill's block
export const whereLabel = (steps: ReadonlyArray<Step>, index: number) => {
  const step = steps[index]
  if (step === undefined) {
    return ''
  }
  if (step.block !== 'main') {
    return BLOCK[step.block]
  }
  const order = Arr.dedupe(
    Arr.flatMap(steps, (each) => (each.block === 'main' ? [each.exercise] : []))
  )
  return `Exercice ${order.indexOf(step.exercise) + 1} sur ${order.length}`
}

// The session before it starts: « 6 exercices, environ 69 minutes, échauffement et étirements compris. »
export const planWords = (exercises: number, drills: number, minutes: number) => {
  const about = `environ ${fmt(minutes)} minute${minutes > 1 ? 's' : ''}`
  if (exercises === 0) {
    return `${capitalFirst(plural(drills, 'posture'))} guidée${drills > 1 ? 's' : ''}, ${about}.`
  }
  return `${capitalFirst(plural(exercises, 'exercice'))}, ${about}${drills > 0 ? ', échauffement et étirements guidés compris' : ''}.`
}

const capitalFirst = (text: string) =>
  `${Str.toUpperCase(Str.slice(text, 0, 1))}${Str.slice(text, 1)}`

// The exercises whose load went up: above the load planned today, or planned above the last time
export const heavierOf = (
  sets: ReadonlyArray<LoggedSet>,
  exercises: Readonly<Record<string, RunExercise>>
): ReadonlyArray<string> =>
  pipe(
    Arr.dedupe(Arr.map(sets, (set) => set.exercise)),
    Arr.flatMap((id) => {
      const exercise = exercises[id]
      const loads = Arr.flatMap(sets, (set) =>
        set.exercise === id && set.weight_kg !== null ? [set.weight_kg] : []
      )
      if (exercise === undefined || loads.length === 0) {
        return []
      }
      const top = Arr.reduce(loads, 0, (most, load) => Num.max(most, load))
      const planned = exercise.advice.kg
      const moved = planned !== null && top > planned
      const raised = exercise.advice.basis === 'up' && top >= (planned ?? 0)
      return moved || raised ? [exercise.name] : []
    })
  )

// The end in one or two sentences: what was done, what got heavier
export const summaryWords = (sets: number, heavier: ReadonlyArray<string>) => {
  if (sets === 0) {
    return 'Aucune série notée, rien à enregistrer.'
  }
  const done = `${capitalFirst(plural(sets, 'série'))} notée${sets > 1 ? 's' : ''}.`
  if (heavier.length === 0) {
    return `${done} Mêmes charges que prévu.`
  }
  return `${done} Plus lourd en ${listed(heavier)}.`
}

// Names inside a sentence: « a », « a et b », « a, b et c », each first letter lowered
export const listed = (names: ReadonlyArray<string>) => {
  const lowered = Arr.map(
    names,
    (name) => `${Str.toLowerCase(Str.slice(name, 0, 1))}${Str.slice(name, 1)}`
  )
  const last = lowered.at(-1) ?? ''
  return lowered.length < 2
    ? last
    : `${Arr.join(Arr.take(lowered, lowered.length - 1), ', ')} et ${last}`
}
