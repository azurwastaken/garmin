import { fold, words } from '../words.ts'

import { type Demo, shown, studio } from './demos.ts'
import movekit from './movekit.json' with { type: 'json' }

// The exercise library (/renfo/bibliotheque), pure: MoveKit's open data (movekit.json, CC BY 4.0,
// written by scripts/movekit.mjs), found by a muscle, an equipment or words. An exercise is shown by
// the app's own demonstration when it is the same movement, and links to its page on MoveKit's site,
// which plays its video to anyone. MoveKit's licence keeps its videos out of the data and out of an
// app: none is embedded, fetched nor kept here.

export const movekitUrl = (slug: string) => `https://movekit.com/exercises/${slug}`

// What the home sessions have (home.ts): a chair and nothing else, with the wall, the floor and a
// towel any home has
export const HOME = 'maison'
const HOME_EQUIPMENT: ReadonlySet<string> = new Set(['bodyweight', 'chair', 'wall', 'towel'])

// The most a page lists: the largest muscle and the largest equipment fit in
const MOST = 200

// The same movement as one the app already shows, checked on both stills, 2026-12-19: a pair that
// differs by its load (a disc for a dumbbell), its support (a bench) or its position is left out
const SAME_MOVE: Readonly<Record<string, Demo>> = {
  'arm-circles-front-back': shown('LATERAL_RAISE/ARM_CIRCLES'),
  'barbell-bench-press': shown('BENCH_PRESS/BARBELL_BENCH_PRESS'),
  'barbell-bent-over-row-overhand': shown('ROW/BARBELL_ROW'),
  'barbell-bulgarian-split-squat': shown('LUNGE/BARBELL_BULGARIAN_SPLIT_SQUAT'),
  'barbell-close-grip-bench-press': shown('BENCH_PRESS/CLOSE_GRIP_BARBELL_BENCH_PRESS'),
  'barbell-curl': shown('CURL/BARBELL_BICEPS_CURL'),
  'barbell-deadlift': shown('DEADLIFT/BARBELL_DEADLIFT'),
  'barbell-floor-press': shown('BENCH_PRESS/BARBELL_FLOOR_PRESS'),
  'barbell-hip-thrust': shown('HIP_RAISE/BARBELL_HIP_THRUST_WITH_BENCH'),
  'barbell-overhead-press': shown('SHOULDER_PRESS/OVERHEAD_BARBELL_PRESS'),
  'barbell-shrug': shown('SHRUG/BARBELL_SHRUG'),
  'barbell-snatch': shown('OLYMPIC_LIFT/BARBELL_SNATCH'),
  'barbell-squat': shown('SQUAT/BARBELL_BACK_SQUAT'),
  'barbell-stiff-leg-deadlifts': shown('DEADLIFT/BARBELL_STRAIGHT_LEG_DEADLIFT'),
  'barbell-thruster': shown('SHOULDER_PRESS/BARBELL_FRONT_SQUAT_TO_PUSH_PRESS'),
  'barbell-upright-row': shown('SHRUG/BARBELL_UPRIGHT_ROW'),
  'bear-crawl': shown('WARM_UP/BEAR_CRAWL'),
  'bicycle-crunches': shown('CRUNCH/BICYCLE_CRUNCH'),
  'bird-dog': shown('CORE/ARM_AND_LEG_EXTENSION_ON_KNEES'),
  'bodyweight-squat': shown('SQUAT/SQUAT'),
  'cable-front-raise': shown('LATERAL_RAISE/CABLE_FRONT_RAISE'),
  'cable-pallof-press': studio('pallof_press'),
  'cable-row-bar-standing-row': shown('ROW/CABLE_ROW_STANDING'),
  'cat-camel': shown('CORE/CAT_COW'),
  'chin-ups': shown('PULL_UP/CHIN_UP'),
  crunches: shown('CRUNCH/CRUNCH'),
  'dead-bug': studio('dead_bug'),
  'dumbbell-alternating-forward-lunge': shown('LUNGE/ALTERNATING_DUMBBELL_LUNGE'),
  'dumbbell-bench-press': shown('BENCH_PRESS/DUMBBELL_BENCH_PRESS'),
  'dumbbell-chest-fly': shown('FLYE/DUMBBELL_FLYE'),
  'dumbbell-concentration-curl': shown('CURL/ONE_ARM_CONCENTRATION_CURL'),
  'dumbbell-curl': shown('CURL/STANDING_DUMBBELL_BICEPS_CURL'),
  'dumbbell-deadlift': shown('DEADLIFT/DUMBBELL_DEADLIFT'),
  'dumbbell-front-squat': shown('SQUAT/DUMBBELL_FRONT_SQUAT'),
  'dumbbell-goblet-squat': shown('SQUAT/GOBLET_SQUAT'),
  'dumbbell-hammer-curl': shown('CURL/DUMBBELL_HAMMER_CURL'),
  'dumbbell-incline-bench-press': shown('BENCH_PRESS/INCLINE_DUMBBELL_BENCH_PRESS'),
  'dumbbell-push-press': shown('SHOULDER_PRESS/DUMBBELL_PUSH_PRESS'),
  'dumbbell-reverse-lunge': shown('LUNGE/DUMBBELL_REVERSE_LUNGE'),
  'dumbbell-row-bilateral': shown('ROW/DUMBBELL_ROW'),
  'dumbbell-skullcrusher': shown('TRICEPS_EXTENSION/DUMBBELL_LYING_TRICEPS_EXTENSION'),
  'dumbbell-squat': shown('SQUAT/DUMBBELL_SQUAT'),
  'dumbbell-step-up-low': shown('SQUAT/DUMBBELL_STEP_UP'),
  'dumbbell-stiff-leg-deadlift': shown('DEADLIFT/DUMBBELL_STRAIGHT_LEG_DEADLIFT'),
  'floor-press': shown('BENCH_PRESS/DUMBBELL_FLOOR_PRESS'),
  'forward-lunge': shown('LUNGE/LUNGE'),
  'front-plank': shown('PLANK/PLANK'),
  'front-squat': shown('SQUAT/BARBELL_FRONT_SQUAT'),
  'glute-bridge': shown('HIP_RAISE/HIP_RAISE'),
  'good-mornings': shown('LEG_CURL/GOOD_MORNING'),
  'hanging-leg-raise': shown('LEG_RAISE/HANGING_LEG_RAISE'),
  'hip-circles': shown('WARM_UP/HIP_CIRCLES'),
  'hollow-body-hold': studio('hollow_hold'),
  'inverted-row': shown('ROW/INVERTED_ROW'),
  'jump-rope': shown('CARDIO/JUMP_ROPE'),
  'jump-squats': shown('PLYO/BODY_WEIGHT_JUMP_SQUAT'),
  'jumping-jack': shown('CARDIO/JUMPING_JACKS'),
  'kettlebell-swing': shown('HIP_RAISE/KETTLEBELL_SWING'),
  'kneeling-cable-crunch': shown('CRUNCH/KNEELING_CABLE_CRUNCH'),
  'lat-pulldown': shown('PULL_UP/LAT_PULLDOWN'),
  'leg-swings-front-to-back': studio('leg_swings'),
  'lunge-walking': shown('LUNGE/WALKING_LUNGE'),
  'mountain-climber': shown('PLANK/MOUNTAIN_CLIMBER'),
  'pike-push-up': studio('pike_push_up'),
  'pogo-hops': studio('pogo_hops'),
  'pull-ups': shown('PULL_UP/PULL_UP'),
  'push-up': shown('PUSH_UP/PUSH_UP'),
  'reverse-crunch': shown('CRUNCH/REVERSE_CRUNCH'),
  'single-arm-dumbbell-overhead-press': shown('SHOULDER_PRESS/SINGLE_ARM_DUMBBELL_SHOULDER_PRESS'),
  'single-arm-tricep-extension': shown(
    'TRICEPS_EXTENSION/SEATED_SINGLE_ARM_OVERHEAD_DUMBBELL_EXTENSION'
  ),
  'single-leg-glute-bridge': shown('HIP_RAISE/SINGLE_LEG_HIP_RAISE'),
  'single-leg-step-down': studio('step_down'),
  'sit-up': shown('SIT_UP/SIT_UP'),
  'smith-machine-overhead-press': shown('SHOULDER_PRESS/SMITH_MACHINE_OVERHEAD_PRESS'),
  'squat-thrusts': shown('TOTAL_BODY/SQUAT_THRUSTS'),
  'standing-dumbbell-overhead-press': shown('SHOULDER_PRESS/DUMBBELL_SHOULDER_PRESS'),
  'underhand-barbell-row': shown('ROW/REVERSE_GRIP_BARBELL_ROW'),
  'v-up': shown('SIT_UP/V_UP'),
  'wall-sit': studio('wall_sit'),
  'wide-grip-lat-pulldown': shown('PULL_UP/WIDE_GRIP_LAT_PULLDOWN'),
}

