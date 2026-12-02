import { ANIMATED } from './animated.ts'
import type { StudioMoveId } from './studio-moves.ts'

// How an exercise is shown done, without I/O (the player runs it too): Garmin's official 3D
// animation whenever Garmin has the movement (or a direct variant, with a short French note);
// else our 3D studio mannequin for the 17 movements absent from Garmin Connect's 382-video bank;
// a video search link only for a new coach exercise neither covers.

export type AnimatedKey = (typeof ANIMATED)[number]
const ANIMATED_KEYS: ReadonlySet<string> = new Set(ANIMATED)
export const isAnimated = (key: string): key is AnimatedKey => ANIMATED_KEYS.has(key)

export type Demo =
  // Garmin's official 3D animated exercise
  | { readonly kind: 'garmin'; readonly key: AnimatedKey; readonly note: string | null }
  // Interactive 3D studio fallback for movements absent from Garmin Connect
  | { readonly kind: 'studio'; readonly move: StudioMoveId; readonly note: string | null }
  // Fallback video search for a brand-new coach exercise
  | { readonly kind: 'search'; readonly search: string }

// Garmin's animation's angles as this app serves them: the first is the side view when there is one
export const ANGLES = 5
export const angleUrl = (key: AnimatedKey, angle: number, kind: 'mp4' | 'jpg') =>
  `/demo/${key}/${angle}.${kind}`

// The search a tap opens, in a new tab
export const searchUrl = (search: string) =>
  `https://www.youtube.com/results?search_query=${encodeURIComponent(search)}`

// `note`: what the demonstration does differently from the exercise as cued, in French
export const shown = (key: AnimatedKey, note: string | null = null): Demo => ({
  kind: 'garmin',
  key,
  note,
})
export const studio = (move: StudioMoveId, note: string | null = null): Demo => ({
  kind: 'studio',
  move,
  note,
})

