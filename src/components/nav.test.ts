import { describe, expect, it } from 'vitest'

import {
  inSettings,
  NUTRITION,
  pageTitle,
  RECOVERY,
  SETTINGS,
  TABS,
  TRAINING,
  tabOf,
  VISION,
} from './nav.ts'

describe('the navigation', () => {
  it('puts every page in five tabs, the settings apart', () => {
    expect(TABS.map((tab) => tab.label)).toEqual([
      'Aujourd’hui',
      'Entraînement',
      'Récup',
      'Nutrition',
      'Vision',
    ])
    expect(TRAINING.pages.map((page) => page.label)).toEqual(['Séances', 'Sorties', 'Renfo'])
    expect(RECOVERY.pages.map((page) => page.label)).toEqual(['Sommeil', 'Corps'])
    expect(NUTRITION.pages.map((page) => page.label)).toEqual(['Poids & repas', 'Café'])
    expect(VISION.pages.map((page) => page.label)).toEqual(['Objectifs', 'Projections', 'Analyses'])
    expect(SETTINGS.map((page) => page.to)).toEqual(['/garmin', '/access', '/password'])
  })

  it('lists each page once, a group opening on its first page', () => {
    for (const tab of TABS) if (tab.pages.length > 0) expect(tab.pages[0]?.to).toBe(tab.to)
    const paths = [
      ...TABS.flatMap((tab) =>
        tab.pages.length > 0 ? tab.pages.map((page) => page.to) : [tab.to]
      ),
      ...SETTINGS.map((page) => page.to),
    ]
    expect(new Set(paths).size).toBe(paths.length)
  })

  it('lights a tab on its pages and under them', () => {
    expect(tabOf('/')).toBe('/')
    expect(tabOf('/activities')).toBe('/activities')
    expect(tabOf('/activities/25161183480')).toBe('/activities')
    expect(tabOf('/runs')).toBe('/activities')
    expect(tabOf('/renfo')).toBe('/activities')
    expect(tabOf('/renfo/exercices')).toBe('/activities')
    expect(tabOf('/renfo/bibliotheque')).toBe('/activities')
    expect(tabOf('/renfo/seance')).toBe('/activities')
    expect(tabOf('/sleep')).toBe('/sleep')
    expect(tabOf('/body')).toBe('/sleep')
    expect(tabOf('/nutrition')).toBe('/nutrition')
    expect(tabOf('/cafe')).toBe('/nutrition')
    expect(tabOf('/races')).toBe('/races')
    expect(tabOf('/races/marathon-de-paris-2027')).toBe('/races')
    expect(tabOf('/projections')).toBe('/races')
    expect(tabOf('/analyses')).toBe('/races')
  })

  it('lights no tab, but Réglages, on the settings', () => {
    for (const path of ['/garmin', '/access', '/password']) {
      expect(tabOf(path), path).toBeNull()
      expect(inSettings(path), path).toBe(true)
    }
  })

  it('leaves Réglages off on the tabs’ pages and on look-alike paths', () => {
    expect(inSettings('/')).toBe(false)
    expect(inSettings('/renfo')).toBe(false)
    expect(inSettings('/garminx')).toBe(false)
    expect(tabOf('/activitiesx')).toBeNull()
    expect(tabOf('/renfox')).toBeNull()
    expect(tabOf('/nope')).toBeNull()
  })

  it('names every page after Jarvis', () => {
    expect(pageTitle('Sommeil')).toBe('Jarvis · Sommeil')
  })
})
