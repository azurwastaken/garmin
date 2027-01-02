import * as NodeServices from '@effect/platform-node/NodeServices'
import { describe, expect, layer } from '@effect/vitest'
import {
  Array as Arr,
  Context,
  Effect,
  FileSystem,
  Layer,
  Number as Num,
  Option,
  Order,
  Path,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from 'effect'

import { painLevel, readPalette } from '../anatomy/catalog.ts'
import { DEFAULT_THEME, PAGE_COLOR, THEMES } from '../features.ts'
import type { Theme } from '../features.ts'

import { RELIEF, SHADING } from './map/race-scene.ts'
import { pageColorOf } from './nav.ts'

// The look: one set of rules (src/ui/styles, the same for every theme) and a theme a set of tokens
// (public/themes), with the rare override of its own. Every theme gives every token, every rule
// reads only tokens, and each palette keeps text at 4.5:1 on what it sits on (WCAG 2), marks at 3:1,
// a chart's series to the data-viz bar; the phone's bar clear of the screen's edges and of the
// keyboard; motion only for whoever has not asked to reduce it, and never hiding what it moves.

// Every declaration of a sheet with the preludes around it, the rule's selector last
const declarations = (text: string) => {
  const found: Array<{ property: string; value: string; within: ReadonlyArray<string> }> = []
  const stack: Array<string> = []
  let start = 0
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (character === '{') {
      stack.push(pipe(text, Str.slice(start, index), Str.trim, Str.replaceAll(/\s+/gu, ' ')))
      start = index + 1
    } else if (character === ';' || character === '}') {
      const [property, ...rest] = pipe(text, Str.slice(start, index), Str.split(':'))
      if (rest.length > 0) {
        found.push({
          property: Str.trim(property),
          value: pipe(rest, Arr.join(':'), Str.trim),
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
const outsideKeyframes = (css: string) =>
  Arr.filter(
    declarations(css),
    (declaration) =>
      !Arr.some(declaration.within, (prelude) => Str.startsWith(prelude, '@keyframes'))
  )

const DARK = '@media (prefers-color-scheme: dark)'
// The `color-scheme` a sheet sets on :root, in the light (`within` empty) or inside an at-rule
const schemeOf = (css: string, ...within: ReadonlyArray<string>) =>
  pipe(
    declarations(css),
    Arr.findFirst(
      (d) =>
        d.property === 'color-scheme' &&
        Arr.join(d.within, ' › ') === Arr.join([...within, ':root'], ' › ')
    ),
    Option.map((d) => d.value),
    Option.getOrUndefined
  )
// The custom properties a sheet sets on :root, in the light (`within` empty) or inside an at-rule
const rootTokens = (css: string, ...within: ReadonlyArray<string>): Record<string, string> =>
  Rec.fromEntries(
    pipe(
      declarations(css),
      Arr.filter(
        (d) =>
          Str.startsWith(d.property, '--') &&
          Arr.join(d.within, ' › ') === Arr.join([...within, ':root'], ' › ')
      ),
      Arr.map((d) => [Str.slice(d.property, 2), d.value])
    )
  )

// The class names a sheet has a rule for
const classesOf = (css: string) =>
  new Set(
    pipe(
      declarations(css),
      Arr.map((d) => d.within.at(-1) ?? ''),
      Arr.filter((selector) => !Str.startsWith(selector, '@')),
      Arr.flatMap((selector) =>
        Arr.map([...Str.matchAll(selector, /\.(-?[_a-z][\w-]*)/giu)], (m) => m[1] ?? '')
      )
    )
  )

const channels = (hex: string) =>
  Arr.map([1, 3, 5], (i) => Number.parseInt(Str.slice(hex, i, i + 2), 16) / 255)
const linear = (c: number) => (c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
// Two colours mixed in sRGB, `share` of the second, as the sheets' color-mix does; and back to hex
const mix = (a: ReadonlyArray<number>, b: ReadonlyArray<number>, share: number) =>
  Arr.map(a, (x, i) => x + ((b[i] ?? 0) - x) * share)
const hexOf = (color: ReadonlyArray<number>) =>
  `#${Arr.join(
    Arr.map(color, (c) =>
      Str.padStart(Math.round(Num.clamp(c, { minimum: 0, maximum: 1 }) * 255).toString(16), 2, '0')
    ),
    ''
  )}`
const luminance = (hex: string) => {
  const [r = 0, g = 0, b = 0] = Arr.map(channels(hex), (c) => linear(c))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
// CIE Lab (D65), for the CIEDE2000 colour difference
const lab = (hex: string) => {
  const [r = 0, g = 0, b = 0] = Arr.map(channels(hex), (c) => linear(c))
  const f = (t: number) => (t > 216 / 24_389 ? Math.cbrt(t) : (24_389 / 27 / 116) * t + 16 / 116)
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.950_47)
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b)
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.088_83)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)] as const
}

const contrastOf = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)]
  return (Num.max(x, y) + 0.05) / (Num.min(x, y) + 0.05)
}

// A palette's two measures: the WCAG contrast of two of its tokens, and how far apart two look
const measures = (tokens: Record<string, string>) => {
  const color = (name: string) => {
    const hex = tokens[name]
    if (hex === undefined || !/^#[0-9a-f]{6}$/iu.test(hex)) {
      throw new Error(`no opaque --${name} on :root`)
    }
    return hex
  }
  const contrast = (a: string, b: string) => contrastOf(color(a), color(b))
  const deltaE = (a: string, b: string) => {
    const rad = Math.PI / 180
    const [L1, a1, b1] = lab(color(a))
    const [L2, a2, b2] = lab(color(b))
    const meanC = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2
    const G = 0.5 * (1 - Math.sqrt(meanC ** 7 / (meanC ** 7 + 25 ** 7)))
    const [ap1, ap2] = [(1 + G) * a1, (1 + G) * a2]
    const [C1, C2] = [Math.hypot(ap1, b1), Math.hypot(ap2, b2)]
    const hue = (x: number, y: number) =>
      x === 0 && y === 0 ? 0 : (Math.atan2(y, x) / rad + 360) % 360
    const [h1, h2] = [hue(ap1, b1), hue(ap2, b2)]
    let dh = h2 - h1
    if (Math.abs(dh) > 180) {
      dh -= 360 * Math.sign(dh)
    }
    const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * rad)
    const [L, C] = [(L1 + L2) / 2, (C1 + C2) / 2]
    const H = Math.abs(h1 - h2) > 180 ? (h1 + h2) / 2 + 180 : (h1 + h2) / 2
    const T =
      1 -
      0.17 * Math.cos((H - 30) * rad) +
      0.24 * Math.cos(2 * H * rad) +
      0.32 * Math.cos((3 * H + 6) * rad) -
      0.2 * Math.cos((4 * H - 63) * rad)
    const SL = 1 + (0.015 * (L - 50) ** 2) / Math.sqrt(20 + (L - 50) ** 2)
    const SC = 1 + 0.045 * C
    const SH = 1 + 0.015 * C * T
    const RT =
      -2 *
      Math.sqrt(C ** 7 / (C ** 7 + 25 ** 7)) *
      Math.sin(60 * Math.exp(-(((H - 275) / 25) ** 2)) * rad)
    const [l, c, h] = [(L2 - L1) / SL, (C2 - C1) / SC, dH / SH]
    return Math.sqrt(l ** 2 + c ** 2 + h ** 2 + RT * c * h)
  }
  return { contrast, deltaE }
}