// By the exercise's id in the logbook: the programme's (its home variant's with _maison) and the
// home sessions'. Garmin's official 3D model for every exercise Garmin animates; 3D studio fallback
// only for the movements absent from Garmin Connect's catalog.
export const DEMOS: Readonly<Record<string, Demo>> = {
  split_squat: shown(
    'LUNGE/BARBELL_BULGARIAN_SPLIT_SQUAT',
    'Ici avec une barre sur le dos ; fais-le avec deux haltères le long du corps.'
  ),
  split_squat_maison: shown(
    'LUNGE/BARBELL_BULGARIAN_SPLIT_SQUAT',
    'Sans barre, pied arrière posé sur l’assise d’une chaise.'
  ),
  chair_split_squat: shown(
    'LUNGE/BARBELL_BULGARIAN_SPLIT_SQUAT',
    'Sans barre, pied arrière posé sur l’assise d’une chaise.'
  ),
  step_down: studio('step_down'),
  step_down_maison: studio('single_leg_sit'),
  romanian_deadlift: shown(
    'DEADLIFT/BARBELL_STRAIGHT_LEG_DEADLIFT',
    'Genoux légèrement fléchis, barre proche des cuisses, stop à mi-tibia.'
  ),
  romanian_deadlift_maison: shown(
    'DEADLIFT/SINGLE_LEG_DEADLIFT_WITH_BARBELL',
    'Sans barre, une main posée sur le dossier de la chaise pour l’équilibre.'
  ),
  chair_single_leg_rdl: shown(
    'DEADLIFT/SINGLE_LEG_DEADLIFT_WITH_BARBELL',
    'Sans barre, une main posée sur le dossier de la chaise pour l’équilibre.'
  ),
  calf_raise_straight: shown(
    'CALF_RAISE/STANDING_BARBELL_CALF_RAISE',
    'Sur une jambe au bord d’une marche, un haltère dans la main.'
  ),
  calf_raise_straight_maison: shown(
    'SQUAT/RELEVE_STRAIGHT_LEG_AND_KNEE_BENT_WITH_ONE_LEG_VARIATION',
    'Jambe tendue sur un seul pied, une main sur le dossier de la chaise.'
  ),
  single_leg_calf_raise: shown(
    'SQUAT/RELEVE_STRAIGHT_LEG_AND_KNEE_BENT_WITH_ONE_LEG_VARIATION',
    'Jambe tendue sur un seul pied, une main sur le dossier de la chaise.'
  ),
  calf_raise_bent: studio('calf_seated'),
  calf_raise_bent_maison: shown(
    'SQUAT/RELEVE_STRAIGHT_LEG_AND_KNEE_BENT_WITH_ONE_LEG_VARIATION',
    'Garde le genou fléchi à 30–40° tout du long, sur une jambe.'
  ),
  bent_knee_calf_raise: shown(
    'SQUAT/RELEVE_STRAIGHT_LEG_AND_KNEE_BENT_WITH_ONE_LEG_VARIATION',
    'Garde le genou fléchi à 30–40° tout du long, sur une jambe.'
  ),
  dead_bug: studio('dead_bug'),
  side_plank_abduction: studio('side_plank_abduction'),
  side_plank_abduction_maison: studio('side_plank_abduction'),
  copenhagen_plank: shown(
    'PLANK/SIDE_PLANK_WITH_FEET_ON_BENCH',
    'Version Copenhagen : seule la jambe du dessus (genou ou cheville) repose sur le banc, la jambe du dessous reste libre.'
  ),
  copenhagen_plank_maison: shown(
    'PLANK/SIDE_PLANK_WITH_FEET_ON_BENCH',
    'Version Copenhagen : seul le genou du dessus repose sur l’assise de la chaise, la jambe du dessous reste libre.'
  ),
  single_leg_bridge: shown('HIP_RAISE/SINGLE_LEG_HIP_RAISE'),
  single_leg_bridge_maison: shown(
    'HIP_RAISE/SINGLE_LEG_HIP_RAISE',
    'Pose le talon d’appui sur l’assise de la chaise pour augmenter l’amplitude.'
  ),
  chair_single_leg_bridge: shown(
    'HIP_RAISE/SINGLE_LEG_HIP_RAISE',
    'Pose le talon d’appui sur l’assise de la chaise pour augmenter l’amplitude.'
  ),
  nordic_curl: studio('nordic_curl'),
  nordic_curl_maison: shown(
    'HIP_RAISE/SINGLE_LEG_HIP_RAISE',
    'Talons sur la chaise : monte à deux jambes, lève une jambe en haut et redescends en 4 s sur une seule.'
  ),
  pallof_press: studio('pallof_press'),
  pallof_press_maison: shown(
    'PLANK/PLANK_WITH_ARM_RAISE',
    'En planche mains au sol, viens toucher l’épaule opposée sans faire tourner le bassin.'
  ),
  plank_shoulder_tap: shown(
    'PLANK/PLANK_WITH_ARM_RAISE',
    'En planche mains au sol, viens toucher l’épaule opposée sans faire tourner le bassin.'
  ),
  pogo_hops: studio('pogo_hops'),
  chair_step_up: shown(
    'SQUAT/DUMBBELL_STEP_UP',
    'Sans haltères, sur l’assise de la chaise, descente lente en 3 s.'
  ),
  wall_sit: studio('wall_sit'),
  forearm_plank: shown('PLANK/PLANK'),
  side_plank: shown(
    'PLANK/SIDE_PLANK',
    'Ici sur la main ; fais-la en appui sur l’avant-bras, coude sous l’épaule.'
  ),
  prone_back_extension: shown(
    'CORE/SWIMMING',
    'Décolle les deux bras et les deux jambes en même temps 2 s, regard au sol.'
  ),
  clamshell: shown('HIP_RAISE/CLAMS'),
  chair_squat: shown(
    'SQUAT/SQUAT',
    'Descends jusqu’à effleurer l’assise d’une chaise derrière toi, puis remonte.'
  ),
  incline_push_up: shown(
    'PUSH_UP/PUSH_UP',
    'Mains posées sur le bord de l’assise de la chaise pour incliner le buste.'
  ),
  reverse_lunge: shown('LUNGE/DUMBBELL_REVERSE_LUNGE', 'Au poids du corps, sans haltères.'),
  chair_dips: studio('chair_dips'),
  incline_mountain_climber: shown(
    'PLANK/MOUNTAIN_CLIMBER',
    'Mains posées sur l’assise de la chaise pour incliner le buste.'
  ),
  glute_bridge: shown('HIP_RAISE/HIP_RAISE'),
  pike_push_up: studio('pike_push_up'),
  prone_ytw: studio('prone_ytw'),
  hollow_hold: studio('hollow_hold'),
}

