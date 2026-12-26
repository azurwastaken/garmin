import { Array as Arr } from 'effect'

import type { Part } from './segmented-bar.ts'

// The parts of a segmented bar: an activity's time per HR zone (ordinal: the themes draw them
// from a quiet steel to the red line, each zone a step apart)

export const zoneParts = (zones: {
  readonly z1_s: number
  readonly z2_s: number
  readonly z3_s: number
  readonly z4_s: number
  readonly z5_s: number
}): Array<Part> =>
  Arr.map(
    [
      ['z1', 'Z1 récup', zones.z1_s],
      ['z2', 'Z2 endurance', zones.z2_s],
      ['z3', 'Z3 tempo', zones.z3_s],
      ['z4', 'Z4 seuil', zones.z4_s],
      ['z5', 'Z5 VO2max', zones.z5_s],
    ] as const,
    ([key, label, value], index) => ({
      key,
      label,
      value,
      color: `var(--zone-${index + 1})`,
      ink: `var(--zone-${index + 1}-ink)`,
    })
  )
