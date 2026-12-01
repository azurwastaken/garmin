import { useEffect, useRef, useState } from 'react'

import { presetViews, type StudioMove } from '#src/strength/studio-types.ts'

import type { FigureControl } from './studio-engine.ts'

// Interactive Garmin-twin 3D studio demonstration: loads three.js lazily on the client,
// renders on pure white with studio reflections, supports drag-to-orbit 360°, 5 Garmin-style
// angle presets, play/pause, and 0.5x slow motion.
export function StudioDemo({
  move,
  name,
  note,
  compact = false,
  still = false,
  reducedMotion = false,
}: {
  readonly move: StudioMove
  readonly name: string
  readonly note?: string | null
  readonly compact?: boolean
  readonly still?: boolean
  readonly reducedMotion?: boolean
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const controlRef = useRef<FigureControl | null>(null)
  const dragRef = useRef<{ x: number; y: number } | null>(null)
  const [presetIndex, setPresetIndex] = useState<number>(0)
  const [playing, setPlaying] = useState(!still && !reducedMotion)
  const [slow, setSlow] = useState(false)

  const views = presetViews(move)

  useEffect(() => {
    setPresetIndex(0)
    setPlaying(!still && !reducedMotion)
    setSlow(false)
  }, [move, still, reducedMotion])

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    let cancelled = false
    let mounted: FigureControl | null = null
    void import('./studio-engine.ts').then(({ mountStudioFigure }) => {
      if (cancelled) return undefined
      mounted = mountStudioFigure(canvas, move, {
        still: still || reducedMotion,
        initialTime: still ? move.duration * 0.45 : 0,
      })
      controlRef.current = mounted
      return undefined
    })
    return () => {
      cancelled = true
      mounted?.destroy()
      controlRef.current = null
    }
  }, [move, still, reducedMotion])

  useEffect(() => {
    controlRef.current?.setPlaying(playing)
  }, [playing])

  useEffect(() => {
    controlRef.current?.setSpeed(slow ? 0.5 : 1)
  }, [slow])

  const choosePreset = (index: number) => {
    const view = views[index]
    if (view === undefined) return
    setPresetIndex(index)
    controlRef.current?.setView(view.azimuth, view.elevation, view.zoom ?? 1)
  }

  const stage = (
    <div className="studio-stage">
      <canvas
        ref={canvasRef}
        className={still ? 'studio-canvas still-mode' : 'studio-canvas'}
        role="img"
        aria-label={`Démonstration 3D : ${name}`}
        onPointerDown={
          still
            ? undefined
            : (event) => {
                event.currentTarget.setPointerCapture(event.pointerId)
                dragRef.current = { x: event.clientX, y: event.clientY }
              }
        }
        onPointerMove={
          still
            ? undefined
            : (event) => {
                const prev = dragRef.current
                if (prev === null) return
                const dx = event.clientX - prev.x
                const dy = event.clientY - prev.y
                dragRef.current = { x: event.clientX, y: event.clientY }
                setPresetIndex(-1)
                controlRef.current?.orbitBy(-dx * 0.45, dy * 0.35)
              }
        }
        onPointerUp={
          still
            ? undefined
            : (event) => {
                if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                  event.currentTarget.releasePointerCapture(event.pointerId)
                }
                dragRef.current = null
              }
        }
        onPointerCancel={() => {
          dragRef.current = null
        }}
      />
      {still || compact ? null : (
        <div className="studio-controls" role="group" aria-label="Lecture 3D">
          <button
            type="button"
            className="studio-btn"
            aria-label={playing ? 'Mettre en pause' : 'Lire'}
            onClick={() => setPlaying((p) => !p)}
          >
            {playing ? '⏸' : '▶'}
          </button>
          <button
            type="button"
            className="studio-btn"
            aria-pressed={slow}
            aria-label="Ralenti 0,5×"
            onClick={() => setSlow((s) => !s)}
          >
            0,5×
          </button>
        </div>
      )}
    </div>
  )

  if (still) return stage

  return (
    <figure className={compact ? 'demo compact' : 'demo'}>
      {stage}
      {compact ? null : (
        <div className="studio-views" role="group" aria-label="Angle de vue 3D">
          {views.map((view, index) => (
            <button
              key={view.label}
              type="button"
              aria-pressed={index === presetIndex}
              onClick={() => choosePreset(index)}
            >
              {view.label}
            </button>
          ))}
        </div>
      )}
      {note === null || note === undefined || compact ? null : (
        <figcaption className="note">{note}</figcaption>
      )}
    </figure>
  )
}