// The warm-ups' and stretches' drills, by their name (home.ts, steps.ts); the bike's five minutes
// need none
export const DRILL_DEMOS: Readonly<Record<string, Demo>> = {
  'Squats au poids du corps': shown('SQUAT/SQUAT'),
  'Fentes avant alternées': shown('LUNGE/LUNGE'),
  'Montées sur pointes': shown(
    'CALF_RAISE/STANDING_BARBELL_CALF_RAISE',
    'Sans barre, au poids du corps.'
  ),
  'Marche sur place, genoux hauts': studio('march'),
  'Balancier de jambe avant-arrière': studio('leg_swings'),
  'Squats lents': shown('SQUAT/SQUAT'),
  'Étirement des quadriceps debout': studio('quad_stretch'),
  'Ischios, talon sur la chaise': shown('WARM_UP/STANDING_HAMSTRING_STRETCH'),
  'Mollets contre le mur': studio('calf_wall'),
  'Cercles de bassin': shown('WARM_UP/HIP_CIRCLES'),
  'Fentes latérales lentes': shown(
    'LUNGE/SHIFTING_SIDE_LUNGE',
    'Sans haltères, au poids du corps, rythme lent.'
  ),
  'Bird dog': shown('CORE/ARM_AND_LEG_EXTENSION_ON_KNEES'),
  'Pigeon au sol': shown('POSE/ONE_LEGGED_PIGEON'),
  'Fente du psoas, genou au sol': shown('POSE/LOW_LUNGE_WITH_KNEE_DOWN'),
  'Papillon assis': shown('POSE/BOUND_ANGLE'),
  'Jumping jacks': shown('CARDIO/JUMPING_JACKS'),
  'Respiration, allongé': shown('MOVE/BELLY_BREATHING'),
  'Chaîne arrière, debout': shown('POSE/STANDING_FORWARD_BEND'),
  'Cercles de bras': shown('LATERAL_RAISE/ARM_CIRCLES'),
  'Pompes contre le mur': shown(
    'PUSH_UP/PUSH_UP',
    'Debout face à un mur, mains à hauteur d’épaules.'
  ),
  'Ouvertures de poitrine': shown('WARM_UP/CHEST_OPENERS'),
  'Posture de l’enfant': shown('POSE/CHILDS'),
  'Cercles de cheville': shown(
    'WARM_UP/ANKLE_STRETCH',
    'Fais de grands cercles lents avec la cheville dans les deux sens.'
  ),
  'Genou au mur (cheville)': shown(
    'WARM_UP/ANKLE_LUNGES',
    'Ici à genoux ; debout face au mur, même avancée du genou, talon collé au sol.'
  ),
  'Enfilage d’aiguille, à quatre pattes': shown('POSE/THREAD_THE_NEEDLE'),
  'Squat profond, mains jointes': shown('POSE/SQUAT_PALM_PRESS'),
}

export const drillDemo = (name: string): Demo | null =>
  Object.hasOwn(DRILL_DEMOS, name) ? (DRILL_DEMOS[name] ?? null) : null

// An exercise's demonstration: the table's, else its own Garmin key when Garmin animates it, else a
// search for its name
export const demoOf = (
  id: string,
  name: string,
  garmin: { readonly category: string; readonly exercise_name: string } | null
): Demo => {
  if (Object.hasOwn(DEMOS, id)) {
    const known = DEMOS[id]
    if (known !== undefined) return known
  }
  const key = garmin === null ? null : `${garmin.category}/${garmin.exercise_name}`
  return key !== null && isAnimated(key)
    ? shown(key)
    : { kind: 'search', search: `${name} exercice` }
}
