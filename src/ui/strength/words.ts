import { Array as Arr, Number as Num, Option, String as Str, pipe } from 'effect'

import { fmt, namesSaid, plural, unbroken } from '../../format.ts'
import type { LastSession } from '../../strength/history.ts'
import { EQUIPMENT_LABEL, kgLabel } from '../../strength/loads.ts'
import type { DoneSet } from '../../strength/loads.ts'
import type { LoggedSet } from '../../strength/log.ts'
import type { SetRecord } from '../../strength/pr.ts'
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

// A set the watch counted: « 10 × 22,5 kg », « 30 s », held together by no-break spaces (a line
// breaks between two sets, never inside one)
export const watchSetSaid = (set: LastSession['exercises'][number]['sets'][number]) => {
  const said = Arr.join(
    Arr.filter(
      [
        set.reps === null ? null : `${set.reps}`,
        set.weight_kg === null ? null : `${fmt(set.weight_kg, 1)}\u00A0kg`,
        set.reps === null && set.duration_s !== null ? `${fmt(set.duration_s)}\u00A0s` : null,
      ],
      (part) => part !== null
    ),
    '\u00A0×\u00A0'
  )
  return said === '' ? '–' : said
}

// A hold or a drill's time: « 30 s », whole minutes as such (« 5 min »)
export const holdWords = (seconds: number) =>
  seconds >= 120 && seconds % 60 === 0 ? `${fmt(seconds / 60)} min` : `${fmt(seconds)} s`

// A dose whose tempo is never parted at a line's end: « 2-0-1 », « 3-0-X », a word joiner after each
// hyphen (no font of the themes has the no-break hyphen: another's would lie over the figures)
export const keptWhole = (dose: string) => Str.replaceAll(/(\d)-(?=\w)/gu, '$1-\u2060')(dose)

// A tempo said in words, once a page: « 3-0-3 » is « 3 s pour descendre, 0 s en bas, 3 s pour
// remonter »; null for any other shape
export const tempoWords = (tempo: string | null) => {
  const parts = tempo === null ? [] : Str.split(tempo, '-')
  if (parts.length !== 3 || !Arr.every(parts, (part) => /^\d+$/u.test(part))) {
    return null
  }
  const [down, bottom, up] = parts
  return `${down}\u00A0s pour descendre, ${bottom}\u00A0s en bas, ${up}\u00A0s pour remonter`
}

// The first tempo of a list of exercises in words, with its figures: « Tempo 3-0-3, 3 s pour
// descendre, 0 s en bas, 3 s pour remonter. »
export const firstTempoSaid = (tempos: ReadonlyArray<string | null>) =>
  pipe(
    Arr.findFirst(tempos, (tempo) => tempoWords(tempo) !== null),
    Option.match({
      onNone: () => null,
      onSome: (tempo) => `Tempo ${tempo}, ${tempoWords(tempo)}.`,
    })
  )

// "10 répétitions · tempo 3-0-3", "30 s"
// (`tempo: false` where the tempo is said in words beside it)
export const targetLabel = (
  step: Step,
  exercise: RunExercise | undefined,
  options?: { readonly tempo: boolean }
) => {
  const reps = exercise?.advice.reps ?? step.reps
  const seconds = exercise?.advice.seconds ?? step.seconds
  return joined([
    reps === null ? holdWords(seconds ?? 0) : plural(reps, 'répétition'),
    step.tempo === null || options?.tempo === false ? null : keptWhole(`tempo ${step.tempo}`),
  ])
}

// "3 × 10 par côté · tempo 3-0-3", the sets and the repetitions held together by no-break spaces
export const doseText = (step: Step, exercise: RunExercise) => {
  const reps = exercise.advice.reps ?? step.reps
  const seconds = exercise.advice.seconds ?? step.seconds
  return joined([
    `${step.sets}\u00A0×\u00A0${reps ?? `${seconds ?? 0}\u00A0s`}${step.side === null ? '' : ' par côté'}`,
    step.tempo === null ? null : keptWhole(`tempo ${step.tempo}`),
  ])
}

// "12 kg par main · haltères", the equipment alone without a load
export const loadLabel = (exercise: RunExercise, kg: number | null) =>
  kg === null
    ? EQUIPMENT_LABEL[exercise.advice.equipment]
    : `${kgLabel(kg)}${exercise.advice.per_hand ? ' par main' : ''} · ${EQUIPMENT_LABEL[exercise.advice.equipment]}`

// --- The records (pr.ts), their figures held together by no-break spaces

const MEASURE = { top_kg: 'Charge', e1rm_kg: 'Force estimée', seconds: 'Temps tenu' } as const

// A time held: « 45 s », « 1 min », « 1 min 10 »
const timeHeld = (seconds: number) => {
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  if (minutes === 0) {
    return `${rest}\u00A0s`
  }
  return rest === 0
    ? `${minutes}\u00A0min`
    : `${minutes}\u00A0min\u00A0${Str.padStart(String(rest), 2, '0')}`
}

// Which set of its exercise: « Série 2 · côté gauche », a circuit's « Tour 2 »
const setNamed = (step: Step) =>
  joined([
    step.round === null ? `Série ${step.set}` : `Tour ${step.round}`,
    step.side === null ? null : SIDE[step.side],
  ])

