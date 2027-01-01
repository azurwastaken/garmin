// @vitest-environment happy-dom
import { afterEach, assert, beforeEach, describe, it as test, vi } from '@effect/vitest'
import { Array as Arr, Effect, Fiber, Schedule, Stream } from 'effect'

import { filmed } from './read-codes.ts'

// The film's life in its frame and what is read there, over a made-up camera, and a made-up pen where the
// tests' browser has none. How bars are read is bars.ts's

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
  vi.restoreAllMocks()
  Reflect.deleteProperty(document, 'visibilityState')
  Reflect.deleteProperty(navigator, 'mediaDevices')
})

// A frame on the page, for as long as the fiber runs
const shownIn = (video: HTMLVideoElement) =>
  Effect.gen(function* () {
    const seen: Array<unknown> = []
    const fiber = yield* Effect.forkChild(
      Stream.runForEach(filmed(video), (event) => Effect.sync(() => seen.push(event)))
    )
    return { video, seen, fiber }
  })
const shown = Effect.suspend(() => shownIn(document.createElement('video')))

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
      assert.isFalse(video.paused)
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

// What the camera sees at a point of its film: its red, its green and its blue
type Colour = readonly [number, number, number]
type Scene = (x: number, y: number) => Colour
const WHITE: Colour = [255, 255, 255]
const BLACK: Colour = [0, 0, 0]
const blank: Scene = () => WHITE

// Two codes of eight digits as GS1 draws them, a module a figure, 1 a dark one
const BARS = {
  20123451: '1010010011000110100110010010011010101000010101110010011101100110101',
  27654323: '1010010011011101101011110110001010101011100100001011011001000010101',
}
// Each module four pixels wide, in the light margin a code needs on each side
const UNIT = 4
const MARGIN = '00000000000'
const WIDTH = UNIT * (67 + 2 * MARGIN.length)
const printed =
  (code: keyof typeof BARS, ink = BLACK): Scene =>
  (x) =>
    `${MARGIN}${BARS[code]}${MARGIN}`[Math.floor(x / UNIT)] === '1' ? ink : WHITE

// A film twice as wide as its frame, which shows 40 lines of it
const TALL = { videoWidth: WIDTH, videoHeight: 640, clientWidth: WIDTH / 2, clientHeight: 20 }

// The film of a scene, whose pictures a made-up pen gives back: how each was asked for, and its pixels
const filming = (shape: typeof TALL, scene: Scene) =>
  Effect.gen(function* () {
    const film = { shape, scene, looks: 0 }
    const pictures: Array<unknown> = []
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
      ...kind: ReadonlyArray<unknown>
    ) {
      let drawn: ReadonlyArray<number> = []
      const getImageData = (left: number, line: number, width: number, height: number) => {
        const read = [left, line, width, height]
        pictures.push({ kind, canvas: [this.width, this.height], drawn, read })
        const [, top = 0] = drawn
        return {
          data: Uint8ClampedArray.from(
            Arr.flatMap(Arr.range(top, top + height - 1), (y) =>
              Arr.flatMap(Arr.range(0, width - 1), (x) => [...film.scene(x, y), 255])
            )
          ),
        }
      }
      return {
        canvas: this,
        drawImage: (_video: unknown, ...to: ReadonlyArray<number>) => {
          drawn = to
        },
        getImageData,
      } as never
    })
    const video = document.createElement('video')
    const sizeOf = (side: keyof typeof TALL) => ({ get: () => film.shape[side] })
    Object.defineProperties(video, {
      // Asked for first, at each look
      videoWidth: {
        get: () => {
          film.looks += 1
          return film.shape.videoWidth
        },
      },
      videoHeight: sizeOf('videoHeight'),
      clientWidth: sizeOf('clientWidth'),
      clientHeight: sizeOf('clientHeight'),
    })
    withCamera(() => Promise.resolve(open()))
    const { seen } = yield* shownIn(video)
    const looked = Effect.suspend(() => {
      const before = film.looks
      return until(() => film.looks > before)
    })
    return { film, pictures, seen, looked }
  })

describe('the film', () => {
  test.live('is read in its frame alone, each new code once', () =>
    Effect.gen(function* () {
      const framed =
        (inside: Scene, outside: Scene): Scene =>
        (x, y) =>
          y >= 300 && y < 340 ? inside(x, y) : outside(x, y)
      const first = framed(printed(20123451), printed(27654323))
      const { film, pictures, seen, looked } = yield* filming(TALL, first)
      yield* until(() => seen.length === 1)
      film.scene = framed(blank, printed(27654323))
      yield* looked
      film.scene = first
      yield* looked
      film.scene = framed(printed(27654323), printed(20123451))
      yield* until(() => seen.length === 2)
      assert.deepStrictEqual(seen, [
        { kind: 'read', code: '20123451' },
        { kind: 'read', code: '27654323' },
      ])
      // Its middle, at its own size, by a pen that gives its pixels back often
      assert.deepStrictEqual(pictures[0], {
        kind: ['2d', { willReadFrequently: true }],
        canvas: [WIDTH, 40],
        drawn: [0, 300, WIDTH, 40, 0, 0, WIDTH, 40],
        read: [0, 0, WIDTH, 40],
      })
    })
  )

  test.live(
    'is waited for: it has no size before it begins, nor its frame before it is drawn',
    () =>
      Effect.gen(function* () {
        const { film, pictures, seen, looked } = yield* filming(
          { ...TALL, videoWidth: 0, videoHeight: 0 },
          printed(20123451)
        )
        yield* looked
        film.shape = { ...TALL, clientWidth: 0, clientHeight: 0 }
        yield* looked
        assert.deepStrictEqual(pictures, [])
        // Less tall than its frame: whole
        film.shape = { ...TALL, videoHeight: 40, clientHeight: 90 }
        yield* until(() => seen.length === 1)
        assert.deepInclude(pictures[0], { drawn: [0, 0, WIDTH, 40, 0, 0, WIDTH, 40] })
      })
  )

  // Printed in what differs from its white paper by one colour alone, then lit from one side
  test.live.each([
    { told: 'by its red', scene: printed(20123451, [0, 255, 255]) },
    { told: 'by its green', scene: printed(20123451, [255, 0, 255]) },
    { told: 'by its blue', scene: printed(20123451, [255, 255, 0]) },
    {
      told: 'in a light that falls across it',
      scene: (x: number, y: number): Colour => {
        const light = 1 - (0.6 * x) / WIDTH
        const [red, green, blue] = printed(20123451)(x, y)
        return [red * light, green * light, blue * light]
      },
    },
  ])('says a code told $told', ({ scene }) =>
    Effect.gen(function* () {
      const { seen } = yield* filming(TALL, scene)
      yield* until(() => seen.length === 1)
      assert.deepStrictEqual(seen, [{ kind: 'read', code: '20123451' }])
    })
  )
})
