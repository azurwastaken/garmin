import type { LimbTarget, Pose3D, StudioMove, V3 } from './studio-types.ts'

// All 35 bespoke full-3D exercises for the Garmin-twin studio mannequin, authored in native 3D
// world coordinates (metres: +X left, +Y up, +Z forward; floor y = 0; standing hip y = 0.927;
// standing flat ankle y = 0.071). Pure data — no Three.js dependency.

// --- Compact biomechanical pose builders

const flatFoot = (x: number, z: number, y = 0.071, yawDeg = 0): LimbTarget => {
  const rad = (yawDeg * Math.PI) / 180
  return {
    to: [x, y, z],
    footForward: [Math.sin(rad), 0, Math.cos(rad)],
    footUp: [0, 1, 0],
  }
}

const pitchedFoot = (x: number, y: number, z: number, pitchDeg: number, yawDeg = 0): LimbTarget => {
  // pitchDeg > 0 tips toes DOWN (plantarflexion), pitchDeg < 0 lifts toes UP (dorsiflexion)
  const p = (pitchDeg * Math.PI) / 180
  const yw = (yawDeg * Math.PI) / 180
  const cp = Math.cos(p)
  const sp = Math.sin(p)
  return {
    to: [x, y, z],
    footForward: [Math.sin(yw) * cp, -sp, Math.cos(yw) * cp],
    footUp: [Math.sin(yw) * sp, cp, Math.cos(yw) * sp],
  }
}

const hand = (
  to: V3,
  style: LimbTarget['hand'] = 'relaxed',
  pole?: V3,
  palmDir?: V3
): LimbTarget => ({
  to,
  hand: style,
  ...(pole === undefined ? {} : { pole }),
  ...(palmDir === undefined ? {} : { palmDir }),
})

// Standing neutral base for easy partial overrides
const standingBase = (over: Partial<Pose3D> = {}): Pose3D => ({
  pelvis: [0, 0.927, 0],
  pelvisRot: [0, 0, 0],
  spine: [0, 0, 0],
  head: [0, 0, 0],
  legL: flatFoot(0.12, 0, 0.071, 6),
  legR: flatFoot(-0.12, 0, 0.071, -6),
  armL: hand([0.26, 0.88, 0.04], 'relaxed'),
  armR: hand([-0.26, 0.88, 0.04], 'relaxed'),
  ...over,
})