// The sessions' exercises whose demonstration is a variant (its note says which) or the app's
// mannequin: the page that shows the exercise itself. By the library entry's id (strength.ts)
const SESSION_VIDEOS: Readonly<Record<string, string>> = {
  split_squat: 'dumbbell-bulgarian-split-squat',
  split_squat_maison: 'bulgarian-split-squat',
  chair_split_squat: 'bulgarian-split-squat',
  step_down: 'single-leg-step-down',
  romanian_deadlift: 'barbell-romanian-deadlift',
  romanian_deadlift_maison: 'single-legged-romanian-deadlifts',
  chair_single_leg_rdl: 'single-legged-romanian-deadlifts',
  calf_raise_straight: 'dumbbell-single-leg-calf-raise',
  calf_raise_bent: 'machine-seated-calf-raises',
  dead_bug: 'dead-bug',
  copenhagen_plank: 'copenhagen-plank',
  copenhagen_plank_maison: 'copenhagen-plank',
  nordic_curl: 'eccentric-nordic-assisted',
  pallof_press: 'cable-pallof-press',
  pogo_hops: 'pogo-hops',
  wall_sit: 'wall-sit',
  side_plank: 'elbow-side-plank',
  prone_back_extension: 'supermans',
  chair_squat: 'bodyweight-box-squat',
  incline_push_up: 'incline-push-up',
  reverse_lunge: 'bodyweight-alternating-reverse-lunges',
  chair_dips: 'bench-dips',
  pike_push_up: 'pike-push-up',
  hollow_hold: 'hollow-body-hold',
  'drill:Balancier de jambe avant-arrière': 'leg-swings-front-to-back',
}

