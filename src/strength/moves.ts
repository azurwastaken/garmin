// The exercises Garmin does not animate, drawn here as a line figure doing them, without imports
// (the browser draws them): a body of rigid segments in profile (or seen from above), its feet and
// hands set where they go (inverse kinematics) or its limbs at given angles, the poses of a
// movement at their seconds, eased between, looping; the chair, the wall, the step, the cable.
// Metres, y up, the floor at 0, the figure facing +x; angles in degrees, counter-clockwise from +x.

export type Vec = readonly [number, number]

// The body's segments (an adult of about 1.75 m)
export const BODY = {
  trunk: 0.5,
  neck: 0.07,
  head: 0.105,
  upperArm: 0.29,
  forearm: 0.27,
  thigh: 0.44,
  shin: 0.43,
  foot: 0.17,
  // Seen from above: half the shoulders' and the hips' width
  shoulders: 0.18,
  hips: 0.09,
} as const

// A limb: where its end goes (an ankle, a wrist) and the side its middle joint bends to (1: to
// the left of the line from its root to its end, -1: to the right), or its two segments' angles
export type Limb =
  | { readonly to: Vec; readonly bend: 1 | -1 }
  | { readonly angles: readonly [number, number] }

export interface Side {
  readonly arm: Limb
  readonly leg: Limb
  // The foot's angle (0: toes forward, flat)
  readonly foot: number
}

export interface Pose {
  readonly hip: Vec
  // From the hips to the shoulders: 90 standing
  readonly trunk: number
  readonly near: Side
  readonly far: Side
}

export type Prop =
  // A chair seen from its side: its backrest at x, its seat going one way from it
  | { readonly kind: 'chair'; readonly back: number; readonly seat: 1 | -1 }
  | { readonly kind: 'wall'; readonly x: number }
  | { readonly kind: 'step'; readonly from: number; readonly to: number; readonly height: number }
  // What holds the ankles of a Nordic curl
  | { readonly kind: 'pad'; readonly at: Vec }
  // A cable from its pulley to the hands
  | { readonly kind: 'cable'; readonly from: Vec }

export interface Move {
  // side: in profile, on the floor; above: seen from above, lying face down
  readonly view: 'side' | 'above'
  readonly props: ReadonlyArray<Prop>
  // The poses at their seconds, the first at 0; the loop starts again after the last
  readonly keys: ReadonlyArray<{ readonly at: number; readonly pose: Pose }>
}

const rad = (deg: number) => (deg * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI
export const dir = (angle: number): Vec => [Math.cos(rad(angle)), Math.sin(rad(angle))]
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]]
const scale = (v: Vec, k: number): Vec => [v[0] * k, v[1] * k]
const angleOf = (from: Vec, to: Vec) => deg(Math.atan2(to[1] - from[1], to[0] - from[0]))
const distance = (a: Vec, b: Vec) => Math.hypot(b[0] - a[0], b[1] - a[1])

// The two angles of a limb from `root` reaching for `to` (as far as it goes, straight past it)
export const reach = (root: Vec, to: Vec, upper: number, lower: number, bend: 1 | -1) => {
  const d = Math.min(
    Math.max(distance(root, to), Math.abs(upper - lower) + 1e-6),
    upper + lower - 1e-6
  )
  const base = angleOf(root, to)
  const inner = deg(Math.acos((upper * upper + d * d - lower * lower) / (2 * upper * d)))
  const first = base + bend * inner
  const joint = add(root, scale(dir(first), upper))
  return [first, angleOf(joint, add(root, scale(dir(base), d)))] as const
}

// A limb's two angles, solved when it reaches for a point
const anglesOf = (limb: Limb, root: Vec, upper: number, lower: number) =>
  'angles' in limb ? limb.angles : reach(root, limb.to, upper, lower, limb.bend)

export interface Segments {
  readonly shoulder: { readonly near: Vec; readonly far: Vec }
  readonly hip: { readonly near: Vec; readonly far: Vec }
  readonly head: Vec
  // Toward the face, for its mark
  readonly face: Vec
  readonly arms: { readonly near: ReadonlyArray<Vec>; readonly far: ReadonlyArray<Vec> }
  readonly legs: { readonly near: ReadonlyArray<Vec>; readonly far: ReadonlyArray<Vec> }
}

