import { Effect, Schedule, Schema, Stream } from 'effect'
import { Mount } from 'effect/ui'

import { codeIn } from './bars.ts'
import type { Picture } from './bars.ts'
import type { ScanEvent } from './scan.ts'

// The camera's film in its frame, and the codes read in it (bars.ts), for as long as the frame is on the
// page and the tab is seen. Then it is let go, as is one the camera gives once that is over. No
// picture of it leaves the device, nor is kept.

// Refused, or none, or none this browser gives to a page
class NoCamera extends Schema.TaggedError<NoCamera>()('NoCamera', {}) {}
const played = <A>(promise: () => Promise<A>) =>
  Effect.tryPromise({ try: promise, catch: () => new NoCamera() })

const camera = Effect.acquireRelease(
  played(() =>
    navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'environment', width: { ideal: 1280 } },
    })
  ),
  (film) =>
    Effect.sync(() => {
      for (const track of film.getVideoTracks()) {
        track.stop()
      }
    })
)

// What the frame shows of the film: its middle, when it is taller than the frame (object-fit: cover)
const pictureOf = (video: HTMLVideoElement, pen: CanvasRenderingContext2D): Picture | null => {
  const { videoWidth: width, clientWidth, clientHeight } = video
  const height = Math.round(
    Math.min(video.videoHeight, (width * clientHeight) / Math.max(clientWidth, 1))
  )
  // The film not begun, or its frame not drawn
  if (height === 0) {
    return null
  }
  const { canvas } = pen
  canvas.width = width
  canvas.height = height
  const top = (video.videoHeight - height) / 2
  pen.drawImage(video, 0, top, width, height, 0, 0, width, height)
  const { data } = pen.getImageData(0, 0, width, height)
  const luma = new Uint8Array(width * height)
  for (let pixel = 0; pixel < luma.length; pixel += 1) {
    const at = 4 * pixel
    luma[pixel] =
      0.299 * (data[at] ?? 0) + 0.587 * (data[at + 1] ?? 0) + 0.114 * (data[at + 2] ?? 0)
  }
  return { width, height, luma }
}

// Eight times a second, what the film says
const codesOf = (video: HTMLVideoElement) =>
  Stream.unwrap(
    Effect.gen(function* () {
      const film = yield* camera
      video.srcObject = film
      yield* played(() => video.play())
      const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
      const look = Effect.sync(() => {
        const picture = pen === null ? null : pictureOf(video, pen)
        return picture === null ? null : codeIn(picture)
      })
      // Taken back by the browser or the system while it films: there is no film any more
      const ended = Stream.fromEventListener(film.getVideoTracks()[0] ?? video, 'ended').pipe(
        Stream.flatMap(() => Stream.fail(new NoCamera()))
      )
      return Stream.merge(Stream.fromEffectSchedule(look, Schedule.spaced('120 millis')), ended)
    })
  )

const isSeen = () => document.visibilityState === 'visible'

// Each new code, or that there is no film
export const filmed = (video: HTMLVideoElement): Stream.Stream<ScanEvent> =>
  Stream.fromEventListener(document, 'visibilitychange').pipe(
    Stream.map(isSeen),
    Stream.prepend([isSeen()]),
    Stream.switchMap((seen) => (seen ? codesOf(video) : Stream.empty)),
    Stream.filter((code) => code !== null),
    Stream.changes,
    Stream.map((code): ScanEvent => ({ kind: 'read', code })),
    Stream.catchTag('NoCamera', () => Stream.succeed<ScanEvent>({ kind: 'blind' }))
  )

export const ReadCodes = Mount.makeStream('ReadCodes', {}, filmed)
