import { ANIMATED } from './animated.ts'
import type { ClipId, VideoId } from './clips.ts'

// How an exercise is shown done, without I/O (the player runs it too): Garmin's animation when it
// is exactly the exercise; else a real person doing exactly it (clips.ts): a free clip this server
// keeps and plays, or a YouTube video loaded only when tapped; a link to look for a video only for
// a new exercise of the coach's that none of them has, opened only when tapped. Garmin's
// animations and the free clips are fetched by this server and served from here (see
// demo-media.ts): until a YouTube video is tapped, the browser asks nobody else.

export type AnimatedKey = (typeof ANIMATED)[number]
const ANIMATED_KEYS: ReadonlySet<string> = new Set(ANIMATED)
export const isAnimated = (key: string): key is AnimatedKey => ANIMATED_KEYS.has(key)

export type Demo =
  // Garmin's animated exercise
  | { readonly kind: 'garmin'; readonly key: AnimatedKey; readonly note: string | null }
  // A free clip, served by this server
  | { readonly kind: 'clip'; readonly clip: ClipId; readonly note: string | null }
  // A YouTube video, loaded when tapped
  | { readonly kind: 'video'; readonly video: VideoId; readonly note: string | null }
  // A video search for the movement, in a new tab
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
export const filmed = (clip: ClipId, note: string | null = null): Demo => ({
  kind: 'clip',
  clip,
  note,
})
export const video = (id: VideoId, note: string | null = null): Demo => ({
  kind: 'video',
  video: id,
  note,
})

const COPENHAGEN = 'Ici la jambe du dessous monte et descend : d’abord, la tenir libre suffit.'
const RDL_SUPPORT = 'Ici la main sur un poteau : chez toi, sur le dossier de la chaise.'
const SOLEUS_SUPPORT = 'Ici les mains sur une table : chez toi, le dossier de la chaise.'

// By the exercise's id in the logbook: the programme's (its home variant's with _maison) and the
// home sessions'. Garmin's animation only when it is the exercise itself (one leg when it is one
// leg, the knee bent when it is, the same support); else a person doing exactly it.
export const DEMOS: Readonly<Record<string, Demo>> = {
  split_squat: filmed('bulgarian_bench'),
  split_squat_maison: video('bulgarian_chair'),
  chair_split_squat: video('bulgarian_chair'),
  step_down: video('step_down', 'Ici une main frôle un anneau, pour l’équilibre.'),
  step_down_maison: video('single_leg_sit'),
  romanian_deadlift: filmed('romanian_deadlift'),
  romanian_deadlift_maison: video('single_leg_rdl', RDL_SUPPORT),
  chair_single_leg_rdl: video('single_leg_rdl', RDL_SUPPORT),
  calf_raise_straight: video('calf_step'),
  calf_raise_straight_maison: video('calf_single'),
  single_leg_calf_raise: video('calf_single'),
  calf_raise_bent: filmed('calf_seated'),
  calf_raise_bent_maison: video('calf_bent', SOLEUS_SUPPORT),
  bent_knee_calf_raise: video('calf_bent', SOLEUS_SUPPORT),
  dead_bug: video('dead_bug'),
  side_plank_abduction: video('side_plank_abduction'),
  side_plank_abduction_maison: video('side_plank_abduction'),
  copenhagen_plank: video('copenhagen', COPENHAGEN),
  copenhagen_plank_maison: video('copenhagen', COPENHAGEN),
  single_leg_bridge: shown('HIP_RAISE/SINGLE_LEG_HIP_RAISE'),
  single_leg_bridge_maison: video('bridge_chair'),
  chair_single_leg_bridge: video('bridge_chair'),
  nordic_curl: video('nordic_curl'),
  nordic_curl_maison: video('hamstring_bridge'),
  pallof_press: filmed(
    'pallof_press',
    'Ici avec un élastique ; à la poulie, pareil : presse droit devant, le buste ne tourne pas.'
  ),
  pallof_press_maison: video('shoulder_taps'),
  plank_shoulder_tap: video('shoulder_taps'),
  pogo_hops: video('pogo_hops'),
  chair_step_up: filmed('chair_step_up', 'Ici une box de 50 cm, la hauteur d’une assise.'),
  wall_sit: video('wall_sit'),
  forearm_plank: filmed('forearm_plank'),
  side_plank: filmed('side_plank'),
  prone_back_extension: filmed('superman'),
  clamshell: shown('HIP_RAISE/CLAMS'),
  chair_squat: video('chair_squat'),
  incline_push_up: filmed('incline_push_up', 'Ici les mains sur un banc ; chez toi, l’assise.'),
  reverse_lunge: filmed('reverse_lunge'),
  chair_dips: filmed('chair_dips'),
  incline_mountain_climber: video('incline_mountain_climber'),
  glute_bridge: shown('HIP_RAISE/HIP_RAISE'),
  pike_push_up: video('pike_push_up'),
  prone_ytw: video('prone_ytw'),
  hollow_hold: video('hollow_hold'),
}

// The warm-ups' and stretches' drills, by their name (home.ts, steps.ts); the bike's five minutes
// need none
export const DRILL_DEMOS: Readonly<Record<string, Demo>> = {
  'Squats au poids du corps': shown('SQUAT/SQUAT'),
  'Fentes avant alternées': shown('LUNGE/LUNGE'),
  'Montées sur pointes': filmed('calf_double'),
  'Marche sur place, genoux hauts': video('march'),
  'Balancier de jambe avant-arrière': filmed(
    'leg_swings',
    'Ici les deux mains sur un poteau : une main sur le dossier suffit.'
  ),
  'Squats lents': shown('SQUAT/SQUAT'),
  'Étirement des quadriceps debout': filmed(
    'quad_stretch',
    'Ici une main au mur : chez toi, sur le dossier.'
  ),
  'Ischios, talon sur la chaise': shown('WARM_UP/STANDING_HAMSTRING_STRETCH'),
  'Mollets contre le mur': filmed('calf_wall'),
  'Cercles de bassin': shown('WARM_UP/HIP_CIRCLES'),
  'Fentes latérales lentes': video('side_lunge'),
  'Bird dog': shown('CORE/ARM_AND_LEG_EXTENSION_ON_KNEES'),
  'Pigeon au sol': shown('POSE/ONE_LEGGED_PIGEON'),
  'Fente du psoas, genou au sol': video(
    'psoas_kneeling',
    'Ici sans la chaise : une main dessus aide à tenir l’équilibre.'
  ),
  'Papillon assis': shown('POSE/BOUND_ANGLE'),
  'Jumping jacks': shown('CARDIO/JUMPING_JACKS'),
  'Respiration, allongé': shown('MOVE/BELLY_BREATHING'),
  'Chaîne arrière, debout': shown('POSE/STANDING_FORWARD_BEND'),
  'Cercles de bras': shown('LATERAL_RAISE/ARM_CIRCLES'),
  'Pompes contre le mur': filmed('wall_push_up'),
  'Ouvertures de poitrine': shown('WARM_UP/CHEST_OPENERS'),
  'Posture de l’enfant': shown('POSE/CHILDS'),
  'Cercles de cheville': video('ankle_circles'),
  'Genou au mur (cheville)': video('knee_to_wall'),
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
