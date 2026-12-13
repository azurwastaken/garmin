import { Option, Schema } from 'effect'

// Strava, without I/O: the authorization URL, the tokens, which activities go, what an upload's
// answer says, and the record of each one sent (data/strava/<activityId>.json).
//
// The app sends the watch's activities to Strava itself, in place of Garmin Connect's own link,
// which sends everything: an activity goes when it started after the connection, has its FIT file,
// and is sport (breathing and meditation stay off). Each is sent once: its record says so, and
// Strava refuses a file it already has (a duplicate, kept as such).

const AUTHORIZE_URL = 'https://www.strava.com/oauth/authorize'
// Uploads only: the app reads nothing from Strava
export const SCOPE = 'activity:write'

export const authorizeUrl = ({
  clientId,
  redirectUri,
  state,
}: {
  readonly clientId: string
  readonly redirectUri: string
  readonly state: string
}) => {
  const url = new URL(AUTHORIZE_URL)
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    approval_prompt: 'auto',
    scope: SCOPE,
    state,
  }).toString()
  return url.toString()
}

// The scopes the user granted (the callback's `scope`, comma separated): Strava's consent page
// lets them untick one
export const grantsUpload = (scope: string | null) => (scope ?? '').split(',').includes(SCOPE)

export const StravaTokensJson = Schema.Struct({
  access_token: Schema.String,
  refresh_token: Schema.String,
  // ISO 8601
  expires_at: Schema.String,
  athlete_id: Schema.NullOr(Schema.String),
})
export type StravaTokens = typeof StravaTokensJson.Type

const TokenAnswer = Schema.Struct({
  access_token: Schema.String,
  refresh_token: Schema.String,
  // Unix seconds
  expires_at: Schema.Finite,
  // With the code's answer, not a refresh's
  athlete: Schema.optional(Schema.NullOr(Schema.Struct({ id: Schema.Finite }))),
})
const decodeTokenAnswer = Schema.decodeUnknownOption(TokenAnswer)

// The token endpoint's answer as the tokens; a refresh's has no athlete: `athlete` is the saved one
export const tokensOf = (answer: unknown, athlete: string | null): StravaTokens | null =>
  Option.match(decodeTokenAnswer(answer), {
    onNone: () => null,
    onSome: (tokens) => ({
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_at: new Date(tokens.expires_at * 1000).toISOString(),
      athlete_id: tokens.athlete?.id === undefined ? athlete : String(tokens.athlete.id),
    }),
  })

// Strava's access token lives 6 hours: refreshed 15 minutes before it ends
export const expiresSoon = (tokens: { readonly expires_at: string }, nowMs: number) =>
  Date.parse(tokens.expires_at) - nowMs < 15 * 60 * 1000

// Connect's activity types that are not sport, kept off Strava
export const KEPT_OFF: ReadonlySet<string> = new Set(['breathwork', 'meditation'])

export interface Candidate {
  readonly id: number
  readonly name: string | null
  // Connect's activity type, else the FIT file's sport
  readonly sport: string
  readonly fit_sub_sport: string | null
  // ISO 8601 UTC
  readonly start_time: string
  readonly day: string
}

// Whether it goes: started at or after the connection, and sport (a FIT file without its Connect
// summary says breathing in its sub-sport)
export const sendable = (activity: Candidate, since: string) =>
  Date.parse(activity.start_time) >= Date.parse(since) &&
  !KEPT_OFF.has(activity.sport) &&
  activity.fit_sub_sport !== 'breathing'

const UploadAnswer = Schema.Struct({
  id: Schema.Finite,
  status: Schema.optional(Schema.NullOr(Schema.String)),
  error: Schema.optional(Schema.NullOr(Schema.String)),
  activity_id: Schema.optional(Schema.NullOr(Schema.Finite)),
})
const decodeUpload = Schema.decodeUnknownOption(UploadAnswer)

export type Verdict =
  // Strava made the activity
  | { readonly _tag: 'Done'; readonly strava_id: number }
  // Strava already had it (Garmin Connect's link sent it, or this app did)
  | { readonly _tag: 'Duplicate'; readonly strava_id: number | null }
  // Strava could not read the file: the same file fails the same
  | { readonly _tag: 'Refused'; readonly error: string }
  // Still processing: ask again (GET /uploads/<upload_id>)
  | { readonly _tag: 'Processing'; readonly upload_id: number }

// An upload's answer (its creation's or its status'), null when it is not one
export const verdictOf = (answer: unknown): Verdict | null =>
  Option.match(decodeUpload(answer), {
    onNone: () => null,
    onSome: (upload): Verdict => {
      if (upload.error !== undefined && upload.error !== null && upload.error !== '') {
        // « 123.fit duplicate of activity 456 », sometimes inside a link
        const duplicate = /duplicate of\D*(\d+)/u.exec(upload.error)
        if (duplicate !== null) return { _tag: 'Duplicate', strava_id: Number(duplicate[1]) }
        if (/duplicate/iu.test(upload.error)) return { _tag: 'Duplicate', strava_id: null }
        return { _tag: 'Refused', error: upload.error.slice(0, 200) }
      }
      if (upload.activity_id !== undefined && upload.activity_id !== null) {
        return { _tag: 'Done', strava_id: upload.activity_id }
      }
      return { _tag: 'Processing', upload_id: upload.id }
    },
  })

// data/strava/: one record per activity sent, kept across rebuilds (never ingested)
export const SENT_DIR = 'strava'

export const SENT_RESULTS = ['sent', 'duplicate', 'refused'] as const

export const SentJson = Schema.Struct({
  // Garmin Connect's activity id
  activity_id: Schema.Finite,
  name: Schema.NullOr(Schema.String),
  sport: Schema.String,
  day: Schema.String,
  result: Schema.Literals(SENT_RESULTS),
  strava_id: Schema.NullOr(Schema.Finite),
  // Why Strava refused the file
  error: Schema.NullOr(Schema.String),
  // ISO 8601: when it was sent
  at: Schema.String,
})
export type Sent = typeof SentJson.Type

export const decodeSent = Schema.decodeUnknownOption(Schema.fromJsonString(SentJson))

// A settled verdict as the record kept
export const sentOf = (
  activity: Candidate,
  verdict: Exclude<Verdict, { readonly _tag: 'Processing' }>,
  at: string
): Sent => ({
  activity_id: activity.id,
  name: activity.name,
  sport: activity.sport,
  day: activity.day,
  result: verdict._tag === 'Done' ? 'sent' : verdict._tag === 'Duplicate' ? 'duplicate' : 'refused',
  strava_id: verdict._tag === 'Refused' ? null : verdict.strava_id,
  error: verdict._tag === 'Refused' ? verdict.error : null,
  at,
})
