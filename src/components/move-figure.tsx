import { useEffect, useMemo, useState } from 'react'

import {
  BODY,
  CHAIR,
  lengthOf,
  type Move,
  MOVES,
  type MoveId,
  type Pose,
  poseAt,
  type Prop,
  segmentsOf,
  type Vec,
} from '#src/strength/moves.ts'

// An exercise Garmin does not animate, drawn as a line figure doing it (strength/moves.ts): ink on
// the page's paper, the far limbs lighter, the chair, wall, step or cable around it; looping in
// real time, or its poses side by side when the visitor asks for less motion.

const STROKE = 0.055
const MARGIN = 0.16

// Every point a move draws, for its frame
const pointsOf = (move: Move): Array<Vec> => {
  const length = lengthOf(move)
  const poses = Array.from({ length: 24 }, (_, i) => poseAt(move, (length * i) / 24))
  const body = poses.flatMap((pose) => {
    const s = segmentsOf(pose, move.view)
    return [
      ...s.arms.near,
      ...s.arms.far,
      ...s.legs.near,
      ...s.legs.far,
      [s.head[0] - BODY.head, s.head[1] - BODY.head] as Vec,
      [s.head[0] + BODY.head, s.head[1] + BODY.head] as Vec,
    ]
  })
  const props = move.props.flatMap((prop): Array<Vec> => {
    switch (prop.kind) {
      case 'chair':
        return [
          [prop.back, CHAIR.back],
          [prop.back + prop.seat * CHAIR.depth, 0],
        ]
      case 'wall':
        return [
          [prop.x, 0],
          [prop.x + 0.05, 1.6],
        ]
      case 'step':
        return [
          [prop.from, 0],
          [prop.to, prop.height],
        ]
      case 'pad':
        return [prop.at]
      case 'cable':
        return [prop.from]
      default:
        return []
    }
  })
  return [...body, ...props, ...(move.view === 'side' ? ([[0, 0]] as Array<Vec>) : [])]
}

// The frame around the move, 16:9, y flipped in the transform below
const frameOf = (move: Move) => {
  const points = pointsOf(move)
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  let [x0, x1] = [Math.min(...xs) - MARGIN, Math.max(...xs) + MARGIN]
  let [y0, y1] = [Math.min(...ys) - MARGIN, Math.max(...ys) + MARGIN]
  const width = x1 - x0
  const height = y1 - y0
  if (width / height < 16 / 9) {
    const grow = (height * 16) / 9 - width
    x0 -= grow / 2
    x1 += grow / 2
  } else {
    const grow = (width * 9) / 16 - height
    y0 -= grow / 2
    y1 += grow / 2
  }
  return { x0, x1, y0, y1 }
}

