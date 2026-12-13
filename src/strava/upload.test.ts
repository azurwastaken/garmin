import { describe, expect, it } from 'vitest'

import {
  authorizeUrl,
  type Candidate,
  expiresSoon,
  grantsUpload,
  sendable,
  sentOf,
  tokensOf,
  verdictOf,
} from './upload.ts'

const run: Candidate = {
  id: 101,
  name: 'Paris Course à pied',
  sport: 'running',
  fit_sub_sport: 'generic',
  start_time: '2026-12-13T07:00:00Z',
  day: '2026-12-13',
}

describe('Strava uploads', () => {
  it('asks for the upload right only, and checks the user kept it', () => {
    const url = new URL(
      authorizeUrl({
        clientId: '42',
        redirectUri: 'https://app.example/strava/callback',
        state: 's',
      })
    )
    expect(url.origin + url.pathname).toBe('https://www.strava.com/oauth/authorize')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: '42',
      redirect_uri: 'https://app.example/strava/callback',
      response_type: 'code',
      approval_prompt: 'auto',
      scope: 'activity:write',
      state: 's',
    })
    expect(grantsUpload('read,activity:write')).toBe(true)
    expect(grantsUpload('read')).toBe(false)
    expect(grantsUpload(null)).toBe(false)
  })

  it('reads the tokens, keeping the athlete a refresh does not repeat', () => {
    const expires = Date.parse('2026-12-13T13:00:00Z') / 1000
    expect(
      tokensOf(
        { access_token: 'a', refresh_token: 'r', expires_at: expires, athlete: { id: 7 } },
        null
      )
    ).toEqual({
      access_token: 'a',
      refresh_token: 'r',
      expires_at: '2026-12-13T13:00:00.000Z',
      athlete_id: '7',
    })
    expect(tokensOf({ access_token: 'b', refresh_token: 'r', expires_at: expires }, '7')).toEqual(
      expect.objectContaining({ access_token: 'b', athlete_id: '7' })
    )
    expect(tokensOf({ message: 'Bad Request' }, null)).toBeNull()
    expect(
      expiresSoon({ expires_at: '2026-12-13T13:00:00Z' }, Date.parse('2026-12-13T12:50:00Z'))
    ).toBe(true)
    expect(
      expiresSoon({ expires_at: '2026-12-13T13:00:00Z' }, Date.parse('2026-12-13T12:00:00Z'))
    ).toBe(false)
  })

  it('sends sport started since the connection, never breathing or meditation', () => {
    const since = '2026-12-13T06:00:00.000Z'
    expect(sendable(run, since)).toBe(true)
    expect(sendable({ ...run, start_time: '2026-12-13T05:59:59Z' }, since)).toBe(false)
    expect(sendable({ ...run, sport: 'breathwork', fit_sub_sport: 'breathing' }, since)).toBe(false)
    expect(sendable({ ...run, sport: 'meditation' }, since)).toBe(false)
    // A FIT file without its Connect summary: the FIT sport, breathing in its sub-sport
    expect(sendable({ ...run, sport: 'training', fit_sub_sport: 'breathing' }, since)).toBe(false)
    expect(sendable({ ...run, sport: 'strength_training', fit_sub_sport: null }, since)).toBe(true)
  })

  it('reads what an upload came to', () => {
    expect(verdictOf({ id: 9, status: 'Your activity is still being processed.' })).toEqual({
      _tag: 'Processing',
      upload_id: 9,
    })
    expect(verdictOf({ id: 9, error: null, activity_id: 555 })).toEqual({
      _tag: 'Done',
      strava_id: 555,
    })
    expect(verdictOf({ id: 9, error: '101.fit duplicate of activity 777' })).toEqual({
      _tag: 'Duplicate',
      strava_id: 777,
    })
    expect(
      verdictOf({ id: 9, error: "duplicate of <a href='/activities/778'>Morning Run</a>" })
    ).toEqual({ _tag: 'Duplicate', strava_id: 778 })
    expect(verdictOf({ id: 9, error: 'Improperly formatted data.' })).toEqual({
      _tag: 'Refused',
      error: 'Improperly formatted data.',
    })
    expect(verdictOf({ message: 'Authorization Error' })).toBeNull()
    expect(sentOf(run, { _tag: 'Duplicate', strava_id: 777 }, '2026-12-13T08:00:00Z')).toEqual({
      activity_id: 101,
      name: 'Paris Course à pied',
      sport: 'running',
      day: '2026-12-13',
      result: 'duplicate',
      strava_id: 777,
      error: null,
      at: '2026-12-13T08:00:00Z',
    })
  })
})
