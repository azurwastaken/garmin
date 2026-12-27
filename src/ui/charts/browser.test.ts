// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Effect, Layer } from 'effect'
import { BrowserHost } from 'effect/ui/html'
import { afterEach, beforeEach, vi } from 'vitest'

import { instantOf } from '../../caffeine/intake.ts'
import { CaffeineCurve } from '../caffeine/curve.ts'
import { intakeOf } from '../caffeine/testing.ts'
import { Schedule } from '../sleep/schedule.ts'

import { LineChart } from './line-chart.ts'
import { StackedColumns } from './stacked-columns.ts'

// The charts on the browser's host, in a real document: a Play runs no mount, so what measures the
// chart and follows the pointer is only run here

interface Observed {
  readonly report: (
    entries: ReadonlyArray<{ readonly contentRect: { readonly width: number } }>
  ) => void
  readonly target: Element
}

const observed = new Set<Observed>()

// What a browser's ResizeObserver is to the charts: it tells a width, later, when asked to here
class FakeResizeObserver {
  readonly report: Observed['report']
  entry: Observed | undefined = undefined

  constructor(report: Observed['report']) {
    this.report = report
  }

  observe(target: Element) {
    this.entry = { report: this.report, target }
    observed.add(this.entry)
  }

  disconnect() {
    if (this.entry !== undefined) {
      observed.delete(this.entry)
    }
  }
}

const resize = (width: number) => {
  for (const { report } of observed) {
    report([{ contentRect: { width } }])
  }
}

// The host renders on a microtask and its work runs on the page's own timers
const settled = Effect.sleep('20 millis')

const mounted = <R>(app: (container: Element) => Layer.Layer<never, never, R>) =>
  Effect.gen(function* () {
    const container = document.createElement('div')
    document.body.append(container)
    yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()))
    yield* Layer.build(app(container))
    yield* settled
    return container
  })

const one = (container: Element, selector: string) => {
  const element = container.querySelector(selector)
  if (element === null) {
    throw new Error(`Nothing matches ${selector}`)
  }
  return element
}

const points = [
  { key: 'a', label: 'lundi', value: 52 },
  { key: 'b', label: 'mardi', value: 61 },
  { key: 'c', label: 'mercredi', value: 58 },
  { key: 'd', label: 'jeudi', value: 55 },
]

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
})

afterEach(() => {
  vi.unstubAllGlobals()
  observed.clear()
})

