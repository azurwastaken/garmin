// An activity's map and its minute charts on one cursor, without I/O: a track point (its seconds
// from the start, track.ts's TrackPoint[4]) to a chart's minute and back.

import type { TrackPoint } from './track.ts'

// The track point nearest a time (s); null when the track has no times
export const pointAtTime = (track: ReadonlyArray<TrackPoint>, seconds: number) => {
  let best: number | null = null
  let gap = Number.POSITIVE_INFINITY
  for (const [i, point] of track.entries()) {
    const t = point[4]
    if (t !== null && Math.abs(t - seconds) < gap) {
      best = i
      gap = Math.abs(t - seconds)
    }
  }
  return best
}

// The index of a track point's minute among the charts' minutes (which run from `first` with
// none skipped); null without a time or past the charts
export const minuteIndexAt = (
  track: ReadonlyArray<TrackPoint>,
  index: number,
  first: number,
  count: number
) => {
  const t = track[index]?.[4]
  if (t === undefined || t === null) {
    return null
  }
  const minute = Math.floor(t / 60) - first
  return minute >= 0 && minute < count ? minute : null
}
