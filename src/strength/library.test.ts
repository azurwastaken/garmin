import { describe, expect, it } from 'vitest'

import { isAnimated } from './demos.ts'
import { HOME, type LibraryQuery, moveLibrary, movekitUrl, sessionVideo } from './library.ts'
import movekit from './movekit.json' with { type: 'json' }
import { DEFAULT_PROGRAM } from './program.ts'
import { libraryOf } from './strength.ts'
import { isStudioMove } from './studio-moves.ts'

const ask = (query: Partial<LibraryQuery>) =>
  moveLibrary({ muscle: null, equipment: null, text: null, ...query })
const slugs = (query: Partial<LibraryQuery>) => ask(query).moves.map((move) => move.slug)
const bySlug = new Map(movekit.exercises.map((exercise) => [exercise.slug, exercise]))
const everyMove = Object.keys(movekit.muscles).flatMap((muscle) => ask({ muscle }).moves)

describe('the library', () => {
  it('lists nothing until something is asked, but counts each muscle', () => {
    const { total, found, moves, muscles } = ask({})
    expect({ total, found, moves }).toEqual({ total: 697, found: 697, moves: [] })
    expect(muscles.find((muscle) => muscle.id === 'glutes')).toEqual({
      id: 'glutes',
      label: 'Fessiers',
      count: 153,
    })
    expect(ask({ text: '  ' }).moves).toEqual([])
  })

  it('names everything in French: a muscle, an equipment or a level without a label is a hole', () => {
    expect(new Set(everyMove.map((move) => move.slug)).size).toBe(697)
    for (const move of everyMove) {
      for (const label of [...move.muscles, ...move.secondary, ...move.equipment, move.level]) {
        expect(label, move.slug).toMatch(/^\p{Lu}/u)
      }
      expect(move.how.length, move.slug).toBeGreaterThan(20)
    }
  })

  it('finds by muscle and equipment together, each count being what its choice would leave', () => {
    const both = ask({ muscle: 'calves', equipment: 'dumbbell' })
    expect(both.found).toBe(both.moves.length)
    expect(both.found).toBeGreaterThan(0)
    for (const move of both.moves) {
      expect(bySlug.get(move.slug)?.muscles).toContain('calves')
      expect(bySlug.get(move.slug)?.equipment).toContain('dumbbell')
    }
    const calves = ask({ muscle: 'calves' })
    const dumbbells = ask({ equipment: 'dumbbell' })
    expect(calves.equipment.find((choice) => choice.id === 'dumbbell')?.count).toBe(both.found)
    expect(dumbbells.muscles.find((choice) => choice.id === 'calves')?.count).toBe(both.found)
  })

  it('keeps at home what a chair, a wall, a towel and the floor are enough for', () => {
    const home = slugs({ equipment: HOME })
    expect(home).toContain('wall-sit')
    expect(home).toContain('push-up')
    // A bench, a box, a band
    expect(home).not.toContain('bench-dips')
    expect(home).not.toContain('single-leg-step-down')
    expect(home).not.toContain('pallof-press')
  })

  it('finds words without their accents, in French or in English, the names first', () => {
    expect(slugs({ text: 'developpe couche' })).toContain('barbell-bench-press')
    expect(slugs({ text: 'bench press barbell' })).toContain('barbell-bench-press')
    expect(slugs({ text: 'zzz' })).toEqual([])
    expect(slugs({ text: 'pompe' })[0]).toBe('push-up')
    const found = ask({ text: 'mollets' }).moves
    const first = found.findIndex((move) => !move.name.toLowerCase().includes('mollets'))
    expect(found.slice(first).some((move) => move.name.toLowerCase().includes('mollets'))).toBe(
      false
    )
  })

  it('answers an unknown muscle or equipment with nothing', () => {
    expect(ask({ muscle: 'constructor' })).toMatchObject({ found: 0, moves: [] })
    expect(ask({ equipment: '__proto__' })).toMatchObject({ found: 0, moves: [] })
  })

  it('lists any muscle and any equipment whole', () => {
    for (const { id } of ask({}).muscles) {
      const { found, moves } = ask({ muscle: id })
      expect(moves.length, id).toBe(found)
    }
    for (const { id } of ask({}).equipment) {
      const { found, moves } = ask({ equipment: id })
      expect(moves.length, id).toBe(found)
    }
  })
})

describe('what shows an exercise', () => {
  it('is a demonstration the app has, on an exercise the library has', () => {
    const demos = everyMove.filter((move) => move.demo !== null)
    expect(new Set(demos.map((move) => move.slug)).size).toBe(80)
    for (const { slug, demo } of demos) {
      expect(
        (demo?.kind === 'garmin' && isAnimated(demo.key)) ||
          (demo?.kind === 'studio' && isStudioMove(demo.move)),
        slug
      ).toBe(true)
    }
  })

  it('never takes a video or a still of MoveKit’s, which its licence keeps out', () => {
    expect(JSON.stringify(movekit)).not.toMatch(/previews\.movekit|\.mp4|\.webp/u)
    for (const move of everyMove) expect(move.url).toBe(movekitUrl(move.slug))
  })

  it('sends a session’s exercise to the page of an exercise the library has', () => {
    const videos = libraryOf(DEFAULT_PROGRAM, '2026-12-10').flatMap((entry) =>
      entry.video === null ? [] : [entry.video]
    )
    expect(videos).toContain(movekitUrl('copenhagen-plank'))
    expect(videos).toHaveLength(25)
    const pages = new Set(movekit.exercises.map((exercise) => movekitUrl(exercise.slug)))
    expect(videos.filter((url) => !pages.has(url))).toEqual([])
    expect(sessionVideo('constructor')).toBeNull()
  })
})
