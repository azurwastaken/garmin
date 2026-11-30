import { ANIMATED } from './animated.ts'

// How an exercise is shown done, without I/O (the player runs it too): Garmin's animation of the
// same movement, or of the closest one Garmin animates with a line on what differs; else a link to
// look for a video, opened only when tapped. The animations are fetched by this server from
// Garmin's public catalog and served from here (see demo-media.ts): the browser asks nobody else.

export type AnimatedKey = (typeof ANIMATED)[number]
const ANIMATED_KEYS: ReadonlySet<string> = new Set(ANIMATED)
export const isAnimated = (key: string): key is AnimatedKey => ANIMATED_KEYS.has(key)

export interface Demo {
  // Garmin's animated exercise, null when none is close enough
  readonly key: AnimatedKey | null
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

const shown = (key: AnimatedKey, note: string | null = null, search = ''): Demo => ({
  key,
  note,
  search,
})
const searched = (search: string): Demo => ({ key: null, note: null, search })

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

// By the exercise's id in the logbook: the programme's (its home variant's with _maison) and the
// home sessions'
export const DEMOS: Readonly<Record<string, Demo>> = {
  split_squat: shown(
    'LUNGE/BARBELL_BULGARIAN_SPLIT_SQUAT',
    'L’animation porte une barre : le même geste avec tes haltères.'
  ),
  split_squat_maison: SPLIT_HOME,
  chair_split_squat: SPLIT_HOME,
  step_down: searched('eccentric step down knee exercise'),
  step_down_maison: searched('single leg sit to stand chair eccentric'),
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
  dead_bug: searched('dead bug exercise'),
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
  nordic_curl: searched('nordic hamstring curl'),
  nordic_curl_maison: searched('eccentric single leg hamstring bridge feet on chair'),
  pallof_press: searched('pallof press'),
  pallof_press_maison: searched('plank shoulder taps'),
  plank_shoulder_tap: searched('plank shoulder taps'),
  pogo_hops: shown('CARDIO/JUMP_ROPE', 'Le même rebond bref sur les chevilles, sans corde.'),
  chair_step_up: shown(
    'SQUAT/DUMBBELL_STEP_UP',
    'Sans haltères, sur la chaise calée contre un mur ; redescends en 3 s.'
  ),
  wall_sit: searched('wall sit exercise'),
  forearm_plank: shown('PLANK/PLANK'),
  side_plank: shown('PLANK/SIDE_PLANK'),
  prone_back_extension: searched('superman exercise'),
  hip_airplane: searched('hip airplane exercise'),
  chair_squat: shown('SQUAT/SQUAT', 'Descends jusqu’à effleurer l’assise de la chaise.'),
  incline_push_up: shown('PUSH_UP/PUSH_UP', 'Les mains sur l’assise de la chaise : plus facile.'),
  reverse_lunge: shown('LUNGE/DUMBBELL_REVERSE_LUNGE', 'Sans haltères.'),
  chair_dips: searched('chair dips triceps'),
  incline_mountain_climber: shown(
    'PLANK/MOUNTAIN_CLIMBER',
    'Les mains sur l’assise de la chaise : plus facile.'
  ),
  glute_bridge: shown('HIP_RAISE/HIP_RAISE'),
  pike_push_up: searched('pike push up'),
  prone_ytw: searched('prone Y T W raise'),
  hollow_hold: searched('hollow body hold'),
}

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
    ? { key, note: null, search: '' }
    : { key: null, note: null, search: `${name} exercice` }
}