// The set a record was made in, as done: « Série 2 · 6 × 80 kg », « Série 2 · 1 min 10 »
export const doneLabel = (step: Step, set: Pick<DoneSet, 'reps' | 'weight_kg' | 'seconds'>) =>
  joined([
    setNamed(step),
    set.reps === null
      ? timeHeld(set.seconds ?? 0)
      : unbroken(`${set.reps} × ${kgLabel(set.weight_kg ?? 0)}`),
  ])

// « Charge », « 80 kg », « avant 77,5 kg »; the kilos of dumbbells are each hand's
export const recordWords = (
  { measure, value, before }: SetRecord,
  exercise: Pick<RunExercise, 'advice'>
) => {
  const figure = (amount: number) =>
    measure === 'seconds' ? timeHeld(amount) : unbroken(kgLabel(amount))
  const perHand = measure !== 'seconds' && exercise.advice.per_hand
  return {
    what: `${MEASURE[measure]}${perHand ? ' par main' : ''}`,
    value: figure(value),
    before: `avant\u00A0${figure(before)}`,
  }
}

// A record in one sentence, for a screen reader: « Presse à cuisses, série 2, record de charge :
// 80 kg, avant 77,5 kg. »
export const recordSaid = (step: Step, exercise: RunExercise, record: SetRecord) => {
  const { what, value, before } = recordWords(record, exercise)
  const set = Str.uncapitalize(Str.replaceAll(' · ', ', ')(setNamed(step)))
  return `${exercise.name}, ${set}, record de ${Str.uncapitalize(what)} : ${value}, ${before}.`
}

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
    return `${Str.capitalize(plural(drills, 'posture'))} guidée${drills > 1 ? 's' : ''}, ${about}.`
  }
  return `${Str.capitalize(plural(exercises, 'exercice'))}, ${about}${drills > 0 ? ', échauffement et étirements guidés compris' : ''}.`
}

// How an exercise's loads compare with the plan: above the load planned today, or planned above the
// last time, is heavier; any set under the load planned is lighter
const changeOf = (exercise: RunExercise, loads: ReadonlyArray<number>) => {
  if (!Arr.isReadonlyArrayNonEmpty(loads)) {
    return null
  }
  const planned = exercise.advice.kg
  const top = Arr.max(loads, Num.Order)
  if (
    (planned !== null && top > planned) ||
    (exercise.advice.basis === 'up' && top >= (planned ?? 0))
  ) {
    return 'heavier'
  }
  return planned !== null && Arr.some(loads, (load) => load < planned) ? 'lighter' : null
}

interface LoadChanges {
  // A set was done with a load where one was planned: without one, there is no load to compare
  readonly loaded: boolean
  readonly heavier: ReadonlyArray<string>
  readonly lighter: ReadonlyArray<string>
}

// Whether a planned load was lifted, and the exercises done heavier and lighter than planned, by name
export const loadChanges = (
  sets: ReadonlyArray<LoggedSet>,
  exercises: Readonly<Record<string, RunExercise>>
): LoadChanges => {
  const changes = Arr.flatMap(Arr.dedupe(Arr.map(sets, (set) => set.exercise)), (id) => {
    const exercise = exercises[id]
    const loads = Arr.flatMap(sets, (set) =>
      set.exercise === id && set.weight_kg !== null ? [set.weight_kg] : []
    )
    const change = exercise === undefined ? null : changeOf(exercise, loads)
    return exercise === undefined || change === null ? [] : [{ name: exercise.name, change }]
  })
  const named = (wanted: 'heavier' | 'lighter') =>
    Arr.flatMap(changes, ({ name, change }) => (change === wanted ? [name] : []))
  return {
    loaded: Arr.some(
      sets,
      (set) => set.weight_kg !== null && (exercises[set.exercise]?.advice.kg ?? null) !== null
    ),
    heavier: named('heavier'),
    lighter: named('lighter'),
  }
}

// The end in one or two sentences: what was done, what changed in the loads, but for the exercises
// named in `told`: their record says it below
export const summaryWords = (
  sets: number,
  { loaded, heavier, lighter }: LoadChanges,
  told: ReadonlyArray<string>
) => {
  if (sets === 0) {
    return 'Aucune série notée, rien à enregistrer.'
  }
  const done = `${Str.capitalize(plural(sets, 'série'))} notée${sets > 1 ? 's' : ''}.`
  if (heavier.length === 0 && lighter.length === 0) {
    return loaded ? `${done} Mêmes charges que prévu.` : done
  }
  const said = (how: string, names: ReadonlyArray<string>) => {
    const left = Arr.filter(names, (name) => !told.includes(name))
    return left.length === 0 ? [] : [`${how} en ${listed(left)}.`]
  }
  return Arr.join([done, ...said('Plus lourd', heavier), ...said('Plus léger', lighter)], ' ')
}

// Names inside a sentence: « a », « a et b », « a, b et c », each first letter lowered
export const listed = (names: ReadonlyArray<string>) => namesSaid(Arr.map(names, Str.uncapitalize))