export const sessionVideo = (id: string): string | null =>
  Object.hasOwn(SESSION_VIDEOS, id) ? movekitUrl(SESSION_VIDEOS[id] ?? '') : null

// What is asked: a muscle's slug, an equipment's (or HOME), words; null for any
export interface LibraryQuery {
  readonly muscle: string | null
  readonly equipment: string | null
  readonly text: string | null
}

// A choice of a filter, with how many exercises it leaves once the other filters are applied
export interface Choice {
  readonly id: string
  readonly label: string
  readonly count: number
}

export interface LibraryMove {
  readonly slug: string
  readonly name: string
  readonly how: string
  readonly muscles: ReadonlyArray<string>
  readonly secondary: ReadonlyArray<string>
  readonly equipment: ReadonlyArray<string>
  readonly level: string
  // The app's own demonstration of the same movement
  readonly demo: Demo | null
  // Its page on MoveKit's site, with its video
  readonly url: string
}

export interface MoveLibrary {
  readonly total: number
  readonly muscles: ReadonlyArray<Choice>
  readonly equipment: ReadonlyArray<Choice>
  // How many the query finds; `moves` lists the first MOST of them, none until something is asked
  readonly found: number
  readonly moves: ReadonlyArray<LibraryMove>
}

type Exercise = (typeof movekit)['exercises'][number]
type Labels = Readonly<Record<string, string>>

