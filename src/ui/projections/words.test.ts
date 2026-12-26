import { describe, expect, test } from 'vitest'

import { addDays } from '../../days.ts'
import type { Slug } from '../../races/slug.ts'
import type { Projection } from '../../vision/trend.ts'

import {
  changeOf,
  changeSaid,
  distanceName,
  gapSaid,
  leversOf,
  timeLead,
  weightSaid,
  zoneOf,
} from './words.ts'

// What /projections says, word for word, over made-up trends

const TODAY = '2026-12-26'
const RACE = {
  slug: 'marathon-des-brumes' as Slug,
  name: 'Marathon des Brumes',
  date: '2027-04-11',
  km: 42.195,
  km_effort: 42.6,
  predicted_s: 13_380,
}

// Weeks to today, `step` seconds a week, then race day in a band of a minute each side
const trend = (
  start: number,
  step: number,
  weeks = 12
): Extract<Projection, { kind: 'trend' }> => ({
  kind: 'trend',
  weeks: Array.from({ length: weeks }, (_, index) => ({
    day: addDays(TODAY, -7 * (weeks - 1 - index)),
    value: start + step * index,
  })),
  slope: step,
  slope_low: step - 1,
  slope_high: step + 1,
  ahead: [{ day: RACE.date, value: 11_100, low: 11_040, high: 11_160 }],
})

const point = (day: string, ratio: number | null, projected: boolean) => ({
  day,
  acute: 400,
  chronic: 400,
  ratio,
  projected,
})

