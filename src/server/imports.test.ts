import { builtinModules } from 'node:module'

import * as NodeServices from '@effect/platform-node/NodeServices'
import { expect, layer } from '@effect/vitest'
import {
  Effect,
  FileSystem,
  Path,
  Schema,
  Array as Arr,
  Record as Rec,
  String as Str,
} from 'effect'
import type { PlatformError } from 'effect'

// The image runs the sources with the production dependencies only, and the pages are rendered
// by the server: what the server loads must not reach a package of the build (three.js, MapLibre:
// those load in the browser, through a dynamic import the server never follows). The browser
// loads the pages and the parts' pure modules they share with the server: nothing of it may reach
// Node's own modules or a file that holds the server's I/O.

const root = Effect.map(Path.Path, (path) => path.resolve(import.meta.dirname, '..', '..'))

const Manifest = Schema.fromJsonString(
  Schema.Struct({ dependencies: Schema.Record(Schema.String, Schema.String) })
)
const production = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const manifest = yield* Effect.flatMap(
    fs.readFileString(path.join(yield* root, 'package.json')),
    Schema.decodeEffect(Manifest)
  )
  return new Set(Rec.keys(manifest.dependencies))
})

// A module's static imports of values: `import 'x'`, `import … from 'x'`, `export … from 'x'`
// (never `import type`, which Node strips), each within its own statement: an `export type { A }`
// never runs on into the next line's import
const IMPORT =
  /^import\s+'(?<effect>[^']+)'|^(?:import|export)\s+(?<type>type\s+)?(?:(?!^(?:import|export)\b)[^;'"])*?\sfrom\s+'(?<from>[^']+)'/gmu

const specifiers = (source: string) =>
  Arr.flatMap([...Str.matchAll(source, IMPORT)], (match) => {
    if (match.groups?.type !== undefined) {
      return []
    }
    const specifier = match.groups?.effect ?? match.groups?.from
    return specifier === undefined ? [] : [specifier]
  })

// What a module loads later, by `import('x')`: the browser does, the server never asks for it
const LAZY = /\bimport\(\s*'(?<lazy>[^']+)'\s*\)/gu

const lazySpecifiers = (source: string) =>
  Arr.flatMap([...Str.matchAll(source, LAZY)], (match) =>
    match.groups?.lazy === undefined ? [] : [match.groups.lazy]
  )

// `effect/ui/html` → effect, `@effect/platform-node/NodeServices` → @effect/platform-node
const packageOf = (specifier: string) =>
  Arr.join(Str.split(specifier, '/').slice(0, Str.startsWith(specifier, '@') ? 2 : 1), '/')

// `fs` → node:fs, as Node resolves a builtin without its prefix
const builtinOf = (specifier: string) =>
  Str.startsWith(specifier, 'node:') || builtinModules.includes(specifier)
    ? `node:${Str.replace(/^node:/u, '')(specifier)}`
    : undefined

// Every package (Node's own as node:…) and every file of the repo the entry loads at startup, and
// later too when `lazy`, each with one module that imports it
const loaded = Effect.fnUntraced(function* (entry: string, lazy = false) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const base = yield* root
  const files = new Map<string, string>()
  const packages = new Map<string, string>()
  const walk = (file: string, from: string): Effect.Effect<void, PlatformError.PlatformError> =>
    Effect.gen(function* () {
      const relative = path.relative(base, file)
      if (files.has(relative)) {
        return
      }
      files.set(relative, from)
      if (!Str.endsWith(file, '.ts')) {
        return
      }
      const source = yield* fs.readFileString(file)
      for (const specifier of [...specifiers(source), ...(lazy ? lazySpecifiers(source) : [])]) {
        if (Str.startsWith(specifier, '.')) {
          yield* walk(path.resolve(path.dirname(file), specifier), relative)
        } else if (Str.startsWith(specifier, '#src/')) {
          yield* walk(path.join(base, 'src', Str.slice(specifier, 5)), relative)
        } else {
          packages.set(builtinOf(specifier) ?? packageOf(specifier), relative)
        }
      }
    })
  yield* walk(path.join(base, entry), entry)
  return { files, packages }
})

// The files whose I/O is the server's
const SERVER_FILES = new Set(['src/db.ts', 'src/files.ts', 'src/json-files.ts'])

layer(NodeServices.layer)('what the image runs', (test) => {
  test.effect.each(['src/server/main.ts', 'src/garmin/cli.ts', 'src/ingest.ts', 'src/export.ts'])(
    '%s loads only production dependencies',
    (entry) =>
      Effect.gen(function* () {
        const allowed = yield* production
        const { packages } = yield* loaded(entry)
        const outside = Arr.filter(
          [...packages],
          ([name]) => !allowed.has(name) && !Str.startsWith(name, 'node:')
        )
        expect(outside).toStrictEqual([])
      })
  )

  test.effect('the browser’s entry reaches neither Node’s modules nor a server file', () =>
    Effect.gen(function* () {
      const { files, packages } = yield* loaded('src/ui/client.ts', true)
      expect({
        node: Arr.filter([...packages], ([name]) => Str.startsWith(name, 'node:')),
        server: Arr.filter([...files], ([file]) => SERVER_FILES.has(file)),
      }).toStrictEqual({ node: [], server: [] })
    })
  )

  test('reads imports as Node does', () => {
    const source = Arr.join(
      [
        "import 'side-effect'",
        "import type { A } from 'types-only'",
        "import { type B, c } from 'values'",
        'import {',
        '  d,',
        "} from '@scope/name/deep'",
        "export * from './relative.ts'",
        "const lazy = () => import('browser-only')",
        'export type { E }',
        "import { f } from 'after-a-type'",
      ],
      '\n'
    )
    expect(specifiers(source)).toStrictEqual([
      'side-effect',
      'values',
      '@scope/name/deep',
      './relative.ts',
      'after-a-type',
    ])
    expect(lazySpecifiers(source)).toStrictEqual(['browser-only'])
    expect(packageOf('@scope/name/deep')).toBe('@scope/name')
    expect(packageOf('effect/ui/html')).toBe('effect')
    expect(Arr.map(['fs', 'node:fs', 'effect'], builtinOf)).toStrictEqual([
      'node:fs',
      'node:fs',
      undefined,
    ])
  })
})
