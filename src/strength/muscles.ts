import { Array as Arr, Option, Record as Rec, pipe } from 'effect'

import movekit from './movekit.json' with { type: 'json' }

// The muscle groups a week's sets are counted by, without I/O: MoveKit's sixteen, under its French
// names. The programme's and the home sessions' exercises name the muscles and tendons of the
// anatomy model instead (structures.ts): each belongs to one group, a tendon to its muscle's.

export type MuscleGroup = keyof typeof movekit.muscles
export const MUSCLE_LABEL: Readonly<Record<MuscleGroup, string>> = movekit.muscles
const isMuscleGroup = (slug: string): slug is MuscleGroup =>
  Arr.contains<string>(Rec.keys(MUSCLE_LABEL), slug)

// The first that matches wins: the neck before the back's columns, the thigh's biceps before the arm's
const GROUP_OF: ReadonlyArray<readonly [RegExp, MuscleGroup]> = [
  [
    /_(?:cervicis|capitis)|sternocleidomastoid|^scalenus|^longus_colli|^levator_scapulae|hyoid|digastric|^sternothyroid/u,
    'neck',
  ],
  [/biceps_femoris|^semi(?:tendinosus|membranosus)/u, 'hamstrings'],
  [/triceps_brachii|^anconeus/u, 'triceps'],
  [/biceps_brachii|^brachialis|^coracobrachialis/u, 'biceps'],
  [/^(?:vastus|rectus_femoris|quadriceps|patellar|sartorius)/u, 'quadriceps'],
  [/^(?:gluteus|tensor_fasciae|piriformis|obturator|quadratus_femoris)|_gemellus/u, 'glutes'],
  [/^(?:adductor|gracilis|pectineus)/u, 'adductors'],
  [
    /gastrocnemius|^(?:soleus|plantaris|calcaneal|tibialis_posterior|fibularis_[lb]|popliteus|flexor_(?:digitorum|hallucis)_longus)/u,
    'calves',
  ],
  [
    /^(?:tibialis_anterior|(?:tendon_of_)?extensor_(?:digitorum|hallucis)_longus|fibularis_tertius)/u,
    'tibialis',
  ],
  [
    /^(?:rectus_abd|transversus_abd|(?:ex|in)ternal_(?:abd|intercostals)|pyramidalis|iliacus|psoas|diaphragm|pubo)|coccygeus/u,
    'core',
  ],
  [
    /^(?:iliocostalis|longissimus|multifidus|(?:semi)?spinalis|quadratus_lumb)|intertransversarii_lumborum/u,
    'lower-back',
  ],
  [/^(?:pectoralis|subclavius)/u, 'chest'],
  [/^(?:deltoid|supraspin|infraspin|teres_minor|subscapularis|serratus)/u, 'shoulders'],
  [/^(?:latissimus|rhomboid|teres_major)/u, 'back'],
  [/^trapezius/u, 'trapezius'],
  [
    /^(?:brachioradialis|extensor_(?:carpi|digiti|digitorum(?!_brevis)|indicis|pollicis)|flexor_(?:carpi|digitorum_[ps]|pollicis_longus)|abductor_pollicis_longus|pronator|supinator|palmaris|common_)/u,
    'forearms',
  ],
]

// A structure's group, none for the feet, the hands and the face
export const groupOf = (structure: string): MuscleGroup | null =>
  pipe(
    GROUP_OF,
    Arr.findFirst(([pattern]) => pattern.test(structure)),
    Option.match({ onNone: () => null, onSome: ([, group]) => group })
  )

// What an exercise works: a group it works first is not one it works too
export interface Worked {
  readonly main: ReadonlyArray<MuscleGroup>
  readonly second: ReadonlyArray<MuscleGroup>
}

const workedBy = (
  main: ReadonlyArray<MuscleGroup | null>,
  second: ReadonlyArray<MuscleGroup | null>
): Worked => {
  const first = Arr.dedupe(Arr.filter(main, (group) => group !== null))
  return {
    main: first,
    second: Arr.filter(
      Arr.dedupe(Arr.filter(second, (group) => group !== null)),
      (group) => !first.includes(group)
    ),
  }
}

export const workedOf = (exercise: {
  readonly primary: ReadonlyArray<string>
  readonly secondary: ReadonlyArray<string>
}): Worked => workedBy(Arr.map(exercise.primary, groupOf), Arr.map(exercise.secondary, groupOf))

export const workedOfMove = (move: {
  readonly muscles: ReadonlyArray<string>
  readonly secondary: ReadonlyArray<string>
}): Worked =>
  workedBy(Arr.filter(move.muscles, isMuscleGroup), Arr.filter(move.secondary, isMuscleGroup))
