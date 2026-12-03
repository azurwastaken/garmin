import { describe, expect, it } from 'vitest'

import { inMore, MORE, pageTitle, SETTINGS, TABS, tabOf } from './nav.ts'

describe('the navigation', () => {
  it('puts the four daily pages in the tabs, the rest in Plus, the settings apart', () => {
    expect(TABS.map((tab) => tab.label)).toEqual([
      'Aujourd’hui',
      'Entraînement',
      'Récup',
      'Objectifs',
    ])
    expect(MORE.map((page) => page.label)).toEqual(['Renfo', 'Nutrition', 'Café', 'Corps'])
    expect(SETTINGS.map((page) => page.to)).toEqual(['/garmin', '/access', '/password'])
  })

  it('lights a tab on its pages and under them', () => {
    expect(tabOf('/')).toBe('/')
    expect(tabOf('/activities')).toBe('/activities')
    expect(tabOf('/activities/25161183480')).toBe('/activities')
    expect(tabOf('/runs')).toBe('/activities')
    expect(tabOf('/sleep')).toBe('/sleep')
    expect(tabOf('/body')).toBe('/sleep')
    expect(tabOf('/races/marathon-de-paris-2027')).toBe('/races')
  })

  it('lights no tab, but Plus, on the sheet’s pages and the settings', () => {
    for (const path of [
      '/renfo',
      '/renfo/exercices',
      '/nutrition',
      '/cafe',
      '/garmin',
      '/password',
    ]) {
      expect(tabOf(path), path).toBeNull()
      expect(inMore(path), path).toBe(true)
    }
  })

  it('leaves Plus off on the tabs’ pages, Corps included, and on look-alike paths', () => {
    expect(inMore('/')).toBe(false)
    expect(inMore('/runs')).toBe(false)
    expect(inMore('/body')).toBe(false)
    expect(inMore('/racesx')).toBe(false)
    expect(inMore('/renfox')).toBe(false)
    expect(tabOf('/activitiesx')).toBeNull()
    expect(tabOf('/nope')).toBeNull()
  })

  it('names every page after Jarvis', () => {
    expect(pageTitle('Sommeil')).toBe('Jarvis · Sommeil')
  })
})
