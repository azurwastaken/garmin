import { Array as Arr, Effect, Number as Num, Redacted, Schema } from 'effect'
import { Aead, Kdf, KeyAgreement, SecureRandom, Signature } from 'effect/crypto'
import { Base64Url } from 'effect/encoding'
import { Jwk, Jwt } from 'effect/jose'

import { EVENING } from '../day/words.ts'
import { addDays, parisInstant, parisWall } from '../days.ts'

import type { CoachEvent } from './events.ts'
import type { Speaking } from './log.ts'
import type { Device } from './prefs.ts'

// A notification as a browser's relay takes it: its words sealed for one browser (RFC 8291), who sends it,
// signed (RFC 8292), and how long it may wait there. Nothing leaves from here.

// The signing key, kept as its private JWK
export const PushKeyJson = Schema.Struct({
  kty: Schema.Literal('EC'),
  crv: Schema.Literal('P-256'),
  x: Schema.String,
  y: Schema.String,
  d: Schema.String,
})
export type PushKey = typeof PushKeyJson.Type

const utf8 = new TextEncoder()
const joined = (parts: ReadonlyArray<Uint8Array>) =>
  Uint8Array.from(Arr.flatMap(parts, (part) => Arr.fromIterable(part)))
const RECORD = 4096

// One record: its header is the salt, the record's size and this message's own public key
export const sealed = Effect.fnUntraced(function* (
  { auth, p256dh }: Device['keys'],
  words: Uint8Array,
  once: {
    readonly keys: KeyAgreement.KeyPair<KeyAgreement.Ecdh<'P-256'>>
    readonly salt: Uint8Array
  }
) {
  const agreement = yield* KeyAgreement.KeyAgreement
  const kdf = yield* Kdf.Kdf
  const aead = yield* Aead.Aead
  const ours = yield* KeyAgreement.toBytes(once.keys.publicKey)
  const theirs = yield* KeyAgreement.publicKey(KeyAgreement.ecdhP256, p256dh)
  const shared = yield* agreement.deriveSharedSecret(once.keys.privateKey, theirs)
  const derived = (secret: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number) =>
    kdf.derive(Kdf.hkdfSha256, secret, { salt, info, length })
  const info = joined([utf8.encode('WebPush: info\0'), p256dh, ours])
  const secret = yield* derived(shared, auth, info, 32)
  const key = yield* derived(secret, once.salt, utf8.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = yield* derived(secret, once.salt, utf8.encode('Content-Encoding: nonce\0'), 12)
  const plain = joined([words, Uint8Array.of(2)])
  const text = yield* aead.encrypt(yield* Aead.key(Aead.aes128Gcm, key), plain, { nonce })
  const size = new Uint8Array(4)
  new DataView(size.buffer).setUint32(0, RECORD)
  return joined([once.salt, size, Uint8Array.of(ours.length), ours, text])
})

const signingKey = (kept: PushKey) => Jwk.importPrivate(Redacted.make(kept), 'ES256')

// Who sends, to one relay: aud, its origin; exp, in seconds, a day ahead at most; sub, a contact
const ClaimsJson = Schema.Struct({ aud: Schema.String, exp: Schema.Finite, sub: Schema.String })

// The Authorization of one relay
export const vapid = Effect.fnUntraced(function* (kept: PushKey, claims: typeof ClaimsJson.Type) {
  const token = yield* Jwt.sign(ClaimsJson, claims, yield* signingKey(kept), { typ: 'JWT' })
  return `vapid t=${Redacted.value(token)}, k=${yield* publicKeyOf(kept)}`
})

// What a browser subscribes with, and what the relay checks the signature against
export const publicKeyOf = Effect.fnUntraced(function* (kept: PushKey) {
  const signature = yield* Signature.Signature
  const { key } = yield* signingKey(kept)
  return Base64Url.encode(yield* Signature.toBytes(yield* signature.publicKeyOf(key)))
})

export const newPushKey = Effect.gen(function* () {
  const { privateKey } = yield* Jwk.generateKeyPair({ algorithm: 'ES256' })
  return yield* Schema.decodeUnknownEffect(PushKeyJson)(Redacted.value(privateKey))
})

// The keys of one message, never used again
export const onceKeys = Effect.gen(function* () {
  const agreement = yield* KeyAgreement.KeyAgreement
  const random = yield* SecureRandom.SecureRandom
  return {
    keys: yield* agreement.generateKeyPair(KeyAgreement.ecdhP256),
    salt: yield* random.randomBytes(16),
  }
})

const DAY_MS = 86_400_000

// Seconds until a message says nothing true any more, or would wake: the event's end, the quiet hours
export const ttlOf = (
  { reason }: Pick<CoachEvent, 'reason'>,
  { prefs, at }: Pick<Speaking, 'at' | 'prefs'>
): number => {
  const { day } = parisWall(at)
  const ends = Arr.getSomes([
    parisInstant(addDays(day, 1), '00:00'),
    parisInstant(day, prefs.quiet_from),
    ...(reason === 'morning' ? [parisInstant(day, EVENING)] : []),
  ])
  const ahead = Arr.filter(ends, (end) => end > at)
  return Math.floor((Arr.reduce(ahead, at + DAY_MS, Num.min) - at) / 1000)
}