// Where each joint is: the trunk from the hips, then the limbs from their roots (seen from above,
// the near ones on the left of the trunk, the far ones on its right)
export const segmentsOf = (pose: Pose, view: Move['view']): Segments => {
  const up = dir(pose.trunk)
  const shoulderMid = add(pose.hip, scale(up, BODY.trunk))
  const left: Vec = [-up[1], up[0]]
  const apart = (point: Vec, half: number, side: 1 | -1): Vec =>
    view === 'above' ? add(point, scale(left, half * side)) : point
  const shoulder = {
    near: apart(shoulderMid, BODY.shoulders, 1),
    far: apart(shoulderMid, BODY.shoulders, -1),
  }
  const hip = { near: apart(pose.hip, BODY.hips, 1), far: apart(pose.hip, BODY.hips, -1) }
  const limb = (root: Vec, limbOf: Limb, upper: number, lower: number) => {
    const [a, b] = anglesOf(limbOf, root, upper, lower)
    const joint = add(root, scale(dir(a), upper))
    return [root, joint, add(joint, scale(dir(b), lower))] as const
  }
  const leg = (root: Vec, side: Side) => {
    const [a, b, c] = limb(root, side.leg, BODY.thigh, BODY.shin)
    return [a, b, c, add(c, scale(dir(side.foot), BODY.foot))]
  }
  return {
    shoulder,
    hip,
    head: add(shoulderMid, scale(up, BODY.neck + BODY.head)),
    face: [up[1], -up[0]],
    arms: {
      near: limb(shoulder.near, pose.near.arm, BODY.upperArm, BODY.forearm),
      far: limb(shoulder.far, pose.far.arm, BODY.upperArm, BODY.forearm),
    },
    legs: { near: leg(hip.near, pose.near), far: leg(hip.far, pose.far) },
  }
}

// --- Between two poses

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const lerpVec = (a: Vec, b: Vec, t: number): Vec => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)]
// The short way round
const lerpAngle = (a: number, b: number, t: number) =>
  a + (((((b - a) % 360) + 540) % 360) - 180) * t
const ease = (t: number) => t * t * (3 - 2 * t)

const lerpLimb = (
  a: Limb,
  b: Limb,
  t: number,
  roots: readonly [Vec, Vec],
  upper: number,
  lower: number
): Limb => {
  // Both reaching: the end slides between the two points (a foot stays planted)
  if ('to' in a && 'to' in b) return { to: lerpVec(a.to, b.to, t), bend: t < 0.5 ? a.bend : b.bend }
  const [a1, a2] = anglesOf(a, roots[0], upper, lower)
  const [b1, b2] = anglesOf(b, roots[1], upper, lower)
  return { angles: [lerpAngle(a1, b1, t), lerpAngle(a2, b2, t)] }
}

const between = (a: Pose, b: Pose, t: number, view: Move['view']): Pose => {
  const sa = segmentsOf(a, view)
  const sb = segmentsOf(b, view)
  const side = (key: 'near' | 'far'): Side => ({
    arm: lerpLimb(
      a[key].arm,
      b[key].arm,
      t,
      [sa.shoulder[key], sb.shoulder[key]],
      BODY.upperArm,
      BODY.forearm
    ),
    leg: lerpLimb(a[key].leg, b[key].leg, t, [sa.hip[key], sb.hip[key]], BODY.thigh, BODY.shin),
    foot: lerpAngle(a[key].foot, b[key].foot, t),
  })
  return {
    hip: lerpVec(a.hip, b.hip, t),
    trunk: lerpAngle(a.trunk, b.trunk, t),
    near: side('near'),
    far: side('far'),
  }
}

// The loop's length: its last pose's second
export const lengthOf = (move: Move) => move.keys.at(-1)?.at ?? 0

// The pose at `seconds` into the loop, eased between the two around it
export const poseAt = (move: Move, seconds: number): Pose => {
  const length = lengthOf(move)
  const t = length > 0 ? ((seconds % length) + length) % length : 0
  const next = move.keys.findIndex((key) => key.at > t)
  const after = move.keys[next === -1 ? move.keys.length - 1 : next]
  const before = move.keys[next <= 0 ? 0 : next - 1]
  if (before === undefined || after === undefined) throw new Error('a move without poses')
  if (after.at <= before.at) return after.pose
  return between(before.pose, after.pose, ease((t - before.at) / (after.at - before.at)), move.view)
}