export const STUDIO_MOVES = {
  // 1. Bulgarian split squat, rear foot on chair
  bulgarian_chair: {
    duration: 4.4,
    focus: [0, 0.72, 0.02],
    radius: 0.96,
    defaultView: { azimuth: 66, elevation: 14 },
    props: [{ kind: 'chair', at: [0, 0, -0.62], facing: 0 }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0, 0.89, 0.14],
          pelvisRot: [10, 0, 0],
          spine: [4, 0, 0],
          head: [-6, 0, 0],
          legL: flatFoot(0.13, 0.36, 0.071, 5),
          legR: {
            to: [-0.12, 0.51, -0.4],
            pole: [-0.14, -0.4, 0.9],
            footForward: [0, -0.65, -0.76],
            footUp: [0, 0.76, -0.65],
          },
          armL: hand([0.23, 0.96, 0.18], 'relaxed', [0.45, 0, -0.9]),
          armR: hand([-0.23, 0.96, 0.18], 'relaxed', [-0.45, 0, -0.9]),
        },
      },
      {
        at: 2.3,
        ease: 'hold',
        pose: {
          pelvis: [0, 0.56, 0.08],
          pelvisRot: [16, 0, 0],
          spine: [6, 0, 0],
          head: [-10, 0, 0],
          legL: flatFoot(0.13, 0.36, 0.071, 5),
          legR: {
            to: [-0.12, 0.51, -0.4],
            pole: [-0.14, -0.5, 0.85],
            footForward: [0, -0.55, -0.83],
            footUp: [0, 0.83, -0.55],
          },
          armL: hand([0.24, 0.74, 0.36], 'relaxed', [0.5, -0.2, -0.85]),
          armR: hand([-0.24, 0.74, 0.36], 'relaxed', [-0.5, -0.2, -0.85]),
        },
      },
      {
        at: 2.8,
        pose: {
          pelvis: [0, 0.56, 0.08],
          pelvisRot: [16, 0, 0],
          spine: [6, 0, 0],
          head: [-10, 0, 0],
          legL: flatFoot(0.13, 0.36, 0.071, 5),
          legR: {
            to: [-0.12, 0.51, -0.4],
            pole: [-0.14, -0.5, 0.85],
            footForward: [0, -0.55, -0.83],
            footUp: [0, 0.83, -0.55],
          },
          armL: hand([0.24, 0.74, 0.36], 'relaxed', [0.5, -0.2, -0.85]),
          armR: hand([-0.24, 0.74, 0.36], 'relaxed', [-0.5, -0.2, -0.85]),
        },
      },
    ],
  },

  // 2. Eccentric single-leg step-down off a 20 cm step
  step_down: {
    duration: 4.2,
    focus: [0, 0.9, 0.08],
    radius: 1.0,
    defaultView: { azimuth: 56, elevation: 14 },
    props: [{ kind: 'step', at: [0, 0, -0.06], width: 0.74, depth: 0.38, height: 0.2 }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0.02, 1.11, -0.02],
          pelvisRot: [4, 0, 0],
          spine: [2, 0, 0],
          head: [4, 0, 0],
          legL: flatFoot(0.11, 0.02, 0.271, 4),
          legR: pitchedFoot(-0.13, 0.3, 0.16, -18),
          armL: hand([0.28, 1.1, 0.16], 'open'),
          armR: hand([-0.28, 1.1, 0.16], 'open'),
        },
      },
      {
        at: 2.8,
        pose: {
          pelvis: [0.04, 0.88, -0.08],
          pelvisRot: [14, 0, 0],
          spine: [6, 0, 0],
          head: [6, 0, 0],
          legL: flatFoot(0.11, 0.02, 0.271, 4),
          legR: pitchedFoot(-0.14, 0.09, 0.28, -28),
          armL: hand([0.26, 1.05, 0.38], 'open'),
          armR: hand([-0.26, 1.05, 0.38], 'open'),
        },
      },
    ],
  },

  // 3. Single-leg eccentric squat to a chair
  single_leg_sit: {
    duration: 4.4,
    focus: [0, 0.72, 0.05],
    radius: 0.96,
    defaultView: { azimuth: 62, elevation: 14 },
    props: [{ kind: 'chair', at: [0, 0, -0.34], facing: 0 }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0.02, 0.91, 0.18],
          pelvisRot: [5, 0, 0],
          spine: [2, 0, 0],
          head: [0, 0, 0],
          legL: flatFoot(0.11, 0.22, 0.071, 5),
          legR: pitchedFoot(-0.12, 0.18, 0.44, -12),
          armL: hand([0.24, 0.98, 0.42], 'open'),
          armR: hand([-0.24, 0.98, 0.42], 'open'),
        },
      },
      {
        at: 2.7,
        pose: {
          pelvis: [0.02, 0.54, -0.2],
          pelvisRot: [18, 0, 0],
          spine: [6, 0, 0],
          head: [-6, 0, 0],
          legL: flatFoot(0.11, 0.22, 0.071, 5),
          legR: pitchedFoot(-0.13, 0.26, 0.54, -15),
          armL: hand([0.22, 0.84, 0.42], 'open'),
          armR: hand([-0.22, 0.84, 0.42], 'open'),
        },
      },
      {
        at: 3.1,
        pose: {
          pelvis: [0.02, 0.54, -0.2],
          pelvisRot: [18, 0, 0],
          spine: [6, 0, 0],
          head: [-6, 0, 0],
          legL: flatFoot(0.11, 0.22, 0.071, 5),
          legR: pitchedFoot(-0.13, 0.26, 0.54, -15),
          armL: hand([0.22, 0.84, 0.42], 'open'),
          armR: hand([-0.22, 0.84, 0.42], 'open'),
        },
      },
    ],
  },

  // 4. Single-leg Romanian deadlift holding chair backrest for balance
  single_leg_rdl: {
    duration: 4.0,
    focus: [0, 0.82, 0.02],
    radius: 1.05,
    defaultView: { azimuth: 72, elevation: 14 },
    props: [{ kind: 'chair', at: [-0.46, 0, 0.44], facing: 180 }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0.02, 0.92, 0],
          pelvisRot: [4, 0, 0],
          spine: [0, 0, 0],
          head: [0, 0, 0],
          legL: flatFoot(0.1, 0, 0.071, 4),
          legR: pitchedFoot(-0.11, 0.14, -0.14, 24),
          armL: hand([0.24, 0.86, 0.08], 'relaxed'),
          armR: hand([-0.34, 0.9, 0.24], 'flat', [-0.4, -0.2, -0.8], [0, -1, 0]),
        },
      },
      {
        at: 2.2,
        pose: {
          pelvis: [0.02, 0.86, -0.06],
          pelvisRot: [70, 0, 0],
          spine: [2, 0, 0],
          head: [-14, 0, 0],
          legL: flatFoot(0.1, 0, 0.071, 4),
          legR: {
            to: [-0.11, 0.84, -0.94],
            pole: [0, -1, 0],
            footForward: [0, -0.96, 0.25],
            footUp: [0, -0.25, -0.96],
          },
          armL: hand([0.16, 0.56, 0.42], 'relaxed', [0.3, 0.4, -0.8]),
          armR: hand([-0.34, 0.9, 0.24], 'flat', [-0.6, 0.3, -0.6], [0, -1, 0]),
        },
      },
      {
        at: 2.6,
        pose: {
          pelvis: [0.02, 0.86, -0.06],
          pelvisRot: [70, 0, 0],
          spine: [2, 0, 0],
          head: [-14, 0, 0],
          legL: flatFoot(0.1, 0, 0.071, 4),
          legR: {
            to: [-0.11, 0.84, -0.94],
            pole: [0, -1, 0],
            footForward: [0, -0.96, 0.25],
            footUp: [0, -0.25, -0.96],
          },
          armL: hand([0.16, 0.56, 0.42], 'relaxed', [0.3, 0.4, -0.8]),
          armR: hand([-0.34, 0.9, 0.24], 'flat', [-0.6, 0.3, -0.6], [0, -1, 0]),
        },
      },
    ],
  },

  // 5. Single-leg standing calf raise on step with Garmin blue dumbbell
  calf_step: {
    duration: 4.0,
    focus: [0, 0.98, 0.02],
    radius: 1.02,
    defaultView: { azimuth: 68, elevation: 12 },
    props: [
      { kind: 'step', at: [0, 0, -0.08], width: 0.7, depth: 0.36, height: 0.18 },
      { kind: 'dumbbell', hand: 'L' },
    ],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0.03, 1.05, 0.02],
          pelvisRot: [2, 0, 0],
          spine: [0, 0, 0],
          head: [0, 0, 0],
          legL: pitchedFoot(0.1, 0.21, 0.06, -18),
          legR: {
            to: [-0.12, 0.42, -0.2],
            pole: [-0.15, 0, 1],
            footForward: [0, -0.7, 0.7],
            footUp: [0, 0.7, 0.7],
          },
          armL: hand([0.27, 0.95, 0.04], 'grip'),
          armR: hand([-0.24, 1.08, 0.08], 'relaxed', [-0.5, 0, -0.85]),
        },
      },
      {
        at: 2.0,
        pose: {
          pelvis: [0.03, 1.19, 0.04],
          pelvisRot: [2, 0, 0],
          spine: [0, 0, 0],
          head: [0, 0, 0],
          legL: pitchedFoot(0.1, 0.35, 0.08, 42),
          legR: {
            to: [-0.12, 0.54, -0.18],
            pole: [-0.15, 0, 1],
            footForward: [0, -0.7, 0.7],
            footUp: [0, 0.7, 0.7],
          },
          armL: hand([0.27, 1.09, 0.06], 'grip'),
          armR: hand([-0.24, 1.22, 0.1], 'relaxed', [-0.5, 0, -0.85]),
        },
      },
    ],
  },

  // 6. Single-leg standing calf raise at home (hands on chair backrest)
  calf_single: {
    duration: 3.8,
    focus: [0, 0.9, 0.14],
    radius: 0.98,
    defaultView: { azimuth: 72, elevation: 12 },
    props: [{ kind: 'chair', at: [0, 0, 0.58], facing: 0 }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0.02, 0.92, -0.02],
          pelvisRot: [4, 0, 0],
          spine: [0, 0, 0],
          head: [4, 0, 0],
          legL: flatFoot(0.1, 0, 0.071, 4),
          legR: {
            to: [-0.12, 0.34, -0.24],
            pole: [-0.15, 0, 1],
            footForward: [0, -0.7, 0.7],
            footUp: [0, 0.7, 0.7],
          },
          armL: hand([0.16, 0.9, 0.38], 'flat', [0.35, -0.3, -0.85], [0, -1, 0]),
          armR: hand([-0.16, 0.9, 0.38], 'flat', [-0.35, -0.3, -0.85], [0, -1, 0]),
        },
      },
      {
        at: 1.9,
        pose: {
          pelvis: [0.02, 1.03, 0.0],
          pelvisRot: [4, 0, 0],
          spine: [0, 0, 0],
          head: [4, 0, 0],
          legL: pitchedFoot(0.1, 0.18, 0.02, 42),
          legR: {
            to: [-0.12, 0.44, -0.22],
            pole: [-0.15, 0, 1],
            footForward: [0, -0.7, 0.7],
            footUp: [0, 0.7, 0.7],
          },
          armL: hand([0.16, 0.9, 0.38], 'flat', [0.35, -0.2, -0.9], [0, -1, 0]),
          armR: hand([-0.16, 0.9, 0.38], 'flat', [-0.35, -0.2, -0.9], [0, -1, 0]),
        },
      },
    ],
  },

  // 7. Seated bent-knee calf raise (soleus machine)
  calf_seated: {
    duration: 3.6,
    focus: [0, 0.68, 0.16],
    radius: 0.92,
    defaultView: { azimuth: 68, elevation: 14 },
    props: [{ kind: 'calf_machine', at: [0, 0, 0] }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0, 0.54, -0.05],
          pelvisRot: [4, 0, 0],
          spine: [0, 0, 0],
          head: [6, 0, 0],
          legL: pitchedFoot(0.13, 0.12, 0.4, -18),
          legR: pitchedFoot(-0.13, 0.12, 0.4, -18),
          armL: hand([0.2, 0.68, 0.3], 'grip', [0.4, -0.4, -0.8]),
          armR: hand([-0.2, 0.68, 0.3], 'grip', [-0.4, -0.4, -0.8]),
        },
      },
      {
        at: 1.8,
        pose: {
          pelvis: [0, 0.54, -0.05],
          pelvisRot: [4, 0, 0],
          spine: [0, 0, 0],
          head: [6, 0, 0],
          legL: pitchedFoot(0.13, 0.23, 0.42, 36),
          legR: pitchedFoot(-0.13, 0.23, 0.42, 36),
          armL: hand([0.2, 0.78, 0.3], 'grip', [0.4, -0.3, -0.85]),
          armR: hand([-0.2, 0.78, 0.3], 'grip', [-0.4, -0.3, -0.85]),
        },
      },
    ],
  },

  // 8. Standing single-leg bent-knee soleus calf raise (knee bent 35° throughout)
  calf_bent: {
    duration: 3.8,
    focus: [0, 0.85, 0.14],
    radius: 0.96,
    defaultView: { azimuth: 72, elevation: 12 },
    props: [{ kind: 'chair', at: [0, 0, 0.6], facing: 0 }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0.02, 0.82, -0.04],
          pelvisRot: [8, 0, 0],
          spine: [2, 0, 0],
          head: [4, 0, 0],
          legL: flatFoot(0.1, 0.02, 0.071, 4),
          legR: {
            to: [-0.12, 0.32, -0.24],
            pole: [-0.15, 0, 1],
            footForward: [0, -0.7, 0.7],
            footUp: [0, 0.7, 0.7],
          },
          armL: hand([0.16, 0.9, 0.4], 'flat', [0.35, -0.3, -0.85], [0, -1, 0]),
          armR: hand([-0.16, 0.9, 0.4], 'flat', [-0.35, -0.3, -0.85], [0, -1, 0]),
        },
      },
      {
        at: 1.9,
        pose: {
          pelvis: [0.02, 0.92, -0.02],
          pelvisRot: [8, 0, 0],
          spine: [2, 0, 0],
          head: [4, 0, 0],
          legL: pitchedFoot(0.1, 0.17, 0.04, 40),
          legR: {
            to: [-0.12, 0.42, -0.22],
            pole: [-0.15, 0, 1],
            footForward: [0, -0.7, 0.7],
            footUp: [0, 0.7, 0.7],
          },
          armL: hand([0.16, 0.9, 0.4], 'flat', [0.35, -0.3, -0.85], [0, -1, 0]),
          armR: hand([-0.16, 0.9, 0.4], 'flat', [-0.35, -0.3, -0.85], [0, -1, 0]),
        },
      },
    ],
  },

  // 9. Dead bug — alternating opposite arm & leg extension while supine
  dead_bug: {
    duration: 5.2,
    focus: [0, 0.34, 0],
    radius: 1.08,
    defaultView: { azimuth: 56, elevation: 24 },
    props: [{ kind: 'mat', at: [0, 0, 0] }],
    keys: (() => {
      const tabletop: Pose3D = {
        pelvis: [0, 0.11, 0.05],
        pelvisRot: [-90, 0, 0],
        spine: [4, 0, 0],
        head: [8, 0, 0],
        legL: {
          to: [0.13, 0.52, 0.46],
          pole: [0.06, 1, 0],
          footForward: [0, 0.96, 0.25],
          footUp: [0, -0.25, 0.96],
        },
        legR: {
          to: [-0.13, 0.52, 0.46],
          pole: [-0.06, 1, 0],
          footForward: [0, 0.96, 0.25],
          footUp: [0, -0.25, 0.96],
        },
        armL: hand([0.2, 0.68, -0.38], 'open', [0.15, 0, 1]),
        armR: hand([-0.2, 0.68, -0.38], 'open', [-0.15, 0, 1]),
      }
      const extRightLegLeftArm: Pose3D = {
        ...tabletop,
        legR: {
          to: [-0.13, 0.16, 0.88],
          pole: [-0.05, 1, 0],
          footForward: [0, 0.92, 0.38],
          footUp: [0, -0.38, 0.92],
        },
        armL: hand([0.2, 0.18, -0.92], 'open', [0.3, -1, 0]),
      }
      const extLeftLegRightArm: Pose3D = {
        ...tabletop,
        legL: {
          to: [0.13, 0.16, 0.88],
          pole: [0.05, 1, 0],
          footForward: [0, 0.92, 0.38],
          footUp: [0, -0.38, 0.92],
        },
        armR: hand([-0.2, 0.18, -0.92], 'open', [-0.3, -1, 0]),
      }
      return [
        { at: 0, pose: tabletop },
        { at: 1.3, pose: extRightLegLeftArm },
        { at: 2.6, pose: tabletop },
        { at: 3.9, pose: extLeftLegRightArm },
      ]
    })(),
  },

  // 10. Side plank with top-leg hip abduction (forearm planted on mat, straight body line)
  side_plank_abduction: {
    duration: 3.4,
    focus: [0.08, 0.34, 0],
    radius: 1.04,
    defaultView: { azimuth: 16, elevation: 14 },
    props: [{ kind: 'mat', at: [0.06, 0, 0], yaw: 90 }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0.0, 0.29, 0],
          pelvisRot: [0, 0, 77],
          spine: [0, 0, -2],
          head: [0, 0, -4],
          legR: {
            to: [0.83, 0.08, 0.0],
            pole: [0, 0, 1],
            footForward: [0, 0, 1],
            footUp: [-0.95, 0.3, 0],
          },
          legL: {
            to: [0.83, 0.18, 0.0],
            pole: [0, 0, 1],
            footForward: [0, 0, 1],
            footUp: [-0.95, 0.3, 0],
          },
          armR: hand([-0.46, 0.04, 0.3], 'flat', [-0.15, -1, -0.55], [0, -1, 0]),
          armL: hand([-0.02, 0.42, 0.06], 'relaxed', [-0.3, 1, -0.3]),
        },
      },
      {
        at: 1.7,
        pose: {
          pelvis: [0.0, 0.3, 0],
          pelvisRot: [0, 0, 77],
          spine: [0, 0, -2],
          head: [0, 0, -4],
          legR: {
            to: [0.83, 0.08, 0.0],
            pole: [0, 0, 1],
            footForward: [0, 0, 1],
            footUp: [-0.95, 0.3, 0],
          },
          legL: {
            to: [0.74, 0.62, 0.0],
            pole: [0, 0, 1],
            footForward: [0, 0, 1],
            footUp: [-0.85, 0.52, 0],
          },
          armR: hand([-0.46, 0.04, 0.3], 'flat', [-0.15, -1, -0.55], [0, -1, 0]),
          armL: hand([-0.02, 0.43, 0.06], 'relaxed', [-0.3, 1, -0.3]),
        },
      },
    ],
  },

  // 11. Copenhagen plank (forearm on mat, top leg on chair, bottom leg hovering free underneath)
  copenhagen: {
    duration: 3.8,
    focus: [0.08, 0.35, 0],
    radius: 1.08,
    defaultView: { azimuth: 18, elevation: 15 },
    props: [
      { kind: 'mat', at: [-0.32, 0, 0], length: 1.15, width: 0.72, yaw: 90 },
      { kind: 'chair', at: [0.64, 0, 0], facing: -90 },
    ],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [-0.08, 0.41, 0],
          pelvisRot: [0, 0, 91],
          spine: [0, 0, 0],
          head: [0, 0, -2],
          legL: {
            to: [0.68, 0.49, 0.0],
            pole: [0, 0, 1],
            footForward: [0, 0, 1],
            footUp: [-1, 0, 0],
          },
          legR: {
            to: [0.56, 0.16, 0.04],
            pole: [0, 0, 1],
            footForward: [0, 0, 1],
            footUp: [-1, 0, 0],
          },
          armR: hand([-0.54, 0.04, 0.3], 'flat', [-0.12, -1, -0.55], [0, -1, 0]),
          armL: hand([-0.1, 0.56, 0.06], 'relaxed', [-0.25, 1, -0.3]),
        },
      },
      {
        at: 1.9,
        pose: {
          pelvis: [-0.08, 0.43, 0],
          pelvisRot: [0, 0, 91],
          spine: [0, 0, 0],
          head: [0, 0, -2],
          legL: {
            to: [0.68, 0.49, 0.0],
            pole: [0, 0, 1],
            footForward: [0, 0, 1],
            footUp: [-1, 0, 0],
          },
          legR: {
            to: [0.62, 0.3, 0.04],
            pole: [0, 0, 1],
            footForward: [0, 0, 1],
            footUp: [-1, 0, 0],
          },
          armR: hand([-0.54, 0.04, 0.3], 'flat', [-0.12, -1, -0.55], [0, -1, 0]),
          armL: hand([-0.1, 0.58, 0.06], 'relaxed', [-0.25, 1, -0.3]),
        },
      },
    ],
  },

  // 12. Single-leg glute bridge with heel on chair (upper back stays planted on mat)
  bridge_chair: {
    duration: 3.8,
    focus: [0, 0.42, 0.14],
    radius: 1.06,
    defaultView: { azimuth: 68, elevation: 16 },
    props: [
      { kind: 'mat', at: [0, 0, -0.18], length: 1.35 },
      { kind: 'chair', at: [0, 0, 0.86], facing: 180 },
    ],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0, 0.11, -0.02],
          pelvisRot: [-90, 0, 0],
          spine: [2, 0, 0],
          head: [4, 0, 0],
          legL: {
            to: [0.12, 0.52, 0.72],
            pole: [0.05, 1, 0],
            footForward: [0, 0.96, 0.25],
            footUp: [0, -0.25, 0.96],
          },
          legR: {
            to: [-0.12, 0.96, 0.14],
            pole: [-0.05, 0.1, 1],
            footForward: [0, 0.2, 0.98],
            footUp: [0, 0.98, -0.2],
          },
          armL: hand([0.28, 0.05, 0.06], 'flat', [0.5, 0, -0.8], [0, -1, 0]),
          armR: hand([-0.28, 0.05, 0.06], 'flat', [-0.5, 0, -0.8], [0, -1, 0]),
        },
      },
      {
        at: 1.7,
        pose: {
          pelvis: [0, 0.34, 0.04],
          pelvisRot: [-112, 0, 0],
          spine: [22, 0, 0],
          head: [6, 0, 0],
          legL: {
            to: [0.12, 0.52, 0.72],
            pole: [0.05, 1, 0],
            footForward: [0, 0.96, 0.25],
            footUp: [0, -0.25, 0.96],
          },
          legR: {
            to: [-0.12, 1.18, 0.18],
            pole: [-0.05, 0.1, 1],
            footForward: [0, 0.2, 0.98],
            footUp: [0, 0.98, -0.2],
          },
          armL: hand([0.28, 0.05, 0.08], 'flat', [0.5, 0, -0.8], [0, -1, 0]),
          armR: hand([-0.28, 0.05, 0.08], 'flat', [-0.5, 0, -0.8], [0, -1, 0]),
        },
      },
      {
        at: 2.3,
        pose: {
          pelvis: [0, 0.34, 0.04],
          pelvisRot: [-112, 0, 0],
          spine: [22, 0, 0],
          head: [6, 0, 0],
          legL: {
            to: [0.12, 0.52, 0.72],
            pole: [0.05, 1, 0],
            footForward: [0, 0.96, 0.25],
            footUp: [0, -0.25, 0.96],
          },
          legR: {
            to: [-0.12, 1.18, 0.18],
            pole: [-0.05, 0.1, 1],
            footForward: [0, 0.2, 0.98],
            footUp: [0, 0.98, -0.2],
          },
          armL: hand([0.28, 0.05, 0.08], 'flat', [0.5, 0, -0.8], [0, -1, 0]),
          armR: hand([-0.28, 0.05, 0.08], 'flat', [-0.5, 0, -0.8], [0, -1, 0]),
        },
      },
    ],
  },

  // 13. Eccentric Nordic hamstring curl (ankles anchored under pad)
  nordic_curl: {
    duration: 4.8,
    focus: [0, 0.58, 0.02],
    radius: 0.98,
    defaultView: { azimuth: 76, elevation: 14 },
    props: [
      { kind: 'mat', at: [0, 0, 0.04], length: 1.55 },
      { kind: 'pad', at: [0, 0.14, -0.66] },
    ],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0, 0.49, -0.2],
          pelvisRot: [4, 0, 0],
          spine: [0, 0, 0],
          head: [4, 0, 0],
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
          armL: hand([0.22, 0.78, 0.02], 'open', [0.4, -0.3, -0.85]),
          armR: hand([-0.22, 0.78, 0.02], 'open', [-0.4, -0.3, -0.85]),
        },
      },
      {
        at: 3.1,
        pose: {
          pelvis: [0, 0.29, 0.14],
          pelvisRot: [56, 0, 0],
          spine: [2, 0, 0],
          head: [-12, 0, 0],
          legL: {
            to: [0.13, 0.08, -0.64],
            pole: [0.05, -0.2, 1],
            footForward: [0, -0.96, -0.25],
            footUp: [0, 0.25, -0.96],
          },
          legR: {
            to: [-0.13, 0.08, -0.64],
            pole: [-0.05, -0.2, 1],
            footForward: [0, -0.96, -0.25],
            footUp: [0, 0.25, -0.96],
          },
          armL: hand([0.24, 0.24, 0.62], 'open', [0.5, 0.3, -0.75]),
          armR: hand([-0.24, 0.24, 0.62], 'open', [-0.5, 0.3, -0.75]),
        },
      },
      {
        at: 3.7,
        pose: {
          pelvis: [0, 0.22, 0.2],
          pelvisRot: [72, 0, 0],
          spine: [2, 0, 0],
          head: [-18, 0, 0],
          legL: {
            to: [0.13, 0.08, -0.64],
            pole: [0.05, -0.2, 1],
            footForward: [0, -0.96, -0.25],
            footUp: [0, 0.25, -0.96],
          },
          legR: {
            to: [-0.13, 0.08, -0.64],
            pole: [-0.05, -0.2, 1],
            footForward: [0, -0.96, -0.25],
            footUp: [0, 0.25, -0.96],
          },
          armL: hand([0.25, 0.04, 0.68], 'flat', [0.5, 0.6, -0.5], [0, -1, 0]),
          armR: hand([-0.25, 0.04, 0.68], 'flat', [-0.5, 0.6, -0.5], [0, -1, 0]),
        },
      },
    ],
  },

  // 14. Eccentric hamstring bridge (up on two heels on chair, slow down on one leg)
  hamstring_bridge: {
    duration: 5.0,
    focus: [0, 0.4, 0.14],
    radius: 1.06,
    defaultView: { azimuth: 68, elevation: 16 },
    props: [
      { kind: 'mat', at: [0, 0, -0.18], length: 1.35 },
      { kind: 'chair', at: [0, 0, 0.86], facing: 180 },
    ],
    keys: (() => {
      const arms = {
        armL: hand([0.28, 0.05, 0.06], 'flat', [0.5, 0, -0.8], [0, -1, 0]),
        armR: hand([-0.28, 0.05, 0.06], 'flat', [-0.5, 0, -0.8], [0, -1, 0]),
      }
      const heelL: LimbTarget = {
        to: [0.12, 0.52, 0.72],
        pole: [0.05, 1, 0],
        footForward: [0, 0.96, 0.25],
        footUp: [0, -0.25, 0.96],
      }
      const heelR: LimbTarget = {
        to: [-0.12, 0.52, 0.72],
        pole: [-0.05, 1, 0],
        footForward: [0, 0.96, 0.25],
        footUp: [0, -0.25, 0.96],
      }
      return [
        {
          at: 0,
          pose: {
            pelvis: [0, 0.11, -0.02],
            pelvisRot: [-90, 0, 0],
            spine: [2, 0, 0],
            head: [4, 0, 0],
            legL: heelL,
            legR: heelR,
            ...arms,
          },
        },
        {
          at: 1.1,
          pose: {
            pelvis: [0, 0.34, 0.04],
            pelvisRot: [-112, 0, 0],
            spine: [22, 0, 0],
            head: [6, 0, 0],
            legL: heelL,
            legR: heelR,
            ...arms,
          },
        },
        {
          at: 1.7,
          pose: {
            pelvis: [0, 0.34, 0.04],
            pelvisRot: [-112, 0, 0],
            spine: [22, 0, 0],
            head: [6, 0, 0],
            legL: heelL,
            legR: {
              to: [-0.12, 1.12, 0.26],
              pole: [-0.05, 0.2, 1],
              footForward: [0, 0.25, 0.96],
              footUp: [0, 0.96, -0.25],
            },
            ...arms,
          },
        },
        {
          at: 4.2,
          pose: {
            pelvis: [0, 0.11, -0.02],
            pelvisRot: [-90, 0, 0],
            spine: [2, 0, 0],
            head: [4, 0, 0],
            legL: heelL,
            legR: {
              to: [-0.12, 0.74, 0.48],
              pole: [-0.05, 0.6, 0.8],
              footForward: [0, 0.5, 0.86],
              footUp: [0, 0.86, -0.5],
            },
            ...arms,
          },
        },
      ]
    })(),
  },

  // 15. Pallof press — anti-rotation cable press straight forward from chest
  pallof_press: {
    duration: 3.8,
    focus: [-0.16, 0.92, 0.14],
    radius: 1.04,
    defaultView: { azimuth: 32, elevation: 14 },
    props: [{ kind: 'cable', anchor: [-1.05, 1.16, 0.24] }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0, 0.84, 0],
          pelvisRot: [8, 0, 0],
          spine: [0, 0, 0],
          head: [-4, 0, 0],
          legL: flatFoot(0.22, 0.02, 0.071, 10),
          legR: flatFoot(-0.22, 0.02, 0.071, -10),
          armL: hand([0.04, 1.16, 0.22], 'grip', [0.85, -0.25, -0.4]),
          armR: hand([-0.04, 1.16, 0.22], 'grip', [-0.85, -0.25, -0.4]),
        },
      },
      {
        at: 1.1,
        ease: 'hold',
        pose: {
          pelvis: [0, 0.84, 0],
          pelvisRot: [8, 0, 0],
          spine: [0, 0, 0],
          head: [-4, 0, 0],
          legL: flatFoot(0.22, 0.02, 0.071, 10),
          legR: flatFoot(-0.22, 0.02, 0.071, -10),
          armL: hand([0.03, 1.16, 0.64], 'grip', [0.75, -0.35, -0.4]),
          armR: hand([-0.03, 1.16, 0.64], 'grip', [-0.75, -0.35, -0.4]),
        },
      },
      {
        at: 2.6,
        pose: {
          pelvis: [0, 0.84, 0],
          pelvisRot: [8, 0, 0],
          spine: [0, 0, 0],
          head: [-4, 0, 0],
          legL: flatFoot(0.22, 0.02, 0.071, 10),
          legR: flatFoot(-0.22, 0.02, 0.071, -10),
          armL: hand([0.03, 1.16, 0.64], 'grip', [0.75, -0.35, -0.4]),
          armR: hand([-0.03, 1.16, 0.64], 'grip', [-0.75, -0.35, -0.4]),
        },
      },
    ],
  },

  // 16. Plank shoulder taps — rock-steady high plank, alternating hand tapping opposite shoulder
  shoulder_taps: {
    duration: 3.6,
    focus: [0, 0.36, -0.08],
    radius: 1.08,
    defaultView: { azimuth: 38, elevation: 20 },
    props: [{ kind: 'mat', at: [0, 0, -0.1] }],
    keys: (() => {
      const base: Pose3D = {
        pelvis: [0, 0.42, -0.18],
        pelvisRot: [72, 0, 0],
        spine: [0, 0, 0],
        head: [-14, 0, 0],
        legL: {
          to: [0.22, 0.09, -0.94],
          pole: [0.1, -0.4, 0.9],
          footForward: [0, -0.92, -0.38],
          footUp: [0, 0.38, -0.92],
        },
        legR: {
          to: [-0.22, 0.09, -0.94],
          pole: [-0.1, -0.4, 0.9],
          footForward: [0, -0.92, -0.38],
          footUp: [0, 0.38, -0.92],
        },
        armL: hand([0.2, 0.04, 0.36], 'flat', [0.25, 0.3, -0.9], [0, -1, 0]),
        armR: hand([-0.2, 0.04, 0.36], 'flat', [-0.25, 0.3, -0.9], [0, -1, 0]),
      }
      return [
        { at: 0, pose: base },
        {
          at: 0.9,
          pose: {
            ...base,
            armR: hand([0.16, 0.56, 0.34], 'open', [-0.45, -0.6, -0.5]),
          },
        },
        { at: 1.8, pose: base },
        {
          at: 2.7,
          pose: {
            ...base,
            armL: hand([-0.16, 0.56, 0.34], 'open', [0.45, -0.6, -0.5]),
          },
        },
      ]
    })(),
  },

  // 17. Pogo hops — crisp elastic vertical ankle plyometrics
  pogo_hops: {
    duration: 0.82,
    focus: [0, 0.94, 0],
    radius: 1.0,
    defaultView: { azimuth: 52, elevation: 10 },
    props: [],
    keys: [
      {
        at: 0,
        pose: standingBase({
          pelvis: [0, 0.89, 0],
          pelvisRot: [4, 0, 0],
          legL: flatFoot(0.11, 0, 0.071, 4),
          legR: flatFoot(-0.11, 0, 0.071, -4),
          armL: hand([0.24, 1.02, 0.14], 'relaxed', [0.4, -0.2, -0.85]),
          armR: hand([-0.24, 1.02, 0.14], 'relaxed', [-0.4, -0.2, -0.85]),
        }),
      },
      {
        at: 0.41,
        pose: standingBase({
          pelvis: [0, 1.08, 0],
          pelvisRot: [2, 0, 0],
          legL: pitchedFoot(0.11, 0.25, 0, 38),
          legR: pitchedFoot(-0.11, 0.25, 0, 38),
          armL: hand([0.24, 1.24, 0.18], 'relaxed', [0.4, -0.2, -0.85]),
          armR: hand([-0.24, 1.24, 0.18], 'relaxed', [-0.4, -0.2, -0.85]),
        }),
      },
    ],
  },

  // 18. Isometric wall sit (back flat against studio wall, thighs horizontal)
  wall_sit: {
    duration: 4.0,
    focus: [0, 0.68, 0.02],
    radius: 0.94,
    defaultView: { azimuth: 66, elevation: 14 },
    props: [{ kind: 'wall', at: [0, 0, -0.34] }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0, 0.51, -0.21],
          pelvisRot: [0, 0, 0],
          spine: [0, 0, 0],
          head: [0, 0, 0],
          legL: flatFoot(0.14, 0.24, 0.071, 6),
          legR: flatFoot(-0.14, 0.24, 0.071, -6),
          armL: hand([0.22, 0.56, 0.04], 'relaxed', [0.3, -0.3, -0.9]),
          armR: hand([-0.22, 0.56, 0.04], 'relaxed', [-0.3, -0.3, -0.9]),
        },
      },
      {
        at: 2.0,
        pose: {
          pelvis: [0, 0.505, -0.21],
          pelvisRot: [0, 0, 0],
          spine: [-1.5, 0, 0],
          head: [0, 0, 0],
          legL: flatFoot(0.14, 0.24, 0.071, 6),
          legR: flatFoot(-0.14, 0.24, 0.071, -6),
          armL: hand([0.22, 0.555, 0.05], 'relaxed', [0.3, -0.3, -0.9]),
          armR: hand([-0.22, 0.555, 0.05], 'relaxed', [-0.3, -0.3, -0.9]),
        },
      },
    ],
  },

  // 19. Forearm side plank isometric hold (stacked feet, elbow on mat, straight body line)
  side_plank: {
    duration: 4.0,
    focus: [0.08, 0.32, 0],
    radius: 1.04,
    defaultView: { azimuth: 16, elevation: 14 },
    props: [{ kind: 'mat', at: [0.06, 0, 0], yaw: 90 }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0.0, 0.29, 0],
          pelvisRot: [0, 0, 77],
          spine: [0, 0, -2],
          head: [0, 0, -4],
          legR: {
            to: [0.83, 0.08, 0.0],
            pole: [0, 0, 1],
            footForward: [0, 0, 1],
            footUp: [-0.95, 0.3, 0],
          },
          legL: {
            to: [0.83, 0.17, 0.0],
            pole: [0, 0, 1],
            footForward: [0, 0, 1],
            footUp: [-0.95, 0.3, 0],
          },
          armR: hand([-0.46, 0.04, 0.3], 'flat', [-0.15, -1, -0.55], [0, -1, 0]),
          armL: hand([-0.02, 0.42, 0.06], 'relaxed', [-0.3, 1, -0.3]),
        },
      },
      {
        at: 2.0,
        pose: {
          pelvis: [0.0, 0.31, 0],
          pelvisRot: [0, 0, 77],
          spine: [0, 0, -2],
          head: [0, 0, -4],
          legR: {
            to: [0.83, 0.08, 0.0],
            pole: [0, 0, 1],
            footForward: [0, 0, 1],
            footUp: [-0.95, 0.3, 0],
          },
          legL: {
            to: [0.83, 0.17, 0.0],
            pole: [0, 0, 1],
            footForward: [0, 0, 1],
            footUp: [-0.95, 0.3, 0],
          },
          armR: hand([-0.46, 0.04, 0.3], 'flat', [-0.15, -1, -0.55], [0, -1, 0]),
          armL: hand([-0.02, 0.44, 0.06], 'relaxed', [-0.3, 1, -0.3]),
        },
      },
    ],
  },

  // 20. Prone superman back extension (arms overhead, legs & chest lift together)
  superman: {
    duration: 3.8,
    focus: [0, 0.22, 0.02],
    radius: 1.08,
    defaultView: { azimuth: 66, elevation: 18 },
    props: [{ kind: 'mat', at: [0, 0, 0] }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0, 0.11, 0],
          pelvisRot: [90, 0, 0],
          spine: [0, 0, 0],
          head: [0, 0, 0],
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
          armL: hand([0.2, 0.08, 0.96], 'open', [0.2, 0.8, 0], [0, -1, 0]),
          armR: hand([-0.2, 0.08, 0.96], 'open', [-0.2, 0.8, 0], [0, -1, 0]),
        },
      },
      {
        at: 1.5,
        pose: {
          pelvis: [0, 0.11, 0],
          pelvisRot: [88, 0, 0],
          spine: [-24, 0, 0],
          head: [8, 0, 0],
          legL: {
            to: [0.12, 0.3, -0.8],
            pole: [0, -1, 0],
            footForward: [0, -0.25, -0.96],
            footUp: [0, 0.96, -0.25],
          },
          legR: {
            to: [-0.12, 0.3, -0.8],
            pole: [0, -1, 0],
            footForward: [0, -0.25, -0.96],
            footUp: [0, 0.96, -0.25],
          },
          armL: hand([0.22, 0.38, 0.92], 'open', [0.2, 0.8, 0], [0, -1, 0]),
          armR: hand([-0.22, 0.38, 0.92], 'open', [-0.2, 0.8, 0], [0, -1, 0]),
        },
      },
      {
        at: 2.3,
        pose: {
          pelvis: [0, 0.11, 0],
          pelvisRot: [88, 0, 0],
          spine: [-24, 0, 0],
          head: [8, 0, 0],
          legL: {
            to: [0.12, 0.3, -0.8],
            pole: [0, -1, 0],
            footForward: [0, -0.25, -0.96],
            footUp: [0, 0.96, -0.25],
          },
          legR: {
            to: [-0.12, 0.3, -0.8],
            pole: [0, -1, 0],
            footForward: [0, -0.25, -0.96],
            footUp: [0, 0.96, -0.25],
          },
          armL: hand([0.22, 0.38, 0.92], 'open', [0.2, 0.8, 0], [0, -1, 0]),
          armR: hand([-0.22, 0.38, 0.92], 'open', [-0.2, 0.8, 0], [0, -1, 0]),
        },
      },
    ],
  },

  // 21. Chair squat (sit-to-stand touching seat without hands)
  chair_squat: {
    duration: 3.8,
    focus: [0, 0.74, 0.02],
    radius: 0.96,
    defaultView: { azimuth: 62, elevation: 14 },
    props: [{ kind: 'chair', at: [0, 0, -0.34], facing: 0 }],
    keys: [
      {
        at: 0,
        pose: standingBase({
          pelvis: [0, 0.92, 0.16],
          legL: flatFoot(0.16, 0.18, 0.071, 8),
          legR: flatFoot(-0.16, 0.18, 0.071, -8),
          armL: hand([0.26, 0.86, 0.22], 'relaxed'),
          armR: hand([-0.26, 0.86, 0.22], 'relaxed'),
        }),
      },
      {
        at: 2.4,
        pose: {
          pelvis: [0, 0.54, -0.2],
          pelvisRot: [18, 0, 0],
          spine: [4, 0, 0],
          head: [-10, 0, 0],
          legL: flatFoot(0.16, 0.18, 0.071, 8),
          legR: flatFoot(-0.16, 0.18, 0.071, -8),
          armL: hand([0.2, 0.88, 0.42], 'open'),
          armR: hand([-0.2, 0.88, 0.42], 'open'),
        },
      },
    ],
  },

  // 22. Incline push-up (hands on chair seat edge)
  incline_push_up: {
    duration: 3.2,
    focus: [0, 0.54, 0.04],
    radius: 1.04,
    defaultView: { azimuth: 66, elevation: 14 },
    props: [{ kind: 'chair', at: [0, 0, 0.74], facing: 180 }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0, 0.55, -0.1],
          pelvisRot: [54, 0, 0],
          spine: [0, 0, 0],
          head: [-14, 0, 0],
          legL: {
            to: [0.12, 0.09, -0.78],
            pole: [0.08, -0.4, 0.9],
            footForward: [0, -0.9, -0.42],
            footUp: [0, 0.42, -0.9],
          },
          legR: {
            to: [-0.12, 0.09, -0.78],
            pole: [-0.08, -0.4, 0.9],
            footForward: [0, -0.9, -0.42],
            footUp: [0, 0.42, -0.9],
          },
          armL: hand([0.22, 0.47, 0.55], 'flat', [0.55, -0.1, -0.8], [0, -1, 0]),
          armR: hand([-0.22, 0.47, 0.55], 'flat', [-0.55, -0.1, -0.8], [0, -1, 0]),
        },
      },
      {
        at: 1.8,
        pose: {
          pelvis: [0, 0.44, -0.05],
          pelvisRot: [63, 0, 0],
          spine: [0, 0, 0],
          head: [-16, 0, 0],
          legL: {
            to: [0.12, 0.09, -0.78],
            pole: [0.08, -0.4, 0.9],
            footForward: [0, -0.9, -0.42],
            footUp: [0, 0.42, -0.9],
          },
          legR: {
            to: [-0.12, 0.09, -0.78],
            pole: [-0.08, -0.4, 0.9],
            footForward: [0, -0.9, -0.42],
            footUp: [0, 0.42, -0.9],
          },
          armL: hand([0.22, 0.47, 0.55], 'flat', [0.65, 0.1, -0.75], [0, -1, 0]),
          armR: hand([-0.22, 0.47, 0.55], 'flat', [-0.65, 0.1, -0.75], [0, -1, 0]),
        },
      },
    ],
  },

  // 23. Chair triceps dips (hands gripping front edge of chair behind hips)
  chair_dips: {
    duration: 3.2,
    focus: [0, 0.52, 0.06],
    radius: 0.98,
    defaultView: { azimuth: 62, elevation: 14 },
    props: [{ kind: 'chair', at: [0, 0, -0.36], facing: 0 }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0, 0.47, 0.06],
          pelvisRot: [4, 0, 0],
          spine: [0, 0, 0],
          head: [0, 0, 0],
          legL: flatFoot(0.13, 0.62, 0.071, 5),
          legR: flatFoot(-0.13, 0.62, 0.071, -5),
          armL: hand([0.22, 0.47, -0.16], 'flat', [0.15, 0.2, -0.95], [0, -1, 0]),
          armR: hand([-0.22, 0.47, -0.16], 'flat', [-0.15, 0.2, -0.95], [0, -1, 0]),
        },
      },
      {
        at: 1.8,
        pose: {
          pelvis: [0, 0.26, 0.1],
          pelvisRot: [8, 0, 0],
          spine: [2, 0, 0],
          head: [0, 0, 0],
          legL: flatFoot(0.13, 0.62, 0.071, 5),
          legR: flatFoot(-0.13, 0.62, 0.071, -5),
          armL: hand([0.22, 0.47, -0.16], 'flat', [0.15, 0.35, -0.92], [0, -1, 0]),
          armR: hand([-0.22, 0.47, -0.16], 'flat', [-0.15, 0.35, -0.92], [0, -1, 0]),
        },
      },
    ],
  },

  // 24. Incline mountain climber (hands on chair seat edge, alternating brisk knee drives)
  incline_mountain_climber: {
    duration: 1.5,
    focus: [0, 0.52, 0.04],
    radius: 1.04,
    defaultView: { azimuth: 68, elevation: 14 },
    props: [{ kind: 'chair', at: [0, 0, 0.74], facing: 180 }],
    keys: (() => {
      const common = {
        pelvis: [0, 0.54, -0.1] as V3,
        pelvisRot: [55, 0, 0] as V3,
        spine: [2, 0, 0] as V3,
        head: [-14, 0, 0] as V3,
        armL: hand([0.2, 0.47, 0.55], 'flat', [0.4, -0.2, -0.85], [0, -1, 0]),
        armR: hand([-0.2, 0.47, 0.55], 'flat', [-0.4, -0.2, -0.85], [0, -1, 0]),
      }
      const backL: LimbTarget = {
        to: [0.12, 0.09, -0.78],
        pole: [0.06, -0.4, 0.9],
        footForward: [0, -0.9, -0.42],
        footUp: [0, 0.42, -0.9],
      }
      const backR: LimbTarget = {
        to: [-0.12, 0.09, -0.78],
        pole: [-0.06, -0.4, 0.9],
        footForward: [0, -0.9, -0.42],
        footUp: [0, 0.42, -0.9],
      }
      const driveL: LimbTarget = {
        to: [0.12, 0.22, -0.02],
        pole: [0.08, -0.1, 1],
        footForward: [0, -0.6, -0.8],
        footUp: [0, 0.8, -0.6],
      }
      const driveR: LimbTarget = {
        to: [-0.12, 0.22, -0.02],
        pole: [-0.08, -0.1, 1],
        footForward: [0, -0.6, -0.8],
        footUp: [0, 0.8, -0.6],
      }
      return [
        { at: 0, pose: { ...common, legL: driveL, legR: backR } },
        { at: 0.75, pose: { ...common, legL: backL, legR: driveR } },
      ]
    })(),
  },

  // 25. Pike push-up (inverted-V pike, head lowers forward between hands)
  pike_push_up: {
    duration: 3.4,
    focus: [0, 0.48, -0.04],
    radius: 0.98,
    defaultView: { azimuth: 68, elevation: 14 },
    props: [{ kind: 'mat', at: [0, 0, -0.04] }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0, 0.84, -0.18],
          pelvisRot: [128, 0, 0],
          spine: [4, 0, 0],
          head: [-6, 0, 0],
          legL: pitchedFoot(0.14, 0.12, -0.58, 22),
          legR: pitchedFoot(-0.14, 0.12, -0.58, 22),
          armL: hand([0.24, 0.04, 0.44], 'flat', [0.55, 0.35, -0.75], [0, -1, 0]),
          armR: hand([-0.24, 0.04, 0.44], 'flat', [-0.55, 0.35, -0.75], [0, -1, 0]),
        },
      },
      {
        at: 1.8,
        pose: {
          pelvis: [0, 0.74, -0.06],
          pelvisRot: [134, 0, 0],
          spine: [4, 0, 0],
          head: [-6, 0, 0],
          legL: pitchedFoot(0.14, 0.14, -0.58, 30),
          legR: pitchedFoot(-0.14, 0.14, -0.58, 30),
          armL: hand([0.24, 0.04, 0.44], 'flat', [0.65, 0.55, -0.5], [0, -1, 0]),
          armR: hand([-0.24, 0.04, 0.44], 'flat', [-0.65, 0.55, -0.5], [0, -1, 0]),
        },
      },
    ],
  },

  // 26. Prone Y-T-W scapular raises (clearly visible from elevated front-3/4 angle!)
  prone_ytw: {
    duration: 6.0,
    focus: [0, 0.2, 0.14],
    radius: 1.06,
    defaultView: { azimuth: 32, elevation: 42 },
    props: [{ kind: 'mat', at: [0, 0, 0] }],
    keys: (() => {
      const body = {
        pelvis: [0, 0.11, 0] as V3,
        pelvisRot: [90, 0, 0] as V3,
        spine: [-8, 0, 0] as V3,
        head: [4, 0, 0] as V3,
        legL: {
          to: [0.12, 0.08, -0.84] as V3,
          pole: [0, -1, 0] as V3,
          footForward: [0, -0.45, -0.89] as V3,
          footUp: [0, 0.89, -0.45] as V3,
        },
        legR: {
          to: [-0.12, 0.08, -0.84] as V3,
          pole: [0, -1, 0] as V3,
          footForward: [0, -0.45, -0.89] as V3,
          footUp: [0, 0.89, -0.45] as V3,
        },
      }
      return [
        // Y
        {
          at: 0,
          pose: {
            ...body,
            armL: hand([0.46, 0.3, 0.86], 'open', [0.2, 1, 0], [-1, 0, 0]),
            armR: hand([-0.46, 0.3, 0.86], 'open', [-0.2, 1, 0], [1, 0, 0]),
          },
        },
        // T
        {
          at: 2.0,
          pose: {
            ...body,
            armL: hand([0.66, 0.28, 0.44], 'open', [0, 1, -0.2], [0, -0.4, 0.9]),
            armR: hand([-0.66, 0.28, 0.44], 'open', [0, 1, -0.2], [0, -0.4, 0.9]),
          },
        },
        // W
        {
          at: 4.0,
          pose: {
            ...body,
            armL: hand([0.42, 0.3, 0.54], 'open', [0.6, 0.3, -0.75], [-0.4, -0.8, 0]),
            armR: hand([-0.42, 0.3, 0.54], 'open', [-0.6, 0.3, -0.75], [0.4, -0.8, 0]),
          },
        },
      ]
    })(),
  },

  // 27. Hollow body hold (lumbar flat, shoulders & legs hovering, arms overhead)
  hollow_hold: {
    duration: 4.0,
    focus: [0, 0.28, 0],
    radius: 1.08,
    defaultView: { azimuth: 68, elevation: 16 },
    props: [{ kind: 'mat', at: [0, 0, 0] }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0, 0.11, 0],
          pelvisRot: [-82, 0, 0],
          spine: [28, 0, 0],
          head: [18, 0, 0],
          legL: {
            to: [0.09, 0.28, 0.84],
            pole: [0, 1, 0],
            footForward: [0, 0.65, 0.76],
            footUp: [0, -0.76, 0.65],
          },
          legR: {
            to: [-0.09, 0.28, 0.84],
            pole: [0, 1, 0],
            footForward: [0, 0.65, 0.76],
            footUp: [0, -0.76, 0.65],
          },
          armL: hand([0.16, 0.44, -0.86], 'open', [0.2, -1, 0]),
          armR: hand([-0.16, 0.44, -0.86], 'open', [-0.2, -1, 0]),
        },
      },
      {
        at: 2.0,
        pose: {
          pelvis: [0, 0.11, 0],
          pelvisRot: [-81, 0, 0],
          spine: [30, 0, 0],
          head: [20, 0, 0],
          legL: {
            to: [0.09, 0.3, 0.84],
            pole: [0, 1, 0],
            footForward: [0, 0.65, 0.76],
            footUp: [0, -0.76, 0.65],
          },
          legR: {
            to: [-0.09, 0.3, 0.84],
            pole: [0, 1, 0],
            footForward: [0, 0.65, 0.76],
            footUp: [0, -0.76, 0.65],
          },
          armL: hand([0.16, 0.46, -0.86], 'open', [0.2, -1, 0]),
          armR: hand([-0.16, 0.46, -0.86], 'open', [-0.2, -1, 0]),
        },
      },
    ],
  },

  // 28. High-knee march in place (warm-up)
  march: {
    duration: 1.5,
    focus: [0, 0.9, 0],
    radius: 0.96,
    defaultView: { azimuth: 56, elevation: 10 },
    props: [],
    keys: [
      {
        at: 0,
        pose: standingBase({
          pelvis: [-0.02, 0.92, 0],
          spine: [0, 6, 0],
          legL: {
            to: [0.12, 0.48, 0.36],
            pole: [0.05, 0.2, 1],
            footForward: [0, -0.15, 0.98],
            footUp: [0, 0.98, 0.15],
          },
          legR: flatFoot(-0.11, 0, 0.071, -4),
          armL: hand([0.24, 0.96, -0.18], 'relaxed', [0.25, -0.3, -0.9]),
          armR: hand([-0.22, 1.18, 0.28], 'relaxed', [-0.25, -0.6, -0.75]),
        }),
      },
      {
        at: 0.75,
        pose: standingBase({
          pelvis: [0.02, 0.92, 0],
          spine: [0, -6, 0],
          legL: flatFoot(0.11, 0, 0.071, 4),
          legR: {
            to: [-0.12, 0.48, 0.36],
            pole: [-0.05, 0.2, 1],
            footForward: [0, -0.15, 0.98],
            footUp: [0, 0.98, 0.15],
          },
          armL: hand([0.22, 1.18, 0.28], 'relaxed', [0.25, -0.6, -0.75]),
          armR: hand([-0.24, 0.96, -0.18], 'relaxed', [-0.25, -0.3, -0.9]),
        }),
      },
    ],
  },

  // 29. Pendulum leg swings front-to-back (one hand on chair backrest)
  leg_swings: {
    duration: 2.0,
    focus: [0, 0.88, 0.04],
    radius: 1.04,
    defaultView: { azimuth: 76, elevation: 10 },
    props: [{ kind: 'chair', at: [-0.5, 0, 0.08], facing: -90 }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [-0.02, 0.92, 0],
          pelvisRot: [-4, 0, 0],
          spine: [0, 0, 0],
          head: [0, 0, 0],
          legR: flatFoot(-0.11, 0, 0.071, -4),
          legL: {
            to: [0.13, 0.34, 0.64],
            pole: [0.05, 0.5, 0.86],
            footForward: [0, 0.65, 0.76],
            footUp: [0, 0.76, -0.65],
          },
          armR: hand([-0.3, 0.9, 0.08], 'flat', [-0.6, -0.3, -0.7], [0, -1, 0]),
          armL: hand([0.28, 0.92, -0.14], 'relaxed'),
        },
      },
      {
        at: 1.0,
        pose: {
          pelvis: [-0.02, 0.92, 0],
          pelvisRot: [6, 0, 0],
          spine: [-4, 0, 0],
          head: [0, 0, 0],
          legR: flatFoot(-0.11, 0, 0.071, -4),
          legL: {
            to: [0.13, 0.26, -0.58],
            pole: [0.05, -0.4, 0.9],
            footForward: [0, -0.65, 0.76],
            footUp: [0, 0.76, 0.65],
          },
          armR: hand([-0.3, 0.9, 0.08], 'flat', [-0.6, -0.3, -0.7], [0, -1, 0]),
          armL: hand([0.28, 0.92, 0.22], 'relaxed'),
        },
      },
    ],
  },

  // 30. Standing quad stretch (one hand on chair backrest, other holding ankle to glute)
  quad_stretch: {
    duration: 4.0,
    focus: [0, 0.88, 0],
    radius: 0.98,
    defaultView: { azimuth: 72, elevation: 10 },
    props: [{ kind: 'chair', at: [-0.5, 0, 0.08], facing: -90 }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [-0.02, 0.92, 0],
          pelvisRot: [2, 0, 0],
          spine: [0, 0, 0],
          head: [0, 0, 0],
          legR: flatFoot(-0.11, 0, 0.071, -4),
          legL: {
            to: [0.11, 0.76, -0.22],
            pole: [0.05, -0.15, 0.98],
            footForward: [0, -0.94, -0.32],
            footUp: [0, 0.32, -0.94],
          },
          armR: hand([-0.3, 0.9, 0.08], 'flat', [-0.6, -0.3, -0.7], [0, -1, 0]),
          armL: hand([0.14, 0.76, -0.22], 'grip', [0.35, -0.2, -0.9]),
        },
      },
      {
        at: 2.0,
        pose: {
          pelvis: [-0.02, 0.92, 0.01],
          pelvisRot: [0, 0, 0],
          spine: [-2, 0, 0],
          head: [0, 0, 0],
          legR: flatFoot(-0.11, 0, 0.071, -4),
          legL: {
            to: [0.11, 0.79, -0.2],
            pole: [0.05, -0.15, 0.98],
            footForward: [0, -0.94, -0.32],
            footUp: [0, 0.32, -0.94],
          },
          armR: hand([-0.3, 0.9, 0.08], 'flat', [-0.6, -0.3, -0.7], [0, -1, 0]),
          armL: hand([0.14, 0.79, -0.2], 'grip', [0.35, -0.2, -0.9]),
        },
      },
    ],
  },

  // 31. Wall calf stretch (back leg straight, heel glued to floor, hands pressing wall)
  calf_wall: {
    duration: 4.0,
    focus: [0, 0.86, 0.1],
    radius: 1.04,
    defaultView: { azimuth: 76, elevation: 12 },
    props: [{ kind: 'wall', at: [0, 0, 0.7] }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0, 0.84, 0.02],
          pelvisRot: [20, 0, 0],
          spine: [0, 0, 0],
          head: [-8, 0, 0],
          legL: flatFoot(0.12, 0.3, 0.071, 2),
          legR: flatFoot(-0.12, -0.5, 0.071, -2),
          armL: hand([0.2, 1.24, 0.64], 'flat', [0.35, -0.5, -0.75], [0, 0, 1]),
          armR: hand([-0.2, 1.24, 0.64], 'flat', [-0.35, -0.5, -0.75], [0, 0, 1]),
        },
      },
      {
        at: 2.0,
        pose: {
          pelvis: [0, 0.82, 0.1],
          pelvisRot: [24, 0, 0],
          spine: [0, 0, 0],
          head: [-10, 0, 0],
          legL: flatFoot(0.12, 0.3, 0.071, 2),
          legR: flatFoot(-0.12, -0.5, 0.071, -2),
          armL: hand([0.2, 1.24, 0.64], 'flat', [0.45, -0.5, -0.7], [0, 0, 1]),
          armR: hand([-0.2, 1.24, 0.64], 'flat', [-0.45, -0.5, -0.7], [0, 0, 1]),
        },
      },
    ],
  },

  // 32. Slow alternating lateral lunges (warm-up)
  side_lunge: {
    duration: 4.8,
    focus: [0, 0.82, 0.02],
    radius: 1.06,
    defaultView: { azimuth: 16, elevation: 14 },
    props: [],
    keys: (() => {
      const wideL = flatFoot(0.54, 0, 0.071, 10)
      const wideR = flatFoot(-0.54, 0, 0.071, -10)
      const mid: Pose3D = {
        pelvis: [0, 0.84, -0.02],
        pelvisRot: [6, 0, 0],
        spine: [0, 0, 0],
        head: [0, 0, 0],
        legL: wideL,
        legR: wideR,
        armL: hand([0.22, 1.0, 0.24], 'relaxed', [0.45, -0.3, -0.8]),
        armR: hand([-0.22, 1.0, 0.24], 'relaxed', [-0.45, -0.3, -0.8]),
      }
      return [
        { at: 0, pose: mid },
        {
          at: 1.2,
          pose: {
            pelvis: [0.34, 0.64, -0.08],
            pelvisRot: [16, 0, 0],
            spine: [4, 0, 0],
            head: [-8, 0, 0],
            legL: wideL,
            legR: wideR,
            armL: hand([0.42, 0.88, 0.34], 'open', [0.45, -0.3, -0.8]),
            armR: hand([0.14, 0.88, 0.34], 'open', [-0.45, -0.3, -0.8]),
          },
        },
        { at: 2.4, pose: mid },
        {
          at: 3.6,
          pose: {
            pelvis: [-0.34, 0.64, -0.08],
            pelvisRot: [16, 0, 0],
            spine: [4, 0, 0],
            head: [-8, 0, 0],
            legL: wideL,
            legR: wideR,
            armL: hand([-0.14, 0.88, 0.34], 'open', [0.45, -0.3, -0.8]),
            armR: hand([-0.42, 0.88, 0.34], 'open', [-0.45, -0.3, -0.8]),
          },
        },
      ]
    })(),
  },

  // 33. Kneeling hip flexor (psoas) stretch with hand on chair
  psoas_kneeling: {
    duration: 4.0,
    focus: [0, 0.66, 0.06],
    radius: 0.96,
    defaultView: { azimuth: 72, elevation: 12 },
    props: [
      { kind: 'mat', at: [0, 0, 0.04], length: 1.45 },
      { kind: 'chair', at: [-0.52, 0, 0.14], facing: -90 },
    ],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0, 0.52, 0.02],
          pelvisRot: [2, 0, 0],
          spine: [0, 0, 0],
          head: [0, 0, 0],
          legL: flatFoot(0.12, 0.42, 0.071, 4),
          legR: {
            to: [-0.12, 0.08, -0.62],
            pole: [-0.05, 0, 1],
            footForward: [0, -0.94, -0.32],
            footUp: [0, 0.32, -0.94],
          },
          armR: hand([-0.32, 0.9, 0.14], 'flat', [-0.5, -0.3, -0.75], [0, -1, 0]),
          armL: hand([0.16, 0.56, 0.3], 'relaxed', [0.4, -0.3, -0.8]),
        },
      },
      {
        at: 2.0,
        pose: {
          pelvis: [0, 0.48, 0.16],
          pelvisRot: [-4, 0, 0],
          spine: [-4, 0, 0],
          head: [2, 0, 0],
          legL: flatFoot(0.12, 0.42, 0.071, 4),
          legR: {
            to: [-0.12, 0.08, -0.62],
            pole: [-0.05, 0, 1],
            footForward: [0, -0.94, -0.32],
            footUp: [0, 0.32, -0.94],
          },
          armR: hand([-0.32, 0.9, 0.14], 'flat', [-0.5, -0.3, -0.75], [0, -1, 0]),
          armL: hand([0.16, 0.54, 0.34], 'relaxed', [0.4, -0.3, -0.8]),
        },
      },
    ],
  },

  // 34. Wall push-ups (warm-up)
  wall_push_up: {
    duration: 2.8,
    focus: [0, 0.92, 0.18],
    radius: 1.0,
    defaultView: { azimuth: 72, elevation: 12 },
    props: [{ kind: 'wall', at: [0, 0, 0.7] }],
    keys: [
      {
        at: 0,
        pose: {
          pelvis: [0, 0.89, -0.04],
          pelvisRot: [18, 0, 0],
          spine: [0, 0, 0],
          head: [-8, 0, 0],
          legL: pitchedFoot(0.12, 0.08, -0.26, 8),
          legR: pitchedFoot(-0.12, 0.08, -0.26, 8),
          armL: hand([0.24, 1.24, 0.64], 'flat', [0.5, -0.3, -0.8], [0, 0, 1]),
          armR: hand([-0.24, 1.24, 0.64], 'flat', [-0.5, -0.3, -0.8], [0, 0, 1]),
        },
      },
      {
        at: 1.5,
        pose: {
          pelvis: [0, 0.85, 0.11],
          pelvisRot: [27, 0, 0],
          spine: [0, 0, 0],
          head: [-10, 0, 0],
          legL: pitchedFoot(0.12, 0.1, -0.26, 18),
          legR: pitchedFoot(-0.12, 0.1, -0.26, 18),
          armL: hand([0.24, 1.24, 0.64], 'flat', [0.65, -0.2, -0.7], [0, 0, 1]),
          armR: hand([-0.24, 1.24, 0.64], 'flat', [-0.65, -0.2, -0.7], [0, 0, 1]),
        },
      },
    ],
  },

  // 35. Seated ankle circles (mobility)
  ankle_circles: {
    duration: 2.8,
    focus: [0.06, 0.56, 0.24],
    radius: 0.9,
    defaultView: { azimuth: 42, elevation: 16 },
    props: [{ kind: 'chair', at: [0, 0, -0.06], facing: 0 }],
    keys: (() => {
      const base = {
        pelvis: [0, 0.54, 0.0],
        pelvisRot: [2, 0, 0],
        spine: [2, 0, 0],
        head: [14, 0, 0],
        legR: flatFoot(-0.14, 0.36, 0.071, -6),
        armL: hand([0.2, 0.58, 0.24], 'relaxed', [0.35, -0.3, -0.85]),
        armR: hand([-0.2, 0.58, 0.24], 'relaxed', [-0.35, -0.3, -0.85]),
      } as const
      return [
        { at: 0, pose: { ...base, legL: pitchedFoot(0.14, 0.24, 0.58, -24, 0) } },
        { at: 0.7, pose: { ...base, legL: pitchedFoot(0.14, 0.24, 0.58, 4, 28) } },
        { at: 1.4, pose: { ...base, legL: pitchedFoot(0.14, 0.24, 0.58, 36, 0) } },
        { at: 2.1, pose: { ...base, legL: pitchedFoot(0.14, 0.24, 0.58, 4, -26) } },
      ]
    })(),
  },
} as const satisfies Record<string, StudioMove>

export type StudioMoveId = keyof typeof STUDIO_MOVES
export const isStudioMove = (id: string): id is StudioMoveId => Object.hasOwn(STUDIO_MOVES, id)
