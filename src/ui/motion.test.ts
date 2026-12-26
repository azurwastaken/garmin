import * as NodeServices from '@effect/platform-node/NodeServices'
import { describe, expect, layer } from '@effect/vitest'
import {
  Array as Arr,
  Effect,
  FileSystem,
  Number as Num,
  Option,
  Path,
  String as Str,
  pipe,
} from 'effect'

// The motion of the app (styles/motion.css) keeps to its rules: it moves only what the compositor
// moves, answers a tap in a few hundred milliseconds, plays a page's signature in 800 at most,
// never loops, and every token it names is used.

const MOVING = [
  'translate',
  'scale',
  'rotate',
  'transform',
  'opacity',
  'stroke-dashoffset',
  'clip-path',
]
// The longest a transition takes (a ring going to its new value), and the longest a page's arrival
const LONGEST_ANSWER = 500
const LONGEST_ARRIVAL = 800
// The toast's line burns down in the time the toast stays, given by the page (say/commands.ts)
const TOAST_TIME = 'var(--stays)'

interface Declaration {
  readonly property: string
  readonly value: string
  readonly within: ReadonlyArray<string>
}

// Every declaration with the preludes around it, the rule's selector last
const declarationsOf = (css: string): ReadonlyArray<Declaration> => {
  const text = Str.replaceAll(css, /\/\*[\s\S]*?\*\//gu, '')
  const found: Array<Declaration> = []
  const stack: Array<string> = []
  let start = 0
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (character === '{') {
      stack.push(pipe(text, Str.slice(start, index), Str.trim, Str.replaceAll(/\s+/gu, ' ')))
      start = index + 1
    } else if (character === ';' || character === '}') {
      const [property, ...rest] = Str.split(Str.slice(text, start, index), ':')
      if (rest.length > 0) {
        found.push({
          property: Str.trim(property),
          value: pipe(rest, Arr.join(':'), Str.trim, Str.replaceAll(/\s+/gu, ' ')),
          within: [...stack],
        })
      }
      if (character === '}') {
        stack.pop()
      }
      start = index + 1
    }
  }
  return found
}

const inKeyframes = (d: Declaration) => Arr.some(d.within, (p) => Str.startsWith(p, '@keyframes'))

// The :root tokens, and a value with them written out
const tokensOf = (all: ReadonlyArray<Declaration>) =>
  new Map(
    Arr.flatMap(all, (d) =>
      Arr.last(d.within).pipe(Option.getOrUndefined) === ':root' && Str.startsWith(d.property, '--')
        ? [[d.property, d.value] as const]
        : []
    )
  )
const resolved = (tokens: ReadonlyMap<string, string>, value: string) => {
  let written = value
  for (const [name, token] of tokens) {
    written = Str.replaceAll(written, `var(${name})`, token)
  }
  return written
}

// A time in milliseconds; a staggered delay (`calc(sqrt(min(var(--order, 0), N)) * Tms)`) at its
// last, so that the slowest row is the one measured
const millisOf = (time: string) => {
  const staggered = /sqrt\(min\(var\(--order, 0\), (\d+)\)\) \* (\d+)ms/u.exec(time)
  if (staggered !== null) {
    return Math.sqrt(Number(staggered[1])) * Number(staggered[2])
  }
  const plain = /^([\d.]+)(m?s)$/u.exec(time)
  if (plain === null) {
    return Number.NaN
  }
  return Number(plain[1]) * (plain[2] === 's' ? 1000 : 1)
}
// The times of one item of an animation or a transition: its duration, then its delay
const timesOf = (item: string) =>
  pipe(
    Str.split(item, ' '),
    Arr.filter((word) => /^[\d.]+m?s$/u.test(word)),
    Arr.map(millisOf)
  )
// The items of a list of animations or transitions, split at the commas outside parentheses
const itemsOf = (value: string) => Arr.map(Str.split(value, /,(?![^(]*\))/u), Str.trim)

