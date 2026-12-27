import { Clock, Stream } from 'effect'
import { Mount } from 'effect/ui'

// The browser's clock (ms), as the element is mounted then each minute: what says how long ago, or
// where now is, says it in the first frame painted. The server mounts nothing: it draws no now.
export const WatchClock = Mount.makeStream('WatchClock', {}, () =>
  Stream.tick('1 minute').pipe(Stream.mapEffect(() => Clock.currentTimeMillis))
)
