import {
  breath,
  clamp01,
  type LimbTarget,
  mix,
  mixV3,
  type Pose3D,
  repCurve,
  smooth5,
  type StudioMove,
  type V3,
} from './studio-types.ts'

// All 35 bespoke 60 fps analytic biomechanical 3D exercises for the Garmin-twin studio mannequin.
// Native coordinates (metres): +X left, +Y up (floor y = 0, standing hip y = 0.927, flat ankle
// y = 0.071), +Z forward. Every exercise uses true circular/parabolic/elliptical arcs, exact
// contact pinning (floor, chair, step, wall, elbow-pinned planks, shoulder-pinned bridges,
// knee-pinned Nordic curl), asymmetric athletic tempo envelopes, and subtle living breathing.

const DEG = Math.PI / 180

const flatFoot = (x: number, z: number, y = 0.071, yawDeg = 0): LimbTarget => {
  const rad = yawDeg * DEG
  return {
    to: [x, y, z],
    footForward: [Math.sin(rad), 0, Math.cos(rad)],
    footUp: [0, 1, 0],
  }
}

// pitchDeg > 0 tips toes DOWN (plantarflexion), pitchDeg < 0 lifts toes UP (dorsiflexion)
const pitchedFoot = (
  x: number,
  y: number,
  z: number,
  pitchDeg: number,
  yawDeg = 0,
  pole?: V3
): LimbTarget => {
  const p = pitchDeg * DEG
  const yw = yawDeg * DEG
  const cp = Math.cos(p)
  const sp = Math.sin(p)
  return {
    to: [x, y, z],
    ...(pole === undefined ? {} : { pole }),
    footForward: [Math.sin(yw) * cp, -sp, Math.cos(yw) * cp],
    footUp: [Math.sin(yw) * sp, cp, Math.cos(yw) * sp],
  }
}

const hand = (
  to: V3,
  style: LimbTarget['hand'] = 'relaxed',
  pole?: V3,
  palmDir?: V3,
  elbow?: V3
): LimbTarget => ({
  to,
  hand: style,
  ...(pole === undefined ? {} : { pole }),
  ...(palmDir === undefined ? {} : { palmDir }),
  ...(elbow === undefined ? {} : { elbow }),
})

// Shoulder-blade-anchored supine glute bridge geometry:
// Upper back stays planted flat on the mat at (0, 0.11, -0.45) while pelvis arcs up cleanly.
const bridgeBody = (lift: number): { pelvis: V3; pelvisRot: V3; spine: V3; head: V3 } => {
  const theta = lift * 27 * DEG // 0° flat -> 27° straight-line hip extension
  const L = 0.44
  return {
    pelvis: [0, 0.11 + L * Math.sin(theta), -0.44 + L * Math.cos(theta)],
    pelvisRot: [-(90 + theta / DEG), 0, 0],
    // Gentle cervical/upper-thoracic ease so shoulders & head stay resting flat on mat
    spine: [(theta / DEG) * 0.28, 0, 0],
    head: [4 + (theta / DEG) * 0.72, 0, 0],
  }
}

// Exact forearm side-plank geometry with right elbow glued squarely under right shoulder on mat
const forearmSidePlank = (
  pelvisY: number,
  rollDeg: number,
  pelvisX: number,
  elbowX: number,
  breathe: number,
  legL: LimbTarget,
  legR: LimbTarget
): Pose3D => ({
  pelvis: [pelvisX, pelvisY + breathe * 0.008, 0],
  pelvisRot: [0, 0, rollDeg],
  spine: [0, 0, -2 + breathe * 0.8],
  head: [0, 0, -4],
  legL,
  legR,
  // Right elbow strictly pinned flat on top of mat directly below right shoulder; forearm forward +Z
  armR: hand([elbowX, 0.052, 0.27], 'flat', [-0.1, -1, -0.5], [0, -1, 0], [elbowX, 0.052, 0.01]),
  // Top left hand resting naturally on left hip
  armL: hand([pelvisX - 0.02, pelvisY + 0.14 + breathe * 0.008, 0.06], 'relaxed', [-0.3, 1, -0.35]),
})

