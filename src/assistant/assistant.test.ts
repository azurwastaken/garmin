import * as NodeServices from '@effect/platform-node/NodeServices'
import { describe, expect, it as test } from '@effect/vitest'
import {
  ConfigProvider,
  Deferred,
  Effect,
  Fiber,
  FileSystem,
  Layer,
  Logger,
  Option,
  Redacted,
  Schema,
  Array as Arr,
  Record as Rec,
  String as Str,
} from 'effect'
import { TestClock } from 'effect/testing'

import { answered, fakeClaude, signedOut } from '../../test/claude.ts'
import type { Printed, Run } from '../../test/claude.ts'
import { over } from '../../test/over.ts'

import { Assistant, askClaude } from './assistant.ts'
import { flagsOf, messageOf } from './claude-code.ts'

const FoodJson = Schema.Struct({ name: Schema.String, kcal: Schema.Finite })

// What only the user's input may carry: its text and its photo's bytes (base64: `+/8=`)
const question = {
  instructions: 'You read what someone ate.',
  text: 'Mon dîner chez le docteur Martin',
  files: [{ media_type: 'image/jpeg' as const, bytes: new Uint8Array([0xfb, 0xff]) }],
  answer: FoodJson,
}

const SIGNED_OUT =
  'Le serveur n’est plus connecté à ton abonnement Claude. Refais « claude setup-token » et change le jeton.'

// The assistant over a fake `claude` and the config given; what it logs is kept
const withClaude = (print: (run: Run) => Printed, config: Record<string, string>) => {
  const fake = fakeClaude(print)
  const logged: Array<unknown> = []
  const layer = Assistant.layer.pipe(
    Layer.provide(fake.layer),
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(config))),
    Layer.provideMerge(NodeServices.layer),
    Layer.provideMerge(Logger.layer([Logger.make(({ message }) => logged.push(message))]))
  )
  return { runs: fake.runs, logged, provide: over(layer) }
}

const signedIn = { CLAUDE_CODE_OAUTH_TOKEN: 'made-up-token', PATH: '/opt/made-up/bin' }

const exists = (path: string | undefined) =>
  FileSystem.FileSystem.use((fs) => (path === undefined ? Effect.succeed(false) : fs.exists(path)))

