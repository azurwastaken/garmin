import { Array as Arr, Option, pipe } from 'effect'
import { describe, expect, test } from 'vitest'

import { FEATURES } from '../features.ts'

import { movementOf, placeOf, placesOf, SETTINGS } from './nav.ts'
import { AppRoute } from './routes.ts'

// Five places, a place's pages, the settings apart; the optional parts' pages only while they are on

type Features = Parameters<typeof placesOf>[0]

const labels = (features: Features) =>
  Arr.map(placesOf(features), (place) => [place.label, Arr.map(place.pages, (page) => page.label)])

const placeIn = (features: Features, label: string) =>
  Option.getOrUndefined(Arr.findFirst(placesOf(features), (place) => place.label === label))

describe('the navigation', () => {
  test('puts every page in five places, the settings apart', () => {
    expect(labels(FEATURES)).toStrictEqual([
      ['Jour', ['Aujourd’hui', 'Mémoire']],
      ['Sport', ['Semaine', 'Séances', 'Tendances', 'Renfo']],
      ['Repas', ['Repas', 'Poids', 'Café']],
      ['Santé', ['Sommeil', 'Corps', 'Bilans', 'Analyses']],
      ['Cap', ['Objectifs', 'Courses', 'Projections']],
    ])
    expect(Arr.map(SETTINGS, (page) => page.href)).toStrictEqual([
      '/settings',
      '/garmin',
      '/access',
      '/password',
    ])
  })

  test('keeps the core’s places alone while every part is off', () => {
    expect(labels([])).toStrictEqual([
      ['Jour', ['Aujourd’hui']],
      ['Sport', ['Semaine', 'Séances', 'Tendances']],
      ['Santé', ['Sommeil']],
      ['Cap', ['Projections']],
    ])
  })

  // Each part alone puts its page in its place, first where it leads the place
  test.for([
    { features: ['memory'], place: ['Jour', ['Aujourd’hui', 'Mémoire']], href: '/' },
    { features: ['blood'], place: ['Santé', ['Sommeil', 'Bilans']], href: '/sleep' },
    { features: ['goals'], place: ['Cap', ['Objectifs', 'Projections']], href: '/objectifs' },
    { features: ['races'], place: ['Cap', ['Courses', 'Projections']], href: '/races' },
    { features: ['nutrition'], place: ['Repas', ['Repas', 'Poids']], href: '/repas' },
    { features: ['caffeine'], place: ['Repas', ['Café']], href: '/cafe' },
    {
      features: ['strength'],
      place: ['Sport', ['Semaine', 'Séances', 'Tendances', 'Renfo']],
      href: '/semaine',
    },
  ] as const)('puts the pages of $features in their place', ({ features, place, href }) => {
    const found = placeIn(features, place[0])
    expect([found?.label, Arr.map(found?.pages ?? [], (page) => page.label)]).toStrictEqual(place)
    expect(found?.href).toBe(href)
  })

  test('lists each page once, in the place or the menu it sits in', () => {
    const pages = [...Arr.flatMap(placesOf(FEATURES), (place) => place.pages), ...SETTINGS]
    const addresses = Arr.map(pages, (page) => page.href)
    expect(new Set(addresses).size).toBe(addresses.length)
    for (const place of placesOf(FEATURES)) {
      for (const page of place.pages) {
        expect(placeOf(page.route), page.href).toBe(place.key)
      }
    }
    for (const page of SETTINGS) {
      expect(placeOf(page.route), page.href).toBe('settings')
    }
  })

  test('lights a place on its pages and under them', () => {
    const placeAt = (url: string) =>
      pipe(
        AppRoute.parse(url),
        Option.map((route) => placeOf(route._tag)),
        Option.getOrUndefined
      )
    expect(placeAt('/')).toBe('day')
    expect(placeAt('/memoire')).toBe('day')
    expect(placeAt('/bilans?day=2026-05-03')).toBe('health')
    expect(placeAt('/analyses?days=365')).toBe('health')
    expect(placeAt('/body')).toBe('health')
    expect(placeAt('/repas')).toBe('meals')
    expect(placeAt('/cafe')).toBe('meals')
    expect(placeAt('/objectifs')).toBe('ahead')
    expect(placeAt('/races/marathon-de-paris-2027')).toBe('ahead')
    expect(placeAt('/projections')).toBe('ahead')
    expect(placeAt('/semaine?week=2026-12-14')).toBe('sport')
    expect(placeAt('/activities/25161183480')).toBe('sport')
    expect(placeAt('/runs')).toBe('sport')
    expect(placeAt('/renfo/seance')).toBe('sport')
    expect(placeAt('/renfo/exercices')).toBe('sport')
    expect(placeAt('/renfo/bibliotheque')).toBe('sport')
    expect(placeAt('/garmin')).toBe('settings')
    expect(placeAt('/nope')).toBeNull()
    expect(placeAt('/login')).toBeNull()
  })

  test('says where a page comes from: under the one left, back over it, or neither', () => {
    expect(movementOf('Activities', 'Activity')).toStrictEqual(['deeper'])
    expect(movementOf('Race', 'Races')).toStrictEqual(['back'])
    expect(movementOf('Strength', 'StrengthSession')).toStrictEqual(['deeper'])
    // Side by side, or in another place, even a session opened from the day
    expect(movementOf('Activities', 'Runs')).toStrictEqual([])
    expect(movementOf('Home', 'Activity')).toStrictEqual([])
    expect(movementOf('Home', 'Sleep')).toStrictEqual([])
  })
})