const line = (points: ReadonlyArray<Vec>) =>
  points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(3)} ${y.toFixed(3)}`).join(' ')

function PropShape({ prop, hand }: { readonly prop: Prop; readonly hand: Vec }) {
  switch (prop.kind) {
    case 'chair': {
      const front = prop.back + prop.seat * CHAIR.depth
      return (
        <path
          className="move-prop"
          d={`${line([
            [prop.back, CHAIR.back],
            [prop.back, 0],
          ])} ${line([
            [prop.back, CHAIR.seat],
            [front, CHAIR.seat],
            [front, 0],
          ])}`}
        />
      )
    }
    case 'wall':
      return (
        <path
          className="move-prop"
          d={line([
            [prop.x, 0],
            [prop.x, 1.9],
          ])}
        />
      )
    case 'step':
      return (
        <path
          className="move-prop"
          d={line([
            [prop.from, 0],
            [prop.from, prop.height],
            [prop.to, prop.height],
            [prop.to, 0],
          ])}
        />
      )
    case 'pad':
      return <circle className="move-prop" cx={prop.at[0]} cy={prop.at[1]} r={0.06} />
    case 'cable':
      return (
        <>
          <path
            className="move-prop"
            d={line([
              [prop.from[0], 0],
              [prop.from[0], 1.9],
            ])}
          />
          <path className="move-cable" d={line([prop.from, hand])} />
        </>
      )
  }
}

function Figure({
  pose,
  move,
  ghost = false,
}: {
  readonly pose: Pose
  readonly move: Move
  readonly ghost?: boolean
}) {
  const s = segmentsOf(pose, move.view)
  const above = move.view === 'above'
  const trunk = above
    ? [
        [s.shoulder.near, s.shoulder.far],
        [s.hip.near, s.hip.far],
      ]
    : null
  return (
    <g className={ghost ? 'move-figure ghost' : 'move-figure'}>
      {move.props.map((prop, i) => (
        // A move's props never change order
        <PropShape key={i} prop={prop} hand={s.arms.near[2] ?? s.shoulder.near} />
      ))}
      <path className={above ? 'move-limb' : 'move-limb far'} d={line(s.legs.far)} />
      <path className={above ? 'move-limb' : 'move-limb far'} d={line(s.arms.far)} />
      {trunk === null ? (
        <path
          className="move-trunk"
          d={line([
            pose.hip,
            [
              (s.shoulder.near[0] + s.shoulder.far[0]) / 2,
              (s.shoulder.near[1] + s.shoulder.far[1]) / 2,
            ],
          ])}
        />
      ) : (
        <path
          className="move-trunk above"
          d={`${line(trunk[0] as Array<Vec>)} ${line(trunk[1] as Array<Vec>)} ${line([
            [
              (s.shoulder.near[0] + s.shoulder.far[0]) / 2,
              (s.shoulder.near[1] + s.shoulder.far[1]) / 2,
            ],
            pose.hip,
          ])}`}
        />
      )}
      <path className="move-limb" d={line(s.legs.near)} />
      <path className="move-limb" d={line(s.arms.near)} />
      <circle className="move-head" cx={s.head[0]} cy={s.head[1]} r={BODY.head} />
      {above ? null : (
        <circle
          className="move-face"
          cx={s.head[0] + s.face[0] * BODY.head * 0.55}
          cy={s.head[1] + s.face[1] * BODY.head * 0.55}
          r={0.018}
        />
      )}
    </g>
  )
}

const useReducedMotion = () => {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    const list = matchMedia('(prefers-reduced-motion: reduce)')
    setReduced(list.matches)
    const change = () => setReduced(list.matches)
    list.addEventListener('change', change)
    return () => list.removeEventListener('change', change)
  }, [])
  return reduced
}

export function MoveFigure({
  id,
  label,
  still = false,
}: {
  readonly id: MoveId
  readonly label: string
  // Its poses side by side, not moving (a list's thumbnail)
  readonly still?: boolean
}) {
  const move: Move = MOVES[id]
  const frame = useMemo(() => frameOf(move), [move])
  const reduced = useReducedMotion() || still
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (reduced) return
    let frameId = 0
    const start = performance.now()
    const tick = (now: number) => {
      setSeconds((now - start) / 1000)
      frameId = requestAnimationFrame(tick)
    }
    frameId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frameId)
  }, [reduced, id])
  // Less motion: the first pose, the movement's furthest one faint over it
  const furthest = move.keys[Math.floor(move.keys.length / 2)]?.pose ?? move.keys[0]?.pose
  const { x0, x1, y0, y1 } = frame
  return (
    <svg
      className="move"
      viewBox={`${x0} ${-y1} ${x1 - x0} ${y1 - y0}`}
      role="img"
      aria-label={`Animation : ${label}`}
      style={{ strokeWidth: STROKE }}
    >
      <g transform="scale(1,-1)">
        {move.view === 'side' ? (
          <path
            className="move-floor"
            d={line([
              [x0, 0],
              [x1, 0],
            ])}
          />
        ) : null}
        {reduced ? (
          <>
            {furthest === undefined ? null : <Figure pose={furthest} move={move} ghost />}
            <Figure pose={poseAt(move, 0)} move={move} />
          </>
        ) : (
          <Figure pose={poseAt(move, seconds)} move={move} />
        )}
      </g>
    </svg>
  )
}
