// Pure 3D skeletal pose, interpolation, prop and camera types for the Garmin-twin studio mannequin.
// No Three.js import here: safe on the server, in SSR, and in fast unit tests.
//
// Coordinate frame (native to public/models/garmin-mannequin.glb, metres):
//   +X : mannequin's left
//   +Y : up (studio floor at y = 0, standing height ~1.73 m, standing hip height ~0.927 m)
//   +Z : forward (mannequin faces +Z in rest pose)

export type V3 = readonly [number, number, number]

export type HandStyle = 'relaxed' | 'grip' | 'flat' | 'open'

export interface LimbTarget {
  // World-space target for the ankle joint (leg) or wrist joint (arm), in metres.
  // Standing flat foot has ankle at y = 0.071.
  readonly to: V3
  // Optional 3D pole hint (world-space direction the knee or elbow bends toward).
  // When omitted, the solver derives a natural anatomical forward-knee / back-elbow pole.
  readonly pole?: V3
  // Leg only: desired forward direction of the shoe in world space (unit or unnormalized).
  readonly footForward?: V3
  // Leg only: desired upward direction of the shoe in world space (defaults to [0, 1, 0]).
  readonly footUp?: V3
  // Arm only: finger curl style
  readonly hand?: HandStyle
  // Arm only: desired palm-normal direction in world space (e.g. [0, -1, 0] flat on floor/chair)
  readonly palmDir?: V3
}

export interface Pose3D {
  // Pelvis (root) world position in metres (neutral standing: [0, 0.927, -0.04])
  readonly pelvis: V3
  // Pelvis Euler angles in degrees: [pitch (+lean forward), yaw (+turn left), roll (+tilt right down)]
  readonly pelvisRot: V3
  // Articulated 5-bone spine curvature in degrees, distributed smoothly across spine05..spine01:
  // [flexion (+curl forward / -arch back), twist (+turn left), sideBend (+bend right)]
  readonly spine: V3
  // Neck + head gaze offset in degrees: [pitch (+nod down / -look up), yaw (+look left), roll]
  readonly head: V3
  // Left & right legs (world IK targets for ankle joints)
  readonly legL: LimbTarget
  readonly legR: LimbTarget
  // Left & right arms (world IK targets for wrist joints)
  readonly armL: LimbTarget
  readonly armR: LimbTarget
}

export type EaseKind = 'sine' | 'linear' | 'hold'

export interface PoseKey {
  // Time in seconds from loop start (first key at 0, last key at duration)
  readonly at: number
  readonly pose: Pose3D
  // Curve from this key to the next (default: 'sine')
  readonly ease?: EaseKind
}

export type StudioProp =
  // Minimalist studio chair: seat center at (x, 0.46, z), facing direction [dx, dz] (seat front)
  | { readonly kind: 'chair'; readonly at: V3; readonly facing: number }
  // Garmin-style gym bench: white frame + dark padded top at y = 0.45
  | {
      readonly kind: 'bench'
      readonly at: V3
      readonly length: number
      readonly width: number
      readonly height: number
      readonly yaw?: number
    }
  // Garmin-style tiered dark aerobic step
  | {
      readonly kind: 'step'
      readonly at: V3
      readonly width: number
      readonly depth: number
      readonly height: number
    }
  // Subtle off-white studio wall panel
  | { readonly kind: 'wall'; readonly at: V3; readonly yaw?: number }
  // Soft light-grey exercise mat on the floor
  | {
      readonly kind: 'mat'
      readonly at: V3
      readonly length?: number
      readonly width?: number
      readonly yaw?: number
    }
  // Nordic curl ankle roller pad
  | { readonly kind: 'pad'; readonly at: V3 }
  // Cable pulley column + dynamic taut cable to the mannequin's hands
  | { readonly kind: 'cable'; readonly anchor: V3 }
  // Seated calf raise machine (seat + foot block + dynamic thigh pad)
  | { readonly kind: 'calf_machine'; readonly at: V3 }
  // Dynamic hand-held Garmin cobalt-blue hex dumbbell(s)
  | { readonly kind: 'dumbbell'; readonly hand: 'L' | 'R' | 'both' }
  // Dynamic chrome barbell with dark rubber bumper plates held across both hands
  | { readonly kind: 'barbell' }

export interface CameraPreset {
  readonly label: string
  // Azimuth around Y in degrees (0 = front +Z, 90 = left profile +X, -90 = right profile -X, 180 = back)
  readonly azimuth: number
  // Elevation above horizontal in degrees
  readonly elevation: number
  // Distance multiplier relative to auto-fit distance (default 1.0)
  readonly zoom?: number
}