export const STUDIO_MOVES = {
  // 1. Bulgarian split squat, rear foot on chair (slow 3s eccentric, brief bottom pause, strong drive)
  bulgarian_chair: {
    duration: 4.4,
    focus: [0, 0.74, 0.0],
    radius: 0.92,
    defaultView: { azimuth: 64, elevation: 12 },
    props: [{ kind: 'chair', at: [0, 0, -0.62], facing: 0 }],
    evalPose: (u) => {
      const p = repCurve(u, 0.54, 0.66, 0.92)
      const b = breath(u)
      // Curved descent path: hips drop slightly back then down over mid-foot
      const hipY = mix(0.9, 0.54, p)
      const hipZ = mix(0.16, 0.07, p) - 0.025 * Math.sin(p * Math.PI)
      return {
        pelvis: [0.02 * p, hipY, hipZ],
        pelvisRot: [mix(9, 19, p), 0, 0],
        spine: [mix(2, 5, p) + b * 0.6, 0, 0],
        head: [mix(-4, -14, p), 0, 0],
        legL: flatFoot(0.13, 0.37, 0.071, 5),
        legR: {
          to: [-0.12, 0.5, -0.4],
          pole: [-0.14, -0.45, 0.88],
          footForward: [0, -0.62, -0.78],
          footUp: [0, 0.78, -0.62],
        },
        // Natural athletic counterbalance arms rising slightly forward during descent
        armL: hand(
          [mix(0.24, 0.22, p), mix(0.94, 0.78, p), mix(0.18, 0.4, p)],
          'relaxed',
          [0.45, -0.15, -0.88]
        ),
        armR: hand(
          [mix(-0.24, -0.22, p), mix(0.94, 0.78, p), mix(0.18, 0.4, p)],
          'relaxed',
          [-0.45, -0.15, -0.88]
        ),
      }
    },
  },

  // 2. Eccentric single-leg step-down off 20 cm step (controlled 4s descent, gentle heel tap)
  step_down: {
    duration: 4.4,
    focus: [0, 0.9, 0.06],
    radius: 0.96,
    defaultView: { azimuth: 54, elevation: 12 },
    props: [{ kind: 'step', at: [0, 0, -0.06], width: 0.74, depth: 0.38, height: 0.2 }],
    evalPose: (u) => {
      const p = repCurve(u, 0.62, 0.7, 0.92)
      const shift = smooth5(clamp01(u / 0.14)) * (1 - smooth5(clamp01((u - 0.88) / 0.12)))
      return {
        pelvis: [mix(0.02, 0.055, shift), mix(1.11, 0.87, p), mix(-0.02, -0.1, p)],
        pelvisRot: [mix(4, 18, p), 0, -2 * p],
        spine: [mix(1, 5, p), 0, 2 * p],
        head: [mix(3, -8, p), 0, 0],
        legL: flatFoot(0.11, 0.02, 0.271, 4),
        legR: pitchedFoot(-0.14, mix(0.32, 0.085, p), mix(0.15, 0.3, p), mix(-16, -32, p)),
        armL: hand([mix(0.28, 0.25, p), mix(1.08, 1.04, p), mix(0.14, 0.44, p)], 'open'),
        armR: hand([mix(-0.28, -0.25, p), mix(1.08, 1.04, p), mix(0.14, 0.44, p)], 'open'),
      }
    },
  },

  // 3. Single-leg eccentric squat to chair (slow 4s sit on one leg, stand smoothly back up)
  single_leg_sit: {
    duration: 4.5,
    focus: [0, 0.74, 0.04],
    radius: 0.92,
    defaultView: { azimuth: 60, elevation: 12 },
    props: [{ kind: 'chair', at: [0, 0, -0.34], facing: 0 }],
    evalPose: (u) => {
      const p = repCurve(u, 0.6, 0.7, 0.92)
      // Curved hip trajectory backward onto seat
      const hipZ = mix(0.18, -0.2, p) - 0.03 * Math.sin(p * Math.PI)
      const hipY = mix(0.91, 0.54, p)
      return {
        pelvis: [0.03 * p, hipY, hipZ],
        pelvisRot: [mix(5, 22, p), 0, 0],
        spine: [mix(2, 6, p), 0, 0],
        head: [mix(0, -14, p), 0, 0],
        legL: flatFoot(0.11, 0.22, 0.071, 5),
        legR: pitchedFoot(
          -0.13,
          mix(0.18, 0.27, p) + 0.03 * Math.sin(p * Math.PI),
          mix(0.42, 0.56, p),
          -14
        ),
        armL: hand([mix(0.24, 0.2, p), mix(0.96, 0.84, p), mix(0.34, 0.5, p)], 'open'),
        armR: hand([mix(-0.24, -0.2, p), mix(0.96, 0.84, p), mix(0.34, 0.5, p)], 'open'),
      }
    },
  },

  // 4. Single-leg Romanian deadlift holding chair backrest (true circular hip-hinge pendulum!)
  single_leg_rdl: {
    duration: 4.2,
    focus: [0, 0.82, 0.0],
    radius: 0.96,
    defaultView: { azimuth: 72, elevation: 12 },
    props: [{ kind: 'chair', at: [-0.46, 0, 0.44], facing: 180 }],
    evalPose: (u) => {
      const p = repCurve(u, 0.54, 0.66, 0.92)
      const hingeDeg = mix(4, 72, p)
      const hingeRad = hingeDeg * DEG
      // Standing hip shifts smoothly back over heel as torso tips forward
      const hipY = mix(0.92, 0.86, p)
      const hipZ = mix(0.0, -0.09, p)
      // Rear leg stays strictly collinear with the tilting pelvis (true seesaw line!)
      const legLen = 0.85
      const rAnkleY = hipY - legLen * Math.cos(hingeRad)
      const rAnkleZ = hipZ - legLen * Math.sin(hingeRad)
      // Free left arm hangs naturally plumb-vertical beneath the left shoulder
      const shZ = hipZ + 0.44 * Math.sin(hingeRad)
      const shY = hipY + 0.44 * Math.cos(hingeRad)
      return {
        pelvis: [0.02, hipY, hipZ],
        pelvisRot: [hingeDeg, 0, 0],
        spine: [2, 0, 0],
        head: [-hingeDeg * 0.22, 0, 0],
        legL: flatFoot(0.1, 0.0, 0.071, 4),
        legR: {
          to: [-0.11, Math.max(0.12, rAnkleY), rAnkleZ],
          pole: [0, -Math.sin(hingeRad), Math.cos(hingeRad)],
          footForward: [0, -Math.sin(hingeRad), Math.cos(hingeRad)],
          footUp: [0, Math.cos(hingeRad), Math.sin(hingeRad)],
        },
        armL: hand([0.19, Math.max(0.24, shY - 0.5), shZ + 0.02], 'relaxed', [0.25, 0.2, -0.9]),
        armR: hand([-0.34, 0.9, 0.24], 'flat', [-0.6, 0.25, -0.65], [0, -1, 0]),
      }
    },
  },

  // 5. Single-leg calf raise on step with Garmin cobalt-blue dumbbell (full heel drop -> high peak)
  calf_step: {
    duration: 4.2,
    focus: [0, 0.98, 0.02],
    radius: 0.96,
    defaultView: { azimuth: 68, elevation: 11 },
    props: [
      { kind: 'step', at: [0, 0, -0.08], width: 0.7, depth: 0.36, height: 0.18 },
      { kind: 'dumbbell', hand: 'L' },
    ],
    evalPose: (u) => {
      // Eccentric heel drop (0) -> strong rise to peak (1) -> isometric squeeze -> slow 3s drop
      const p = repCurve(u, 0.34, 0.48, 0.92)
      const rise = p * 0.145
      return {
        pelvis: [0.03, 1.045 + rise, 0.02 + p * 0.025],
        pelvisRot: [mix(3, 1, p), 0, 0],
        spine: [0, 0, 0],
        head: [0, 0, 0],
        legL: pitchedFoot(0.1, 0.205 + rise, 0.06 + p * 0.025, mix(-20, 44, p)),
        legR: {
          to: [-0.12, 0.4 + rise, -0.2],
          pole: [-0.15, 0, 1],
          footForward: [0, -0.7, 0.7],
          footUp: [0, 0.7, 0.7],
        },
        armL: hand([0.27, 0.94 + rise, 0.04 + p * 0.02], 'grip'),
        armR: hand([-0.24, 1.07 + rise, 0.08], 'relaxed', [-0.5, 0, -0.85]),
      }
    },
  },

  // 6. Single-leg standing calf raise at home (hands on chair backrest)
  calf_single: {
    duration: 4.0,
    focus: [0, 0.9, 0.12],
    radius: 0.94,
    defaultView: { azimuth: 72, elevation: 11 },
    props: [{ kind: 'chair', at: [0, 0, 0.58], facing: 0 }],
    evalPose: (u) => {
      const p = repCurve(u, 0.36, 0.5, 0.92)
      const rise = p * 0.115
      return {
        pelvis: [0.02, 0.92 + rise, -0.02 + p * 0.02],
        pelvisRot: [4, 0, 0],
        spine: [0, 0, 0],
        head: [4, 0, 0],
        legL: pitchedFoot(0.1, 0.071 + rise, 0.0 + p * 0.02, mix(0, 44, p)),
        legR: {
          to: [-0.12, 0.34 + rise, -0.24],
          pole: [-0.15, 0, 1],
          footForward: [0, -0.7, 0.7],
          footUp: [0, 0.7, 0.7],
        },
        armL: hand([0.16, 0.9, 0.38], 'flat', [0.35, -0.3, -0.85], [0, -1, 0]),
        armR: hand([-0.16, 0.9, 0.38], 'flat', [-0.35, -0.3, -0.85], [0, -1, 0]),
      }
    },
  },

  // 7. Seated bent-knee calf raise (soleus machine, smooth ankle dorsiflexion -> plantarflexion)
  calf_seated: {
    duration: 3.8,
    focus: [0, 0.68, 0.16],
    radius: 0.88,
    defaultView: { azimuth: 66, elevation: 13 },
    props: [{ kind: 'calf_machine', at: [0, 0, 0] }],
    evalPose: (u) => {
      const p = repCurve(u, 0.36, 0.5, 0.92)
      const rise = p * 0.115
      return {
        pelvis: [0, 0.54, -0.05],
        pelvisRot: [4, 0, 0],
        spine: [breath(u) * 0.8, 0, 0],
        head: [6, 0, 0],
        legL: pitchedFoot(0.13, 0.115 + rise, 0.4 + p * 0.02, mix(-20, 38, p)),
        legR: pitchedFoot(-0.13, 0.115 + rise, 0.4 + p * 0.02, mix(-20, 38, p)),
        armL: hand([0.2, 0.67 + rise, 0.3], 'grip', [0.4, -0.4, -0.8]),
        armR: hand([-0.2, 0.67 + rise, 0.3], 'grip', [-0.4, -0.4, -0.8]),
      }
    },
  },

  // 8. Standing single-leg bent-knee soleus calf raise (knee holds ~35° flexion throughout)
  calf_bent: {
    duration: 4.0,
    focus: [0, 0.85, 0.12],
    radius: 0.92,
    defaultView: { azimuth: 72, elevation: 11 },
    props: [{ kind: 'chair', at: [0, 0, 0.6], facing: 0 }],
    evalPose: (u) => {
      const p = repCurve(u, 0.36, 0.5, 0.92)
      const rise = p * 0.105
      return {
        pelvis: [0.02, 0.82 + rise, -0.04 + p * 0.02],
        pelvisRot: [8, 0, 0],
        spine: [2, 0, 0],
        head: [4, 0, 0],
        legL: pitchedFoot(0.1, 0.071 + rise, 0.02 + p * 0.02, mix(0, 42, p)),
        legR: {
          to: [-0.12, 0.32 + rise, -0.24],
          pole: [-0.15, 0, 1],
          footForward: [0, -0.7, 0.7],
          footUp: [0, 0.7, 0.7],
        },
        armL: hand([0.16, 0.9, 0.4], 'flat', [0.35, -0.3, -0.85], [0, -1, 0]),
        armR: hand([-0.16, 0.9, 0.4], 'flat', [-0.35, -0.3, -0.85], [0, -1, 0]),
      }
    },
  },

  // 9. Dead bug — curved alternating arm-sweep & leg-extension arcs, lumbar glued to mat
  dead_bug: {
    duration: 5.2,
    focus: [0, 0.32, 0],
    radius: 0.95,
    defaultView: { azimuth: 56, elevation: 22 },
    props: [{ kind: 'mat', at: [0, 0, 0] }],
    evalPose: (u) => {
      // Half 1: right leg + left arm extend; Half 2: left leg + right arm extend
      const p1 = u < 0.5 ? repCurve(u * 2, 0.42, 0.56, 0.92) : 0
      const p2 = u >= 0.5 ? repCurve((u - 0.5) * 2, 0.42, 0.56, 0.92) : 0

      // Circular shoulder sweep arc for extended arm (shoulder at y=0.14, z=-0.42, armLen=0.52)
      const armArc = (sideSign: 1 | -1, ext: number): LimbTarget => {
        const ang = ext * 84 * DEG // 0° straight up -> 84° overhead just above mat
        return hand(
          [sideSign * 0.19, 0.14 + 0.52 * Math.cos(ang), -0.4 - 0.52 * Math.sin(ang)],
          'open',
          [sideSign * 0.2, -Math.sin(ang), Math.cos(ang)]
        )
      }
      // Smooth curved leg extension from 90° tabletop to low hover above mat
      const legExt = (sideSign: 1 | -1, ext: number): LimbTarget => ({
        to: [
          sideSign * 0.13,
          mix(0.52, 0.15, ext) + 0.04 * Math.sin(ext * Math.PI),
          mix(0.46, 0.89, ext),
        ],
        pole: [sideSign * 0.05, 1, 0],
        footForward: [0, mix(0.96, 0.72, ext), mix(0.25, 0.69, ext)],
        footUp: [0, mix(-0.25, -0.69, ext), mix(0.96, 0.72, ext)],
      })
      return {
        pelvis: [0, 0.11, 0.04],
        pelvisRot: [-90, 0, 0],
        spine: [5 + 1.5 * (p1 + p2), 0, 0],
        head: [8, 0, 0],
        legL: legExt(1, p2),
        legR: legExt(-1, p1),
        armL: armArc(1, p1),
        armR: armArc(-1, p2),
      }
    },
  },

  // 10. Forearm side plank with top-leg abduction (elbow cleanly on top of mat, circular hip abduction)
  side_plank_abduction: {
    duration: 3.4,
    focus: [0.06, 0.38, 0],
    radius: 0.94,
    defaultView: { azimuth: 16, elevation: 14 },
    props: [{ kind: 'mat', at: [0.06, 0, 0], yaw: 90 }],
    evalPose: (u) => {
      const p = repCurve(u, 0.38, 0.52, 0.92)
      const abd = p * 34 * DEG // true circular abduction around left hip!
      const L = 0.84
      return forearmSidePlank(
        0.36,
        74,
        0.0,
        -0.46,
        breath(u),
        {
          to: [0.0 + L * Math.cos(abd - 0.16), 0.36 + L * Math.sin(abd - 0.16) + 0.04, 0],
          pole: [0, 0, 1],
          footForward: [0, 0, 1],
          footUp: [-Math.cos(abd), Math.sin(abd), 0],
        },
        {
          to: [0.83, 0.08, 0],
          pole: [0, 0, 1],
          footForward: [0, 0, 1],
          footUp: [-0.96, 0.28, 0],
        }
      )
    },
  },

  // 11. Copenhagen plank (right elbow cleanly on top of mat, top leg on chair, bottom leg lifting freely)
  copenhagen: {
    duration: 3.8,
    focus: [0.08, 0.42, 0],
    radius: 0.96,
    defaultView: { azimuth: 16, elevation: 14 },
    props: [
      { kind: 'mat', at: [-0.34, 0, 0], length: 1.15, width: 0.72, yaw: 90 },
      { kind: 'chair', at: [0.64, 0, 0], facing: -90 },
    ],
    evalPose: (u) => {
      const p = repCurve(u, 0.42, 0.56, 0.9)
      return forearmSidePlank(
        0.47,
        89,
        -0.08,
        -0.54,
        breath(u),
        {
          to: [0.68, 0.5, 0.0],
          pole: [0, 0, 1],
          footForward: [0, 0, 1],
          footUp: [-1, 0, 0],
        },
        {
          to: [mix(0.56, 0.64, p), mix(0.18, 0.36, p), 0.04],
          pole: [0, 0, 1],
          footForward: [0, 0, 1],
          footUp: [-1, 0, 0],
        }
      )
    },
  },

  // 12. Single-leg glute bridge with heel on chair (shoulders anchored flat on mat!)
  bridge_chair: {
    duration: 3.8,
    focus: [0, 0.42, 0.12],
    radius: 0.98,
    defaultView: { azimuth: 68, elevation: 14 },
    props: [
      { kind: 'mat', at: [0, 0, -0.18], length: 1.35 },
      { kind: 'chair', at: [0, 0, 0.86], facing: 180 },
    ],
    evalPose: (u) => {
      const p = repCurve(u, 0.34, 0.52, 0.9)
      const body = bridgeBody(p)
      return {
        ...body,
        legL: {
          to: [0.12, 0.51, 0.72],
          pole: [0.05, 1, 0],
          footForward: [0, 0.96, 0.25],
          footUp: [0, -0.25, 0.96],
        },
        legR: {
          to: [-0.12, body.pelvis[1] + 0.84, body.pelvis[2] + 0.14],
          pole: [-0.05, 0.15, 1],
          footForward: [0, 0.15, 0.98],
          footUp: [0, 0.98, -0.15],
        },
        armL: hand([0.28, 0.045, 0.02], 'flat', [0.5, 0, -0.8], [0, -1, 0]),
        armR: hand([-0.28, 0.045, 0.02], 'flat', [-0.5, 0, -0.8], [0, -1, 0]),
      }
    },
  },

  // 13. Eccentric Nordic hamstring curl (TRUE circular knee-pivot arc + soft hand catch!)
  nordic_curl: {
    duration: 4.8,
    focus: [0, 0.52, 0.02],
    radius: 0.92,
    defaultView: { azimuth: 76, elevation: 12 },
    props: [
      { kind: 'mat', at: [0, 0, 0.04], length: 1.55 },
      { kind: 'pad', at: [0, 0.14, -0.66] },
    ],
    evalPose: (u) => {
      // 0..0.64: slow controlled eccentric fall (4° -> 72°); 0.64..0.76: hand catch; 0.76..0.96: push back up
      let thetaDeg: number
      let catchW = 0
      if (u < 0.64) {
        const s = smooth5(u / 0.64)
        thetaDeg = mix(4, 72, s)
        catchW = smooth5(clamp01((u - 0.48) / 0.16))
      } else if (u < 0.74) {
        thetaDeg = 72
        catchW = 1
      } else {
        const s = smooth5(clamp01((u - 0.74) / 0.22))
        thetaDeg = mix(72, 4, s)
        catchW = 1 - smooth5(clamp01((u - 0.74) / 0.14))
      }
      const rad = thetaDeg * DEG
      const kneeY = 0.065
      const kneeZ = -0.22
      const L_thigh = 0.42
      const pelvisY = kneeY + L_thigh * Math.cos(rad)
      const pelvisZ = kneeZ + L_thigh * Math.sin(rad)
      // Shoulders track cleanly along the straight torso
      const shY = pelvisY + 0.44 * Math.cos(rad)
      const shZ = pelvisZ + 0.44 * Math.sin(rad)
      // Hands stay ready in front of chest, then reach out smoothly to catch flat on the mat
      const readyY = shY - 0.14
      const readyZ = shZ + 0.26
      const handY = mix(readyY, 0.04, catchW)
      const handZ = mix(readyZ, shZ + 0.18, catchW)
      return {
        pelvis: [0, pelvisY, pelvisZ],
        pelvisRot: [thetaDeg, 0, 0],
        spine: [2, 0, 0],
        head: [-thetaDeg * 0.25, 0, 0],
        legL: {
          to: [0.13, 0.08, -0.64],
          pole: [0.05, 0, 1],
          footForward: [0, -0.96, -0.25],
          footUp: [0, 0.25, -0.96],
        },
        legR: {
          to: [-0.13, 0.08, -0.64],
          pole: [-0.05, 0, 1],
          footForward: [0, -0.96, -0.25],
          footUp: [0, 0.25, -0.96],
        },
        armL: hand(
          [0.24, handY, handZ],
          catchW > 0.6 ? 'flat' : 'open',
          [0.45, mix(-0.3, 0.55, catchW), -0.75],
          catchW > 0.6 ? [0, -1, 0] : undefined
        ),
        armR: hand(
          [-0.24, handY, handZ],
          catchW > 0.6 ? 'flat' : 'open',
          [-0.45, mix(-0.3, 0.55, catchW), -0.75],
          catchW > 0.6 ? [0, -1, 0] : undefined
        ),
      }
    },
  },

  // 14. Eccentric hamstring bridge (up on 2 heels -> lift right leg -> slow 4s descent on left leg)
  hamstring_bridge: {
    duration: 5.2,
    focus: [0, 0.4, 0.12],
    radius: 0.98,
    defaultView: { azimuth: 68, elevation: 14 },
    props: [
      { kind: 'mat', at: [0, 0, -0.18], length: 1.35 },
      { kind: 'chair', at: [0, 0, 0.86], facing: 180 },
    ],
    evalPose: (u) => {
      // 0..0.22: lift on 2 legs; 0.22..0.34: lift right leg; 0.34..0.82: slow 1-leg eccentric down; 0.82..1: replace heel
      let lift = 0
      let legUp = 0
      if (u < 0.22) {
        lift = smooth5(u / 0.22)
      } else if (u < 0.34) {
        lift = 1
        legUp = smooth5((u - 0.22) / 0.12)
      } else if (u < 0.82) {
        lift = 1 - smooth5((u - 0.34) / 0.48)
        legUp = 1
      } else {
        lift = 0
        legUp = 1 - smooth5((u - 0.82) / 0.18)
      }
      const body = bridgeBody(lift)
      const heelL: LimbTarget = {
        to: [0.12, 0.51, 0.72],
        pole: [0.05, 1, 0],
        footForward: [0, 0.96, 0.25],
        footUp: [0, -0.25, 0.96],
      }
      const heelRPos: V3 = [-0.12, 0.51, 0.72]
      const liftedRPos: V3 = [-0.12, body.pelvis[1] + 0.82, body.pelvis[2] + 0.22]
      return {
        ...body,
        legL: heelL,
        legR: {
          to: mixV3(heelRPos, liftedRPos, legUp),
          pole: [-0.05, mix(1, 0.25, legUp), mix(0, 0.96, legUp)],
          footForward: [0, mix(0.96, 0.25, legUp), mix(0.25, 0.96, legUp)],
          footUp: [0, mix(-0.25, 0.96, legUp), mix(0.96, -0.25, legUp)],
        },
        armL: hand([0.28, 0.045, 0.02], 'flat', [0.5, 0, -0.8], [0, -1, 0]),
        armR: hand([-0.28, 0.045, 0.02], 'flat', [-0.5, 0, -0.8], [0, -1, 0]),
      }
    },
  },

  // 15. Pallof press — athletic semi-squat stance, crisp press out, rock-steady 2s anti-rotation hold
  pallof_press: {
    duration: 4.0,
    focus: [-0.12, 0.92, 0.12],
    radius: 0.96,
    defaultView: { azimuth: 32, elevation: 12 },
    props: [{ kind: 'cable', anchor: [-1.05, 1.15, 0.24] }],
    evalPose: (u) => {
      const p = repCurve(u, 0.28, 0.68, 0.92)
      const b = breath(u)
      return {
        pelvis: [0, 0.84 + b * 0.005, 0],
        pelvisRot: [8, 0, 0],
        spine: [b * 0.6, 0, 0],
        head: [-4, 0, 0],
        legL: flatFoot(0.22, 0.02, 0.071, 10),
        legR: flatFoot(-0.22, 0.02, 0.071, -10),
        armL: hand([mix(0.04, 0.03, p), 1.15, mix(0.21, 0.64, p)], 'grip', [0.82, -0.3, -0.45]),
        armR: hand([mix(-0.04, -0.03, p), 1.15, mix(0.21, 0.64, p)], 'grip', [-0.82, -0.3, -0.45]),
      }
    },
  },

  // 16. Plank shoulder taps — subtle pre-lift weight shift onto supporting hand, clean chest tap arc
  shoulder_taps: {
    duration: 3.8,
    focus: [0, 0.36, -0.08],
    radius: 0.95,
    defaultView: { azimuth: 36, elevation: 18 },
    props: [{ kind: 'mat', at: [0, 0, -0.1] }],
    evalPose: (u) => {
      const tapR = u < 0.5 ? repCurve(u * 2, 0.38, 0.52, 0.9) : 0
      const tapL = u >= 0.5 ? repCurve((u - 0.5) * 2, 0.38, 0.52, 0.9) : 0
      // Subtle athletic weight transfer (+X left when right hand lifts, -X right when left lifts)
      const shiftX = (tapR - tapL) * 0.032
      const restL: V3 = [0.2, 0.05, 0.36]
      const restR: V3 = [-0.2, 0.05, 0.36]
      // Curved arc up to opposite shoulder
      const tapRPos: V3 = [
        mix(-0.2, 0.16, tapR),
        mix(0.05, 0.56, tapR) + 0.05 * Math.sin(tapR * Math.PI),
        mix(0.36, 0.32, tapR),
      ]
      const tapLPos: V3 = [
        mix(0.2, -0.16, tapL),
        mix(0.05, 0.56, tapL) + 0.05 * Math.sin(tapL * Math.PI),
        mix(0.36, 0.32, tapL),
      ]
      return {
        pelvis: [shiftX, 0.44, -0.18],
        pelvisRot: [72, 0, (tapR - tapL) * 2],
        spine: [0, 0, 0],
        head: [-14, 0, 0],
        legL: {
          to: [0.23, 0.085, -0.94],
          pole: [0.1, -0.4, 0.9],
          footForward: [0, -0.92, -0.38],
          footUp: [0, 0.38, -0.92],
        },
        legR: {
          to: [-0.23, 0.085, -0.94],
          pole: [-0.1, -0.4, 0.9],
          footForward: [0, -0.92, -0.38],
          footUp: [0, 0.38, -0.92],
        },
        armL: hand(
          tapL > 0.01 ? tapLPos : restL,
          tapL > 0.15 ? 'open' : 'flat',
          tapL > 0.15 ? [0.45, -0.55, -0.55] : [0.25, 0.3, -0.9],
          tapL > 0.15 ? undefined : [0, -1, 0]
        ),
        armR: hand(
          tapR > 0.01 ? tapRPos : restR,
          tapR > 0.15 ? 'open' : 'flat',
          tapR > 0.15 ? [-0.45, -0.55, -0.55] : [-0.25, 0.3, -0.9],
          tapR > 0.15 ? undefined : [0, -1, 0]
        ),
      }
    },
  },

  // 17. Pogo hops — true ballistic gravity parabola + crisp ankle spring landing absorption!
  pogo_hops: {
    duration: 0.72,
    focus: [0, 0.96, 0],
    radius: 0.96,
    defaultView: { azimuth: 46, elevation: 10 },
    props: [],
    evalPose: (u) => {
      // 0..0.30: quick elastic ground contact dip & snap; 0.30..0.88: ballistic parabola in air; 0.88..1: catch
      let air = 0
      let dip = 0
      let pitchFoot = 0
      if (u < 0.3) {
        const s = u / 0.3
        dip = Math.sin(s * Math.PI)
        pitchFoot = smooth5(clamp01((s - 0.55) / 0.45)) * 34
      } else if (u < 0.88) {
        const s = (u - 0.3) / 0.58
        air = 4 * s * (1 - s) // exact gravity parabola!
        pitchFoot = 34 + 10 * air
      } else {
        const s = (u - 0.88) / 0.12
        dip = 0.25 * Math.sin(s * Math.PI)
        pitchFoot = (1 - s) * 24
      }
      const jumpH = air * 0.2
      const hipY = 0.925 - dip * 0.065 + jumpH
      const ankleY = 0.071 + jumpH + (pitchFoot > 10 ? 0.03 : 0)
      return {
        pelvis: [0, hipY, 0],
        pelvisRot: [3 + dip * 5, 0, 0],
        spine: [dip * 2, 0, 0],
        head: [-dip * 3, 0, 0],
        legL: pitchedFoot(0.11, ankleY, 0, pitchFoot, 4),
        legR: pitchedFoot(-0.11, ankleY, 0, pitchFoot, -4),
        armL: hand([0.24, hipY + 0.11 + air * 0.05, 0.16], 'relaxed', [0.4, -0.2, -0.85]),
        armR: hand([-0.24, hipY + 0.11 + air * 0.05, 0.16], 'relaxed', [-0.4, -0.2, -0.85]),
      }
    },
  },

  // 18. Isometric wall sit (back flat against studio wall, subtle living ribcage breathing)
  wall_sit: {
    duration: 4.0,
    focus: [0, 0.66, 0.0],
    radius: 0.88,
    defaultView: { azimuth: 64, elevation: 12 },
    props: [{ kind: 'wall', at: [0, 0, -0.34] }],
    evalPose: (u) => {
      const b = breath(u)
      return {
        pelvis: [0, 0.51 + b * 0.004, -0.21],
        pelvisRot: [0, 0, 0],
        spine: [-b * 1.4, 0, 0],
        head: [b * 0.8, 0, 0],
        legL: flatFoot(0.14, 0.24, 0.071, 6),
        legR: flatFoot(-0.14, 0.24, 0.071, -6),
        armL: hand([0.22, 0.56 + b * 0.006, 0.06], 'relaxed', [0.3, -0.3, -0.9]),
        armR: hand([-0.22, 0.56 + b * 0.006, 0.06], 'relaxed', [-0.3, -0.3, -0.9]),
      }
    },
  },

  // 19. Forearm side plank isometric hold (pinned elbow cleanly on top of mat, stacked feet)
  side_plank: {
    duration: 4.0,
    focus: [0.06, 0.36, 0],
    radius: 0.92,
    defaultView: { azimuth: 16, elevation: 14 },
    props: [{ kind: 'mat', at: [0.06, 0, 0], yaw: 90 }],
    evalPose: (u) =>
      forearmSidePlank(
        0.36,
        74,
        0.0,
        -0.46,
        breath(u),
        {
          to: [0.83, 0.17, 0],
          pole: [0, 0, 1],
          footForward: [0, 0, 1],
          footUp: [-0.96, 0.28, 0],
        },
        {
          to: [0.83, 0.08, 0],
          pole: [0, 0, 1],
          footForward: [0, 0, 1],
          footUp: [-0.96, 0.28, 0],
        }
      ),
  },

  // 20. Prone superman back extension (smooth wave lift, 1.2s isometric hold, soft lower)
  superman: {
    duration: 4.0,
    focus: [0, 0.22, 0.02],
    radius: 0.96,
    defaultView: { azimuth: 64, elevation: 16 },
    props: [{ kind: 'mat', at: [0, 0, 0] }],
    evalPose: (u) => {
      const p = repCurve(u, 0.32, 0.62, 0.9)
      const b = breath(u)
      return {
        pelvis: [0, 0.11, 0],
        pelvisRot: [mix(90, 87, p), 0, 0],
        spine: [mix(0, -25, p) - b * 0.8, 0, 0],
        head: [mix(2, 10, p), 0, 0],
        legL: {
          to: [0.12, mix(0.08, 0.33, p), mix(-0.84, -0.79, p)],
          pole: [0, -1, 0],
          footForward: [0, mix(-0.45, -0.22, p), mix(-0.89, -0.97, p)],
          footUp: [0, mix(0.89, 0.97, p), mix(-0.45, -0.22, p)],
        },
        legR: {
          to: [-0.12, mix(0.08, 0.33, p), mix(-0.84, -0.79, p)],
          pole: [0, -1, 0],
          footForward: [0, mix(-0.45, -0.22, p), mix(-0.89, -0.97, p)],
          footUp: [0, mix(0.89, 0.97, p), mix(-0.45, -0.22, p)],
        },
        armL: hand(
          [mix(0.2, 0.23, p), mix(0.08, 0.4, p), mix(0.96, 0.9, p)],
          'open',
          [0.2, 0.8, 0],
          [0, -1, 0]
        ),
        armR: hand(
          [mix(-0.2, -0.23, p), mix(0.08, 0.4, p), mix(0.96, 0.9, p)],
          'open',
          [-0.2, 0.8, 0],
          [0, -1, 0]
        ),
      }
    },
  },

  // 21. Chair squat (slow 3s eccentric sit-back, light graze on seat, crisp athletic stand-up)
  chair_squat: {
    duration: 3.8,
    focus: [0, 0.74, 0.02],
    radius: 0.92,
    defaultView: { azimuth: 60, elevation: 12 },
    props: [{ kind: 'chair', at: [0, 0, -0.34], facing: 0 }],
    evalPose: (u) => {
      const p = repCurve(u, 0.56, 0.64, 0.9)
      const hipY = mix(0.92, 0.54, p)
      const hipZ = mix(0.16, -0.2, p) - 0.03 * Math.sin(p * Math.PI)
      return {
        pelvis: [0, hipY, hipZ],
        pelvisRot: [mix(0, 20, p), 0, 0],
        spine: [mix(0, 5, p), 0, 0],
        head: [mix(0, -13, p), 0, 0],
        legL: flatFoot(0.16, 0.18, 0.071, 8),
        legR: flatFoot(-0.16, 0.18, 0.071, -8),
        armL: hand(
          [mix(0.26, 0.2, p), mix(0.86, 0.88, p), mix(0.2, 0.48, p)],
          p > 0.2 ? 'open' : 'relaxed'
        ),
        armR: hand(
          [mix(-0.26, -0.2, p), mix(0.86, 0.88, p), mix(0.2, 0.48, p)],
          p > 0.2 ? 'open' : 'relaxed'
        ),
      }
    },
  },

  // 22. Incline push-up (true ankle-pivot straight-body arc toward chair seat edge!)
  incline_push_up: {
    duration: 3.2,
    focus: [0, 0.54, 0.02],
    radius: 0.94,
    defaultView: { azimuth: 66, elevation: 12 },
    props: [{ kind: 'chair', at: [0, 0, 0.74], facing: 180 }],
    evalPose: (u) => {
      const p = repCurve(u, 0.5, 0.6, 0.9)
      // Pivot cleanly around planted toes at (0, 0.08, -0.78) so the body stays laser-straight!
      const tiltDeg = mix(53, 66, p)
      const rad = tiltDeg * DEG
      const L_leg = 0.84
      const pelvisY = 0.08 + L_leg * Math.cos(rad)
      const pelvisZ = -0.78 + L_leg * Math.sin(rad)
      return {
        pelvis: [0, pelvisY, pelvisZ],
        pelvisRot: [tiltDeg, 0, 0],
        spine: [0, 0, 0],
        head: [-16, 0, 0],
        legL: {
          to: [0.12, 0.085, -0.78],
          pole: [0.06, -0.4, 0.9],
          footForward: [0, -0.9, -0.42],
          footUp: [0, 0.42, -0.9],
        },
        legR: {
          to: [-0.12, 0.085, -0.78],
          pole: [-0.06, -0.4, 0.9],
          footForward: [0, -0.9, -0.42],
          footUp: [0, 0.42, -0.9],
        },
        armL: hand([0.23, 0.47, 0.55], 'flat', [0.65, 0.05, -0.75], [0, -1, 0]),
        armR: hand([-0.23, 0.47, 0.55], 'flat', [-0.65, 0.05, -0.75], [0, -1, 0]),
      }
    },
  },

  // 23. Chair triceps dips (hips track close to chair front edge, elbows bend cleanly back to 90°)
  chair_dips: {
    duration: 3.2,
    focus: [0, 0.5, 0.08],
    radius: 0.92,
    defaultView: { azimuth: 62, elevation: 12 },
    props: [{ kind: 'chair', at: [0, 0, -0.36], facing: 0 }],
    evalPose: (u) => {
      const p = repCurve(u, 0.5, 0.6, 0.9)
      return {
        pelvis: [0, mix(0.47, 0.25, p), mix(0.06, 0.1, p)],
        pelvisRot: [mix(4, 10, p), 0, 0],
        spine: [mix(0, 3, p), 0, 0],
        head: [mix(0, -5, p), 0, 0],
        legL: flatFoot(0.13, 0.62, 0.071, 5),
        legR: flatFoot(-0.13, 0.62, 0.071, -5),
        armL: hand([0.22, 0.47, -0.16], 'flat', [0.15, 0.35, -0.92], [0, -1, 0]),
        armR: hand([-0.22, 0.47, -0.16], 'flat', [-0.15, 0.35, -0.92], [0, -1, 0]),
      }
    },
  },

  // 24. Incline mountain climber (elliptical alternating knee drives, rock-steady hips & hands)
  incline_mountain_climber: {
    duration: 1.35,
    focus: [0, 0.52, 0.02],
    radius: 0.94,
    defaultView: { azimuth: 68, elevation: 12 },
    props: [{ kind: 'chair', at: [0, 0, 0.74], facing: 180 }],
    evalPose: (u) => {
      // Alternating stride duty-cycle: stance leg stays locked straight back while opposite knee drives
      const climb = (side: 1 | -1, phase: number): LimbTarget => {
        const a = phase * Math.PI * 2
        const s = Math.max(0, Math.sin(a))
        const fwd = smooth5(s)
        return {
          to: [side * 0.12, mix(0.085, 0.25, fwd), mix(-0.78, -0.02, fwd)],
          pole: [side * 0.06, mix(-0.4, -0.1, fwd), 0.95],
          footForward: [0, mix(-0.9, -0.55, fwd), mix(-0.42, -0.83, fwd)],
          footUp: [0, mix(0.42, 0.83, fwd), mix(-0.9, -0.55, fwd)],
        }
      }
      return {
        pelvis: [0, 0.55 + Math.sin(u * Math.PI * 4) * 0.008, -0.1],
        pelvisRot: [54, 0, Math.sin(u * Math.PI * 2) * 2.5],
        spine: [2, 0, 0],
        head: [-14, 0, 0],
        legL: climb(1, u),
        legR: climb(-1, (u + 0.5) % 1),
        armL: hand([0.2, 0.47, 0.55], 'flat', [0.4, -0.2, -0.85], [0, -1, 0]),
        armR: hand([-0.2, 0.47, 0.55], 'flat', [-0.4, -0.2, -0.85], [0, -1, 0]),
      }
    },
  },

  // 25. Pike push-up (inverted-V pike, smooth forward-down tripod head path between hands)
  pike_push_up: {
    duration: 3.4,
    focus: [0, 0.48, -0.04],
    radius: 0.92,
    defaultView: { azimuth: 68, elevation: 12 },
    props: [{ kind: 'mat', at: [0, 0, -0.04] }],
    evalPose: (u) => {
      const p = repCurve(u, 0.5, 0.62, 0.9)
      return {
        pelvis: [0, mix(0.84, 0.72, p), mix(-0.18, -0.04, p)],
        pelvisRot: [mix(128, 136, p), 0, 0],
        spine: [4, 0, 0],
        head: [-6, 0, 0],
        legL: pitchedFoot(0.14, mix(0.12, 0.14, p), -0.58, mix(22, 32, p)),
        legR: pitchedFoot(-0.14, mix(0.12, 0.14, p), -0.58, mix(22, 32, p)),
        armL: hand([0.24, 0.038, 0.44], 'flat', [0.65, 0.5, -0.55], [0, -1, 0]),
        armR: hand([-0.24, 0.038, 0.44], 'flat', [-0.65, 0.5, -0.55], [0, -1, 0]),
      }
    },
  },

  // 26. Prone Y-T-W scapular raises (smooth flowing Y -> T -> W cycle with scapular squeeze!)
  prone_ytw: {
    duration: 6.6,
    focus: [0, 0.2, 0.14],
    radius: 0.95,
    defaultView: { azimuth: 32, elevation: 40 },
    props: [{ kind: 'mat', at: [0, 0, 0] }],
    evalPose: (u) => {
      // Three 2.2s phases: Y (0..1/3), T (1/3..2/3), W (2/3..1) with smooth transitions & lifts
      const phase = u * 3
      const idx = Math.floor(phase) % 3
      const local = phase - Math.floor(phase)
      const lift = repCurve(local, 0.3, 0.66, 0.92)
      const shapeY: readonly [V3, V3] = [
        [0.46, 0.1 + lift * 0.24, 0.86],
        [0.2, 1, 0],
      ]
      const shapeT: readonly [V3, V3] = [
        [0.66, 0.1 + lift * 0.22, 0.44],
        [0, 1, -0.2],
      ]
      const shapeW: readonly [V3, V3] = [
        [0.42, 0.1 + lift * 0.24, 0.54],
        [0.6, 0.3, -0.75],
      ]
      const shapes = [shapeY, shapeT, shapeW] as const
      const cur = shapes[idx] ?? shapeY
      const next = shapes[(idx + 1) % 3] ?? shapeY
      const morph = smooth5(clamp01((local - 0.84) / 0.16))
      const armPos = mixV3(cur[0], next[0], morph)
      const pole = mixV3(cur[1], next[1], morph)
      return {
        pelvis: [0, 0.11, 0],
        pelvisRot: [90, 0, 0],
        spine: [-4 - lift * 7, 0, 0],
        head: [4, 0, 0],
        legL: {
          to: [0.12, 0.08, -0.84],
          pole: [0, -1, 0],
          footForward: [0, -0.45, -0.89],
          footUp: [0, 0.89, -0.45],
        },
        legR: {
          to: [-0.12, 0.08, -0.84],
          pole: [0, -1, 0],
          footForward: [0, -0.45, -0.89],
          footUp: [0, 0.89, -0.45],
        },
        armL: hand(armPos, 'open', pole, [-0.5, -0.6, 0]),
        armR: hand(
          [-armPos[0], armPos[1], armPos[2]],
          'open',
          [-pole[0], pole[1], pole[2]],
          [0.5, -0.6, 0]
        ),
      }
    },
  },

  // 27. Hollow body hold (crisp supine banana curve, living core tension & breathing)
  hollow_hold: {
    duration: 4.0,
    focus: [0, 0.28, 0],
    radius: 0.96,
    defaultView: { azimuth: 66, elevation: 14 },
    props: [{ kind: 'mat', at: [0, 0, 0] }],
    evalPose: (u) => {
      const b = breath(u)
      return {
        pelvis: [0, 0.11, 0],
        pelvisRot: [-82 + b * 1.2, 0, 0],
        spine: [28 + b * 2, 0, 0],
        head: [18 + b * 1.2, 0, 0],
        legL: {
          to: [0.09, 0.28 + b * 0.018, 0.84],
          pole: [0, 1, 0],
          footForward: [0, 0.65, 0.76],
          footUp: [0, -0.76, 0.65],
        },
        legR: {
          to: [-0.09, 0.28 + b * 0.018, 0.84],
          pole: [0, 1, 0],
          footForward: [0, 0.65, 0.76],
          footUp: [0, -0.76, 0.65],
        },
        armL: hand([0.16, 0.44 + b * 0.018, -0.86], 'open', [0.2, -1, 0]),
        armR: hand([-0.16, 0.44 + b * 0.018, -0.86], 'open', [-0.2, -1, 0]),
      }
    },
  },

  // 28. High-knee march in place (elliptical gait, opposite arm pump, pelvic shift & thoracic twist)
  march: {
    duration: 1.45,
    focus: [0, 0.9, 0],
    radius: 0.92,
    defaultView: { azimuth: 52, elevation: 10 },
    props: [],
    evalPose: (u) => {
      const a = u * Math.PI * 2
      const legWave = (side: 1 | -1, phase: number): LimbTarget => {
        const s = Math.sin(phase)
        const lift = Math.max(0, s)
        const liftEase = smooth5(lift)
        return {
          to: [side * 0.115, 0.071 + liftEase * 0.44, liftEase * 0.36],
          pole: [side * 0.05, 0.25 * liftEase, 1],
          footForward: [0, -0.18 * liftEase, 0.98],
          footUp: [0, 0.98, 0.18 * liftEase],
        }
      }
      const swing = Math.sin(a) // +1 when L leg up (R arm fwd), -1 when R leg up (L arm fwd)
      const bounce = Math.abs(Math.sin(a)) * 0.025
      return {
        pelvis: [-swing * 0.026, 0.915 + bounce, 0],
        pelvisRot: [2, -swing * 4, swing * 2],
        spine: [0, swing * 8, 0],
        head: [0, -swing * 4, 0],
        legL: legWave(1, a),
        legR: legWave(-1, a + Math.PI),
        armL: hand(
          [0.23, 1.04 - swing * 0.12, 0.06 - swing * 0.24],
          'relaxed',
          [0.25, -0.45, -0.85]
        ),
        armR: hand(
          [-0.23, 1.04 + swing * 0.12, 0.06 + swing * 0.24],
          'relaxed',
          [-0.25, -0.45, -0.85]
        ),
      }
    },
  },

  // 29. Pendulum leg swings (true circular hip pendulum arc + relaxed knee lag!)
  leg_swings: {
    duration: 1.9,
    focus: [0, 0.88, 0.04],
    radius: 0.96,
    defaultView: { azimuth: 76, elevation: 10 },
    props: [{ kind: 'chair', at: [-0.5, 0, 0.08], facing: -90 }],
    evalPose: (u) => {
      const a = u * Math.PI * 2
      // Asymmetric natural pendulum: slightly higher forward (+48°) than backward (-38°)
      const theta = (5 + 43 * Math.sin(a)) * DEG
      const L = 0.81
      const ankleY = 0.92 - L * Math.cos(theta)
      const ankleZ = L * Math.sin(theta)
      const vel = Math.cos(a) // subtle torso counter-lean & relaxed ankle lag
      return {
        pelvis: [-0.02, 0.92, 0],
        pelvisRot: [(-theta / DEG) * 0.12, 0, 0],
        spine: [(theta / DEG) * 0.08, 0, 0],
        head: [0, 0, 0],
        legR: flatFoot(-0.11, 0, 0.071, -4),
        legL: {
          to: [0.13, ankleY, ankleZ],
          pole: [0.05, Math.sin(theta) * 0.5, Math.cos(theta)],
          footForward: [0, Math.sin(theta) * 0.85 - vel * 0.12, Math.cos(theta)],
          footUp: [0, Math.cos(theta), -Math.sin(theta)],
        },
        armR: hand([-0.3, 0.9, 0.08], 'flat', [-0.6, -0.3, -0.7], [0, -1, 0]),
        armL: hand([0.28, 0.91, -ankleZ * 0.3], 'relaxed'),
      }
    },
  },

  // 30. Standing quad stretch (hand on chair backrest, other hand pulling heel smoothly toward glute)
  quad_stretch: {
    duration: 4.0,
    focus: [0, 0.88, 0],
    radius: 0.92,
    defaultView: { azimuth: 72, elevation: 10 },
    props: [{ kind: 'chair', at: [-0.5, 0, 0.08], facing: -90 }],
    evalPose: (u) => {
      const b = 0.5 + 0.5 * breath(u)
      const heelY = mix(0.75, 0.8, b)
      const heelZ = mix(-0.23, -0.2, b)
      return {
        pelvis: [-0.02, 0.92, b * 0.012],
        pelvisRot: [mix(2, -1, b), 0, 0],
        spine: [-b * 2, 0, 0],
        head: [0, 0, 0],
        legR: flatFoot(-0.11, 0, 0.071, -4),
        legL: {
          to: [0.11, heelY, heelZ],
          pole: [0.05, -0.15, 0.98],
          footForward: [0, -0.94, -0.32],
          footUp: [0, 0.32, -0.94],
        },
        armR: hand([-0.3, 0.9, 0.08], 'flat', [-0.6, -0.3, -0.7], [0, -1, 0]),
        armL: hand([0.14, heelY, heelZ], 'grip', [0.35, -0.2, -0.9]),
      }
    },
  },

  // 31. Wall calf stretch (back leg straight, heel glued to floor, gentle deepening pulse into wall)
  calf_wall: {
    duration: 4.2,
    focus: [0, 0.86, 0.1],
    radius: 0.96,
    defaultView: { azimuth: 76, elevation: 11 },
    props: [{ kind: 'wall', at: [0, 0, 0.7] }],
    evalPose: (u) => {
      const p = 0.5 - 0.5 * Math.cos(u * Math.PI * 2)
      return {
        pelvis: [0, mix(0.84, 0.81, p), mix(0.02, 0.11, p)],
        pelvisRot: [mix(20, 25, p), 0, 0],
        spine: [0, 0, 0],
        head: [mix(-8, -11, p), 0, 0],
        legL: flatFoot(0.12, 0.3, 0.071, 2),
        legR: flatFoot(-0.12, -0.5, 0.071, -2),
        armL: hand([0.2, 1.24, 0.64], 'flat', [0.4, -0.5, -0.72], [0, 0, 1]),
        armR: hand([-0.2, 1.24, 0.64], 'flat', [-0.4, -0.5, -0.72], [0, 0, 1]),
      }
    },
  },

  // 32. Slow alternating lateral lunges (curved hip-drop shift left -> center -> right)
  side_lunge: {
    duration: 4.8,
    focus: [0, 0.8, 0.02],
    radius: 0.98,
    defaultView: { azimuth: 16, elevation: 12 },
    props: [],
    evalPose: (u) => {
      const pL = u < 0.5 ? repCurve(u * 2, 0.46, 0.58, 0.92) : 0
      const pR = u >= 0.5 ? repCurve((u - 0.5) * 2, 0.46, 0.58, 0.92) : 0
      const shift = pL - pR // +1 left lunge, -1 right lunge
      const depth = pL + pR
      return {
        pelvis: [shift * 0.35, mix(0.85, 0.62, depth), mix(-0.02, -0.1, depth)],
        pelvisRot: [mix(5, 18, depth), 0, 0],
        spine: [mix(0, 4, depth), 0, 0],
        head: [mix(0, -10, depth), 0, 0],
        legL: flatFoot(0.54, 0, 0.071, 10),
        legR: flatFoot(-0.54, 0, 0.071, -10),
        armL: hand(
          [shift * 0.28 + 0.16, mix(0.98, 0.84, depth), mix(0.22, 0.4, depth)],
          'open',
          [0.45, -0.3, -0.8]
        ),
        armR: hand(
          [shift * 0.28 - 0.16, mix(0.98, 0.84, depth), mix(0.22, 0.4, depth)],
          'open',
          [-0.45, -0.3, -0.8]
        ),
      }
    },
  },

  // 33. Kneeling psoas / hip flexor stretch (upright torso gliding pelvis smoothly forward)
  psoas_kneeling: {
    duration: 4.2,
    focus: [0, 0.66, 0.06],
    radius: 0.92,
    defaultView: { azimuth: 72, elevation: 12 },
    props: [
      { kind: 'mat', at: [0, 0, 0.04], length: 1.45 },
      { kind: 'chair', at: [-0.52, 0, 0.14], facing: -90 },
    ],
    evalPose: (u) => {
      const p = repCurve(u, 0.42, 0.64, 0.92)
      return {
        pelvis: [0, mix(0.52, 0.47, p), mix(0.01, 0.17, p)],
        pelvisRot: [mix(2, -5, p), 0, 0],
        spine: [mix(0, -4, p), 0, 0],
        head: [mix(0, 3, p), 0, 0],
        legL: flatFoot(0.12, 0.42, 0.071, 4),
        legR: {
          to: [-0.12, 0.08, -0.62],
          pole: [-0.05, 0, 1],
          footForward: [0, -0.94, -0.32],
          footUp: [0, 0.32, -0.94],
        },
        armR: hand([-0.32, 0.9, 0.14], 'flat', [-0.5, -0.3, -0.75], [0, -1, 0]),
        armL: hand([0.16, mix(0.56, 0.53, p), mix(0.28, 0.36, p)], 'relaxed', [0.4, -0.3, -0.8]),
      }
    },
  },

  // 34. Wall push-ups (true ankle-pivot straight-body arc leaning toward wall & pressing back!)
  wall_push_up: {
    duration: 3.0,
    focus: [0, 0.92, 0.16],
    radius: 0.94,
    defaultView: { azimuth: 72, elevation: 11 },
    props: [{ kind: 'wall', at: [0, 0, 0.7] }],
    evalPose: (u) => {
      const p = repCurve(u, 0.5, 0.6, 0.9)
      const tiltDeg = mix(16, 28, p)
      const rad = tiltDeg * DEG
      const L = 0.85
      return {
        pelvis: [0, 0.071 + L * Math.cos(rad), -0.26 + L * Math.sin(rad)],
        pelvisRot: [tiltDeg, 0, 0],
        spine: [0, 0, 0],
        head: [-tiltDeg * 0.4, 0, 0],
        legL: pitchedFoot(0.12, 0.071 + p * 0.03, -0.26, mix(6, 20, p)),
        legR: pitchedFoot(-0.12, 0.071 + p * 0.03, -0.26, mix(6, 20, p)),
        armL: hand([0.24, 1.24, 0.64], 'flat', [0.6, -0.25, -0.75], [0, 0, 1]),
        armR: hand([-0.24, 1.24, 0.64], 'flat', [-0.6, -0.25, -0.75], [0, 0, 1]),
      }
    },
  },

  // 35. Seated ankle circles (smooth continuous 360° circular ankle rotation!)
  ankle_circles: {
    duration: 2.6,
    focus: [0.06, 0.56, 0.24],
    radius: 0.86,
    defaultView: { azimuth: 42, elevation: 15 },
    props: [{ kind: 'chair', at: [0, 0, -0.06], facing: 0 }],
    evalPose: (u) => {
      const a = u * Math.PI * 2
      const pitch = 8 + 30 * Math.cos(a)
      const yaw = 28 * Math.sin(a)
      return {
        pelvis: [0, 0.54, 0.0],
        pelvisRot: [2, 0, 0],
        spine: [2 + breath(u) * 0.8, 0, 0],
        head: [14, 0, 0],
        legR: flatFoot(-0.14, 0.36, 0.071, -6),
        legL: pitchedFoot(0.14, 0.24, 0.58, pitch, yaw),
        armL: hand([0.2, 0.58, 0.24], 'relaxed', [0.35, -0.3, -0.85]),
        armR: hand([-0.2, 0.58, 0.24], 'relaxed', [-0.35, -0.3, -0.85]),
      }
    },
  },
} as const satisfies Record<string, StudioMove>

export type StudioMoveId = keyof typeof STUDIO_MOVES
export const isStudioMove = (id: string): id is StudioMoveId => Object.hasOwn(STUDIO_MOVES, id)
