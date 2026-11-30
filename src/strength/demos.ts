import { ANIMATED } from './animated.ts'
import type { MoveId } from './moves.ts'

// How an exercise is shown done, without I/O (the player runs it too): Garmin's animation of the
// same movement, or of the closest one Garmin animates with a line on what differs; else this
// app's own line drawing of it (moves.ts); a link to look for a video only for a new exercise of
// the coach's that neither has, opened only when tapped. The animations are fetched by this server from
// Garmin's public catalog and served from here (see demo-media.ts): the browser asks nobody else.

export type AnimatedKey = (typeof ANIMATED)[number]
const ANIMATED_KEYS: ReadonlySet<string> = new Set(ANIMATED)
export const isAnimated = (key: string): key is AnimatedKey => ANIMATED_KEYS.has(key)

export interface Demo {
  // Garmin's animated exercise, null when none is close enough
  readonly key: AnimatedKey | null
  // Else the app's own drawing of it
  readonly move: MoveId | null
  // What the animation does differently, in French
  readonly note: string | null
  // A video search for the movement, when there is no animation
  readonly search: string
}

// An animation's clips as this app serves them: the first is the side view when there is one
export const CLIPS = 5
export const clipUrl = (key: AnimatedKey, clip: number, kind: 'mp4' | 'jpg') =>
  `/demo/${key}/${clip}.${kind}`

// The search a tap opens, in a new tab
export const searchUrl = (search: string) =>
  `https://www.youtube.com/results?search_query=${encodeURIComponent(search)}`

export const shown = (key: AnimatedKey, note: string | null = null): Demo => ({
  key,
  move: null,
  note,
  search: '',
})
export const drawn = (move: MoveId, note: string | null = null): Demo => ({
  key: null,
  move,
  note,
  search: '',
})

const SPLIT_HOME = shown(
  'LUNGE/BARBELL_BULGARIAN_SPLIT_SQUAT',
  'L’animation porte une barre : le même geste sans charge, le pied arrière sur la chaise.'
)
const RDL_HOME = shown(
  'DEADLIFT/SINGLE_LEG_DEADLIFT_WITH_BARBELL',
  'Sans barre, une main sur le dossier de la chaise pour l’équilibre.'
)
const CALF_HOME = shown(
  'CALF_RAISE/STANDING_BARBELL_CALF_RAISE',
  'Sur une jambe et sans barre, une main sur le dossier.'
)
const SOLEUS = (load: string) =>
  shown(
    'CALF_RAISE/STANDING_BARBELL_CALF_RAISE',
    `Le genou fléchi à 30–40° tout du long, ${load} : c’est ce qui fait travailler le soléaire.`
  )
const BRIDGE_CHAIR = shown('HIP_RAISE/SINGLE_LEG_HIP_RAISE', 'Le talon posé sur l’assise.')
const COPENHAGEN = shown(
  'PLANK/SIDE_PLANK_WITH_FEET_ON_BENCH',
  'Au Copenhagen, seule la jambe du dessus repose sur le banc (ou la chaise), l’autre pend libre.'
)

const SHOULDER_TAPS = shown(
  'PLANK/PLANK_WITH_ARM_VARIATIONS',
  'Une main vient toucher l’épaule opposée, le bassin ne bascule pas.'
)

// By the exercise's id in the logbook: the programme's (its home variant's with _maison) and the
// home sessions'
export const DEMOS: Readonly<Record<string, Demo>> = {
  split_squat: shown(
    'LUNGE/BARBELL_BULGARIAN_SPLIT_SQUAT',
    'L’animation porte une barre : le même geste avec tes haltères.'
  ),
  split_squat_maison: SPLIT_HOME,
  chair_split_squat: SPLIT_HOME,
  step_down: drawn('step_down'),
  step_down_maison: drawn('single_leg_sit'),
  romanian_deadlift: shown(
    'DEADLIFT/BARBELL_STRAIGHT_LEG_DEADLIFT',
    'Les jambes sont tendues dans l’animation : garde les genoux souples, stop à mi-tibia.'
  ),
  romanian_deadlift_maison: RDL_HOME,
  chair_single_leg_rdl: RDL_HOME,
  calf_raise_straight: shown(
    'CALF_RAISE/STANDING_BARBELL_CALF_RAISE',
    'Sur une jambe, l’haltère à la main, l’avant du pied au bord d’une marche.'
  ),
  calf_raise_straight_maison: CALF_HOME,
  single_leg_calf_raise: CALF_HOME,
  calf_raise_bent: SOLEUS('assis à la machine'),
  calf_raise_bent_maison: SOLEUS('sur une jambe'),
  bent_knee_calf_raise: SOLEUS('sur une jambe'),
  dead_bug: drawn('dead_bug'),
  side_plank_abduction: shown('PLANK/SIDE_PLANK', 'Ajoute la levée de la jambe du dessus, tendue.'),
  side_plank_abduction_maison: shown(
    'PLANK/SIDE_PLANK',
    'Ajoute la levée de la jambe du dessus, tendue, 2 s en haut.'
  ),
  copenhagen_plank: COPENHAGEN,
  copenhagen_plank_maison: COPENHAGEN,
  single_leg_bridge: shown('HIP_RAISE/SINGLE_LEG_HIP_RAISE'),
  single_leg_bridge_maison: BRIDGE_CHAIR,
  chair_single_leg_bridge: BRIDGE_CHAIR,
  nordic_curl: drawn('nordic_curl'),
  nordic_curl_maison: shown(
    'PLANK/BRIDGE_ONE_LEG_BRIDGE',
    'Les talons sur l’assise de la chaise : monte sur deux jambes, redescends en 4 s sur une.'
  ),
  pallof_press: drawn(
    'pallof_press',
    'La poulie est sur ton côté : presse droit devant, le buste ne tourne pas vers elle.'
  ),
  pallof_press_maison: SHOULDER_TAPS,
  plank_shoulder_tap: SHOULDER_TAPS,
  pogo_hops: shown('CARDIO/JUMP_ROPE', 'Le même rebond bref sur les chevilles, sans corde.'),
  chair_step_up: shown(
    'SQUAT/DUMBBELL_STEP_UP',
    'Sans haltères, sur la chaise calée contre un mur ; redescends en 3 s.'
  ),
  wall_sit: shown(
    'POSE/CHAIR',
    'Contre le mur, le dos appuyé, les cuisses plus basses, et tu tiens sans bouger.'
  ),
  forearm_plank: shown('PLANK/PLANK'),
  side_plank: shown('PLANK/SIDE_PLANK'),
  prone_back_extension: shown('POSE/LOCUST', 'Les bras devant toi, pas le long du corps.'),
  hip_airplane: shown(
    'POSE/WARRIOR_THREE',
    'Une fois penché, ouvre le bassin vers le plafond puis referme, une main sur la chaise.'
  ),
  chair_squat: shown('SQUAT/SQUAT', 'Descends jusqu’à effleurer l’assise de la chaise.'),
  incline_push_up: shown('PUSH_UP/PUSH_UP', 'Les mains sur l’assise de la chaise : plus facile.'),
  reverse_lunge: shown('LUNGE/DUMBBELL_REVERSE_LUNGE', 'Sans haltères.'),
  chair_dips: drawn('chair_dips'),
  incline_mountain_climber: shown(
    'PLANK/MOUNTAIN_CLIMBER',
    'Les mains sur l’assise de la chaise : plus facile.'
  ),
  glute_bridge: shown('HIP_RAISE/HIP_RAISE'),
  pike_push_up: shown(
    'POSE/DOWNWARD_FACING_DOG',
    'De ce V inversé, plie les coudes pour descendre la tête entre les mains, puis pousse.'
  ),
  prone_ytw: drawn('prone_ytw', 'Vu de dessus : les bras dessinent un Y, un T, puis un W.'),
  hollow_hold: shown(
    'CORE/THE_HUNDRED',
    'Tiens la position, bras tendus derrière la tête, sans battre des bras.'
  ),
}