describe('Assistant', () => {
  test.effect('is off without the subscription’s token, and says how to do without', () =>
    Effect.gen(function* () {
      for (const config of [
        { PATH: '/opt/made-up/bin' },
        { ...signedIn, CLAUDE_CODE_OAUTH_TOKEN: '' },
      ]) {
        const claude = withClaude(() => ({ stdout: answered({ name: 'Skyr', kcal: 60 }) }), config)
        expect(yield* claude.provide(Assistant.useSync((assistant) => assistant))).toStrictEqual(
          Option.none()
        )
        expect(yield* claude.provide(Effect.flip(askClaude(question)))).toMatchObject({
          message:
            'Pour lire ici, Health a besoin de ton abonnement Claude. Tout se saisit aussi à la main, ou depuis l’app Claude.',
          code: 'off',
        })
        expect(claude.runs).toStrictEqual([])
      }
    })
  )

  test.effect(
    'gives the program five variables, the question on its input, a home of its own',
    () =>
      Effect.gen(function* () {
        // What it says on stderr is left out, even lines that would read as a failure
        const claude = withClaude(
          () => ({ stdout: answered({ name: 'Skyr', kcal: 60 }), stderr: signedOut }),
          signedIn
        )
        expect(yield* claude.provide(askClaude(question))).toStrictEqual({ name: 'Skyr', kcal: 60 })
        const [run] = claude.runs
        expect(claude.runs).toHaveLength(1)
        expect(run?.command).toBe('claude')
        expect(run?.args).toStrictEqual(flagsOf(question))
        expect(run?.input).toBe(messageOf(question))
        expect(run?.extendEnv).toBe(false)
        expect(
          Rec.map(run?.env ?? {}, (value) =>
            Redacted.isRedacted(value) ? Redacted.value(value) : value
          )
        ).toStrictEqual({
          PATH: '/opt/made-up/bin',
          HOME: run?.cwd,
          CLAUDE_CODE_OAUTH_TOKEN: 'made-up-token',
          CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
          CLAUDE_CODE_DISABLE_ATTACHMENTS: '1',
        })
        expect(Redacted.isRedacted(run?.env['CLAUDE_CODE_OAUTH_TOKEN'])).toBe(true)
        const args = Arr.join(run?.args ?? [], ' ')
        for (const secret of ['docteur Martin', '+/8=', 'made-up-token']) {
          expect(args).not.toContain(secret)
          expect(Str.includes(secret)(run?.input ?? '')).toBe(secret !== 'made-up-token')
        }
        expect(run?.homeThere).toBe(true)
        expect(yield* claude.provide(exists(run?.cwd))).toBe(false)
      })
  )

  test.effect(
    'logs one line a question, its seconds, tokens and code, nothing of the question',
    () =>
      Effect.gen(function* () {
        const ok = withClaude(() => ({ stdout: answered({ name: 'Skyr', kcal: 60 }) }), signedIn)
        yield* ok.provide(askClaude(question))
        expect(ok.logged).toStrictEqual([['claude: answered', { seconds: 0, tokens: 2600 }]])
        const failed = withClaude(() => ({ stdout: signedOut }), signedIn)
        expect(yield* failed.provide(Effect.flip(askClaude(question)))).toMatchObject({
          message: SIGNED_OUT,
          code: 'authentication_failed',
        })
        expect(failed.logged).toStrictEqual([
          ['claude: no answer', { seconds: 0, tokens: 0, code: 'authentication_failed' }],
        ])
        expect(yield* failed.provide(exists(failed.runs[0]?.cwd))).toBe(false)
      })
  )

  test.effect('stops the program after two minutes, and removes its home', () =>
    Effect.gen(function* () {
      const claude = withClaude(() => 'hangs', signedIn)
      const asked = yield* Effect.forkChild(claude.provide(Effect.flip(askClaude(question))))
      // Its home is made on the real disk first
      while (claude.runs.length === 0) {
        yield* TestClock.withLive(Effect.sleep('5 millis'))
      }
      yield* TestClock.adjust('119 seconds')
      expect(asked.pollUnsafe()).toBeUndefined()
      yield* TestClock.adjust('1 second')
      expect(yield* Fiber.join(asked)).toMatchObject({
        message: 'Claude a mis plus de deux minutes. Réessaie.',
        code: 'timeout',
      })
      expect(claude.logged).toStrictEqual([
        ['claude: no answer', { seconds: 120, tokens: null, code: 'timeout' }],
      ])
      expect(claude.runs[0]?.homeThere).toBe(true)
      expect(yield* claude.provide(exists(claude.runs[0]?.cwd))).toBe(false)
    })
  )

  // Until the fake has started `count` programs; their homes are made on the real disk first
  const started = (runs: ReadonlyArray<Run>, count: number) =>
    Effect.gen(function* () {
      while (runs.length < count) {
        yield* TestClock.withLive(Effect.sleep('5 millis'))
      }
    })

  const asking = (text: string) => ({ ...question, text })

  test.effect.each(['ends', 'fails', 'is interrupted'] as const)(
    'runs two programs at once: a third question waits until one of them %s',
    (how) => {
      const first = Deferred.makeUnsafe<null>()
      // The first answers or fails when told, the second never ends, the third answers at once
      const claude = withClaude(({ input }) => {
        if (Str.includes('premier')(input)) {
          const stdout = how === 'fails' ? signedOut : answered({ name: 'Pomme', kcal: 52 })
          return { stdout, after: Deferred.await(first) }
        }
        return Str.includes('deuxième')(input)
          ? 'hangs'
          : { stdout: answered({ name: 'Skyr', kcal: 60 }) }
      }, signedIn)
      // One assistant for the three
      return claude.provide(
        Effect.gen(function* () {
          const one = yield* Effect.forkChild(Effect.exit(askClaude(asking('premier'))))
          const two = yield* Effect.forkChild(askClaude(asking('deuxième')))
          yield* started(claude.runs, 2)
          const three = yield* Effect.forkChild(askClaude(asking('troisième')))
          yield* TestClock.withLive(Effect.sleep('50 millis'))
          expect(claude.runs).toHaveLength(2)
          expect(three.pollUnsafe()).toBeUndefined()

          yield* how === 'is interrupted' ? Fiber.interrupt(one) : Deferred.succeed(first, null)
          expect(yield* Fiber.join(three)).toStrictEqual({ name: 'Skyr', kcal: 60 })
          expect(claude.runs).toHaveLength(3)
          yield* Fiber.interrupt(two)
        })
      )
    }
  )

  test.effect('waits its turn outside the two minutes', () => {
    const claude = withClaude(() => 'hangs', signedIn)
    return claude.provide(
      Effect.gen(function* () {
        const asked = yield* Effect.forEach(['un', 'deux', 'trois'], (text) =>
          Effect.forkChild(Effect.flip(askClaude(asking(text))))
        )
        yield* started(claude.runs, 2)
        yield* TestClock.adjust('2 minutes')
        // The first two stopped, the third starts now, with its own two minutes
        yield* started(claude.runs, 3)
        yield* TestClock.adjust('119 seconds')
        expect(asked[2]?.pollUnsafe()).toBeUndefined()
        yield* TestClock.adjust('1 second')
        expect(yield* Fiber.joinAll(asked)).toMatchObject([
          { code: 'timeout' },
          { code: 'timeout' },
          { code: 'timeout' },
        ])
        expect(claude.logged).toMatchObject([
          ['claude: no answer', { seconds: 120 }],
          ['claude: no answer', { seconds: 120 }],
          ['claude: no answer', { seconds: 120 }],
        ])
      })
    )
  })

  // The real program spawner, over a PATH of its own
  const onPath = (path: string) =>
    over(
      Assistant.layer.pipe(
        Layer.provide(
          ConfigProvider.layer(ConfigProvider.fromUnknown({ ...signedIn, PATH: path }))
        ),
        Layer.provideMerge(NodeServices.layer)
      )
    )

  test.effect('says when the program is not installed', () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const empty = yield* fs.makeTempDirectoryScoped({ prefix: 'no-claude-' })
      expect(yield* onPath(empty)(Effect.flip(askClaude(question)))).toMatchObject({
        message: 'Claude Code n’est pas installé sur le serveur.',
        code: 'no-program',
      })
    }).pipe(Effect.scoped, over(NodeServices.layer))
  )

  test.effect('says when the program is there and cannot start', () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: 'stuck-claude-' })
      // A file nobody may run
      yield* fs.writeFileString(`${folder}/claude`, '#!/bin/sh\n', { mode: 0o644 })
      expect(yield* onPath(folder)(Effect.flip(askClaude(question)))).toMatchObject({
        message: 'Claude n’a pas répondu. Réessaie dans un instant.',
        code: 'PermissionDenied',
      })
    }).pipe(Effect.scoped, over(NodeServices.layer))
  )
})