// --- The moves

type SideOf = Partial<Side>
const side = (arm: Limb, leg: Limb, foot = 0): Side => ({ arm, leg, foot })
const to = (x: number, y: number, bend: 1 | -1): Limb => ({ to: [x, y], bend })
const angles = (a: number, b: number): Limb => ({ angles: [a, b] })

// Standing at x, its arms hanging, its knees soft
const standing = (
  x: number,
  patch: { near?: SideOf; far?: SideOf; hip?: Vec; trunk?: number } = {}
): Pose => ({
  hip: patch.hip ?? [x, 0.95],
  trunk: patch.trunk ?? 90,
  near: { ...side(to(x + 0.04, 0.9, -1), to(x + 0.03, 0.08, 1)), ...patch.near },
  far: { ...side(to(x - 0.02, 0.9, -1), to(x - 0.03, 0.08, 1)), ...patch.far },
})

// Dead bug: on the back, arms and knees up; an arm and the opposite leg reach out slowly
const DEAD_BUG_TABLE: Pose = {
  hip: [0.15, 0.11],
  trunk: 180,
  near: side(to(-0.33, 0.66, 1), to(0.58, 0.55, 1), 90),
  far: side(to(-0.37, 0.66, 1), to(0.56, 0.55, 1), 90),
}
const deadBugOut = (leg: 'near' | 'far'): Pose => {
  const arm = leg === 'near' ? 'far' : 'near'
  return {
    ...DEAD_BUG_TABLE,
    [leg]: { ...DEAD_BUG_TABLE[leg], leg: to(1.0, 0.18, 1), foot: 60 },
    [arm]: { ...DEAD_BUG_TABLE[arm], arm: to(-0.92, 0.17, 1) },
  }
}

// Nordic curl: kneeling, the ankles held, the body falls forward as one line as slowly as it can,
// the hands catch it, push back
const nordic = (theta: number, hands: 'chest' | 'floor'): Pose => {
  const knee: Vec = [0, 0.06]
  const hip = add(knee, scale(dir(theta), BODY.thigh))
  const shoulder = add(hip, scale(dir(theta), BODY.trunk))
  const arm = hands === 'chest' ? angles(theta - 190, theta - 60) : to(shoulder[0] + 0.1, 0.04, -1)
  return {
    hip,
    trunk: theta,
    near: side(arm, angles(theta + 180, 180), 180),
    far: side(arm, angles(theta + 180, 180), 180),
  }
}

// Pallof press: standing side-on to the pulley, the hands press out from the chest and come back
const pallof = (out: number): Pose =>
  standing(0, {
    hip: [0, 0.91],
    near: { arm: to(0.14 + out, 1.17, -1), leg: to(0.08, 0.08, 1) },
    far: { arm: to(0.12 + out, 1.15, -1), leg: to(-0.1, 0.08, 1) },
  })

// Step-down: standing on a step, the free heel lowers to the floor in front in 4 s
const stepDown = (low: boolean): Pose => ({
  hip: low ? [-0.09, 0.91] : [0, 1.15],
  trunk: low ? 74 : 88,
  near: side(low ? to(0.35, 1.08, -1) : to(0.1, 1.0, -1), to(0, 0.28, 1)),
  far: side(
    low ? to(0.38, 1.05, -1) : to(0.08, 1.02, -1),
    low ? to(0.21, 0.09, 1) : to(0.24, 0.36, 1),
    low ? 10 : -10
  ),
})

// Single-leg sit to stand: on one leg in front of the chair, sitting down on it in 4 s
const SIT: Pose = {
  hip: [-0.24, 0.53],
  trunk: 72,
  near: side(to(0.32, 0.92, -1), to(0.12, 0.08, 1)),
  far: side(to(0.3, 0.9, -1), to(0.62, 0.3, 1), 10),
}

