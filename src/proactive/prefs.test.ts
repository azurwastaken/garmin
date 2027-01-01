import { Option, Schema, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { DEFAULT_PREFS, DeviceJson, isQuiet, lackingOf, ntfyTarget } from './prefs.ts'
import type { CoachPrefs } from './prefs.ts'

const chosen = (extra: Partial<CoachPrefs>): CoachPrefs => ({
  ...DEFAULT_PREFS,
  mode: 'nudge',
  ...extra,
})

test('is off, twice a day at most and silent at night until it is asked', () => {
  expect(DEFAULT_PREFS).toStrictEqual({
    mode: 'off',
    max_per_day: 2,
    quiet_from: '22:00',
    quiet_to: '07:30',
    way: { kind: 'app' },
  })
})

describe('an ntfy address', () => {
  test.for([
    ['https://ntfy.example/mon-coach', 'https://ntfy.example/', 'mon-coach'],
    ['https://ntfy.example/mon-coach/', 'https://ntfy.example/', 'mon-coach'],
    ['http://10.0.0.2:8080/mon_coach', 'http://10.0.0.2:8080/', 'mon_coach'],
    // A server with a login takes it this way, and no other
    ['https://ntfy.example/x?auth=QmVhcmVy', 'https://ntfy.example/?auth=QmVhcmVy', 'x'],
  ] as const)('%s: its server and its topic', ([address, url, topic]) => {
    expect(ntfyTarget(address)).toStrictEqual({ url, topic })
  })

  test.for([
    'https://ntfy.example/',
    'https://ntfy.example/a/b',
    'ntfy.example/mon-coach',
    'https://user@ntfy.example/x',
    'https://:pass@ntfy.example/x',
    'https://ntfy.example/x#y',
    'ftp://ntfy.example/x',
    'https://ntfy.example/été',
    `https://ntfy.example/${Str.repeat(65)('x')}`,
    '',
  ])('« %s » is not a whole one', (address) => {
    expect(ntfyTarget(address)).toBeNull()
  })
})

describe('a browser that takes the notifications', () => {
  const decode = Schema.decodeUnknownOption(DeviceJson)
  const keys = { p256dh: '0000', auth: '1111' }

  test('is read as its own subscription says it', () => {
    const endpoint = 'https://relay.example/phone'
    expect(decode({ endpoint, expirationTime: null, keys })).toStrictEqual(
      Option.some({
        endpoint,
        keys: { p256dh: Uint8Array.of(211, 77, 52), auth: Uint8Array.of(215, 93, 117) },
      })
    )
  })

  test.for([
    'http://relay.example/phone',
    'relay.example/phone',
    `https://relay.example/${Str.repeat(2000)('x')}`,
  ])('has a whole address, sealed on its way: not %s', (endpoint) => {
    expect(decode({ endpoint, keys })).toStrictEqual(Option.none())
  })
})

describe('what is lacking', () => {
  const hours = 'Choisis deux horaires différents.'

  test.for([
    { extra: { quiet_to: '22:00' }, field: 'quiet_to', message: hours },
    { extra: { quiet_to: '' }, field: 'quiet_to', message: hours },
    { extra: { quiet_from: '' }, field: 'quiet_from', message: hours },
    {
      extra: { way: { kind: 'ntfy' as const, address: 'https://ntfy.example/' } },
      field: 'address',
      message: 'Indique une adresse complète pour ntfy.',
    },
  ])('is said, with the field to put right: $field', ({ extra, field, message }) => {
    expect(lackingOf(chosen(extra))).toStrictEqual({ field, message })
    // Turned off, nothing else matters
    expect(lackingOf(chosen({ ...extra, mode: 'off' }))).toBeNull()
  })

  test('is nothing of whole choices', () => {
    expect(lackingOf(chosen({}))).toBeNull()
    expect(
      lackingOf(chosen({ way: { kind: 'ntfy', address: 'https://ntfy.example/mon-coach' } }))
    ).toBeNull()
  })
})

describe('the quiet hours', () => {
  test.for([
    ['21:59', false],
    ['22:00', true],
    ['00:00', true],
    ['07:29', true],
    ['07:30', false],
    ['12:00', false],
  ] as const)('pass midnight, their end out of them: %s', ([clock, quiet]) => {
    expect(isQuiet(DEFAULT_PREFS, clock)).toBe(quiet)
  })

  test.for([
    ['12:59', false],
    ['13:00', true],
    ['13:59', true],
    ['14:00', false],
    ['00:00', false],
  ] as const)('or stay within the day: %s', ([clock, quiet]) => {
    expect(isQuiet({ quiet_from: '13:00', quiet_to: '14:00' }, clock)).toBe(quiet)
  })
})
