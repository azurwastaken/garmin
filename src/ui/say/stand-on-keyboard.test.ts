// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Effect } from 'effect'
import { Mount } from 'effect/ui'
import { afterEach, vi } from 'vitest'

import { StandOnKeyboard } from './stand-on-keyboard.ts'

// The keyboard of an iPhone, made up: the screen keeps its height, what one sees of the page loses
// the keyboard's

const SCREEN = 874
const KEYBOARD = 403

class Viewport extends EventTarget {
  readonly width = innerWidth
  readonly scale = 1
  height = SCREEN
  offsetTop = 0

  becomes(seen: { readonly height: number; readonly offsetTop: number }) {
    Object.assign(this, seen)
    this.dispatchEvent(new Event('resize'))
  }
}

// The band is read on the page's next frame
const settled = Effect.sleep('40 millis')

const opened = Effect.gen(function* () {
  const viewport = new Viewport()
  vi.stubGlobal('visualViewport', viewport)
  vi.stubGlobal('innerHeight', SCREEN)
  // Of `100svh`, which a document without a layout does not measure
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(SCREEN)
  const sheet = document.createElement('div')
  const label = document.createElement('label')
  const field = document.createElement('textarea')
  label.append('À retenir', field)
  sheet.append(label)
  document.body.append(sheet)
  yield* Effect.addFinalizer(() => Effect.sync(() => sheet.remove()))
  yield* Effect.forkScoped(
    Mount.run(StandOnKeyboard, { node: sheet, args: {}, send: () => Effect.void })
  )
  yield* settled
  return { viewport, sheet, label, field }
})

const stands = (sheet: HTMLElement) => [
  sheet.style.getPropertyValue('--keyboard-inset'),
  sheet.style.getPropertyValue('--keyboard-top'),
]

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('StandOnKeyboard', () => {
  test.live('a field takes the focus without the page moving', () =>
    Effect.gen(function* () {
      const { label, field } = yield* opened
      const focus = vi.spyOn(field, 'focus')
      // Its name touched: WebKit gives it the focus after this, and that one is to be the first
      label.click()
      assert.deepStrictEqual(focus.mock.calls, [])
      field.focus()
      // Once on `focus`, once on `focusin`
      assert.deepStrictEqual(focus.mock.calls, [
        [],
        [{ preventScroll: true }],
        [{ preventScroll: true }],
      ])
      // A finger has set the caret meanwhile
      focus.mockClear()
      field.click()
      assert.deepStrictEqual(focus.mock.calls, [[{ preventScroll: true }]])
    })
  )

  test.live('the sheet stands on the keyboard, its field in sight, and comes down with it', () =>
    Effect.gen(function* () {
      const { viewport, sheet, field } = yield* opened
      field.focus()
      yield* settled
      assert.deepStrictEqual(stands(sheet), ['0px', '0px'])

      const shown = vi.spyOn(field, 'scrollIntoView')
      viewport.becomes({ height: SCREEN - KEYBOARD, offsetTop: 0 })
      yield* settled
      assert.deepStrictEqual(stands(sheet), ['403px', '0px'])
      assert.deepStrictEqual(shown.mock.calls, [[{ block: 'nearest' }]])

      // The page pushed by iOS, the keyboard over none of it
      viewport.becomes({ height: SCREEN - KEYBOARD, offsetTop: KEYBOARD })
      yield* settled
      assert.deepStrictEqual(stands(sheet), ['0px', '403px'])

      field.blur()
      viewport.becomes({ height: SCREEN, offsetTop: 0 })
      yield* settled
      assert.deepStrictEqual(stands(sheet), ['0px', '0px'])
    })
  )
})
