import { Schema } from 'effect'

import { ClockSchema } from '../caffeine/intake.ts'

// What the owner chose of the coach, without I/O: whether it speaks, how often, when it is silent and by
// which way.

const ModeJson = Schema.Literals(['off', 'nudge', 'drafts'])
export type Mode = typeof ModeJson.Type

const WayJson = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('app') }),
  Schema.Struct({ kind: Schema.Literal('push') }),
  Schema.Struct({ kind: Schema.Literal('ntfy'), address: Schema.String }),
])
export type Way = typeof WayJson.Type

export const CoachPrefsJson = Schema.Struct({
  mode: ModeJson,
  max_per_day: Schema.Literals([0, 1, 2, 3, 4, 5]),
  quiet_from: ClockSchema,
  quiet_to: ClockSchema,
  way: WayJson,
})
export type CoachPrefs = typeof CoachPrefsJson.Type

export const DEFAULT_PREFS: CoachPrefs = {
  mode: 'off',
  max_per_day: 2,
  quiet_from: '22:00',
  quiet_to: '07:30',
  way: { kind: 'app' },
}

// The last part of an ntfy address is the topic: its server is served at a host's root alone
const TOPIC = /^\/([-_A-Za-z0-9]{1,64})\/?$/u

// Where a message to an ntfy address is posted, and for which topic; null: not a whole address
export const ntfyTarget = (address: string) => {
  if (!URL.canParse(address)) {
    return null
  }
  const url = new URL(address)
  const [, topic] = TOPIC.exec(url.pathname) ?? []
  return topic === undefined ||
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    url.username !== '' ||
    url.password !== '' ||
    url.hash !== ''
    ? null
    : { url: `${url.origin}/${url.search}`, topic }
}

// A browser that takes the notifications, as its subscription says it (PushSubscription.toJSON)
export const DeviceJson = Schema.Struct({
  endpoint: Schema.String.check(
    Schema.makeFilter((text) => URL.canParse(text) && new URL(text).protocol === 'https:'),
    Schema.isMaxLength(2000)
  ),
  keys: Schema.Struct({
    p256dh: Schema.Uint8ArrayFromBase64Url,
    auth: Schema.Uint8ArrayFromBase64Url,
  }),
})
export type Device = typeof DeviceJson.Type

export interface Lacking {
  readonly field: 'address' | 'quiet_from' | 'quiet_to'
  readonly message: string
}

// Why these choices cannot be kept, and the field to put right; null: they can. Off, nothing else matters
export const lackingOf = (prefs: CoachPrefs): Lacking | null => {
  if (prefs.mode === 'off') {
    return null
  }
  const { quiet_from: from, quiet_to: to } = prefs
  if (from === '' || to === '' || from === to) {
    return {
      field: from === '' ? 'quiet_from' : 'quiet_to',
      message: 'Choisis deux horaires différents.',
    }
  }
  return prefs.way.kind === 'ntfy' && ntfyTarget(prefs.way.address) === null
    ? { field: 'address', message: 'Indique une adresse complète pour ntfy.' }
    : null
}

// Whether a wall clock is in the quiet hours, which may pass midnight
export const isQuiet = (
  { quiet_from: from, quiet_to: to }: Pick<CoachPrefs, 'quiet_from' | 'quiet_to'>,
  clock: string
) => (from > to ? clock >= from || clock < to : from <= clock && clock < to)