describe('the projections’ words', () => {
  test('name a distance and a gap', () => {
    expect(distanceName('marathon')).toBe('Marathon')
    expect(distanceName('10 km')).toBe('10 km')
    expect(gapSaid(-40)).toBe('40 s')
    expect(gapSaid(-240)).toBe('4 min')
  })

  test('say how the time moved since four weeks before, by its month', () => {
    expect(changeSaid(trend(11_700, -45))).toBe('3\u00A0min de mieux qu’en novembre.')
    expect(changeSaid(trend(11_000, 5))).toBe('Autant qu’en novembre.')
    expect(changeSaid({ kind: 'too-few', weeks: 3 })).toBeNull()
    // 28 days back from the 26th is the 28th of November
    expect(changeOf(trend(11_700, -45))).toStrictEqual({
      seconds: -180,
      gain: '3 min de mieux',
      since: 'qu’en novembre',
    })
    expect(changeOf(trend(11_000, 60))?.gain).toBe('4 min de plus')
    expect(changeOf(trend(11_000, 5))?.gain).toBe('autant')
    // Within the month: the weeks between
    expect(changeOf({ ...trend(11_000, -45, 2) })).toStrictEqual({
      seconds: -45,
      gain: '45 s de mieux',
      since: 'qu’il y a une semaine',
    })
    expect(changeOf(trend(11_000, -45, 1))).toBeNull()
  })

  test('lead with the race’s distance today, then where it leads', () => {
    const time = { label: 'marathon', last: { day: TODAY, value: 11_520 } }
    expect(timeLead({ ...time, projection: trend(11_700, -45) }, RACE)).toBe(
      'Sur route plate, 3\u00A0h\u00A012 aujourd’hui et 3\u00A0h\u00A005 le dimanche 11\u00A0avril si ça continue. Sur le parcours de ta course, compte 3\u00A0h\u00A043.'
    )
    // Without the course's own prediction, the flat one alone
    expect(
      timeLead({ ...time, projection: trend(11_700, -45) }, { ...RACE, predicted_s: null })
    ).toBe(
      'Sur route plate, 3\u00A0h\u00A012 aujourd’hui et 3\u00A0h\u00A005 le dimanche 11\u00A0avril si ça continue.'
    )
    expect(timeLead({ ...time, projection: trend(11_700, -45) }, null)).toBe(
      'Sur route plate, 3\u00A0h\u00A012 aujourd’hui.'
    )
    expect(timeLead({ ...time, projection: { kind: 'too-few', weeks: 5 } }, RACE)).toBe(
      'Sur route plate, 3\u00A0h\u00A012 aujourd’hui. Encore 1\u00A0semaine de prédictions pour voir où ça mène. Sur le parcours de ta course, compte 3\u00A0h\u00A043.'
    )
    expect(timeLead({ ...time, projection: { kind: 'too-few', weeks: 2 } }, RACE)).toContain(
      'Encore 4\u00A0semaines'
    )
    // Under an hour, as a watch writes it
    const fast = trend(1300, -10)
    expect(
      timeLead(
        {
          label: '5 km',
          last: { day: TODAY, value: 1183 },
          projection: { ...fast, ahead: [{ day: RACE.date, value: 1127, low: 1100, high: 1150 }] },
        },
        RACE
      )
    ).toBe(
      'Sur route plate, 19:43 aujourd’hui et 18:47 le dimanche 11\u00A0avril si ça continue. Sur le parcours de ta course, compte 3\u00A0h\u00A043.'
    )
    expect(timeLead(null, RACE)).toBe(
      'Marathon des Brumes est un trail. Les prédictions de Garmin, sur route, ne s’y appliquent pas.'
    )
    expect(
      timeLead({ label: 'marathon', last: null, projection: { kind: 'too-few', weeks: 0 } }, RACE)
    ).toBeNull()
  })

  test('read the load against its zone, today and with the plan', () => {
    expect(zoneOf(0.7)).toBe('under')
    expect(zoneOf(1)).toBe('in')
    expect(zoneOf(1.4)).toBe('over')
    expect(zoneOf(1.6)).toBe('spike')
    expect(
      leversOf({
        points: [point(TODAY, 0.94, false), point('2027-01-05', 0.8, true)],
        planned: [{}],
      })
    ).toStrictEqual([
      {
        icon: 'gauge',
        text: 'Ta charge est à 0,94 fois ton habitude, là où la forme se construit.',
      },
      {
        icon: 'calendar',
        text: 'Avec les séances prévues, elle sera à 0,8 fois ton habitude le mardi 5 janvier, là où la forme se construit. Garde ce plan.',
      },
    ])
    expect(leversOf({ points: [], planned: [] })).toStrictEqual([
      { icon: 'gauge', text: 'Pas encore 28 jours de séances. Ta charge se lira ensuite.' },
      {
        icon: 'calendar',
        text: 'Rien n’est prévu au calendrier Garmin dans les quatre semaines. Un plan donnerait la suite.',
      },
    ])
    const [, unknown] = leversOf({ points: [point(TODAY, 1.6, false)], planned: [{}] })
    expect(unknown?.text).toBe(
      'Aucune séance prévue ne s’estime encore. Il faut une séance récente du même sport.'
    )
    const [spike] = leversOf({ points: [point(TODAY, 1.6, false)], planned: [] })
    expect(spike?.text).toBe(
      'Ta charge fait un pic, 1,6 fois ton habitude. Lève le pied quelques jours.'
    )
  })

  test('say the last weigh-in and where it leads', () => {
    const weight = {
      last: { day: TODAY, value: 71.4 },
      projection: {
        ...trend(72, -0.2),
        ahead: [{ day: RACE.date, value: 69.2, low: 68.6, high: 69.6 }],
      },
    }
    expect(weightSaid(weight, RACE)).toBe(
      '71,4 kg à ta dernière pesée, samedi 26 décembre. Si ça continue, 69,2 kg le dimanche 11 avril, entre 68,6 et 69,6.'
    )
    expect(weightSaid(weight, null)).toBe('71,4 kg à ta dernière pesée, samedi 26 décembre.')
    expect(weightSaid({ last: null, projection: { kind: 'too-few', weeks: 0 } }, RACE)).toBeNull()
  })
})