const PIGEON = shown('POSE/ONE_LEGGED_PIGEON')
const PSOAS = shown('MOVE/PSOAS_LUNGE_STRETCH', 'Le genou arrière au sol, une main sur la chaise.')
const HAMSTRING = shown('WARM_UP/STANDING_HAMSTRING_STRETCH', 'Le talon sur l’assise de la chaise.')
const BUTTERFLY = shown('POSE/BOUND_ANGLE')

// The warm-ups' and stretches' drills, by their name (home.ts, steps.ts); the bike's five minutes
// need none
export const DRILL_DEMOS: Readonly<Record<string, Demo>> = {
  'Squats et fentes au poids du corps': shown('SQUAT/SQUAT'),
  'Montées sur pointes et sautillements': shown(
    'SQUAT/RELEVE_STRAIGHT_LEG_AND_KNEE_BENT_WITH_ONE_LEG_VARIATION'
  ),
  'Marche sur place, genoux hauts': drawn('march'),
  'Balancier de jambe avant-arrière': drawn('leg_swings'),
  'Squats lents': shown('SQUAT/SQUAT'),
  'Montées sur pointes': shown('SQUAT/RELEVE_STRAIGHT_LEG_AND_KNEE_BENT_WITH_ONE_LEG_VARIATION'),
  'Étirement des quadriceps debout': drawn('quad_stretch'),
  'Ischios, talon sur la chaise': HAMSTRING,
  'Mollets contre le mur': drawn('calf_wall'),
  'Cercles de hanche': shown('WARM_UP/HIP_CIRCLES'),
  'Fentes latérales lentes': shown('LUNGE/SHIFTING_SIDE_LUNGE'),
  'Bird dog': shown('CORE/ARM_AND_LEG_EXTENSION_ON_KNEES'),
  'Pigeon au sol': PIGEON,
  'Fente du psoas, genou au sol': PSOAS,
  'Papillon assis': BUTTERFLY,
  'Jumping jacks ou marche rapide': shown('CARDIO/JUMPING_JACKS'),
  'Fentes avant alternées': shown('LUNGE/LUNGE'),
  'Respiration, allongé': shown('MOVE/BELLY_BREATHING'),
  'Chaîne arrière, debout': shown('POSE/STANDING_FORWARD_BEND'),
  'Cercles de bras': shown('LATERAL_RAISE/ARM_CIRCLES'),
  'Pompes contre le mur': shown('PUSH_UP/PUSH_UP', 'Debout, les mains contre le mur.'),
  'Pectoraux, avant-bras sur le dossier': shown('WARM_UP/CHEST_OPENERS'),
  'Posture de l’enfant': shown('POSE/CHILDS'),
  'Cercles de cheville': shown('WARM_UP/ANKLE_STRETCH', 'Le pied dessine des cercles.'),
  'Genou au mur (cheville)': shown(
    'WARM_UP/ANKLE_LUNGES',
    'Face au mur, le genou vient le toucher.'
  ),
  'Rotation thoracique à quatre pattes': shown('POSE/THREAD_THE_NEEDLE'),
  'Squat profond tenu': shown('POSE/SQUAT_PALM_PRESS', 'Les mains sur l’assise si besoin.'),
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
    : { key: null, move: null, note: null, search: `${name} exercice` }
}