const MUSCLES: Labels = movekit.muscles
const EQUIPMENT: Labels = movekit.equipment
const LEVELS: Labels = movekit.levels
const named = (labels: Labels, slugs: ReadonlyArray<string>) =>
  slugs.map((slug) => labels[slug] ?? slug)

// What a search reads: an exercise's name, then all it is known by
const nameOf = new Map(movekit.exercises.map((exercise) => [exercise.slug, fold(exercise.name)]))
const textOf = new Map(
  movekit.exercises.map((exercise) => [
    exercise.slug,
    fold(
      [
        exercise.name,
        exercise.english,
        ...exercise.aliases,
        ...named(MUSCLES, [...exercise.muscles, ...exercise.secondary]),
        ...named(EQUIPMENT, exercise.equipment),
      ].join(' | ')
    ),
  ])
)

const doable = (exercise: Exercise, equipment: string) =>
  equipment === HOME
    ? exercise.equipment.every((item) => HOME_EQUIPMENT.has(item))
    : exercise.equipment.includes(equipment)

const holds = (text: string | undefined, wanted: ReadonlyArray<string>) =>
  text !== undefined && wanted.every((word) => text.includes(word))

const choices = (
  labels: Labels,
  exercises: ReadonlyArray<Exercise>,
  has: (exercise: Exercise, id: string) => boolean
): Array<Choice> =>
  Object.entries(labels)
    .map(([id, label]) => ({
      id,
      label,
      count: exercises.filter((exercise) => has(exercise, id)).length,
    }))
    .toSorted((a, b) => a.label.localeCompare(b.label, 'fr'))

export const moveLibrary = ({ muscle, equipment, text }: LibraryQuery): MoveLibrary => {
  const wanted = words(text ?? '')
  const worked = (exercise: Exercise) => muscle === null || exercise.muscles.includes(muscle)
  const equipped = (exercise: Exercise) => equipment === null || doable(exercise, equipment)
  const told = movekit.exercises.filter((exercise) => holds(textOf.get(exercise.slug), wanted))
  const found = told.filter((exercise) => worked(exercise) && equipped(exercise))
  // Each filter's counts: what its choices leave once the other one is applied
  const ofEquipment = told.filter((exercise) => equipped(exercise))
  const ofMuscle = told.filter((exercise) => worked(exercise))
  const asked = muscle !== null || equipment !== null || wanted.length > 0
  // « pompe »: Pompe and its variants, then the names that hold it, then the rest
  const rank = (exercise: Exercise) => {
    const name = nameOf.get(exercise.slug)
    if (name?.startsWith(wanted.join(' ')) === true) return 0
    return holds(name, wanted) ? 1 : 2
  }
  return {
    total: movekit.exercises.length,
    muscles: choices(MUSCLES, ofEquipment, (exercise, id) => exercise.muscles.includes(id)),
    equipment: [
      ...choices({ [HOME]: 'À la maison, avec une chaise' }, ofMuscle, doable),
      ...choices(EQUIPMENT, ofMuscle, doable),
    ],
    found: found.length,
    moves: asked
      ? found
          .toSorted((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'fr'))
          .slice(0, MOST)
          .map((exercise) => ({
            slug: exercise.slug,
            name: exercise.name,
            how: exercise.how,
            muscles: named(MUSCLES, exercise.muscles),
            secondary: named(MUSCLES, exercise.secondary),
            equipment: named(EQUIPMENT, exercise.equipment),
            level: LEVELS[exercise.level] ?? exercise.level,
            demo: SAME_MOVE[exercise.slug] ?? null,
            url: movekitUrl(exercise.slug),
          }))
      : [],
  }
}
