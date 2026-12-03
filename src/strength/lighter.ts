import type { Prescribed } from './program.ts'

// The lighter version of a strength session, without I/O: what the morning's decision asks on a
// day held back. The eccentric and plyometric exercises, and those the pain rule flags, take their
// regression (the programme's own, as the pain rule does); every other exercise keeps its load
// with half its sets, as the programme's taper does.
//
// - Eccentric work does the most muscle damage and the soreness that follows (Proske & Morgan
//   2001, J Physiol 537(2):333-345), and so does plyometric work (Chatzinikolaou et al. 2010,
//   J Strength Cond Res 24(5):1389-1398): neither belongs on a day the night says to hold back.
// - Fewer sets at the same load keep the strength while the fatigue drops: the taper's rule, sets
//   halved (Bosquet et al. 2007, Med Sci Sports Exerc 39(8):1358-1365: cut the volume by 41-60 %,
//   keep the intensity).

// An exercise as today's session prescribes it, and whether the pain rule regresses it today
export type StrengthMove = Pick<Prescribed, 'id' | 'name' | 'sets' | 'tempo' | 'regression'> & {
  readonly flagged: boolean
}

// The taper's share of the sets (program.ts: a taper's volume 0.5), rounded as prescribe does
export const LIGHT_VOLUME = 0.5
// A lowering phase this long (the tempo's first number, seconds) is eccentric work: the Nordic
// curl's 4-0-0, the step-down's 4-0-1; the heavy-slow 3-0-3 is not
export const ECCENTRIC_S = 4
const ECCENTRIC_WORD = /excentri|eccentric/iu
const PLYOMETRIC_WORD = /pliom|plyo|\bsauts?\b|\bhops?\b|\bbonds?\b|\bjumps?\b/iu

const loweringSeconds = (tempo: string | null) => Number(/^(\d+)-/u.exec(tempo ?? '')?.[1] ?? 0)

export type HeavyKind = 'eccentric' | 'plyometric'

// Why the exercise is too heavy for a day held back, else null
export const heavyKind = (move: Pick<StrengthMove, 'name' | 'tempo'>): HeavyKind | null => {
  if (PLYOMETRIC_WORD.test(move.name)) return 'plyometric'
  if (ECCENTRIC_WORD.test(move.name) || loweringSeconds(move.tempo) >= ECCENTRIC_S) {
    return 'eccentric'
  }
  return null
}

// An exercise's sets on a lighter day, one at least
export const lightSets = (sets: number) => Math.max(1, Math.round(sets * LIGHT_VOLUME))

export interface LighterSession {
  // The sets each kept exercise does, one at least
  readonly sets: ReadonlyArray<{
    readonly id: string
    readonly name: string
    readonly sets: number
  }>
  // The exercises done as their regression instead, and why
  readonly swapped: ReadonlyArray<{
    readonly id: string
    readonly name: string
    readonly regression: string
    readonly why: HeavyKind | 'pain'
  }>
}

export const lighterSession = (moves: ReadonlyArray<StrengthMove>): LighterSession => {
  const why = (move: StrengthMove) => heavyKind(move) ?? (move.flagged ? 'pain' : null)
  return {
    sets: moves.flatMap((move) =>
      why(move) === null ? [{ id: move.id, name: move.name, sets: lightSets(move.sets) }] : []
    ),
    swapped: moves.flatMap((move) => {
      const reason = why(move)
      return reason === null
        ? []
        : [{ id: move.id, name: move.name, regression: move.regression, why: reason }]
    }),
  }
}

// The lightened session in the session player's link (/renfo/seance): light, and the exercises the
// morning swaps for their regression by id (the player swaps the eccentric and plyometric ones on
// its own, the same way)
export interface LightSearch {
  readonly light?: true
  readonly regress?: string
}

const EXERCISE_IDS = /^[a-z0-9_]{1,40}(?:,[a-z0-9_]{1,40})*$/u

export const lightSearch = (regress: ReadonlyArray<string>): LightSearch =>
  regress.length === 0 ? { light: true } : { light: true, regress: regress.join(',') }

// The exercises to regress a link asks for (none but the heavy ones: empty), null when it does not
// ask for the lightened session
export const regressedOf = (search: {
  readonly light?: unknown
  readonly regress?: unknown
}): Array<string> | null => {
  if (search.light !== true) return null
  return typeof search.regress === 'string' && EXERCISE_IDS.test(search.regress)
    ? search.regress.split(',')
    : []
}