// Chair dips: hands on the seat behind, the body lowers until the elbows are at 90°
const dip = (low: boolean): Pose => ({
  hip: low ? [-0.12, 0.3] : [-0.16, 0.53],
  trunk: low ? 86 : 90,
  near: side(to(-0.22, 0.47, -1), to(0.48, 0.08, 1)),
  far: side(to(-0.24, 0.47, -1), to(0.44, 0.08, 1)),
})

// Y-T-W, seen from above: lying face down, the arms draw a Y, a T, then a W
const PRONE: Pose = {
  hip: [-0.3, 0],
  trunk: 0,
  near: side(to(-0.36, 0.24, -1), to(-1.17, 0.11, 1), 0),
  far: side(to(-0.36, -0.24, 1), to(-1.17, -0.11, -1), 0),
}
const ytw = (letter: 'Y' | 'T' | 'W'): Pose => {
  const hands = { Y: [0.68, 0.48], T: [0.2, 0.74], W: [0.4, 0.4] } as const
  const [x, y] = hands[letter]
  return {
    ...PRONE,
    near: { ...PRONE.near, arm: to(x, y, 1) },
    far: { ...PRONE.far, arm: to(x, -y, -1) },
  }
}

// The standing quadriceps stretch: a hand on the chair's back, the other brings the heel up
const quad = (held: boolean): Pose =>
  standing(0, {
    near: held
      ? { arm: to(-0.17, 0.9, -1), leg: angles(-92, 112), foot: 200 }
      : { arm: to(0.04, 0.9, -1) },
    far: { arm: to(0.24, 0.9, 1) },
  })

// Leg swings: a hand on the chair's back, the near leg straight, swinging back and forth
const swing = (angle: number): Pose =>
  standing(0, {
    near: { leg: angles(angle, angle), foot: angle + 90 },
    far: { arm: to(0.24, 0.9, 1) },
  })

// Calf stretch at the wall: hands on it, the front knee bends, the back heel stays down
const calfWall = (held: boolean): Pose =>
  held
    ? {
        hip: [0.06, 0.88],
        trunk: 70,
        near: side(to(0.6, 1.3, -1), to(0.36, 0.08, 1)),
        far: side(to(0.6, 1.25, -1), to(-0.46, 0.08, 1), -5),
      }
    : standing(0, { near: { arm: to(0.6, 1.3, -1) }, far: { arm: to(0.6, 1.25, -1) } })

// Marching on the spot, knees high, the opposite arm forward
const march = (up: 'near' | 'far' | null): Pose => {
  const lifted = (key: 'near' | 'far') => up === key
  return standing(0, {
    near: {
      leg: lifted('near') ? angles(0, -95) : to(0.03, 0.08, 1),
      arm: lifted('far') ? angles(-60, 20) : angles(-115, -80),
      foot: lifted('near') ? -15 : 0,
    },
    far: {
      leg: lifted('far') ? angles(0, -95) : to(-0.03, 0.08, 1),
      arm: lifted('near') ? angles(-60, 20) : angles(-115, -80),
      foot: lifted('far') ? -15 : 0,
    },
  })
}

// The chair's seat depth and height, its backrest's top
export const CHAIR = { depth: 0.42, seat: 0.45, back: 0.9 } as const
// A chair behind the figure, its seat's front edge at x
const chairBehind = (x: number): Prop => ({ kind: 'chair', back: x - CHAIR.depth, seat: 1 })
// A chair in front, its backrest at x for a hand to hold
const chairToHold = (x: number): Prop => ({ kind: 'chair', back: x, seat: 1 })

