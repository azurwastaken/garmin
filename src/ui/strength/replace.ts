import { Array as Arr, Option, Record as Rec, pipe } from 'effect'

import { workSteps } from '../../strength/steps.ts'
import type { Step } from '../../strength/steps.ts'
import type { Replacements, RunExercise, SessionRun } from '../../strength/strength.ts'

import type { Run } from './run.ts'

// Another exercise in the place of one, for this session alone, without I/O: the sets left of it
// are done with the other, under its own name, sides and load; the sets done stay what they were.

export interface Replaced {
  // The steps taken over, by their keys at the time
  readonly steps: ReadonlyArray<string>
  readonly by: RunExercise
}

// The exercise the session asked for at a step
const slotOf = (step: Step) => step.stands_for ?? step.exercise

// One set done with another exercise: its reps or seconds and its rest
const setWith = (
  set: Arr.NonEmptyReadonlyArray<Step>,
  by: RunExercise,
  asked: SessionRun
): Array<Step> => {
  const last = Arr.lastNonEmpty(set)
  const isBack = by.id === slotOf(last)
  return isBack
    ? Arr.filter(asked.steps, (each) => each.exercise === by.id && roundOf(each) === roundOf(last))
    : Arr.map(
        workSteps(
          { ...last, id: by.id, name: by.name, cue: by.cue, per_side: by.per_side, tempo: null },
          last.set,
          last.round,
          last.rest_s
        ),
        (step) => ({ ...step, stands_for: slotOf(last) })
      )
}

const roundOf = (step: Step) => `${step.round ?? 0}-${step.set}`
const sideOf = (step: Step) => `${roundOf(step)}-${step.side ?? ''}`

const applied =
  (asked: SessionRun) =>
  (session: SessionRun, { steps: keys, by: kept }: Replaced): SessionRun => {
    const taken = Arr.filter(session.steps, (step) => keys.includes(step.key))
    const [first] = taken
    if (first === undefined) {
      return session
    }
    const slot = slotOf(first)
    // As read last when it is still offered: a machine's step may have been written since
    const exercise = pipe(
      offeredFor(session, slot),
      Arr.findFirst((each) => each.id === kept.id),
      Option.getOrElse(() => kept)
    )
    const sets = Arr.groupBy(taken, roundOf)
    // The sides of its sets the session keeps, done already or passed: whatever was taken in between,
    // none is asked again
    const held = new Set(
      Arr.flatMap(session.steps, (step) =>
        slotOf(step) === slot && !keys.includes(step.key) ? [sideOf(step)] : []
      )
    )
    return {
      ...session,
      exercises: { ...session.exercises, [exercise.id]: exercise },
      steps: Arr.flatMap(session.steps, (step) => {
        if (!keys.includes(step.key)) {
          return [step]
        }
        const set = sets[roundOf(step)]
        return set === undefined || Arr.headNonEmpty(set) !== step
          ? []
          : Arr.filter(setWith(set, exercise, asked), (each) => !held.has(sideOf(each)))
      }),
    }
  }

// What a slot can be done with: the exercise asked for, then what stands in for it
const offeredFor = (session: SessionRun, slot: string): ReadonlyArray<RunExercise> => {
  const asked = session.exercises[slot]
  return [...(asked === undefined ? [] : [asked]), ...(session.replacements[slot]?.offers ?? [])]
}

// The session as this run does it
export const asRun = (session: SessionRun, run: Pick<Run, 'replaced'>): SessionRun =>
  Arr.reduce(run.replaced ?? [], session, applied(session))

const isDone = (run: Run, step: Step) => {
  const entry = run.entries[step.key]
  return entry !== undefined && entry.typed !== true
}

// Whether the step can be done with another exercise: a set not done yet, its clock still, and no
// softer version of it asked for (nothing to take: it needs no machine)
export const canReplace = (session: SessionRun, run: Run) => {
  const step = session.steps[run.index]
  const exercise = step === undefined ? undefined : session.exercises[step.exercise]
  return (
    step !== undefined &&
    exercise !== undefined &&
    step.logged &&
    run.phase === 'work' &&
    run.clockFrom === null &&
    !isDone(run, step) &&
    exercise.flag === null &&
    exercise.swap === null
  )
}

const NOTHING: Replacements = { groups: [], offers: [], spared: false }

// What the step can be done with instead: never the exercise it has, nor one of another slot; the one
// the session asked for is among them once it was replaced
export const offersOf = (session: SessionRun, run: Run): Replacements => {
  const step = session.steps[run.index]
  if (step === undefined) {
    return NOTHING
  }
  const slot = slotOf(step)
  const elsewhere = new Set(
    Arr.flatMap(session.steps, (each) => (slotOf(each) === slot ? [] : [each.exercise]))
  )
  return {
    ...(session.replacements[slot] ?? NOTHING),
    offers: Arr.filter(
      offeredFor(session, slot),
      ({ id }) => id !== step.exercise && !elsewhere.has(id)
    ),
  }
}

// Whether the step is the first one done with another exercise: a page says so there, once
export const isFirstReplaced = ({ steps }: SessionRun, step: Step) =>
  step.stands_for !== undefined &&
  pipe(
    steps,
    Arr.findFirst((each) => each.exercise === step.exercise),
    Option.exists((first) => first.key === step.key)
  )

// The sets left of the step's exercise, this one first, done with another
export const replace = (session: SessionRun, run: Run, by: RunExercise): Run => {
  const step = session.steps[run.index]
  if (step === undefined) {
    return run
  }
  const slot = slotOf(step)
  const steps = Arr.flatMap(Arr.drop(session.steps, run.index), (each) =>
    slotOf(each) === slot && !isDone(run, each) ? [each.key] : []
  )
  return {
    ...run,
    entries: Rec.filter(run.entries, (_, key) => !steps.includes(key)),
    kg: Rec.has(run.kg, by.id) ? run.kg : { ...run.kg, [by.id]: by.advice.kg },
    replaced: [...(run.replaced ?? []), { steps, by }],
  }
}