describe('the charts in a document', () => {
  test.live('LineChart draws SVG, measures itself and follows the pointer', () =>
    Effect.gen(function* () {
      const container = yield* mounted((element) =>
        BrowserHost.mount(
          LineChart,
          { points, color: 'var(--series-1)', format: { kind: 'number' }, title: 'HRV' },
          element,
          { head: false }
        )
      )
      const svg = one(container, 'svg')
      assert.strictEqual(svg.namespaceURI, 'http://www.w3.org/2000/svg')
      assert.strictEqual(svg.getAttribute('viewBox'), '0 0 320 110')
      assert.strictEqual(one(container, 'text.tick').namespaceURI, 'http://www.w3.org/2000/svg')

      // The chart's box is measured, never narrower than 200 pixels
      assert.strictEqual([...observed][0]?.target, one(container, '.chart'))
      resize(500.4)
      yield* settled
      assert.strictEqual(svg.getAttribute('viewBox'), '0 0 500 110')
      resize(120)
      yield* settled
      assert.strictEqual(svg.getAttribute('viewBox'), '0 0 200 110')

      // The hit area is on screen from x = 100, 400 pixels wide: the chart's own 200 units, doubled
      const hit = one(container, 'rect.hit')
      vi.spyOn(hit, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 40, 400, 220))
      const pointer = (type: string, clientX: number, pointerType: string) =>
        hit.dispatchEvent(new PointerEvent(type, { clientX, pointerType, bubbles: true }))
      // The plot runs from 6 to 156 of the 200 units: its second point is at 56, 212 on screen
      pointer('pointermove', 212, 'mouse')
      yield* settled
      assert.strictEqual(one(container, '.tooltip .when').textContent, 'mardi')
      assert.strictEqual(one(container, '.crosshair').getAttribute('x1'), '56')
      assert.strictEqual(one(container, '[aria-live]').textContent, 'mardi : 61')
      pointer('pointerdown', 499, 'touch')
      yield* settled
      assert.strictEqual(one(container, '.tooltip .when').textContent, 'jeudi')
      // A finger lifts: the readout stays; a mouse leaves: it goes
      pointer('pointerleave', 499, 'touch')
      yield* settled
      assert.strictEqual(one(container, '.tooltip .when').textContent, 'jeudi')
      pointer('pointerleave', 600, 'mouse')
      yield* settled
      assert.isNull(container.querySelector('.tooltip'))
      assert.isNull(container.querySelector('.crosshair'))
      // The hit area is the same element all along: what listens on it is never lost
      assert.strictEqual(one(container, 'rect.hit'), hit)
      pointer('pointermove', 100, 'mouse')
      yield* settled
      assert.strictEqual(one(container, '.tooltip .when').textContent, 'lundi')
    })
  )

  test.live('LineChart is drawn at its box’s width before any observer answers', () =>
    Effect.gen(function* () {
      const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(412)
      const container = yield* mounted((element) =>
        BrowserHost.mount(
          LineChart,
          { points, color: 'var(--series-1)', format: { kind: 'number' }, title: 'HRV' },
          element,
          { head: false }
        )
      )
      width.mockRestore()
      assert.strictEqual(one(container, 'svg').getAttribute('viewBox'), '0 0 412 110')
    })
  )

  test.live('LineChart takes the arrow keys, and leaves the browser its own', () =>
    Effect.gen(function* () {
      const container = yield* mounted((element) =>
        BrowserHost.mount(
          LineChart,
          { points, color: 'var(--series-1)', format: { kind: 'number' }, title: 'HRV' },
          element,
          { head: false }
        )
      )
      const svg = one(container, 'svg')
      const press = (key: string, altKey = false) => {
        const event = new KeyboardEvent('keydown', { key, altKey, bubbles: true, cancelable: true })
        svg.dispatchEvent(event)
        return event.defaultPrevented
      }
      assert.isTrue(press('ArrowLeft'))
      yield* settled
      assert.strictEqual(one(container, '.tooltip .when').textContent, 'jeudi')
      assert.isTrue(press('ArrowLeft'))
      yield* settled
      assert.strictEqual(one(container, '.tooltip .when').textContent, 'mercredi')
      // Alt+← goes back a page, Tab moves on
      assert.isFalse(press('ArrowLeft', true))
      assert.isFalse(press('Tab'))
      yield* settled
      assert.strictEqual(one(container, '.tooltip .when').textContent, 'mercredi')
      svg.dispatchEvent(new FocusEvent('blur'))
      yield* settled
      assert.isNull(container.querySelector('.tooltip'))
    })
  )

  test.live('StackedColumns shows the column the pointer enters', () =>
    Effect.gen(function* () {
      const container = yield* mounted((element) =>
        BrowserHost.mount(
          StackedColumns,
          {
            columns: [
              { key: '2026-10-26', values: [12.5, 4] },
              { key: '2026-11-02', values: [8, 0] },
            ],
            series: [
              { key: 'easy', label: 'Facile', color: 'var(--series-1)' },
              { key: 'hard', label: 'Soutenu', color: 'var(--series-2)' },
            ],
            unit: 'km',
            title: 'Kilomètres',
          },
          element,
          { head: false }
        )
      )
      resize(412)
      yield* settled
      assert.strictEqual(one(container, 'svg').getAttribute('viewBox'), '0 0 412 220')
      const hits = container.querySelectorAll('rect.hit')
      assert.strictEqual(hits.length, 2)
      const pointer = (type: string, pointerType: string) =>
        hits[0]?.dispatchEvent(new PointerEvent(type, { pointerType }))
      pointer('pointerenter', 'mouse')
      yield* settled
      assert.strictEqual(one(container, '.tooltip .when').textContent, 'Semaine du 26 oct.')
      assert.strictEqual(container.querySelectorAll('g.mark.on').length, 1)
      assert.strictEqual(
        one(container, '.legend i').getAttribute('style'),
        'background:var(--series-1)'
      )
      pointer('pointerleave', 'mouse')
      yield* settled
      assert.isNull(container.querySelector('.tooltip'))
    })
  )

  test.live('CaffeineCurve reads the point drawn under the pointer, from 6 h on', () =>
    Effect.gen(function* () {
      // A point an hour from midnight, the drawing from 6 h: 18 points drawn of 24
      const hour = (h: number) => `${h < 10 ? '0' : ''}${h}:00`
      const curve = Array.from({ length: 24 }, (_, h) => ({
        at: instantOf(Date.UTC(2026, 2, 10, h)),
        clock: hour(h),
        mg: h < 8 ? 0 : 95 - (h - 8) * 5,
      }))
      const today = {
        intakes: [intakeOf('08:00', 'filter', 95)],
        cutoff: { at: instantOf(Date.UTC(2026, 2, 10, 13, 52)), clock: '13:52' },
        cutoff_passed: false,
        one_more: null,
        bedtime: { at: instantOf(Date.UTC(2026, 2, 10, 23)), clock: '23:00' },
      }
      const container = yield* mounted((element) =>
        BrowserHost.mount(CaffeineCurve, { curve, today }, element, { head: false })
      )
      resize(400)
      yield* settled
      // The plot runs from 16 to 384 of 400, on screen from x = 0, as wide
      const hit = one(container, 'rect.hit')
      vi.spyOn(hit, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 240))
      const pointer = (clientX: number) =>
        hit.dispatchEvent(
          new PointerEvent('pointermove', { clientX, pointerType: 'mouse', bubbles: true })
        )
      // 12 h is the 7th point drawn: 16 + 6 / 17 × 368
      pointer(146)
      yield* settled
      assert.strictEqual(one(container, '.tooltip .when').textContent, '12:00')
      assert.strictEqual(one(container, '.crosshair').getAttribute('x1'), '145.9')
      assert.strictEqual(one(container, '[aria-live]').textContent, '12:00 : environ 75\u00A0mg')
      // 21 h, near the end, still has its point
      pointer(341)
      yield* settled
      assert.strictEqual(one(container, '.tooltip .when').textContent, '21:00')
    })
  )

  test.live('Schedule reads the night under the pointer or a finger', () =>
    Effect.gen(function* () {
      const night = (day: number, bed: number | null, wake: number | null) => ({
        key: `2026-03-0${day}`,
        label: `Nuit du ${day} mars`,
        deep_s: 0,
        light_s: 0,
        rem_s: 0,
        awake_s: 0,
        bed_min: bed,
        wake_min: wake,
      })
      const columns = [
        night(6, 660, 1110),
        night(7, 680, 1120),
        night(8, null, null),
        night(9, 700, 1130),
      ]
      const container = yield* mounted((element) =>
        BrowserHost.mount(Schedule, { columns, usual: { bed_min: 680, wake_min: 1120 } }, element, {
          head: false,
        })
      )
      // The four nights share the list's 300 pixels, on screen from x = 0
      const list = one(container, '.schedule-columns')
      vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 200))
      const pointer = (type: string, clientX: number, pointerType: string) =>
        list.dispatchEvent(new PointerEvent(type, { clientX, pointerType, bubbles: true }))
      pointer('pointermove', 100, 'mouse')
      yield* settled
      assert.strictEqual(
        one(container, '.hud-readout').textContent,
        'Nuit du 7 mars : couché 23:20, levé 06:40'
      )
      assert.strictEqual(
        one(container, 'li.on .sr-only').textContent,
        'Nuit du 7 mars : couché 23:20, levé 06:40'
      )
      pointer('pointerdown', 180, 'touch')
      yield* settled
      assert.strictEqual(
        one(container, '.hud-readout').textContent,
        'Nuit du 8 mars : pas de donnée'
      )
      // A finger lifts: the night stays; a mouse leaves: the hint comes back
      pointer('pointerleave', 180, 'touch')
      yield* settled
      assert.strictEqual(
        one(container, '.hud-readout').textContent,
        'Nuit du 8 mars : pas de donnée'
      )
      pointer('pointerleave', 400, 'mouse')
      yield* settled
      assert.isNull(container.querySelector('li.on'))
      assert.match(one(container, '.hud-readout').textContent, /^Survole les nuits/u)
    })
  )
})