layer(NodeServices.layer)((test) => {
  const sheet = Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const file = yield* path.fromFileUrl(new URL('styles/motion.css', import.meta.url))
    const text = yield* fs.readFileString(file)
    const all = declarationsOf(text)
    return { text, all, tokens: tokensOf(all) }
  })

  describe('the motion', () => {
    test.effect('moves only what the compositor moves', () =>
      Effect.gen(function* () {
        const { all } = yield* sheet
        const framed = Arr.filter(all, inKeyframes)
        expect(framed.length).toBeGreaterThan(0)
        for (const d of framed) {
          expect(MOVING, `${Arr.join(d.within, ' › ')} ${d.property}`).toContain(d.property)
        }
        const moved = Arr.flatMap(
          Arr.filter(all, (d) => d.property === 'transition'),
          (d: Declaration) => Arr.map(itemsOf(d.value), (item) => Str.split(item, ' ')[0])
        )
        expect(moved.length).toBeGreaterThan(0)
        for (const property of moved) {
          expect(MOVING).toContain(property)
        }
      })
    )

    test.effect('answers in time, and arrives within a page’s signature', () =>
      Effect.gen(function* () {
        const { all, tokens } = yield* sheet
        const timed = (property: string) =>
          Arr.filter(all, (d) => Str.startsWith(d.property, property) && !inKeyframes(d))
        for (const d of timed('transition')) {
          for (const item of itemsOf(resolved(tokens, d.value))) {
            const [duration = Number.NaN] = timesOf(item)
            expect(duration, item).toBeLessThanOrEqual(LONGEST_ANSWER)
            expect(duration, item).toBeGreaterThanOrEqual(120)
          }
        }
        // An animation's delay may be its own declaration, in the same rule
        const animations = Arr.filter(
          timed('animation'),
          (d) => d.property === 'animation' || d.property === 'animation-duration'
        )
        for (const d of animations) {
          const delay = Arr.findFirst(
            all,
            (other) =>
              other.property === 'animation-delay' &&
              Arr.join(other.within, '›') === Arr.join(d.within, '›')
          ).pipe(
            Option.map((other) => millisOf(resolved(tokens, other.value))),
            Option.getOrUndefined
          )
          for (const item of itemsOf(resolved(tokens, d.value))) {
            if (Str.includes(item, TOAST_TIME)) {
              continue
            }
            const [duration = Number.NaN, own = 0] = timesOf(item)
            const total = duration + (delay ?? own)
            expect(total, `${Arr.join(d.within, ' › ')}: ${item}`).toBeLessThanOrEqual(
              LONGEST_ARRIVAL
            )
          }
        }
      })
    )

    test.effect('never loops, nor hides what it moves', () =>
      Effect.gen(function* () {
        const { text, all } = yield* sheet
        expect(text).not.toMatch(/infinite/u)
        for (const d of Arr.filter(all, (one) => one.property === 'opacity')) {
          expect(Number(d.value), Arr.join(d.within, ' › ')).toBeGreaterThan(0.1)
        }
      })
    )

    test.effect('uses every token it gives, twice at least', () =>
      Effect.gen(function* () {
        const { text, tokens } = yield* sheet
        expect(tokens.size).toBeGreaterThan(0)
        for (const name of tokens.keys()) {
          const uses = [...Str.matchAll(text, new RegExp(`var\\(${name}\\)`, 'gu'))].length
          expect(uses, name).toBeGreaterThanOrEqual(2)
        }
      })
    )

    test.effect('samples its springs as linear(), settled at 1', () =>
      Effect.gen(function* () {
        const { tokens } = yield* sheet
        for (const name of ['--spring-soft', '--spring-snappy']) {
          const points = pipe(
            tokens.get(name) ?? '',
            Str.replace(/^linear\(/u, ''),
            Str.replace(/\)$/u, ''),
            Str.split(','),
            Arr.map((point) => Number(Str.trim(point)))
          )
          expect(points.length, name).toBeGreaterThan(8)
          expect(points[0], name).toBe(0)
          expect(Arr.last(points).pipe(Option.getOrUndefined), name).toBe(1)
          // A spring overshoots, a little
          expect(Num.between(Arr.max(points, Num.Order), { minimum: 1, maximum: 1.2 }), name).toBe(
            true
          )
        }
      })
    )
  })
})