// OKLab, for the data-viz checks of a palette of series (the data-viz skill's validator: its
// lightness band, its chroma floor, its colour-blind and normal-vision separations)
const oklab = (rgb: ReadonlyArray<number>) => {
  const [r = 0, g = 0, b = 0] = rgb
  const l = Math.cbrt(0.412_221_470_8 * r + 0.536_332_536_3 * g + 0.051_445_992_9 * b)
  const m = Math.cbrt(0.211_903_498_2 * r + 0.680_699_545_1 * g + 0.107_396_956_6 * b)
  const s = Math.cbrt(0.088_302_461_9 * r + 0.281_718_837_6 * g + 0.629_978_700_5 * b)
  return [
    0.210_454_255_3 * l + 0.793_617_785 * m - 0.004_072_046_8 * s,
    1.977_998_495_1 * l - 2.428_592_205 * m + 0.450_593_709_9 * s,
    0.025_904_037_1 * l + 0.782_771_766_2 * m - 0.808_675_766 * s,
  ] as const
}
const linearOf = (hex: string) => Arr.map(channels(hex), (c) => linear(c))
// Machado, Oliveira and Fernandes (2009), severity 1, on linear RGB
const MACHADO = {
  redBlind: [
    [0.152_286, 1.052_583, -0.204_868],
    [0.114_503, 0.786_281, 0.099_216],
    [-0.003_882, -0.048_116, 1.051_998],
  ],
  greenBlind: [
    [0.367_322, 0.860_646, -0.227_968],
    [0.280_085, 0.672_501, 0.047_413],
    [-0.011_82, 0.042_94, 0.968_881],
  ],
} as const
const seen = (hex: string, vision: keyof typeof MACHADO | 'normal') => {
  const rgb = linearOf(hex)
  if (vision === 'normal') {
    return oklab(rgb)
  }
  return oklab(
    Arr.map(MACHADO[vision], ([x = 0, y = 0, z = 0]) =>
      Num.clamp(x * (rgb[0] ?? 0) + y * (rgb[1] ?? 0) + z * (rgb[2] ?? 0), {
        minimum: 0,
        maximum: 1,
      })
    )
  )
}
// OKLab ΔE × 100, as one eye sees two colours
const apart = (a: string, b: string, vision: keyof typeof MACHADO | 'normal') => {
  const [x, y] = [seen(a, vision), seen(b, vision)]
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}
const lightnessOf = (hex: string) => oklab(linearOf(hex))[0]
const chromaOf = (hex: string) => {
  const [, a, b] = oklab(linearOf(hex))
  return Math.hypot(a, b)
}
// What fails the validator in a list of series drawn side by side, on its ground
const vizFailures = (series: ReadonlyArray<string>, ground: string, dark: boolean) => {
  const [low, high] = dark ? [0.48, 0.7] : [0.43, 0.78]
  const pairs = Arr.zip(series, Arr.drop(series, 1))
  const contrast = (a: string, b: string) => {
    const [x, y] = [luminance(a), luminance(b)]
    return (Num.max(x, y) + 0.05) / (Num.min(x, y) + 0.05)
  }
  return [
    ...Arr.flatMap(series, (hex) =>
      Num.between(lightnessOf(hex), { minimum: low, maximum: high })
        ? []
        : [`${hex}: lightness out of ${low}–${high}`]
    ),
    ...Arr.flatMap(series, (hex) => (chromaOf(hex) < 0.1 ? [`${hex}: reads grey`] : [])),
    ...Arr.flatMap(series, (hex) =>
      contrast(hex, ground) < 3 ? [`${hex}: under 3:1 on ${ground}`] : []
    ),
    ...Arr.flatMap(pairs, ([a, b]) =>
      Num.min(apart(a, b, 'redBlind'), apart(a, b, 'greenBlind')) < 6
        ? [`${a} and ${b}: one for a colour-blind eye`]
        : []
    ),
    ...Arr.flatMap(pairs, ([a, b]) =>
      apart(a, b, 'normal') < 15 ? [`${a} and ${b}: too close`] : []
    ),
  ]
}

// --- What the pages ask of the sheets: their class names and the custom properties they read ---

// What an opening bracket at `open` encloses, quotes skipped
const enclosed = (source: string, open: number) => {
  let depth = 0
  let quote = ''
  for (let index = open; index < source.length; index += 1) {
    const character = source[index] ?? ''
    if (quote !== '') {
      if (character === '\\') {
        index += 1
      } else if (character === quote) {
        quote = ''
      }
    } else if (character === "'" || character === '"' || character === '`') {
      quote = character
    } else if (character === '(' || character === '{') {
      depth += 1
    } else if (character === ')' || character === '}') {
      depth -= 1
      if (depth === 0) {
        return Str.slice(source, open + 1, index)
      }
    }
  }
  return ''
}

// The class names in an expression: the words of its string literals, the ones a comparison
// reads left out. A template gives its fixed words (one a ${…} ends counts, `mark${…}`; one it
// completes does not, `seg-${…}`) and the literals inside its ${…}.
const LITERAL = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/gu
const wordsOf = (expression: string): ReadonlyArray<string> =>
  pipe(
    [...Str.matchAll(expression, LITERAL)],
    Arr.flatMap((match) => {
      const compared =
        /[!=]==\s*$/u.test(Str.slice(expression, 0, match.index)) ||
        /^\s*[!=]==/u.test(Str.slice(expression, (match.index ?? 0) + match[0].length))
      if (compared) {
        return []
      }
      const template = match[3]
      if (template === undefined) {
        return Str.split(match[1] ?? match[2] ?? '', /\s+/u)
      }
      return [
        ...Arr.flatMap([...Str.matchAll(template, /\$\{([^}]*)\}/gu)], ([, inner = '']) =>
          wordsOf(inner)
        ),
        ...pipe(
          template,
          Str.replaceAll(/\$\{[^}]*\}/gu, '\0 '),
          Str.split(/\s+/u),
          Arr.filter((word) => !Str.endsWith(word, '-\0')),
          Arr.map((word) => Str.replace(word, '\0', ''))
        ),
      ]
    }),
    Arr.filter((word) => /^[a-z][\w-]*$/iu.test(word))
  )

