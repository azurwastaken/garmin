// @vitest-environment happy-dom
import { afterEach, assert, describe, it as test, vi } from '@effect/vitest'
import { Effect, Exit } from 'effect'

import { attachmentOf, PhotoError, shrunk } from './photo.ts'

// The files a page sends Claude: a photo drawn again small, a PDF as it is. The browser's canvas
// is faked, its picture a few bytes: what is checked is the size drawn and what the page sends.

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])

// The photo the browser decodes, and the canvas's calls; `fails` is the canvas's step that gives
// nothing: its context, or the JPEG it encodes
const fakeCanvas = (
  size: { readonly width: number; readonly height: number } | null,
  fails?: 'context' | 'jpeg'
) => {
  const drawn: Array<ReadonlyArray<unknown>> = []
  const encoded: Array<ReadonlyArray<unknown>> = []
  const closed = vi.fn()
  vi.stubGlobal('createImageBitmap', () =>
    size === null
      ? Promise.reject(new Error('not an image'))
      : Promise.resolve({ ...size, close: closed })
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() =>
    fails === 'context'
      ? null
      : ({ drawImage: (...args: ReadonlyArray<unknown>) => drawn.push(args) } as never)
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
    this: HTMLCanvasElement,
    callback,
    ...options
  ) {
    encoded.push([this.width, this.height, ...options])
    callback(fails === 'jpeg' ? null : new Blob([JPEG], { type: 'image/jpeg' }))
  })
  return { drawn, encoded, closed }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const photo = new File([new Uint8Array([1, 2, 3])], 'plat.heic', { type: 'image/heic' })

describe('a photo for Claude', () => {
  test.effect('draws it again at 1,568 px on its long edge, as a JPEG at 0.85', () =>
    Effect.gen(function* () {
      const canvas = fakeCanvas({ width: 4032, height: 3024 })
      const sent = yield* shrunk(photo, 1568)
      assert.deepStrictEqual(sent, { media_type: 'image/jpeg', bytes: JPEG })
      assert.deepStrictEqual(canvas.encoded, [[1568, 1176, 'image/jpeg', 0.85]])
      assert.deepStrictEqual(canvas.drawn[0]?.slice(1), [0, 0, 1568, 1176])
      assert.strictEqual(canvas.closed.mock.calls.length, 1)
    })
  )

  test.effect('never enlarges a small one, and turns it on its long edge', () =>
    Effect.gen(function* () {
      const canvas = fakeCanvas({ width: 900, height: 1200 })
      yield* shrunk(photo, 1568)
      const tall = fakeCanvas({ width: 3000, height: 5152 })
      yield* shrunk(photo, 2576)
      assert.deepStrictEqual(canvas.encoded, [[900, 1200, 'image/jpeg', 0.85]])
      assert.deepStrictEqual(tall.encoded, [[1500, 2576, 'image/jpeg', 0.85]])
    })
  )

  test.effect('says so when the picture does not read', () =>
    Effect.gen(function* () {
      fakeCanvas(null)
      const exit = yield* Effect.exit(attachmentOf(photo, 1568))
      assert.deepStrictEqual(
        exit,
        Exit.fail(new PhotoError({ message: 'Ce fichier ne se lit pas. Choisis-en un autre.' }))
      )
    })
  )

  test.effect.each(['context', 'jpeg'] as const)(
    'says so when the canvas gives no %s, and lets the picture go',
    (fails) =>
      Effect.gen(function* () {
        const canvas = fakeCanvas({ width: 4032, height: 3024 }, fails)
        const exit = yield* Effect.exit(shrunk(photo, 1568))
        assert.deepStrictEqual(
          exit,
          Exit.fail(new PhotoError({ message: 'Ce fichier ne se lit pas. Choisis-en un autre.' }))
        )
        assert.strictEqual(canvas.closed.mock.calls.length, 1)
      })
  )
})

describe('a file for Claude', () => {
  test.effect('sends a PDF as it is, without the canvas', () =>
    Effect.gen(function* () {
      const canvas = fakeCanvas({ width: 10, height: 10 })
      const pdf = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'bilan.pdf', {
        type: 'application/pdf',
      })
      const sent = yield* attachmentOf(pdf, 2576)
      assert.deepStrictEqual(sent, {
        media_type: 'application/pdf',
        bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
      })
      assert.deepStrictEqual(canvas.encoded, [])
    })
  )

  test.effect('shrinks a photo', () =>
    Effect.gen(function* () {
      const canvas = fakeCanvas({ width: 5152, height: 3864 })
      const sent = yield* attachmentOf(photo, 2576)
      assert.strictEqual(sent.media_type, 'image/jpeg')
      assert.deepStrictEqual(canvas.encoded, [[2576, 1932, 'image/jpeg', 0.85]])
    })
  )

  test.effect('refuses any other file', () =>
    Effect.gen(function* () {
      fakeCanvas({ width: 10, height: 10 })
      const text = new File(['bonjour'], 'note.txt', { type: 'text/plain' })
      const exit = yield* Effect.exit(attachmentOf(text, 1568))
      assert.deepStrictEqual(
        exit,
        Exit.fail(new PhotoError({ message: 'Choisis une photo ou un PDF.' }))
      )
    })
  )
})