export interface StudioMove {
  readonly duration: number
  readonly props: ReadonlyArray<StudioProp>
  readonly keys: ReadonlyArray<PoseKey>
  // Camera target (look-at center in world space) and nominal framing radius in metres
  readonly focus: V3
  readonly radius: number
  // Default camera angle index (into CAMERA_PRESETS) or custom first angle azimuth/elevation
  readonly defaultView: { readonly azimuth: number; readonly elevation: number }
}

// Five Garmin-style camera presets around the exercise
export const presetViews = (move: StudioMove): ReadonlyArray<CameraPreset> => [
  { label: 'Vue idéale', azimuth: move.defaultView.azimuth, elevation: move.defaultView.elevation },
  { label: 'Profil', azimuth: 86, elevation: 10 },
  { label: '3/4', azimuth: 42, elevation: 16 },
  { label: 'Face', azimuth: 6, elevation: 12 },
  { label: 'Dessus', azimuth: 28, elevation: 44 },
]

// --- Pure interpolation helpers

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

const lerpV3 = (a: V3, b: V3, t: number): V3 => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
]

const easeOf = (t: number, kind: EaseKind = 'sine'): number => {
  const c = Math.max(0, Math.min(1, t))
  switch (kind) {
    case 'linear':
      return c
    case 'hold':
      return c < 0.85 ? 0 : (1 - Math.cos(((c - 0.85) / 0.15) * Math.PI)) * 0.5
    case 'sine':
      return 0.5 - 0.5 * Math.cos(c * Math.PI)
  }
}

const lerpOptV3 = (a: V3 | undefined, b: V3 | undefined, t: number): V3 | undefined => {
  if (a !== undefined && b !== undefined) return lerpV3(a, b, t)
  return t < 0.5 ? a : b
}

const lerpLimb = (a: LimbTarget, b: LimbTarget, t: number): LimbTarget => {
  const pole = lerpOptV3(a.pole, b.pole, t)
  const footForward = lerpOptV3(a.footForward, b.footForward, t)
  const footUp = lerpOptV3(a.footUp, b.footUp, t)
  const palmDir = lerpOptV3(a.palmDir, b.palmDir, t)
  const hand = t < 0.5 ? (a.hand ?? b.hand) : (b.hand ?? a.hand)
  return {
    to: lerpV3(a.to, b.to, t),
    ...(pole === undefined ? {} : { pole }),
    ...(footForward === undefined ? {} : { footForward }),
    ...(footUp === undefined ? {} : { footUp }),
    ...(hand === undefined ? {} : { hand }),
    ...(palmDir === undefined ? {} : { palmDir }),
  }
}

export const lerpPose = (a: Pose3D, b: Pose3D, t: number): Pose3D => ({
  pelvis: lerpV3(a.pelvis, b.pelvis, t),
  pelvisRot: lerpV3(a.pelvisRot, b.pelvisRot, t),
  spine: lerpV3(a.spine, b.spine, t),
  head: lerpV3(a.head, b.head, t),
  legL: lerpLimb(a.legL, b.legL, t),
  legR: lerpLimb(a.legR, b.legR, t),
  armL: lerpLimb(a.armL, b.armL, t),
  armR: lerpLimb(a.armR, b.armR, t),
})

// Evaluate the exercise's 3D pose at time `seconds` (seamless looping modulo duration)
export const studioPoseAt = (move: StudioMove, seconds: number): Pose3D => {
  const keys = move.keys
  const first = keys[0]
  if (first === undefined) throw new Error('StudioMove has no keys')
  if (keys.length === 1 || move.duration <= 0) return first.pose
  const t = ((seconds % move.duration) + move.duration) % move.duration
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i]
    const b = keys[i + 1]
    if (a === undefined || b === undefined) continue
    if (t >= a.at && t <= b.at) {
      const span = b.at - a.at
      if (span <= 1e-6) return b.pose
      return lerpPose(a.pose, b.pose, easeOf((t - a.at) / span, a.ease))
    }
  }
  const last = keys.at(-1)
  if (last === undefined) return first.pose
  const wrapSpan = move.duration - last.at
  if (wrapSpan <= 1e-6) return first.pose
  return lerpPose(last.pose, first.pose, easeOf((t - last.at) / wrapSpan, last.ease))
}
