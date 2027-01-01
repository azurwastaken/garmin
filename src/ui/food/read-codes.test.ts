// @vitest-environment happy-dom
import { afterEach, assert, beforeEach, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Fiber, Schedule, Stream } from 'effect'

import { filmed } from './read-codes.ts'

// The film's life in its frame, over a made-up camera: what is read in it is bars.ts's, and was tried in a
// real browser

// What must come is waited for, however busy the machine
const until = (isSo: () => boolean) =>
  Effect.sync(isSo).pipe(
    Effect.repeat({ until: (so) => so, schedule: Schedule.spaced('5 millis') }),
    Effect.timeout('10 seconds')
  )

// The camera: what each film was asked with, and whether it was let go
let asked: Array<MediaStreamConstraints | undefined> = []
let films: Array<MediaStream> = []
const open = () => {
  const film = document.createElement('canvas').captureStream()
  films.push(film)
  return film
}
const live = () =>
  Arr.map(films, (film) => Arr.some(film.getVideoTracks(), (track) => track.readyState === 'live'))

const withCamera = (answer: () => Promise<MediaStream>) =>
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: (constraints?: MediaStreamConstraints) => {
        asked.push(constraints)
        return answer()
      },
    },
  })

let tab = 'visible'
const show = (state: 'visible' | 'hidden') =>
  Effect.sync(() => {
    tab = state
    document.dispatchEvent(new Event('visibilitychange'))
  })

beforeEach(() => {
  asked = []
  films = []
  tab = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => tab })
})
afterEach(() => {
  Reflect.deleteProperty(document, 'visibilityState')
  Reflect.deleteProperty(navigator, 'mediaDevices')
})

// The frame on the page, for as long as the fiber runs
const shown = Effect.gen(function* () {
  const video = document.createElement('video')
  const seen: Array<unknown> = []
  const fiber = yield* Effect.forkChild(
    Stream.runForEach(filmed(video), (event) => Effect.sync(() => seen.push(event)))
  )
  return { video, seen, fiber }
})

describe('the camera', () => {
  test.live('films from the back, without sound, until its frame goes', () => {
    withCamera(() => Promise.resolve(open()))
    return Effect.gen(function* () {
      const { video, seen, fiber } = yield* shown
      yield* until(() => video.srcObject !== null)
      assert.deepStrictEqual(asked, [
        { audio: false, video: { facingMode: 'environment', width: { ideal: 1280 } } },
      ])
      assert.strictEqual(video.srcObject, films[0])
      assert.deepStrictEqual(live(), [true])
      yield* Fiber.interrupt(fiber)
      assert.deepStrictEqual(live(), [false])
      assert.deepStrictEqual(seen, [])
    })
  })

  test.live('stops while the tab is hidden, and films again once it is back', () => {
    withCamera(() => Promise.resolve(open()))
    return Effect.gen(function* () {
      const { fiber, video } = yield* shown
      yield* until(() => video.srcObject !== null)
      yield* show('hidden')
      yield* until(() => !Arr.contains(live(), true))
      yield* show('visible')
      yield* until(() => films.length === 2)
      assert.deepStrictEqual(live(), [false, true])
      yield* Fiber.interrupt(fiber)
      assert.deepStrictEqual(live(), [false, false])
    })
  })

  test.live('allowed once its frame is gone, it is let go at once', () => {
    const allowed = Promise.withResolvers<MediaStream>()
    withCamera(() => allowed.promise)
    return Effect.gen(function* () {
      const { fiber } = yield* shown
      yield* until(() => asked.length === 1)
      const leaving = yield* Effect.forkChild(Fiber.interrupt(fiber))
      yield* Effect.sleep('10 millis')
      allowed.resolve(open())
      yield* Fiber.join(leaving)
      assert.deepStrictEqual(live(), [false])
    })
  })

  test.live('taken back while it films: no film, said once', () => {
    withCamera(() => Promise.resolve(open()))
    return Effect.gen(function* () {
      const { seen, fiber, video } = yield* shown
      yield* until(() => video.srcObject !== null)
      films[0]?.getVideoTracks()[0]?.dispatchEvent(new Event('ended'))
      yield* Fiber.join(fiber)
      assert.deepStrictEqual(seen, [{ kind: 'blind' }])
      assert.deepStrictEqual(live(), [false])
    })
  })

  test.live('refused, absent or unknown to the browser: no film, said once', () =>
    Effect.gen(function* () {
      withCamera(() => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')))
      const refused = yield* shown
      yield* Fiber.join(refused.fiber)
      assert.deepStrictEqual(refused.seen, [{ kind: 'blind' }])
      // Served without HTTPS, or an old browser
      Reflect.deleteProperty(navigator, 'mediaDevices')
      const absent = yield* shown
      yield* Fiber.join(absent.fiber)
      assert.deepStrictEqual(absent.seen, [{ kind: 'blind' }])
    })
  )
})
