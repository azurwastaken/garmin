import {
  Effect,
  FileSystem,
  Layer,
  Option,
  Redacted,
  Schema,
  Sink,
  Stream,
  Array as Arr,
} from 'effect'
import { ChildProcessSpawner } from 'effect/process'

// What Claude Code prints, as the real program printed it on 2026-12-24 (check/claude/lines),
// cut to the fields it reads and those around them; the ids, sessions and paths are made up

const toJson = Schema.encodeOption(Schema.fromJsonString(Schema.Unknown))
const encodeJson = (value: unknown) => Option.getOrThrow(toJson(value))

// Its output: a line of JSON an event
export const printed = (...lines: ReadonlyArray<object>) =>
  Arr.join(
    Arr.map(lines, (line) => encodeJson(line)),
    '\n'
  )

const session = { session_id: 'a1b2c3d4-0000-4000-8000-000000000001' }

export const init = {
  type: 'system',
  subtype: 'init',
  cwd: '/tmp/claude-made-up',
  model: 'claude-opus-5-6',
  tools: ['StructuredOutput'],
  mcp_servers: [],
  apiKeySource: 'none',
  claude_code_version: '2.1.355',
  ...session,
}

const noTokens = {
  input_tokens: 0,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  output_tokens: 0,
  output_tokens_details: { thinking_tokens: 0 },
  service_tier: 'standard',
}

// A call that failed, as the program says it
export const failedCall = (error: string, text: string, extra: object = {}) => ({
  type: 'assistant',
  message: {
    id: 'b2c3d4e5-0000-4000-8000-000000000002',
    model: '<synthetic>',
    role: 'assistant',
    stop_reason: 'stop_sequence',
    type: 'message',
    content: [{ type: 'text', text }],
  },
  parent_tool_use_id: null,
  ...session,
  error,
  is_api_error_message: true,
  ...extra,
})

// The last line of a run that got no answer: `is_error`, its subtype still `success`
export const failedResult = (text: string, extra: object = {}) => ({
  type: 'result',
  subtype: 'success',
  is_error: true,
  num_turns: 1,
  duration_ms: 108,
  terminal_reason: 'api_error',
  result: text,
  usage: noTokens,
  ...session,
  ...extra,
})

export const retry = (error: string) => ({
  type: 'system',
  subtype: 'api_retry',
  attempt: 1,
  max_retries: 10,
  retry_delay_ms: 500,
  error,
  ...session,
})

export const limitEvent = (status: string, resetsAt?: number) => ({
  type: 'rate_limit_event',
  rate_limit_info: {
    status,
    ...(resetsAt === undefined ? {} : { resetsAt }),
    rateLimitType: 'five_hour',
    isUsingOverage: false,
  },
  ...session,
})

// No token at all
export const signedOut = printed(
  init,
  failedCall('authentication_failed', 'Not logged in · Please run /login', {
    api_error: 'no_credential',
  }),
  failedResult('Not logged in · Please run /login', { api_error: 'no_credential' })
)

// A token Anthropic refuses
export const refusedToken = printed(
  init,
  retry('authentication_failed'),
  retry('authentication_failed'),
  failedCall(
    'authentication_failed',
    'Failed to authenticate. API Error: 401 OAuth access token is invalid.',
    { api_error_status: 401, api_error_type: 'authentication_error' }
  ),
  failedResult('Failed to authenticate. API Error: 401 OAuth access token is invalid.', {
    api_error_status: 401,
  })
)

// An answer, `structured` as Claude gave it
export const answered = (structured: unknown) =>
  printed(
    init,
    {
      type: 'assistant',
      message: {
        id: 'msg_made_up_0001',
        model: 'claude-opus-5-6',
        role: 'assistant',
        type: 'message',
        content: [
          {
            type: 'tool_use',
            id: 'tool_made_up_0001',
            name: 'StructuredOutput',
            input: structured,
          },
        ],
        usage: { input_tokens: 2, cache_creation_input_tokens: 2516, output_tokens: 24 },
      },
      parent_tool_use_id: null,
      ...session,
    },
    {
      type: 'user',
      message: {
        role: 'user',
        content: [
          {
            tool_use_id: 'tool_made_up_0001',
            type: 'tool_result',
            content: 'Structured output provided successfully',
          },
        ],
      },
      ...session,
    },
    limitEvent('allowed', 1_798_718_400),
    {
      type: 'result',
      subtype: 'success',
      is_error: false,
      num_turns: 2,
      duration_ms: 1900,
      stop_reason: 'tool_use',
      terminal_reason: 'completed',
      result: encodeJson(structured),
      structured_output: structured,
      usage: {
        input_tokens: 2,
        cache_creation_input_tokens: 2516,
        cache_read_input_tokens: 0,
        output_tokens: 82,
        output_tokens_details: { thinking_tokens: 0 },
        service_tier: 'standard',
      },
      ...session,
    }
  )

// One run of the fake program, as it was started
export interface Run {
  readonly command: string
  readonly args: ReadonlyArray<string>
  readonly env: Readonly<Record<string, unknown>>
  readonly extendEnv: boolean | undefined
  readonly cwd: string | undefined
  // Its input, whole
  readonly input: string
  // Whether its home was there while it ran
  readonly homeThere: boolean
}

// What it prints: stdout and stderr, once `after` is done when given, or `hangs` (it never ends)
export type Printed =
  | { readonly stdout: string; readonly stderr?: string; readonly after?: Effect.Effect<void> }
  | 'hangs'

const handleOf = (output: Printed) => {
  const stdout =
    output === 'hangs'
      ? Stream.never
      : Stream.unwrap(
          Effect.as(output.after ?? Effect.void, Stream.encodeText(Stream.make(output.stdout)))
        )
  const stderr =
    output === 'hangs' ? Stream.never : Stream.encodeText(Stream.make(output.stderr ?? ''))
  return ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(1),
    exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(0)),
    exitStatus: Effect.succeed({ _tag: 'Exited', code: ChildProcessSpawner.ExitCode(0) }),
    isRunning: Effect.succeed(output === 'hangs'),
    kill: () => Effect.void,
    stdin: Sink.drain,
    stdout,
    stderr,
    all: Stream.merge(stdout, stderr),
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
    unref: Effect.succeed(Effect.void),
  })
}

// A fake `claude`: each run is logged, and prints what `print` gives for it
export const fakeClaude = (print: (run: Run) => Printed) => {
  const runs: Array<Run> = []
  const layer = Layer.effect(
    ChildProcessSpawner.ChildProcessSpawner,
    FileSystem.FileSystem.useSync((fs) =>
      ChildProcessSpawner.make((command) =>
        Effect.gen(function* () {
          if (command._tag !== 'StandardCommand') {
            return yield* Effect.die('a piped command')
          }
          const { options } = command
          const stdin = options.stdin
          const input = Stream.isStream(stdin)
            ? yield* Stream.mkString(Stream.decodeText(stdin))
            : ''
          const cwd = options.cwd
          const run: Run = {
            command: command.command,
            // A redacted one as it is, to see all it holds
            args: Arr.map(command.args, (arg) =>
              Redacted.isRedacted(arg) ? Redacted.value(arg) : arg
            ),
            env: options.env ?? {},
            extendEnv: options.extendEnv,
            cwd,
            input,
            homeThere: cwd === undefined ? false : yield* Effect.orDie(fs.exists(cwd)),
          }
          runs.push(run)
          return handleOf(print(run))
        })
      )
    )
  )
  return { runs, layer }
}
