import { Array as Arr, Effect, Option, pipe, Schema } from 'effect'
import { FetchHttpClient, HttpBody, HttpClient, HttpClientRequest } from 'effect/http'

import type { Went } from './log.ts'
import { ntfyTarget } from './prefs.ts'
import type { Device } from './prefs.ts'
import { onceKeys, sealed } from './web-push.ts'

// One message to an outside server, and how it went: its answer's status alone is read. No redirect is
// followed, ten seconds are waited for, nothing is tried twice, and no address is ever logged.

const NO_ANSWER: Went = { kind: 'failed', status: null }

const posted = (request: HttpClientRequest.HttpClientRequest) =>
  HttpClient.execute(request).pipe(
    Effect.map(({ status }): Went =>
      status >= 200 && status < 300 ? { kind: 'accepted' } : { kind: 'failed', status }
    ),
    Effect.timeoutOrElse({ duration: '10 seconds', orElse: () => Effect.succeed(NO_ANSWER) }),
    Effect.orElseSucceed(() => NO_ANSWER),
    // Not followed, its status kept: with 'error', fetch throws as if nothing had answered
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: 'manual' }),
    // Nothing of the app's own tracing goes with it
    Effect.provideService(HttpClient.TracerPropagationEnabled, false)
  )

// href: where it leads, a path of the app
const SaidJson = Schema.Struct({
  title: Schema.String,
  text: Schema.String,
  href: Schema.String,
})
export type Said = typeof SaidJson.Type
const encodeSaid = Schema.encodeEffect(Schema.fromJsonString(SaidJson))

// An ntfy server takes JSON at its root. Its words alone: where the app is stays unsaid
export const sendNtfy = ({ text, title }: Pick<Said, 'text' | 'title'>, address: string) => {
  const target = ntfyTarget(address)
  return target === null
    ? Effect.succeed(NO_ANSWER)
    : posted(
        HttpClientRequest.post(target.url, {
          body: HttpBody.jsonUnsafe({ topic: target.topic, title, message: text }),
        })
      )
}

// One size for every message, in spaces after the JSON: a relay reads no length either
const SIZE = 1024
const spaced = (json: string) => {
  const words = new TextEncoder().encode(json)
  return Uint8Array.from({ length: Math.max(SIZE, words.length) }, (_, index) => words[index] ?? 32)
}

// ttl_s: past it, the relay throws the message away rather than deliver it late
export const sendPush = (
  said: Said,
  {
    device: { endpoint, keys },
    authorization,
    ttl_s,
  }: { readonly device: Device; readonly authorization: string; readonly ttl_s: number }
) =>
  Effect.gen(function* () {
    const body = yield* sealed(keys, spaced(yield* encodeSaid(said)), yield* onceKeys)
    return yield* posted(
      HttpClientRequest.post(endpoint, {
        headers: {
          Authorization: authorization,
          'Content-Encoding': 'aes128gcm',
          TTL: String(ttl_s),
        },
        body: HttpBody.uint8Array(body, 'application/octet-stream'),
      })
    )
    // A browser whose keys do not read never stops the others
  }).pipe(Effect.orElseSucceed(() => NO_ANSWER))

// A relay's « this browser is gone »
export const isGone = (went: Went) =>
  went.kind === 'failed' && (went.status === 404 || went.status === 410)

// Several browsers, one message: it left as soon as one of them has it
export const together = (all: ReadonlyArray<Went>): Went =>
  pipe(
    Arr.findFirst(all, ({ kind }) => kind === 'accepted'),
    Option.orElse(() => Arr.head(all)),
    Option.getOrElse(() => NO_ANSWER)
  )
