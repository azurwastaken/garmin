import { Array as Arr, Option, pipe } from 'effect'
import { describe, expect, test } from 'vitest'

import { FEATURES } from '../features.ts'

import { placeOf, SETTINGS, tabsOf } from './nav.ts'
import { AppRoute } from './routes.ts'

// Five tabs, a tab's pages, the settings apart; the optional parts' pages only while they are on

const labels = (features: Parameters<typeof tabsOf>[0]) =>
  Arr.map(tabsOf(features), (tab) => [tab.label, Arr.map(tab.pages, (page) => page.label)])

describe('the navigation', () => {
  test('puts every page in five tabs, the settings apart', () => {
    expect(labels(FEATURES)).toStrictEqual([
      ['Aujourd’hui', ['Jour', 'Mémoire']],
      ['Entraînement', ['Semaine', 'Séances', 'Sorties', 'Renfo']],
      ['Récup', ['Sommeil', 'Corps', 'Bilans']],
      ['Nutrition', ['Repas', 'Poids', 'Café']],
      ['Vision', ['Objectifs', 'Courses', 'Projections', 'Analyses']],
    ])
    expect(Arr.map(SETTINGS, (page) => page.href)).toStrictEqual([
      '/settings',
      '/garmin',
      '/access',
      '/password',
    ])
  })

  test('keeps the core’s tabs alone while every part is off, the home page as its stats', () => {
    expect(labels([])).toStrictEqual([
      ['Stats', ['Stats']],
      ['Entraînement', ['Semaine', 'Séances', 'Sorties']],
      ['Récup', ['Sommeil']],
      ['Vision', ['Projections']],
    ])
  })

  // Each new part alone puts its page in its tab, first where it leads the tab
  test.for([
    {
      features: ['memory'],
      tab: ['Stats', ['Stats', 'Mémoire']],
      href: '/',
    },
    {
      features: ['today', 'memory'],
      tab: ['Aujourd’hui', ['Jour', 'Mémoire']],
      href: '/',
    },
    { features: ['today'], tab: ['Aujourd’hui', ['Jour']], href: '/' },
    { features: ['blood'], tab: ['Récup', ['Sommeil', 'Bilans']], href: '/sleep' },
    { features: ['goals'], tab: ['Vision', ['Objectifs', 'Projections']], href: '/objectifs' },
    { features: ['nutrition'], tab: ['Nutrition', ['Repas', 'Poids']], href: '/repas' },
  ] as const)('puts the pages of $features in their tab', ({ features, tab, href }) => {
    const found = Arr.findFirst(tabsOf(features), (candidate) => candidate.label === tab[0])
    const shown = Option.getOrUndefined(found)
    expect([shown?.label, Arr.map(shown?.pages ?? [], (page) => page.label)]).toStrictEqual(tab)
    expect(shown?.href).toBe(href)
  })

  test('opens a tab on its first page that is on', () => {
    const nutrition = Arr.findFirst(tabsOf(['caffeine']), (tab) => tab.key === 'nutrition')
    expect(Option.getOrUndefined(nutrition)?.href).toBe('/cafe')
    expect(Arr.map(tabsOf(['races']), (tab) => tab.href)).toStrictEqual([
      '/',
      '/semaine',
      '/sleep',
      '/races',
    ])
    // Without the races, Vision opens on the projections; the analyses are the sleep part's
    const vision = (features: Parameters<typeof tabsOf>[0]) =>
      Option.getOrUndefined(Arr.findFirst(tabsOf(features), (tab) => tab.key === 'vision'))
    expect(vision([])?.href).toBe('/projections')
    expect(Arr.map(vision(['sleep'])?.pages ?? [], (page) => page.href)).toStrictEqual([
      '/projections',
      '/analyses',
    ])
  })

  test('lists each page once, in the tab or the menu it sits in', () => {
    const pages = [...Arr.flatMap(tabsOf(FEATURES), (tab) => tab.pages), ...SETTINGS]
    const addresses = Arr.map(pages, (page) => page.href)
    expect(new Set(addresses).size).toBe(addresses.length)
    for (const tab of tabsOf(FEATURES)) {
      for (const page of tab.pages) {
        expect(placeOf(page.route), page.href).toBe(tab.key)
      }
    }
    for (const page of SETTINGS) {
      expect(placeOf(page.route), page.href).toBe('settings')
    }
  })

  test('lights a tab on its pages and under them', () => {
    const tabAt = (url: string) =>
      pipe(
        AppRoute.parse(url),
        Option.map((route) => placeOf(route._tag)),
        Option.getOrUndefined
      )
    expect(tabAt('/')).toBe('today')
    expect(tabAt('/memoire')).toBe('today')
    expect(tabAt('/bilans?day=2026-05-03')).toBe('recovery')
    expect(tabAt('/repas')).toBe('nutrition')
    expect(tabAt('/objectifs')).toBe('vision')
    expect(tabAt('/semaine?week=2026-12-14')).toBe('training')
    expect(tabAt('/activities/25161183480')).toBe('training')
    expect(tabAt('/runs')).toBe('training')
    expect(tabAt('/renfo/seance')).toBe('training')
    expect(tabAt('/renfo/exercices')).toBe('training')
    expect(tabAt('/renfo/bibliotheque')).toBe('training')
    expect(tabAt('/body')).toBe('recovery')
    expect(tabAt('/cafe')).toBe('nutrition')
    expect(tabAt('/races/marathon-de-paris-2027')).toBe('vision')
    expect(tabAt('/projections')).toBe('vision')
    expect(tabAt('/analyses?days=365')).toBe('vision')
    expect(tabAt('/garmin')).toBe('settings')
    expect(tabAt('/nope')).toBeNull()
    expect(tabAt('/login')).toBeNull()
  })
})