export const MOVES = {
  dead_bug: {
    view: 'side',
    props: [],
    keys: [
      { at: 0, pose: DEAD_BUG_TABLE },
      { at: 2, pose: deadBugOut('near') },
      { at: 3, pose: deadBugOut('near') },
      { at: 5, pose: DEAD_BUG_TABLE },
      { at: 7, pose: deadBugOut('far') },
      { at: 8, pose: deadBugOut('far') },
      { at: 10, pose: DEAD_BUG_TABLE },
    ],
  },
  nordic_curl: {
    view: 'side',
    props: [{ kind: 'pad', at: [-0.4, 0.13] }],
    keys: [
      { at: 0, pose: nordic(90, 'chest') },
      { at: 4.5, pose: nordic(32, 'chest') },
      { at: 5.2, pose: nordic(24, 'floor') },
      { at: 6.4, pose: nordic(60, 'chest') },
      { at: 7.4, pose: nordic(90, 'chest') },
    ],
  },
  pallof_press: {
    view: 'side',
    props: [{ kind: 'cable', from: [-0.7, 1.16] }],
    keys: [
      { at: 0, pose: pallof(0) },
      { at: 1, pose: pallof(0.42) },
      { at: 3, pose: pallof(0.42) },
      { at: 4, pose: pallof(0) },
    ],
  },
  step_down: {
    view: 'side',
    props: [{ kind: 'step', from: -0.4, to: 0.1, height: 0.2 }],
    keys: [
      { at: 0, pose: stepDown(false) },
      { at: 4, pose: stepDown(true) },
      { at: 5, pose: stepDown(false) },
      { at: 5.6, pose: stepDown(false) },
    ],
  },
  single_leg_sit: {
    view: 'side',
    props: [chairBehind(-0.1)],
    keys: [
      {
        at: 0,
        pose: standing(0.12, {
          hip: [0.1, 0.95],
          near: { arm: to(0.3, 0.98, -1), leg: to(0.12, 0.08, 1) },
          far: { arm: to(0.28, 0.96, -1), leg: to(0.42, 0.36, 1), foot: 10 },
        }),
      },
      { at: 4, pose: SIT },
      { at: 4.6, pose: { ...SIT, far: { ...SIT.far, leg: to(0.08, 0.08, 1), foot: 0 } } },
      {
        at: 5.8,
        pose: standing(0.1, { far: { leg: to(0.08, 0.08, 1) }, near: { leg: to(0.12, 0.08, 1) } }),
      },
      {
        at: 6.6,
        pose: standing(0.12, {
          hip: [0.1, 0.95],
          near: { arm: to(0.3, 0.98, -1), leg: to(0.12, 0.08, 1) },
          far: { arm: to(0.28, 0.96, -1), leg: to(0.42, 0.36, 1), foot: 10 },
        }),
      },
    ],
  },
  chair_dips: {
    view: 'side',
    props: [chairBehind(-0.2)],
    keys: [
      { at: 0, pose: dip(false) },
      { at: 2, pose: dip(true) },
      { at: 3, pose: dip(false) },
      { at: 3.5, pose: dip(false) },
    ],
  },
  prone_ytw: {
    view: 'above',
    props: [],
    keys: [
      { at: 0, pose: PRONE },
      { at: 1, pose: ytw('Y') },
      { at: 3, pose: ytw('Y') },
      { at: 4, pose: ytw('T') },
      { at: 6, pose: ytw('T') },
      { at: 7, pose: ytw('W') },
      { at: 9, pose: ytw('W') },
      { at: 10, pose: PRONE },
    ],
  },
  quad_stretch: {
    view: 'side',
    props: [chairToHold(0.24)],
    keys: [
      { at: 0, pose: quad(false) },
      { at: 1.5, pose: quad(true) },
      { at: 6, pose: quad(true) },
      { at: 7.5, pose: quad(false) },
    ],
  },
  leg_swings: {
    view: 'side',
    props: [chairToHold(0.24)],
    keys: [
      { at: 0, pose: swing(-125) },
      { at: 0.9, pose: swing(-45) },
      { at: 1.8, pose: swing(-125) },
    ],
  },
  calf_wall: {
    view: 'side',
    props: [{ kind: 'wall', x: 0.62 }],
    keys: [
      { at: 0, pose: calfWall(false) },
      { at: 1.5, pose: calfWall(true) },
      { at: 6, pose: calfWall(true) },
      { at: 7.5, pose: calfWall(false) },
    ],
  },
  march: {
    view: 'side',
    props: [],
    keys: [
      { at: 0, pose: march(null) },
      { at: 0.5, pose: march('near') },
      { at: 1, pose: march(null) },
      { at: 1.5, pose: march('far') },
      { at: 2, pose: march(null) },
    ],
  },
} as const satisfies Record<string, Move>

export type MoveId = keyof typeof MOVES
export const isMove = (id: string): id is MoveId => Object.hasOwn(MOVES, id)
