import { describe, expect, it } from 'vitest'

import { hrvStatus, sport } from './format.ts'

describe('the words shown for Garmin’s codes', () => {
  it('says the HRV status in French, never its code', () => {
    expect(hrvStatus('LOW')).toBe('statut bas')
    expect(hrvStatus('BALANCED')).toBe('statut équilibré')
    expect(hrvStatus('SOMETHING_NEW')).toBe('–')
    expect(hrvStatus(null)).toBe('–')
    expect(hrvStatus(undefined)).toBe('–')
  })

  it('calls a run a run, apart from the races', () => {
    expect(sport('running')).toBe('Course à pied')
    expect(sport('treadmill_running')).toBe('Tapis')
  })
})