// `.class(…)`, `classNames(…)`, a `class` attribute, an element's `className` set by a mount
const classWords = (source: string): ReadonlyArray<string> => [
  ...Arr.flatMap([...Str.matchAll(source, /\.class\(|\bclassNames\(/gu)], (match) =>
    wordsOf(enclosed(source, (match.index ?? 0) + match[0].length - 1))
  ),
  ...Arr.flatMap(
    [...Str.matchAll(source, /\bclass:\s*('[^']*')|\('class',\s*('[^']*')|\.className = (.*)$/gmu)],
    (match) => wordsOf(match[1] ?? match[2] ?? match[3] ?? '')
  ),
]

// Classes the markup carries that need no rule: the name of a page or of one of its parts, set
// beside the classes that style it (a hook for a test, or for a rule to come)
const HOOKS = new Set([
  'renfo-page',
  'exercises-page',
  'exercise',
  'renfo-evidence',
  'renfo-pains',
  'column-link',
  'supp-none',
  'supp-nutrients',
  // Paper in Refuge (public/themes/refuge.css), a card like the others elsewhere
  'game-paper',
  // Drawn by their attributes: a GPS track, a 3D move's stage before it loads
  'route',
  'studio-wait',
])

// Space from the scale (4 8 12 16 24 32 48 64 96), and inside a part 2, 6, 10, 20 and 40
const SCALE = new Set([0, 2, 4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64, 96])
// What lines a part up with another rather than spaces it: off the scale on purpose
const LINED_UP = new Set([
  // Under the rail's round button: its height, then the space after it
  '.places { padding: calc(76px + max(24px, env(safe-area-inset-top))) 8px max(16px, env(safe-area-inset-bottom)) calc(8px + env(safe-area-inset-left)) }',
  '.places { padding: calc(60px + max(12px, env(safe-area-inset-top))) 8px max(16px, env(safe-area-inset-bottom)) calc(8px + env(safe-area-inset-left)) }',
  // A page's name under its place's, past the place's 22px icon
  '.place-pages a { padding: 0 12px 0 46px }',
  // Under a row's words, past its 44px tick, or its mark and the gap after it
  '.thing-more { padding: 4px 0 16px 44px }',
  '.account-body { padding-left: 56px }',
  '.dose-other > .dose-fold > summary { padding-left: 52px }',
  // Under a session's words, past its mark and the gap after it
  '.gym-done { padding-left: 52px }',
  // Under a domain's words, past its ring, 72px wide, and the gap after it
  '.game-domain > .game-measures { padding-left: 92px }',
  // The room of a row's button, 44px wide and 8px past the row's end
  '.things > li.thing { padding: 4px 36px 4px 0 }',
  '.thing-more { margin-right: -36px }',
  // Two buttons that share one hairline
  '.hud-toggle .hud-button + .hud-button { margin-left: -1px }',
])

// The sheets of what every page is made of; each other is one page's, or one part's
const EVERY_PAGE = new Set(['base', 'shell', 'parts', 'charts', 'lines', 'bare', 'touch'])

// The custom properties the pages read: `var(--x)` in an inline style or an SVG attribute, and a
// property's name handed to getComputedStyle (the race map, the 3D body). One with a fallback,
// or built from a variable (`--zone-${n}`), is not matched.
const propertiesIn = (source: string): ReadonlyArray<string> =>
  Arr.map(
    [...Str.matchAll(source, /var\(\s*--([a-z][\w-]*)\s*\)|['"`]--([a-z][\w-]*)['"`](?!\s*:)/gu)],
    (match) => match[1] ?? match[2] ?? ''
  )
// Those they set on an element, for the sheets to draw with (`.style({ '--share': … })`)
const setIn = (source: string): ReadonlyArray<string> =>
  Arr.map([...Str.matchAll(source, /['"`]--([a-z][\w-]*)['"`]\s*:/gu)], (match) => match[1] ?? '')

const TEXTS = ['ink', 'ink-2', 'muted', 'good', 'critical', 'warning-ink', 'accent']
const ZONES = ['zone-1', 'zone-2', 'zone-3', 'zone-4', 'zone-5']
const PLACES = ['day', 'sport', 'meals', 'health', 'ahead']
// The race map's ground under the course's marks
const GROUND = [
  'page',
  'grid',
  ...Arr.map([...RELIEF, ...Rec.values(SHADING)], ([n]) => Str.slice(n, 2)),
]
// The places whose pages draw the race map: a race (ahead), an activity's track (sport)
const MAPPED = ['ahead', 'sport']

// Each theme's light or dark: the system's, or always dark
const SCHEMES: Record<Theme, 'system' | 'dark'> = {
  classic: 'system',
  paper: 'system',
  pastel: 'system',
  track: 'system',
  aurora: 'dark',
  hologram: 'dark',
  refuge: 'dark',
}
const SHEETS = Arr.map(Rec.toEntries(SCHEMES), ([theme, scheme]) => ({ theme, scheme }))
const PRINT = '@media print'
interface Palette {
  readonly name: string
  readonly theme: Theme
  // The at-rule whose tokens replace the light ones
  readonly over?: string
  // What a rule under it lays over them for a part of the app: a word of its selector
  readonly ground?: string
  // Drawn on a screen (a print keeps the map's canvas and the charts as drawn there)
  readonly screen: boolean
  // Its series are held to the validator's dark band
  readonly dark: boolean
}
// A theme's other grounds: a light of the hour, a sheet of paper. Every rule that sets --page below
// :root is one of them, so no page has one of its own
const GROUNDS: ReadonlyArray<Palette & { readonly ground: string }> = [
  {
    name: 'refuge, by day',
    theme: 'refuge',
    ground: "[data-light='day']",
    screen: true,
    dark: true,
  },
  {
    name: 'refuge, at night',
    theme: 'refuge',
    ground: "[data-light='night']",
    screen: true,
    dark: true,
  },
  {
    name: 'refuge, on paper',
    theme: 'refuge',
    ground: '.lake-programme',
    screen: false,
    dark: false,
  },
]
// Every palette a theme shows: a light and a dark one for one that follows the system, its own and
// the printed one for one always dark, then its other grounds
const PALETTES: ReadonlyArray<Palette> = [
  ...Arr.flatMap(SHEETS, ({ theme, scheme }) =>
    scheme === 'system'
      ? [
          { name: `${theme}, light`, theme, screen: true, dark: false },
          { name: `${theme}, dark`, theme, over: DARK, screen: true, dark: true },
        ]
      : [
          { name: theme, theme, screen: true, dark: true },
          { name: `${theme}, printed`, theme, over: PRINT, screen: false, dark: false },
        ]
  ),
  ...GROUNDS,
]
// The rules that lay a ground of their own over the theme's, by their selector
const groundsIn = (css: string) =>
  Arr.dedupe(
    pipe(
      declarations(css),
      Arr.filter((d) => d.property === '--page' && d.within.at(-1) !== ':root'),
      Arr.map((d) => d.within.at(-1) ?? '')
    )
  )
const layerOf = (css: string, { over, ground }: Pick<Palette, 'over' | 'ground'>) => {
  if (ground === undefined) {
    return over === undefined ? {} : rootTokens(css, over)
  }
  const laid = new Set(Arr.filter(groundsIn(css), Str.includes(ground)))
  return Rec.fromEntries(
    pipe(
      declarations(css),
      Arr.filter((d) => Str.startsWith(d.property, '--') && laid.has(d.within.at(-1) ?? '')),
      Arr.map((d) => [Str.slice(d.property, 2), d.value])
    )
  )
}
const paletteOf = (css: string, palette: Pick<Palette, 'over' | 'ground'>) => ({
  ...rootTokens(css),
  ...layerOf(css, palette),
})

const Manifest = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown))
const withoutComments = (css: string) => Str.replaceAll(css, /\/\*[\s\S]*?\*\//gu, '')

// What the tests read of the repository, once: the shared sheets in their order, the themes, the
// pages' sources and the custom properties they read
const project = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = new URL('../..', import.meta.url)
  const fileOf = (file: string) => path.fromFileUrl(new URL(file, root))
  const exists = (file: string) => Effect.flatMap(fileOf(file), (found) => fs.exists(found))
  const read = (file: string) => Effect.flatMap(fileOf(file), (found) => fs.readFileString(found))
  const readIfThere = (file: string) =>
    Effect.flatMap(exists(file), (there) => (there ? read(file) : Effect.succeed('')))
  // The app's own source files under a directory (no tests, no test helpers)
  const sources = Effect.fnUntraced(function* (
    directory: string,
    extension: string,
    deep: boolean
  ) {
    if (!(yield* exists(directory))) {
      return []
    }
    const names = yield* fs.readDirectory(yield* fileOf(directory), { recursive: deep })
    return yield* Effect.forEach(
      Arr.filter(
        names,
        (name) =>
          Str.endsWith(name, extension) &&
          !Str.endsWith(name, '.test.ts') &&
          !Str.endsWith(name, 'testing.ts')
      ),
      (name) => read(`${directory}/${name}`)
    )
  })
  const css = yield* Effect.all(
    Rec.map(SCHEMES, (_, theme) => Effect.map(read(`public/themes/${theme}.css`), withoutComments))
  )
  // The shared rules, in the order index.css imports them
  const index = yield* read('src/ui/styles/index.css')
  const rulesOf = yield* Effect.forEach(
    [...Str.matchAll(index, /@import '\.\/([\w-]+)\.css'/gu)],
    ([, name = '']) =>
      Effect.map(read(`src/ui/styles/${name}.css`), (text) => ({
        name,
        text: withoutComments(text),
      }))
  )
  const shared = Arr.join(
    Arr.map(rulesOf, ({ text }) => text),
    '\n'
  )
  // The themes the files say: public/themes/<theme>.css
  const sheets = pipe(
    yield* fs.readDirectory(yield* fileOf('public/themes')),
    Arr.filter((name) => Str.endsWith(name, '.css')),
    Arr.map((name) => Str.slice(name, 0, -'.css'.length))
  )
  // A place's series: the place's own tokens, named by base.css (`--series-2: var(--sport)`)
  const seriesOf = Rec.fromEntries(
    Arr.map(PLACES, (place) => [
      place,
      pipe(
        declarations(shared),
        Arr.filter(
          (d) =>
            d.within.length === 1 &&
            Str.split(d.within[0] ?? '', /,\s*/u).includes(`[data-place='${place}']`) &&
            /^--series-\d$/u.test(d.property)
        ),
        Arr.map((d) => /^var\(--([\w-]+)\)$/u.exec(d.value)?.[1] ?? d.value)
      ),
    ])
  )
  const ui = yield* sources('src/ui', '.ts', true)
  const anatomy = yield* sources('src/anatomy', '.ts', false)
  return {
    exists,
    read,
    readIfThere,
    css,
    rulesOf,
    shared,
    sheets,
    seriesOf,
    ui,
    // The custom properties the pages read
    properties: new Set([
      ...Arr.flatMap([...ui, ...anatomy], (source) => propertiesIn(source)),
      // Built by number (charts/parts.ts)
      ...Arr.flatMap(ZONES, (zone) => [zone, `${zone}-ink`]),
    ]),
  }
})

class Project extends Context.Service<Project, Effect.Success<typeof project>>()(
  'ui/themes.test/Project'
) {
  static readonly layer = Layer.effect(Project, project).pipe(Layer.provide(NodeServices.layer))
}

// A selector list's selectors: its commas outside brackets
const selectorsOf = (list: string) => {
  const found: Array<string> = []
  let [depth, start] = [0, 0]
  for (let index = 0; index < list.length; index += 1) {
    const character = list[index]
    if (character === '(' || character === '[') {
      depth += 1
    } else if (character === ')' || character === ']') {
      depth -= 1
    } else if (character === ',' && depth === 0) {
      found.push(Str.trim(Str.slice(list, start, index)))
      start = index + 1
    }
  }
  return [...found, Str.trim(Str.slice(list, start))]
}
// The custom properties a sheet sets, wherever
const definedIn = (css: string) =>
  new Set(
    pipe(
      declarations(css),
      Arr.filter((d) => Str.startsWith(d.property, '--')),
      Arr.map((d) => Str.slice(d.property, 2))
    )
  )
// The custom properties a sheet reads with no fallback
const readIn = (css: string) =>
  new Set(Arr.map([...Str.matchAll(css, /var\(\s*--([\w-]+)\s*\)/gu)], (m) => m[1] ?? ''))
// A theme's rules beside its tokens: what is not a font, a keyframe or a block of tokens
const overridesOf = (css: string) =>
  Arr.filter(
    declarations(css),
    (d) =>
      !Str.startsWith(d.property, '--') &&
      d.property !== 'color-scheme' &&
      !Arr.some(d.within, (p) => Str.startsWith(p, '@font-face') || Str.startsWith(p, '@keyframes'))
  )

layer(Project.layer)((test) => {
  describe.for(PALETTES)('the palette of $name', ({ theme, over, ground, screen, dark }) => {
    const laid = {
      ...(over === undefined ? {} : { over }),
      ...(ground === undefined ? {} : { ground }),
    }
    const palette = Effect.map(Project, ({ css }) => paletteOf(css[theme], laid))
    const measured = Effect.map(palette, measures)

    // Its at-rule's tokens are laid over the screen's: without a page of its own there, the
    // screen's palette would be measured in its place
    test.effect('has a page of its own', () =>
      Effect.map(Project, ({ css }) => {
        const own = over === undefined && ground === undefined
        expect((own ? rootTokens(css[theme]) : layerOf(css[theme], laid))['page']).toBeDefined()
      })
    )

    test.effect('keeps text at 4.5:1 on every ground it is written on', () =>
      Effect.gen(function* () {
        const { contrast } = yield* measured
        const holds = (text: string, ground: string) =>
          expect(contrast(text, ground), `--${text} on --${ground}`).toBeGreaterThanOrEqual(4.5)
        for (const text of TEXTS) {
          holds(text, 'page')
          holds(text, 'surface')
        }
        for (const text of ['ink', 'ink-2', 'muted']) {
          holds(text, 'wash')
        }
        holds('ink', 'chosen')
        holds('accent-ink', 'accent')
        // A place's words on the page, on a panel, on its own tint; and on its fill, its -on
        for (const place of PLACES) {
          holds(`${place}-ink`, 'page')
          holds(`${place}-ink`, 'surface')
          holds(`${place}-ink`, `${place}-tint`)
          holds(`${place}-on`, place)
        }
        for (const zone of ZONES) {
          holds(`${zone}-ink`, zone)
        }
        // The dial's hours (home.css), on its face lit and dark
        for (const text of ['ink', 'ink-2']) {
          holds(text, 'dial-lit')
          holds(text, 'dial-dark')
        }
      })
    )

    test.effect.skipIf(!screen)('keeps an arc’s title at 4.5:1 on the dial and on the band', () =>
      Effect.gen(function* () {
        const { css, shared } = yield* Project
        const tokens = yield* palette
        const rgb = (token: string) => channels(tokens[token] ?? '')
        // The shares a place is mixed into the dial with, in the shared sheets and in the theme's
        const shares = Arr.map(
          [
            ...Str.matchAll(
              `${shared}\n${css[theme]}`,
              /color-mix\(in srgb, var\(--place\) (\d+)%, var\(--dial-lit\)\)/gu
            ),
          ],
          ([, share]) => Number(share) / 100
        )
        expect(shares).not.toHaveLength(0)
        for (const place of PLACES) {
          for (const share of shares) {
            expect(
              contrastOf(tokens['ink'] ?? '', hexOf(mix(rgb('dial-lit'), rgb(place), share))),
              `--ink on ${place} at ${share}`
            ).toBeGreaterThanOrEqual(4.5)
          }
        }
      })
    )

    test.effect('keeps marks and boundaries at 3:1', () =>
      Effect.gen(function* () {
        const { contrast } = yield* measured
        const holds = (mark: string, ground: string, bar = 3) =>
          expect(contrast(mark, ground), `--${mark} on --${ground}`).toBeGreaterThanOrEqual(bar)
        for (const ground of ['page', 'surface']) {
          for (const place of PLACES) {
            holds(place, ground)
          }
          holds('field', ground)
          // A zone's band always carries its name and its figure inside it: 2:1 is its floor
          for (const zone of ZONES) {
            holds(zone, ground, 2)
          }
        }
        // A bar's fill on its track (.bar), a place's icon on its tint (the bar's current place)
        for (const place of PLACES) {
          holds(place, 'wash')
          holds(place, `${place}-tint`)
        }
        // What is late on the day's dial: the panel's colour drawn on the alarm's
        holds('surface', 'critical')
      })
    )

    test.effect('raises the one chosen of a few: lighter than its track, day and night', () =>
      Effect.map(palette, (tokens) => {
        expect(luminance(tokens['chosen'] ?? '')).toBeGreaterThan(luminance(tokens['wash'] ?? ''))
      })
    )

    test.effect.skipIf(!screen)('draws every place’s series to the data-viz bar', () =>
      Effect.gen(function* () {
        const { seriesOf } = yield* Project
        const tokens = yield* palette
        for (const place of PLACES) {
          const series = Arr.map(seriesOf[place] ?? [], (token: string) => tokens[token] ?? token)
          expect(series, place).toHaveLength(4)
          for (const ground of ['surface', 'page']) {
            expect(
              vizFailures(series, tokens[ground] ?? '', dark),
              `${place} on --${ground}`
            ).toStrictEqual([])
          }
        }
      })
    )

    test.effect.skipIf(!screen)('keeps the race map’s marks readable and apart', () =>
      Effect.gen(function* () {
        const { seriesOf } = yield* Project
        const { contrast, deltaE } = yield* measured
        for (const place of MAPPED) {
          // The course is drawn down, flat, up, steep: its place's series 1 and 3, then the two
          // alarms, told apart by every eye
          const [down = '', , flat = ''] = seriesOf[place] ?? []
          const marks = [down, flat, 'warning-ink', 'critical']
          for (const [index, a] of marks.entries()) {
            for (const b of marks.slice(index + 1)) {
              expect(deltaE(a, b), `${place}: --${a} vs --${b}`).toBeGreaterThanOrEqual(20)
            }
          }
          // The casing puts --page next to each mark; past it, the hillshade and the distance fog
          // blend these in sRGB with weights summing to at most 1, so no blend is lighter than its
          // lightest color nor darker than its darkest: the ends of the list bound them all
          for (const surface of GROUND) {
            for (const mark of [...marks, 'accent']) {
              expect(contrast(mark, surface), `--${mark} on --${surface}`).toBeGreaterThanOrEqual(3)
            }
          }
        }
      })
    )
    test.effect.skipIf(!screen)(
      'keeps the home’s words at 4.5:1 over its sky, its clouds and its halo at their strongest',
      () =>
        Effect.gen(function* () {
          const tokens = yield* palette
          // The living sky (ui/day/sky.ts): clouds of the paler of ink and surface, the sun's halo
          // of the day's colour mixed toward that pale (20 % at the horizon, 80 % at noon), the
          // moon's of the pale itself; drawn in sRGB, premultiplied, over the part's sky
          const rgb = (token: string) => channels(tokens[token] ?? '')
          const share = (token: string) => Number(tokens[token] ?? 0)
          const [ink, surface] = [rgb('ink'), rgb('surface')]
          const pale =
            luminance(tokens['ink'] ?? '') > luminance(tokens['surface'] ?? '') ? ink : surface
          // The sun by day, from the horizon to noon; the moon at night
          const glowsOf = (part: string) =>
            part === 'night' ? [pale] : [mix(rgb('day'), pale, 0.2), mix(rgb('day'), pale, 0.8)]
          const [halo, clouds] = [share('sky-halo'), share('sky-clouds')]
          expect(Arr.every([halo, clouds], (x) => Num.between(x, { minimum: 0, maximum: 1 }))).toBe(
            true
          )
          for (const part of ['morning', 'afternoon', 'evening', 'night']) {
            const sky = rgb(`sky-${part}`)
            for (const glow of glowsOf(part)) {
              for (const [sun, cloud] of [
                [halo, 0],
                [0, clouds],
                [halo, clouds],
              ] as const) {
                const cover = cloud + sun * (1 - cloud)
                const over = Arr.map(
                  sky,
                  (c, i) =>
                    (pale[i] ?? 0) * cloud + (glow[i] ?? 0) * sun * (1 - cloud) + c * (1 - cover)
                )
                const ground = hexOf(over)
                // The hello's line, the thread's hours and states (home-thread.css), the band's hours
                // (home-board.css)
                for (const text of ['ink', 'ink-2']) {
                  expect(
                    contrastOf(tokens[text] ?? '', ground),
                    `--${text} over the ${part} sky, at ${ground}`
                  ).toBeGreaterThanOrEqual(4.5)
                }
              }
            }
          }
        })
    )
  })

  describe('the tokens', () => {
    test.effect.each(SHEETS)('measures every ground $theme lays over its own', ({ theme }) =>
      Effect.map(Project, ({ css }) => {
        const known = Arr.filter(GROUNDS, (ground) => ground.theme === theme)
        expect(
          Arr.filter(
            groundsIn(css[theme]),
            (selector) => !Arr.some(known, ({ ground }) => Str.includes(ground)(selector))
          )
        ).toStrictEqual([])
      })
    )

    test.effect.each(Arr.filter(SHEETS, ({ theme }) => theme !== 'classic'))(
      'gives every token of classic in $theme, and no token of its own it does not use',
      ({ theme }) =>
        Effect.gen(function* () {
          const { css } = yield* Project
          const [classic, own] = [rootTokens(css.classic), rootTokens(css[theme])]
          expect(Arr.filter(Rec.keys(classic), (name) => own[name] === undefined)).toStrictEqual([])
          const used = readIn(css[theme])
          expect(
            Arr.filter(Rec.keys(own), (name) => classic[name] === undefined && !used.has(name))
          ).toStrictEqual([])
        })
    )

    test.effect.each(Arr.filter(SHEETS, ({ scheme }) => scheme === 'system'))(
      'gives $theme a dark value for every color, and nothing the light lacks',
      ({ theme }) =>
        Effect.gen(function* () {
          const { css } = yield* Project
          const [light, night] = [rootTokens(css[theme]), rootTokens(css[theme], DARK)]
          const colors = pipe(
            Rec.toEntries(light),
            Arr.filter(([, value]) => /^(?:#|rgba?\()/u.test(value)),
            Arr.map(([name]) => name)
          )
          expect(colors.length).toBeGreaterThan(50)
          expect(Arr.filter(colors, (name) => night[name] === undefined)).toStrictEqual([])
          expect(Arr.filter(Rec.keys(night), (name) => light[name] === undefined)).toStrictEqual([])
          // The browser's own parts (fields, scrollbars) follow
          expect([schemeOf(css[theme]), schemeOf(css[theme], DARK)]).toStrictEqual([
            'light',
            'dark',
          ])
        })
    )

    test.effect.each(Arr.filter(SHEETS, ({ scheme }) => scheme === 'dark'))(
      'prints $theme with a value for every color, and nothing the screen lacks',
      ({ theme }) =>
        Effect.gen(function* () {
          const { css } = yield* Project
          // A colour the print leaves to the screen is the black theme's, on white paper
          const [screen, paper] = [rootTokens(css[theme]), rootTokens(css[theme], PRINT)]
          const colors = pipe(
            Rec.toEntries(screen),
            Arr.filter(([, value]) => /^(?:#|rgba?\()/u.test(value)),
            Arr.map(([name]) => name)
          )
          expect(colors.length).toBeGreaterThan(50)
          expect(Arr.filter(colors, (name) => paper[name] === undefined)).toStrictEqual([])
          expect(Arr.filter(Rec.keys(paper), (name) => screen[name] === undefined)).toStrictEqual(
            []
          )
        })
    )

    test.effect.each(Arr.filter(SHEETS, ({ scheme }) => scheme === 'dark'))(
      'keeps $theme dark whatever the system asks',
      ({ theme }) =>
        Effect.gen(function* () {
          const { css } = yield* Project
          // The browser's own parts are dark too, and no rule waits for the system's choice
          expect(schemeOf(css[theme])).toBe('dark')
          expect(css[theme]).not.toMatch(/prefers-color-scheme/u)
        })
    )

    test.effect('gives the race map paper’s ground colors as fallbacks', () =>
      Effect.gen(function* () {
        const { css } = yield* Project
        const paper = rootTokens(css.paper)
        for (const [name, hex] of [...RELIEF, ...Rec.values(SHADING)]) {
          expect(hex, name).toBe(paper[Str.slice(name, 2)])
        }
      })
    )

    test.effect('styles the OAuth pages with classic’s values, light and dark', () =>
      Effect.gen(function* () {
        const { readIfThere, css } = yield* Project
        // Plain HTML from the server, with a copy of the tokens they use: the light ones, then
        // the dark ones in their media query
        const copyOf = (text: string) =>
          Rec.fromEntries(
            Arr.map([...Str.matchAll(text, /--([a-z0-9-]+):\s*(#[0-9a-f]{6})\b/giu)], (m) => [
              m[1] ?? '',
              m[2] ?? '',
            ])
          )
        const source = yield* readIfThere('src/server/oauth.ts')
        const [light, night = ''] = Str.split(source, '@media(prefers-color-scheme:dark)')
        const [copy, darkCopy] = [
          copyOf(light),
          copyOf(/^\{:root\{[^}]*\}/u.exec(night)?.[0] ?? ''),
        ]
        expect(Rec.keys(copy).length).toBeGreaterThan(5)
        expect(Rec.keys(darkCopy)).toStrictEqual(Rec.keys(copy))
        const [classicLight, classicDark] = [
          paletteOf(css.classic, {}),
          paletteOf(css.classic, { over: DARK }),
        ]
        for (const [token, hex] of Rec.toEntries(copy)) {
          expect(hex, `--${token}`).toBe(classicLight[token])
        }
        for (const [token, hex] of Rec.toEntries(darkCopy)) {
          expect(hex, `--${token} at night`).toBe(classicDark[token])
        }
      })
    )

    test.effect(
      'names the page’s colour of a one-page theme only, and opens on the default’s',
      () =>
        Effect.gen(function* () {
          const { css, read } = yield* Project
          // A theme with two --page leaves the browser its page's background (a head's meta carries
          // no media); one always dark names its own --page (ui/app.ts's theme-color)
          for (const { theme, scheme } of SHEETS) {
            expect(PAGE_COLOR[theme], theme).toBe(
              scheme === 'dark' ? rootTokens(css[theme])['page'] : undefined
            )
          }
          const manifest = yield* Schema.decodeEffect(Manifest)(
            yield* read('public/manifest.webmanifest')
          )
          // The bar of an installed app under a theme that names none, so a light one
          expect(manifest['theme_color']).toBe(rootTokens(css.classic)['page'])
          // What it opens on, before the page is there
          expect(manifest['background_color']).toBe(rootTokens(css[DEFAULT_THEME])['page'])
        })
    )

    test.effect('gives a phone’s bar the light of the hour in Refuge', () =>
      Effect.gen(function* () {
        const { css } = yield* Project
        expect(pageColorOf('refuge', 'golden')).toBe(rootTokens(css.refuge)['page'])
        for (const light of ['day', 'night'] as const) {
          expect(pageColorOf('refuge', light), light).toBe(
            layerOf(css.refuge, { ground: `[data-light='${light}']` })['page']
          )
        }
        expect(pageColorOf('hologram', 'night')).toBe(PAGE_COLOR.hologram)
        expect(pageColorOf('classic', 'night')).toBeUndefined()
      })
    )

    test.effect('leaves the 3D body its colours in every light of Refuge', () =>
      Effect.gen(function* () {
        const { css, seriesOf } = yield* Project
        // The scene reads them once (body/scene.ts). Its stage and its floor are the hologram's: the
        // ink is drawn on the page itself
        const inkOf = (palette: Record<string, string>) => {
          const { stage, axis, ...ink } = readPalette({
            getPropertyValue: (name) => {
              const color =
                palette[
                  (name === '--series-1' ? seriesOf['day']?.[0] : undefined) ?? Str.slice(name, 2)
                ]
              expect(color, name).toBeDefined()
              return color ?? ''
            },
          })
          return ink
        }
        const golden = inkOf(rootTokens(css.refuge))
        for (const light of ['day', 'night'] as const) {
          expect(
            inkOf(paletteOf(css.refuge, { ground: `[data-light='${light}']` })),
            light
          ).toStrictEqual(golden)
        }
      })
    )
  })

  describe('the sheets', () => {
    test.effect('has one sheet per theme', () =>
      Effect.gen(function* () {
        const { sheets } = yield* Project
        expect(Arr.sort(sheets, Order.String)).toStrictEqual(Arr.sort(THEMES, Order.String))
      })
    )

    test.effect.each(SHEETS)(
      'keeps $theme a theme: tokens, and overrides that read them',
      ({ theme }) =>
        Effect.gen(function* () {
          const { css } = yield* Project
          for (const d of overridesOf(css[theme])) {
            const at = Arr.join(d.within, ' › ')
            // Every rule over a shared part names :root first: a theme's override, and nothing else
            for (const selector of selectorsOf(d.within.at(-1) ?? '')) {
              expect(Str.startsWith(selector, ':root'), `${at}: ${selector}`).toBe(true)
            }
            // Its colours are its tokens
            expect(d.value, `${at} { ${d.property} }`).not.toMatch(
              /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/iu
            )
          }
        })
    )

    test.effect('writes its colours as tokens, in the shared sheets', () =>
      Effect.gen(function* () {
        const { shared } = yield* Project
        // A theme changes its tokens: a colour written in a rule stays the same in all of them
        expect(
          pipe(
            outsideKeyframes(shared),
            Arr.filter(
              (d) =>
                !Str.startsWith(d.property, '--') &&
                /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/iu.test(d.value)
            ),
            Arr.map((d) => `${d.within.at(-1)} { ${d.property}: ${d.value} }`)
          )
        ).toStrictEqual([])
      })
    )

    test.effect('spaces from the scale, and rounds with the tokens', () =>
      Effect.gen(function* () {
        const { css, shared } = yield* Project
        const rules = outsideKeyframes(Arr.join([shared, ...Rec.values(css)], '\n'))
        const said = (d: { property: string; value: string; within: ReadonlyArray<string> }) =>
          `${d.within.at(-1)} { ${d.property}: ${Str.replaceAll(d.value, /\s+/gu, ' ')} }`
        expect(
          pipe(
            rules,
            Arr.filter(
              (d) =>
                /^(?:margin|padding|gap|row-gap|column-gap)(?:-|$)/u.test(d.property) &&
                Arr.some(
                  [...Str.matchAll(d.value, /(-?\d+(?:\.\d+)?)px/gu)],
                  ([, n = '']) => !SCALE.has(Math.abs(Number(n)))
                )
            ),
            Arr.map(said),
            Arr.filter((rule) => !LINED_UP.has(rule))
          )
        ).toStrictEqual([])
        // A theme's radius, one capped for a small part (square in paper), a disc, a pill
        expect(
          pipe(
            rules,
            Arr.filter(
              (d) =>
                Str.endsWith(d.property, 'radius') &&
                Str.trim(
                  Str.replaceAll(
                    d.value,
                    /min\(\d+px, var\(--round-\d\)\)|var\(--(?:round-\d|pill)\)|50%|999px|\b0\b|inherit/gu,
                    ''
                  )
                ) !== ''
            ),
            Arr.map(said)
          )
        ).toStrictEqual([])
      })
    )

    test.effect('keeps the focus ring whole, and a field’s corners under it', () =>
      Effect.gen(function* () {
        const { css, shared } = yield* Project
        const rules = outsideKeyframes(shared)
        // The ring's corners only on what has none of its own: a field keeps its radius
        expect(
          Arr.filter(
            rules,
            (d) => d.within.at(-1) === ':focus-visible' && d.property === 'border-radius'
          )
        ).toStrictEqual([])
        // The strip scrolls and clips what passes its edges: its ring is drawn inside
        expect(
          pipe(
            rules,
            Arr.filter(
              (d) => d.within.at(-1) === '.strip a:focus-visible' && d.property === 'outline-offset'
            ),
            Arr.map((d) => Number.parseInt(d.value, 10))
          )
        ).toStrictEqual([-2])
        // A theme's cut is off while the button, or the field inside it, has the focus
        for (const theme of THEMES) {
          for (const d of Arr.filter(overridesOf(css[theme]), (x) => x.property === 'clip-path')) {
            for (const selector of selectorsOf(d.within.at(-1) ?? '')) {
              expect(selector, theme).toMatch(
                Str.includes(selector, 'file-button')
                  ? /:not\(:has\(:focus-visible\)\)$/u
                  : /:not\(:focus-visible\)$/u
              )
            }
          }
        }
      })
    )

    test.effect('gives a message of the coach the width of the cards, and short lines', () =>
      Effect.gen(function* () {
        const { css, shared } = yield* Project
        // A width of its own would end it beside the edge of the cards under it
        expect(
          pipe(
            declarations(Arr.join([shared, ...Rec.values(css)], '\n')),
            Arr.filter(
              (d) =>
                Str.endsWith(d.property, 'width') &&
                /\.coach-(?:message|queue)\b/u.test(d.within.at(-1) ?? '') &&
                !Str.startsWith(d.property, 'border')
            ),
            Arr.map((d) => `${Arr.join(d.within, ' › ')} { ${d.property}: ${d.value} }`)
          )
        ).toStrictEqual(['@media (min-width: 760px) › .coach-message > p { max-width: 38em }'])
      })
    )

    test.effect(
      'underlines the way back from the coach’s choices, as their other links, in Refuge',
      () =>
        Effect.gen(function* () {
          const { css } = yield* Project
          expect(
            pipe(
              overridesOf(css.refuge),
              Arr.filter((d) => d.within.at(-1) === ':root .coach-prefs .back'),
              Arr.map((d) => `${d.property}: ${d.value}`)
            )
          ).toStrictEqual(['text-decoration: underline'])
        })
    )

    test.effect('ticks a box under the pointer only, never over its check', () =>
      Effect.gen(function* () {
        const { shared } = yield* Project
        // A finger's hover stays after the tap: it would hide the check it just drew
        const hovers = Arr.filter(declarations(shared), (d) =>
          Str.includes(d.within.at(-1) ?? '', 'button.tick:hover')
        )
        expect(hovers.length).toBeGreaterThan(0)
        for (const d of hovers) {
          expect(d.within, d.within.at(-1)).toContain('@media (hover: hover)')
          if (Str.includes(d.within.at(-1) ?? '', '::after')) {
            expect(d.within.at(-1)).toContain("[aria-pressed='true']")
          }
        }
      })
    )

    test.effect(
      'gives the page no tap while an action’s row may get the second of a double one',
      () =>
        Effect.map(Project, ({ shared }) => {
          // Its question gone, « Court » of the next action is where « Valider » was (goals/dose-entry.ts)
          expect(
            pipe(
              declarations(shared),
              Arr.filter((d) => Str.includes(d.within.at(-1) ?? '', '[data-settling]')),
              Arr.map((d) => [Arr.join(d.within, ' › '), d.property, d.value])
            )
          ).toStrictEqual([['main:has(.dose-today[data-settling])', 'pointer-events', 'none']])
        })
    )

    test.effect(
      'draws the switch, the tick, the bars and the current page in a contrast theme',
      () =>
        Effect.gen(function* () {
          const { shared } = yield* Project
          // Windows' contrast themes paint every ground their own: these set the system's colours
          const forced = pipe(
            declarations(shared),
            Arr.filter((d) => d.within.includes('@media (forced-colors: active)')),
            Arr.flatMap((d) => selectorsOf(d.within.at(-1) ?? ''))
          )
          for (const part of [
            ".switch input[type='checkbox']",
            'button.tick',
            '.bar > i',
            '[aria-current]',
          ]) {
            expect(
              Arr.some(forced, (selector) => Str.includes(selector, part)),
              part
            ).toBe(true)
          }
        })
    )

    test.effect('draws the line of Track’s sky, and never through the lantern’s sentence', () =>
      Effect.map(Project, ({ css }) => {
        expect(
          pipe(
            declarations(css.track),
            Arr.filter((d) => /\.home.*::before$/u.test(d.within.at(-1) ?? '')),
            Arr.map((d) => [Arr.join(d.within, ' › '), Str.includes(d.value, 'var(--accent)')])
          )
        ).toStrictEqual([
          [':root .home::before', true],
          // At every width: what stands over the lantern lowers it as far as the line
          [":root .home:is([data-home='thread'], :has(.lantern))::before", false],
          ["@media (max-width: 1023px) › :root .home[data-home='board']::before", false],
        ])
      })
    )

    test.effect(
      'lowers the whole day a row under the lantern, and one under the coach, on a tablet',
      () =>
        Effect.map(Project, ({ css }) => {
          const tablet = Arr.filter(
            declarations(css.refuge),
            (d) => d.within[0] === '@media (min-width: 760px) and (max-width: 1139px)'
          )
          const home = ":root .home[data-home='dial']"
          const coach = ':has(> .coach-queue > .card)'
          expect(
            pipe(
              tablet,
              Arr.filter((d) => d.property === '--row'),
              Arr.map((d) => [d.within.at(-1), d.value])
            )
          ).toStrictEqual([
            [home, '3'],
            [`${home}:is(:has(> .lantern), ${coach})`, '4'],
            [`${home}:has(> .lantern)${coach}`, '5'],
          ])
          // No part of the day has a row of its own, that would stay where it is
          const rows = Arr.filter(tablet, (d) => /^grid-(?:area|row)/u.test(d.property))
          expect(rows).not.toHaveLength(0)
          for (const { value, within } of rows) {
            expect(Str.includes(value, 'var(--row)'), within.at(-1)).toBe(true)
          }
        })
    )

    test.effect('finds the pages’ classes and properties', () =>
      Effect.gen(function* () {
        const { properties, ui } = yield* Project
        // The reading above still reads: a page's classes, a chart's color, the race map's ground
        const used = new Set(Arr.flatMap(ui, (source) => classWords(source)))
        for (const name of ['shell', 'card', 'muted', 'periods', 'dial']) {
          expect(used, name).toContain(name)
        }
        for (const name of ['series-1', 'relief-1', 'zone-5-ink']) {
          expect(properties, name).toContain(name)
        }
      })
    )

    // What a component gives itself is built as it mounts, in a task of its own once the browser
    // has no time left: it would be drawn empty first, though its data are there
    test.effect('lets no part of a page give itself what it reads: the app gives it', () =>
      Effect.gen(function* () {
        const { ui } = yield* Project
        const given = pipe(
          ui,
          Arr.flatMap((source) => [
            ...Str.matchAll(source, /Component\.provide\(((?:[^()]|\([^()]*\))*)\)/gu),
          ]),
          Arr.flatMap(([, layers = '']) => [...Str.matchAll(layers, /\b(?:Get\w+|\w+Layer)\b/gu)]),
          Arr.map(([name]) => name),
          Arr.sortBy(Order.String)
        )
        // By the app, and by the box that every page shares, closed at first
        expect(given).toStrictEqual(['FactFormsLayer', 'GetLight', 'GetSayBox', 'PagesLayer'])
      })
    )

    test.effect('styles every class the pages use, in the shared sheets', () =>
      Effect.gen(function* () {
        const { shared, ui } = yield* Project
        const styled = classesOf(shared)
        expect(styled.size).toBeGreaterThan(300)
        const used = new Set(Arr.flatMap(ui, (source) => classWords(source)))
        expect(
          pipe(
            [...used],
            Arr.filter((name) => !styled.has(name) && !HOOKS.has(name)),
            Arr.sortBy(Order.String)
          )
        ).toStrictEqual([])
        // A hook that got a rule is no longer one
        expect(Arr.filter([...HOOKS], (name) => styled.has(name))).toStrictEqual([])
        // And no rule outlives its class: a name no markup writes any more, nor any string a value
        // gives it from (a stage of the night, a column's name). A pain's level is the anatomy's
        // word, MapLibre's classes its own
        const written = new Set([
          ...used,
          ...Arr.flatMap(ui, (source) =>
            Arr.flatMap([...Str.matchAll(source, /'([a-z][\w -]*)'/gu)], ([, text = '']) =>
              Str.split(text, ' ')
            )
          ),
          ...Arr.map(Arr.range(0, 10), painLevel),
        ])
        expect(
          pipe(
            [...styled],
            Arr.filter((name) => !written.has(name) && !Str.startsWith(name, 'maplibregl')),
            Arr.sortBy(Order.String)
          )
        ).toStrictEqual([])
      })
    )

    test.effect('styles a page’s class in one sheet, so that no page draws another’s', () =>
      Effect.gen(function* () {
        const { rulesOf } = yield* Project
        // The classes a sheet styles by themselves (`.session-name`, `.session-figures b`), not
        // beside another that keeps the rule at home (`.week .bar`)
        const alone = (text: string) =>
          pipe(
            declarations(text),
            Arr.flatMap((d) => selectorsOf(d.within.at(-1) ?? '')),
            Arr.map((selector) =>
              Arr.dedupe(
                Arr.map([...Str.matchAll(selector, /\.([a-z][\w-]*)/giu)], ([name]) => name)
              )
            ),
            Arr.filter((names) => names.length === 1),
            Arr.flatten,
            Arr.dedupe
          )
        expect(
          pipe(
            rulesOf,
            Arr.filter(({ name }) => !EVERY_PAGE.has(name)),
            // The home's three arrangements are one page
            Arr.groupBy(({ name }) => (Str.startsWith(name, 'home') ? 'home' : name)),
            Rec.toEntries,
            Arr.flatMap(([page, sheets]) =>
              Arr.map(Arr.dedupe(Arr.flatMap(sheets, ({ text }) => alone(text))), (name) => ({
                name,
                page,
              }))
            ),
            Arr.groupBy(({ name }) => name),
            Rec.filter((places) => places.length > 1),
            Rec.map((places) => Arr.map(places, ({ page }) => page))
          )
        ).toStrictEqual({})
      })
    )

    test.effect.each(SHEETS)('defines every custom property read, in $theme', ({ theme }) =>
      Effect.gen(function* () {
        const { css, shared, ui, properties } = yield* Project
        const defined = new Set([
          ...definedIn(css[theme]),
          ...definedIn(shared),
          ...Arr.flatMap(ui, (source) => setIn(source)),
          // Written on « Dis-moi » by StandOnKeyboard (ui/say)
          'keyboard-inset',
          'keyboard-top',
        ])
        // By the pages, by the shared rules, by the theme's own
        const read = new Set([...properties, ...readIn(shared), ...readIn(css[theme])])
        expect(read.size).toBeGreaterThan(50)
        expect(
          pipe(
            [...read],
            Arr.filter((name) => !defined.has(name)),
            Arr.sortBy(Order.String)
          )
        ).toStrictEqual([])
      })
    )

    test.effect('fetches nothing but the app’s own files', () =>
      Effect.gen(function* () {
        const { css, shared, exists } = yield* Project
        // A theme lives under /themes, the shared sheets in the build's assets: a relative URL
        // would resolve there
        for (const sheet of [shared, ...Rec.values(css)]) {
          for (const [, url = ''] of Str.matchAll(sheet, /url\(\s*['"]?([^'")]+)/gu)) {
            expect(Str.startsWith(url, '/'), url).toBe(true)
            expect(yield* exists(`public${url}`), url).toBe(true)
          }
        }
      })
    )
  })

  describe.for(SHEETS)('the motion with $theme', ({ theme }) => {
    const rules = Effect.map(Project, ({ css, shared }) => declarations(`${shared}\n${css[theme]}`))

    // A change of visibility put off, with no duration, moves nothing: it stands for everyone
    const still = (d: { property: string; value: string }) =>
      d.property === 'transition' && /^visibility 0s(?: [\d.]+s)?$/u.test(d.value)

    test.effect('moves only under prefers-reduced-motion: no-preference', () =>
      Effect.gen(function* () {
        const moving = Arr.filter(
          yield* rules,
          (d) =>
            /^(?:animation|transition)/u.test(d.property) &&
            !still(d) &&
            !Arr.some(d.within, (p) => Str.startsWith(p, '@keyframes')) &&
            // What stops every motion for whoever asked for less
            d.value !== 'none'
        )
        expect(moving.length).toBeGreaterThan(0)
        for (const declaration of moving) {
          expect(
            Arr.some(
              declaration.within,
              (prelude) =>
                Str.replaceAll(prelude, /\s/gu, '') ===
                '@media(prefers-reduced-motion:no-preference)'
            ),
            `${declaration.property} in ${Arr.join(declaration.within, ' › ')}`
          ).toBe(true)
        }
      })
    )

    // A page's pictures drawn over it would take the clicks made meanwhile, and tabs that glide seem
    // to swap places: from a page to another the bar is still, and the page changes at once
    test.effect('goes from a page to another without a motion', () =>
      Effect.gen(function* () {
        const all = yield* rules
        const moved = Arr.filter(
          all,
          (d) =>
            Str.includes(`${d.property} ${Arr.join(d.within, ' ')}`, 'view-transition') ||
            (/^(?:animation|transition)/u.test(d.property) &&
              !still(d) &&
              /\.(?:places?|place-(?:link|pages)|strip|brand|view)(?![\w-])/u.test(
                d.within.at(-1) ?? ''
              ))
        )
        expect(Arr.map(moved, (d) => `${Arr.join(d.within, ' › ')} ${d.property}`)).toStrictEqual(
          []
        )
      })
    )

    // Heavier or wider once lit, a tab of a line would push its neighbours along at each click
    test.effect('lights a tab without making it wider', () =>
      Effect.gen(function* () {
        const all = yield* rules
        const wider = Arr.filter(
          all,
          (d) =>
            /^(?:font|letter-spacing|padding|gap)/u.test(d.property) &&
            /(?:\.place-link|\.strip a)\[aria-current\]$/u.test(d.within.at(-1) ?? '')
        )
        expect(wider).toStrictEqual([])
      })
    )

    test.effect('never hides content behind an animation, nor at its start', () =>
      Effect.gen(function* () {
        const all = yield* rules
        const opacities = Arr.filter(all, (d) => d.property === 'opacity')
        expect(opacities.length).toBeGreaterThan(0)
        for (const declaration of opacities) {
          expect(Number(declaration.value), Arr.join(declaration.within, ' › ')).toBeGreaterThan(
            0.1
          )
        }
      })
    )
  })

  test.effect('keeps the bar and the page under it in place, from a page to another', () =>
    Effect.gen(function* () {
      const { css, shared } = yield* Project
      const valuesOf = (sheet: string, selector: string, property: string) =>
        pipe(
          declarations(sheet),
          Arr.filter((d) => d.within.at(-1) === selector && d.property === property),
          Arr.map((d) => d.value)
        )
      // The bar and « Dis-moi » hold to the window alike, at every width and in every theme: one that
      // sticks follows the page when it bounces past its top, the other does not
      for (const part of ['.places', '.say-button']) {
        expect(valuesOf(shared, part, 'position'), part).toStrictEqual(['fixed'])
        for (const sheet of Rec.values(css)) {
          expect(valuesOf(sheet, `:root ${part}`, 'position'), part).toStrictEqual([])
        }
      }
      // The scrollbar's room is there on a page that fits its window
      expect(valuesOf(shared, 'html', 'overflow-y')).toStrictEqual(['scroll'])
      // Refuge has a place's pages on a line under the places: the one shown as wide as unlit, the
      // line's height the same in every place
      expect(
        valuesOf(css.refuge, ':root .place-pages a[aria-current]', 'font-weight')
      ).toStrictEqual(valuesOf(css.refuge, ':root .place-pages a', 'font-weight'))
      expect(valuesOf(css.refuge, ':root .shell', '--head')).toStrictEqual(['104px'])
    })
  )

  describe('the shared sheets on a phone', () => {
    const KEYBOARD = '@media (pointer: coarse) and (max-width: 599px)'
    const COARSE = '@media (pointer: coarse)'
    // The rules, and a property's value in a rule (`prelude` undefined: at the top level)
    const sheet = Effect.map(Project, ({ shared }) => {
      const rules = outsideKeyframes(shared)
      const at = (prelude: string | undefined, selector: string, property: string) =>
        pipe(
          Arr.findFirst(
            rules,
            (d) =>
              (prelude === undefined ? d.within.length === 1 : d.within.includes(prelude)) &&
              d.within.at(-1) === selector &&
              d.property === property
          ),
          Option.map((d) => d.value),
          Option.getOrElse(() => '')
        )
      return { rules, at }
    })

    test.effect(
      'keeps the bar, its button, the page’s end and the fullscreen map clear of the notch and home indicator',
      () =>
        Effect.gen(function* () {
          const { rules, at } = yield* sheet
          expect(at(undefined, '.places', 'position')).toBe('fixed')
          expect(at(undefined, '.places', 'padding')).toContain('env(safe-area-inset-bottom)')
          expect(at(undefined, '.say-button', 'inset')).toContain('env(safe-area-inset-bottom)')
          // The page's last line stays above the bar
          expect(at(undefined, '.view', 'padding')).toContain('var(--bar)')
          expect(at(undefined, '.view', 'padding')).toContain('env(safe-area-inset-bottom)')
          // « Dis-moi » goes down behind the keyboard, what it holds stands on it, its top in sight
          expect(at(undefined, '.say:popover-open', 'inset')).toContain('var(--keyboard-top, 0px)')
          for (const covered of ['var(--keyboard-inset, 0px)', 'var(--keyboard-top, 0px)']) {
            expect(at(undefined, '.say:popover-open', 'border-bottom-width')).toContain(covered)
          }
          // A phone on its side has it so too: the panel asks for a window both wide and high
          const panel = Arr.filter(
            rules,
            (d) =>
              d.within.at(-1) === '.say:popover-open' &&
              Arr.some(d.within, Str.includes('min-width'))
          )
          expect(panel.length).toBeGreaterThan(0)
          for (const d of panel) {
            expect(Arr.join(d.within, ' '), d.property).toContain('(min-height: 500px)')
          }
          // Under that height a list that scrolls within would leave its field a slit, and the button
          // that sends would be under the keyboard: it is beside the field
          expect(at('@media (max-height: 499px)', '.say-body', 'overflow')).toBe('visible')
          expect(at('@media (max-height: 499px)', '.say-compose', 'grid-template-columns')).toBe(
            'minmax(0, 1fr) auto'
          )
          // A tablet's panel ends above its keyboard
          expect(
            at(
              '@media (min-width: 600px) and (min-height: 500px)',
              '.say:popover-open',
              'max-height'
            )
          ).toContain('var(--keyboard-inset, 0px)')
          const corners = Arr.filter(rules, (d) =>
            Str.startsWith(d.within.at(-1) ?? '', '.maplibregl-pseudo-fullscreen')
          )
          for (const side of ['top', 'bottom', 'left', 'right']) {
            const corner = Option.getOrUndefined(Arr.findFirst(corners, (d) => d.property === side))
            expect(corner?.value, side).toBe(`env(safe-area-inset-${side})`)
            expect(corner?.within, side).toHaveLength(1)
          }
        })
    )

    test.effect(
      'keeps the rail, the sidebar, their button and the page clear of the notch from 600px',
      () =>
        Effect.gen(function* () {
          const { rules } = yield* sheet
          // A phone on its side has its notch at the left or the right, its status bar at the top
          const wide = Arr.filter(rules, (d) =>
            Arr.some(d.within, (p) => /^@media \(min-width: \d+px\)/u.test(p))
          )
          for (const [selector, properties, sides] of [
            ['.shell', ['grid-template-columns'], ['left']],
            ['.places', ['padding'], ['top', 'left']],
            ['.say-button', ['inset'], ['top', 'left']],
            ['.menu:popover-open', ['inset'], ['left']],
            ['.view', ['padding', 'padding-inline'], ['right']],
            ['.view', ['padding'], ['top']],
          ] as const) {
            const found = Arr.filter(
              wide,
              (d) => d.within.at(-1) === selector && Arr.contains(properties, d.property)
            )
            expect(found.length, selector).toBeGreaterThan(0)
            for (const d of found) {
              for (const side of sides) {
                expect(d.value, `${Arr.join(d.within, ' › ')} ${d.property}`).toContain(
                  `env(safe-area-inset-${side})`
                )
              }
            }
          }
        })
    )

    test.effect('shows the settings’ menu once opened only', () =>
      Effect.gen(function* () {
        const { rules, at } = yield* sheet
        expect(at(undefined, '.menu', 'display')).toBe('none')
        const open = Arr.filter(
          rules,
          (d) => d.within.at(-1) === '.menu:popover-open' && d.property === 'display'
        )
        expect(Arr.map(open, (d) => [d.within.length, d.value])).toStrictEqual([[1, 'grid']])
      })
    )

    test.effect(
      'hides the bar at once under a focused field, and brings it back after the tap that leaves it',
      () =>
        Effect.gen(function* () {
          const { rules, at } = yield* sheet
          // Back at once, the bar would take the tap meant for a button under it
          const focused = Arr.filter(
            rules,
            (d) =>
              d.within.includes(KEYBOARD) &&
              Str.includes(d.within.at(-1) ?? '', ':focus') &&
              Str.endsWith(d.within.at(-1) ?? '', ':is(.places, .say-button)')
          )
          expect(Arr.map(focused, (d) => [d.property, d.value])).toStrictEqual([
            ['visibility', 'hidden'],
            ['transition', 'visibility 0s'],
          ])
          // Whatever field brings the keyboard up: a text input, a text area, a list
          for (const field of [
            "input:not([type='checkbox'], [type='radio'], [type='range'], [type='file']):focus",
            'textarea:focus',
            'select:focus',
          ]) {
            expect(Str.replaceAll(focused[0]?.within.at(-1) ?? '', /\s+/gu, ' '), field).toContain(
              field
            )
          }
          const [, delay] =
            /^visibility 0s ([\d.]+)s$/u.exec(at(KEYBOARD, '.places, .say-button', 'transition')) ??
            []
          expect(Number(delay)).toBeGreaterThanOrEqual(0.3)
        })
    )

    test.effect(
      'leaves MapLibre’s attribution toggle (a summary drawn as an icon) at its own size',
      () =>
        Effect.gen(function* () {
          const { rules } = yield* sheet
          const sized = pipe(
            rules,
            Arr.filter(
              (d) => d.within.includes(COARSE) && /^min-(?:height|width)$/u.test(d.property)
            ),
            Arr.flatMap((d) => Str.split(d.within.at(-1) ?? '', /,(?![^(]*\))/u)),
            // A page's own fold (`.journal > summary`) is not the map's
            Arr.filter((selector) => Str.includes(selector, 'summary') && !/^\s*\./u.test(selector))
          )
          expect(sized.length).toBeGreaterThan(0)
          for (const selector of sized) {
            expect(selector).toContain(':not(.maplibregl-ctrl-attrib-button)')
          }
        })
    )

    test.effect(
      'puts the bar above everything the page stacks, the 3D view’s labels included',
      () =>
        Effect.gen(function* () {
          const { rules, at } = yield* sheet
          // The labels of the 3D body stack from 0 to 10 (ui/body/scene.ts); the toast says what
          // was just done over the bar, on purpose
          const LABELS = 10
          const bar = Num.min(
            Number(at(undefined, '.places', 'z-index')),
            Number(at(undefined, '.say-button', 'z-index'))
          )
          const others = pipe(
            rules,
            Arr.filter(
              (d) =>
                d.property === 'z-index' &&
                !['.places', '.say-button', '.toast'].includes(d.within.at(-1) ?? '')
            ),
            Arr.map((d) => Number(d.value))
          )
          expect(others.length).toBeGreaterThan(0)
          expect(bar).toBeGreaterThan(Math.max(...others, LABELS))
        })
    )

    test.effect('keeps MapLibre’s cooperative-gesture overlay (99999) inside the map', () =>
      Effect.gen(function* () {
        const { rules } = yield* sheet
        expect(
          Arr.some(
            rules,
            (d) =>
              Str.includes(d.within.at(-1) ?? '', '.race-map-canvas') &&
              d.property === 'isolation' &&
              d.value === 'isolate'
          )
        ).toBe(true)
      })
    )

    test.effect(
      'sizes every field at 16px on touch, after every font set on one (iOS zooms under 16px)',
      () =>
        Effect.gen(function* () {
          const { rules } = yield* sheet
          const fields = /\b(?:input|select|textarea)\b/u
          const sixteen = Option.getOrElse(
            Arr.findFirstIndex(
              rules,
              (d) =>
                d.within.includes(COARSE) &&
                fields.test(d.within.at(-1) ?? '') &&
                d.property === 'font-size' &&
                d.value === '16px'
            ),
            () => -1
          )
          expect(sixteen).toBeGreaterThan(-1)
          const later = Arr.filter(
            rules.slice(sixteen + 1),
            (d) => fields.test(d.within.at(-1) ?? '') && /^font(?:-size)?$/u.test(d.property)
          )
          expect(later).toStrictEqual([])
        })
    )

    test.effect('never asks a grid column for more than a card holds at 375px', () =>
      Effect.gen(function* () {
        const { rules } = yield* sheet
        // 375 − 2 × 16 (the phone gutters) − 2 × 16 (a card's padding)
        const card = 375 - 2 * 16 - 2 * 16
        for (const d of Arr.filter(rules, (x) => x.property === 'grid-template-columns')) {
          for (const [, px] of Str.matchAll(d.value, /minmax\((\d+)px/gu)) {
            expect(Number(px), `${Arr.join(d.within, ' › ')}: ${d.value}`).toBeLessThanOrEqual(card)
          }
        }
      })
    )

    test.effect('gives the controls that are an icon alone a finger’s width', () =>
      Effect.gen(function* () {
        const { at } = yield* sheet
        for (const control of ['.icon-button', 'button.tick']) {
          for (const side of ['width', 'height']) {
            expect(
              Number.parseInt(at(undefined, control, side), 10),
              `${control} ${side}`
            ).toBeGreaterThanOrEqual(44)
          }
        }
        expect(
          Number.parseInt(at(undefined, '.settings-button', 'height'), 10)
        ).toBeGreaterThanOrEqual(44)
        expect(at(undefined, '.say-button', 'width')).toBe('var(--bar)')
        expect(at(undefined, '.weather-source', 'min-height')).toBe('44px')
      })
    )

    test.effect('takes no room for the weather while it says nothing', () =>
      Effect.gen(function* () {
        const { at } = yield* sheet
        expect(at(undefined, '.weather:empty', 'display')).toBe('none')
      })
    )

    test.effect('keeps the line of the weather’s card for a reader while it says nothing', () =>
      Effect.gen(function* () {
        const { at } = yield* sheet
        // Taken out of the page, its first words would be told to nobody
        expect(at(undefined, '.weather-status:empty', 'display')).not.toBe('none')
      })
    )

    test.effect.each(SHEETS)('writes no text under 13px on a phone, with $theme', ({ theme }) =>
      Effect.gen(function* () {
        const { css, shared } = yield* Project
        // A chart's axis and the bar's names, at the size the systems' own have them
        const ALLOWED = new Set(['.chart .tick', '.chart .endlabel', '.place-link', '.say-button'])
        const small = pipe(
          outsideKeyframes(`${shared}\n${css[theme]}`),
          // From 600px wide, no phone
          Arr.filter(
            (d) =>
              !Arr.some(d.within, (p) => Number(/min-width:\s*(\d+)px/u.exec(p)?.[1] ?? 0) >= 600)
          ),
          Arr.filter((d) => d.property === 'font' || d.property === 'font-size'),
          Arr.flatMap((d) => {
            const size = /(?:^|\s)(\d+(?:\.\d+)?)px(?:\/|\s|$)/u.exec(`${d.value} `)?.[1]
            return size !== undefined && Number(size) < 13 && !ALLOWED.has(d.within.at(-1) ?? '')
              ? [`${d.within.at(-1)}: ${d.value}`]
              : []
          })
        )
        expect(small).toStrictEqual([])
      })
    )
  })
})
