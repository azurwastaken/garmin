// cspell:ignore BTBZ Rnbzlw -- letters of RFC 8291's own example
import { layer } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Redacted, Result, Schema, String as Str } from 'effect'
import { Aead, Kdf, KeyAgreement, KeyFormat, SecureRandom, Signature } from 'effect/crypto'
import { Base64Url } from 'effect/encoding'
import { Jwk, Jwt } from 'effect/jose'
import { TestClock } from 'effect/testing'
import { describe, expect, test } from 'vitest'

import { at, DAY } from '../day/testing.ts'
import { addDays } from '../days.ts'

import type { Reason } from './events.ts'
import { DEFAULT_PREFS } from './prefs.ts'
import { newPushKey, publicKeyOf, sealed, ttlOf, vapid } from './web-push.ts'

// The octets of the two RFCs' own examples, then how long a relay may hold a message

const bytes = (text: string) => Result.getOrThrow(Base64Url.decode(text))
// A point as the RFCs write it: 0x04, x, y
const jwkOf = (point: Uint8Array) => ({
  kty: 'EC' as const,
  crv: 'P-256' as const,
  x: Base64Url.encode(point.slice(1, 33)),
  y: Base64Url.encode(point.slice(33)),
})
const Crypto = Layer.mergeAll(
  Aead.layerWebCrypto,
  Kdf.layerWebCrypto,
  KeyAgreement.layerWebCrypto,
  Signature.layerWebCrypto
).pipe(Layer.provideMerge(SecureRandom.layerWebCrypto))

layer(Crypto)('a notification', (it) => {
  it.effect('is sealed octet for octet as RFC 8291’s own example', () =>
    Effect.gen(function* () {
      const point = bytes(
        'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'
      )
      const keys = {
        privateKey: yield* KeyFormat.decodePrivate(KeyFormat.jwk, KeyAgreement.ecdhP256, {
          ...jwkOf(point),
          d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
        }),
        publicKey: yield* KeyAgreement.publicKey(KeyAgreement.ecdhP256, point),
      }
      const browser = {
        p256dh: bytes(
          'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
        ),
        auth: bytes('BTBZMqHH6r4Tts7J_aSIgg'),
      }
      const body = yield* sealed(
        browser,
        new TextEncoder().encode('When I grow up, I want to be a watermelon'),
        { keys, salt: bytes('DGv6ra1nlYgDCS1FRnbzlw') }
      )
      expect(Base64Url.encode(body)).toBe(
        'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
      )
    })
  )

  // RFC 8292's token (§ 2.4), which any key signs again: its claims are compared, both tokens are read
  it.effect('says who sends it as RFC 8292’s own example', () =>
    Effect.gen(function* () {
      // Its head, its claims, its signature
      const example = [
        'eyJ0eXAiOiJKV1QiLCJhbGciOiJFUzI1NiJ9',
        'eyJhdWQiOiJodHRwczovL3B1c2guZXhhbXBsZS5uZXQiLCJleHAiOjE0NTM1MjM3NjgsInN1YiI6Im1haWx0bzpwdXNoQGV4YW1wbGUuY29tIn0',
        'i3CYb7t4xfxCDquptFOepC9GAu_HLGkMlMuCGSK2rpiUfnK9ojFwDXb1JrErtmysazNjjvW2L9OkSSHzvoD1oA',
      ] as const
      // It ends in January 2016
      yield* TestClock.setTime(Date.UTC(2016, 0, 22))
      const kept = yield* newPushKey
      const authorization = yield* vapid(kept, {
        aud: 'https://push.example.net',
        exp: 1_453_523_768,
        sub: 'mailto:push@example.com',
      })
      const [, token = '', key = ''] = /^vapid t=([^,]+), k=(.+)$/u.exec(authorization) ?? []
      expect(key).toBe(yield* publicKeyOf(kept))
      expect(Str.split(token, '.')[1]).toBe(example[1])
      const read = (one: string, point: string) =>
        Effect.flatMap(Jwk.importPublic(jwkOf(bytes(point)), 'ES256'), (jwk) =>
          Jwt.verify(
            Schema.Struct({ aud: Schema.String, exp: Schema.Finite, sub: Schema.String }),
            Redacted.make(one),
            jwk
          )
        )
      const theirs = yield* read(
        Arr.join(example, '.'),
        'BA1Hxzyi1RUM1b5wjxsn7nGxAszw2u61m164i3MrAIxHF6YK5h4SDYic-dRuU_RCPCfA5aq9ojSwk5Y2EmClBPs'
      )
      const ours = yield* read(token, key)
      expect(ours.claims).toStrictEqual(theirs.claims)
    })
  )
})

describe('how long a relay may hold a message', () => {
  const MORROW = addDays(DAY, 1)
  const day = { quiet_from: '13:00', quiet_to: '14:00' }
  const night = { quiet_from: '01:00', quiet_to: '07:00' }

  test.for<[string, Reason, string, string, Partial<typeof DEFAULT_PREFS>, number]>([
    ['until the quiet hours', 'evening', DAY, '20:04', {}, 6960],
    ['until the day ends', 'evening', DAY, '20:04', day, 14_160],
    ['until the day ends, quiet hours past it', 'evening', DAY, '23:50', night, 600],
    ['the morning’s until 20:00', 'morning', DAY, '08:00', {}, 43_200],
    ['the morning’s until the quiet hours, sooner', 'morning', DAY, '08:00', day, 18_000],
    ['the goal’s past 20:00', 'priority', DAY, '08:00', {}, 50_400],
    ['the first minute of a day', 'priority', MORROW, '00:00', day, 46_800],
  ])('%s', ([, reason, on, clock, hours, seconds]) => {
    const prefs = { ...DEFAULT_PREFS, ...hours }
    expect(ttlOf({ reason }, { prefs, at: at(clock, on) })).toBe(seconds)
  })
})
