import {
  Clock,
  Config,
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Redacted,
  Result,
  Stream,
  String as Str,
} from 'effect'
import { ChildProcess, ChildProcessSpawner } from 'effect/process'

import { AssistantError, NO_ANSWER, answerIn, flagsOf, messageOf, tokensIn } from './claude-code.ts'
import type { Question } from './claude-code.ts'

// Claude, asked through Claude Code on the owner's own subscription (CLAUDE_CODE_OAUTH_TOKEN, made
// by `claude setup-token`; without it the assistant is off): one program a question, which reads
// and proposes, nothing more. It tries again by itself on a cut, a busy server or an answer that
// does not fit: no retry here.

// Past it the program is killed
const TIMEOUT = '2 minutes'

const TOO_LONG = 'Claude a mis plus de deux minutes. Réessaie.'
const NO_PROGRAM = 'Claude Code n’est pas installé sur le serveur.'
const OFF =
  'Pour lire ici, Health a besoin de ton abonnement Claude. Tout se saisit aussi à la main, ou depuis l’app Claude.'

export interface Asking {
  readonly ask: <A>(question: Question<A>) => Effect.Effect<A, AssistantError>
}

const encoder = new TextEncoder()

// What the program printed: stdout, then stderr after it, so that no line of one is cut by the other
const outputOf = Effect.fnUntraced(function* (
  spawner: ChildProcessSpawner.ChildProcessSpawner['Service'],
  command: ChildProcess.Command
) {
  const handle = yield* spawner.spawn(command)
  const [stdout, stderr] = yield* Effect.all(
    [
      Stream.mkString(Stream.decodeText(handle.stdout)),
      Stream.mkString(Stream.decodeText(handle.stderr)),
    ],
    { concurrency: 2 }
  )
  return `${stdout}\n${stderr}`
})

export class Assistant extends Context.Service<Assistant, Option.Option<Asking>>()(
  'health/Assistant'
) {
  static readonly layer = Layer.effect(
    Assistant,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const fs = yield* FileSystem.FileSystem
      const token = Option.filter(
        yield* Config.option(Config.Redacted('CLAUDE_CODE_OAUTH_TOKEN')),
        (value) => Str.isNonEmpty(Redacted.value(value))
      )
      // Where the program is found, the image's
      const path = yield* Config.String('PATH').pipe(
        Config.withDefault('/usr/local/bin:/usr/bin:/bin')
      )

      return Option.map(token, (secret): Asking => {
        // In a home made for the question and removed after it, whatever the outcome; nothing of
        // the app's environment but these four (an ANTHROPIC_API_KEY would win over the token)
        const run = <A>(question: Question<A>) =>
          Effect.scoped(
            Effect.gen(function* () {
              const home = yield* Effect.orDie(fs.makeTempDirectoryScoped({ prefix: 'claude-' }))
              const output = yield* outputOf(
                spawner,
                ChildProcess.make('claude', flagsOf(question), {
                  cwd: home,
                  env: {
                    PATH: path,
                    HOME: home,
                    CLAUDE_CODE_OAUTH_TOKEN: secret,
                    // No telemetry, no error report, no update
                    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
                  },
                  extendEnv: false,
                  killSignal: 'SIGKILL',
                  stdin: Stream.make(encoder.encode(messageOf(question))),
                })
              )
              return { output, at: yield* Clock.currentTimeMillis }
            })
          )

        // The answer, or why there is none; a program that never ends or cannot start says so
        const answered = <A>(question: Question<A>) =>
          run(question).pipe(
            Effect.map(({ output, at }) => ({
              answer: answerIn(question.answer, output, at),
              tokens: tokensIn(output),
            })),
            Effect.timeoutOrElse({
              duration: TIMEOUT,
              orElse: () => Effect.fail(new AssistantError({ message: TOO_LONG, code: 'timeout' })),
            }),
            Effect.catchTag('PlatformError', (error) =>
              Effect.fail(
                error.reason._tag === 'NotFound'
                  ? new AssistantError({ message: NO_PROGRAM, code: 'no-program' })
                  : new AssistantError({ message: NO_ANSWER, code: error.reason._tag })
              )
            ),
            Effect.catchTag('AssistantError', (error) =>
              Effect.succeed({ answer: Result.fail(error), tokens: null })
            )
          )

        // One line in the log a question, nothing of the question in it
        const ask = Effect.fn('Assistant.ask')(function* <A>(question: Question<A>) {
          const start = yield* Clock.currentTimeMillis
          const { answer, tokens } = yield* answered(question)
          const seconds = ((yield* Clock.currentTimeMillis) - start) / 1000
          yield* Result.match(answer, {
            onSuccess: () => Effect.logInfo('claude: answered', { seconds, tokens }),
            onFailure: ({ code }) =>
              Effect.logWarning('claude: no answer', { seconds, tokens, code }),
          })
          return yield* Effect.fromResult(answer)
        })

        return { ask }
      })
    })
  )
}

// The question asked, or, without the subscription's token, how to do without
export const askClaude = <A>(question: Question<A>): Effect.Effect<A, AssistantError, Assistant> =>
  Assistant.use(
    Option.match({
      onNone: () => Effect.fail(new AssistantError({ message: OFF, code: 'off' })),
      onSome: (asking) => asking.ask(question),
    })
  )
