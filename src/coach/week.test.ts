import { Array as Arr, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import { addDays } from '../days.ts'
import { DOSE, PIANO } from '../goals/testing.ts'
import { Monday } from '../morning/status.ts'
import type { StatusPeriod } from '../morning/status.ts'

import { METHOD, moveRefusal, weekOf } from './week.ts'
import type { WeekActivity, WeekInputs, WeekPlanned } from './week.ts'

// The week as the coach reads it, over made-up weeks. The week read is the one of Monday 14
// December 2026; today is its Thursday unless a case says otherwise. The four weeks before hold
// three runs each (50 min, 9 km, load 60, 40 m up): a reference of 2,5 h, 27 km, 180 and 120 m.

const WEEK = '2026-12-14'
const TODAY = '2026-12-17'
const day = (offset: number) => addDays(WEEK, offset)

let ids = 100
const run = (on: string, over: Partial<WeekActivity> = {}): WeekActivity => {
  ids += 1
  return {
    id: ids,
    day: on,
    sport: 'running',
    name: 'Footing',
    minutes: 50,
    km: 9,
    z45_minutes: 0,
    load: 60,
    ascent_m: 40,
    ...over,
  }
}

const plan = (on: string, over: Partial<WeekPlanned> = {}): WeekPlanned => {
  ids += 1
  return {
    id: ids,
    day: on,
    name: 'Footing',
    description: null,
    sport: 'running',
    steps: null,
    minutes: 50,
    km: 9,
    ...over,
  }
}

// Three runs in each of the four weeks before
const HISTORY = Arr.flatMap(Arr.range(1, 4), (back) =>
  Arr.map([1, 3, 5], (offset) => run(addDays(WEEK, -7 * back + offset)))
)

const inputsOf = (over: Partial<WeekInputs> = {}): WeekInputs => ({
  week: WEEK,
  today: TODAY,
  first_day: '2026-09-01',
  last_planned: null,
  planned: [],
  activities: HISTORY,
  nights: [],
  statuses: [],
  decision: null,
  player: null,
  strength: null,
  pains: null,
  goals: null,
  weight: null,
  protein: null,
  races: null,
  ...over,
})

const ill = (from: string, kind: StatusPeriod['kind'] = 'ill'): StatusPeriod => ({
  from,
  kind,
  note: 'grippe',
})

// What the goals' actions did of the week, without a thing to try nor a dose
const goals = (done: number, due: number): NonNullable<WeekInputs['goals']> => ({
  done,
  due,
  lever: null,
  figures: [],
})

const nights = (hours: number, count: number) =>
  Arr.map(Arr.range(0, count - 1), (offset) => ({ day: day(offset), sleep_s: hours * 3600 }))

// The week up to today on plan: Monday and Wednesday done, Saturday to come
const ON_PLAN = {
  planned: [plan(day(0)), plan(day(2)), plan(day(5))],
  activities: [...HISTORY, run(day(0)), run(day(2))],
}

const CASES: ReadonlyArray<{
  readonly name: string
  readonly inputs: Partial<WeekInputs>
  readonly says: ReadonlyArray<string>
}> = [
  {
    name: 'on plan, the week going',
    inputs: ON_PLAN,
    says: ['2 séances faites sur 3, 1 encore à venir.'],
  },
  {
    name: 'on plan, the week over',
    inputs: { ...ON_PLAN, activities: [...ON_PLAN.activities, run(day(5))], today: day(8) },
    says: ['Les 3 séances prévues sont faites.'],
  },
  {
    name: 'on plan, a session more than planned',
    inputs: {
      ...ON_PLAN,
      activities: [
        ...ON_PLAN.activities,
        run(day(5)),
        run(day(6), { sport: 'road_biking', load: 20 }),
      ],
      today: day(8),
    },
    says: ['Les 3 séances prévues sont faites.', 'Tu en as ajouté 1 en dehors du plan.'],
  },
  {
    name: 'one planned session, done',
    inputs: { planned: [plan(day(1))], activities: [...HISTORY, run(day(1))], today: day(7) },
    says: ['La séance prévue est faite.'],
  },
  {
    name: 'on plan, nothing of the plan done yet, sessions done beside it',
    inputs: {
      planned: [plan(day(5))],
      activities: [...HISTORY, run(day(0), { sport: 'road_biking' }), run(day(2))],
    },
    says: ['1 séance prévue d’ici dimanche.', 'Tu en as ajouté 2 en dehors du plan.'],
  },
  {
    name: 'behind, the week going',
    inputs: {
      planned: [plan(day(0)), plan(day(1)), plan(day(5))],
      activities: [...HISTORY, run(day(0))],
    },
    says: ['1 séance manquée sur 3 prévues.', 'Il en reste 1 d’ici dimanche.'],
  },
  {
    name: 'behind, the week over',
    inputs: {
      planned: [plan(day(0)), plan(day(2)), plan(day(4))],
      activities: [...HISTORY, run(day(0))],
      today: day(9),
    },
    says: ['2 séances manquées sur 3 prévues.'],
  },
  {
    name: 'ahead of the load, the longest session to come dropped, named without its date',
    inputs: {
      planned: [
        plan(day(5), { name: 'Sortie longue - sam 19/12 - Z2', minutes: 110 }),
        plan(day(6)),
      ],
      activities: [...HISTORY, run(day(0), { load: 150 }), run(day(2), { load: 150 })],
    },
    says: [
      'Ta charge est de 300, 1,7 fois ta moyenne des 4 semaines d’avant (180).',
      'Retire ou raccourcis « Sortie longue · Z2 » de samedi, 110 min.',
    ],
  },
  {
    name: 'ahead of the load, nothing left planned',
    inputs: { activities: [...HISTORY, run(day(0), { load: 300 })] },
    says: [
      'Ta charge est de 300, 1,7 fois ta moyenne des 4 semaines d’avant (180).',
      'Garde les 3 jours restants faciles.',
    ],
  },
  {
    name: 'ahead of the load, the week over',
    inputs: { activities: [...HISTORY, run(day(0), { load: 300 })], today: day(8) },
    says: ['Ta charge est de 300, 1,7 fois ta moyenne des 4 semaines d’avant (180).'],
  },
  {
    name: 'ahead of the load against the one week before the first',
    inputs: {
      first_day: day(-6),
      activities: [run(day(-6)), run(day(0), { load: 120 })],
      today: day(8),
    },
    says: ['Ta charge est de 120, 2 fois ta moyenne de la semaine d’avant (60).'],
  },
  {
    name: 'exactly 1.3 times the load is not ahead',
    inputs: {
      planned: [plan(day(0))],
      activities: [...HISTORY, run(day(0), { load: 234 })],
      today: day(8),
    },
    says: ['La séance prévue est faite.'],
  },
  {
    name: 'a week of rest',
    inputs: { nights: nights(7.5, 7), today: day(8) },
    says: ['Semaine de repos, aucune séance faite ni prévue.'],
  },
  {
    name: 'an illness',
    inputs: {
      planned: [plan(day(0)), plan(day(2)), plan(day(5))],
      activities: [...HISTORY, run(day(0))],
      statuses: [ill(day(1))],
    },
    says: ['Tu es malade depuis le 15 décembre.', '1 séance prévue attend que tu ailles mieux.'],
  },
  {
    name: 'an injury begun before the week, nothing planned',
    inputs: { statuses: [ill('2026-12-01', 'injured')] },
    says: ['Tu es blessé depuis le 1er décembre.'],
  },
  {
    name: 'an illness over by today',
    inputs: { ...ON_PLAN, statuses: [{ ...ill(day(0)), to: day(1) }] },
    says: ['2 séances faites sur 3, 1 encore à venir.', 'Tu as été malade 2 jours cette semaine.'],
  },
  {
    name: 'an illness, then an injury, both over by today',
    inputs: {
      ...ON_PLAN,
      statuses: [
        { ...ill(day(0)), to: day(0) },
        { ...ill(day(1), 'injured'), to: day(2) },
      ],
    },
    says: [
      '2 séances faites sur 3, 1 encore à venir.',
      'Tu as été malade 1 jour et blessé 2 jours cette semaine.',
    ],
  },
  {
    name: 'an illness that goes on into the week to come',
    inputs: {
      week: day(7),
      planned: [plan(day(8)), plan(day(10))],
      statuses: [ill(day(1))],
    },
    says: [
      'Tu es malade depuis le 15 décembre.',
      '2 séances prévues attendent que tu ailles mieux.',
    ],
  },
  {
    name: 'a race within ten days',
    inputs: {
      ...ON_PLAN,
      races: [{ slug: 'trail-de-noel', name: 'Trail de Noël', date: '2026-12-24' }],
    },
    says: [
      '2 séances faites sur 3, 1 encore à venir.',
      '« Trail de Noël » est dans 7 jours, garde la semaine légère.',
    ],
  },
  {
    name: 'a race eleven days away says nothing',
    inputs: { ...ON_PLAN, races: [{ slug: 'loin', name: 'Loin', date: '2026-12-28' }] },
    says: ['2 séances faites sur 3, 1 encore à venir.'],
  },
  {
    name: 'nights short all week',
    inputs: { ...ON_PLAN, nights: nights(6, 4) },
    says: [
      '2 séances faites sur 3, 1 encore à venir.',
      'Tes 4 nuits font 6 h 00 en moyenne, toutes sous 7 h.',
    ],
  },
  {
    name: 'two short nights are too few to say',
    inputs: { ...ON_PLAN, nights: nights(6, 2) },
    says: ['2 séances faites sur 3, 1 encore à venir.'],
  },
  {
    name: 'one long night among short ones',
    inputs: { ...ON_PLAN, nights: [...nights(6, 3), { day: day(3), sleep_s: 8 * 3600 }] },
    says: ['2 séances faites sur 3, 1 encore à venir.'],
  },
  {
    name: 'the first week with data',
    inputs: { first_day: day(0), activities: [run(day(0)), run(day(2))] },
    says: [
      'Rien n’était prévu sur la montre, tu as fait 2 séances.',
      'C’est ta première semaine avec des données, pas encore de moyenne pour comparer.',
    ],
  },
  {
    name: 'nothing planned, nothing done',
    inputs: {},
    says: ['Aucune séance prévue sur la montre cette semaine.'],
  },
  {
    name: 'a week to come',
    inputs: { planned: [plan(day(1)), plan(day(4))], today: day(-3) },
    says: ['2 séances prévues, 1 h 40 au total.'],
  },
  {
    name: 'a week to come with nothing planned',
    inputs: { today: day(-3) },
    says: ['Aucune séance prévue sur la montre pour cette semaine.'],
  },
  {
    name: 'no data yet',
    inputs: { first_day: null, activities: [] },
    says: ['Aucune séance ni nuit enregistrée pour cette semaine.'],
  },
  {
    name: 'a pain of 3/10 or more',
    inputs: {
      ...ON_PLAN,
      pains: [
        { label: 'mollet, côté gauche', worst: 2 },
        { label: 'tendon rotulien, côté droit', worst: 4 },
      ],
    },
    says: [
      '2 séances faites sur 3, 1 encore à venir.',
      'Ton tendon rotulien droit est à 4 sur 10.',
    ],
  },
  {
    name: 'a pain in a week gone, said in the past',
    inputs: {
      ...ON_PLAN,
      today: day(9),
      pains: [{ label: 'tendon rotulien, côté gauche', worst: 3 }],
    },
    says: ['1 séance manquée sur 3 prévues.', 'Ton tendon rotulien gauche a été à 3 sur 10.'],
  },
  {
    name: 'three sentences at most: goals and weight after the rest',
    inputs: {
      ...ON_PLAN,
      goals: goals(5, 7),
      weight: { kg_per_week: -0.34 },
    },
    says: [
      '2 séances faites sur 3, 1 encore à venir.',
      'Tu as tenu 5 actions de tes objectifs sur 7.',
      'Ton poids baisse de 0,3 kg par semaine.',
    ],
  },
  {
    name: 'no action of the goals kept yet, the week going',
    inputs: { ...ON_PLAN, goals: goals(0, 10) },
    says: ['2 séances faites sur 3, 1 encore à venir.'],
  },
  {
    name: 'no action of the goals kept, the week over',
    inputs: { ...ON_PLAN, today: day(8), goals: goals(0, 10) },
    says: ['1 séance manquée sur 3 prévues.', 'Tu as tenu 0 action de tes objectifs sur 10.'],
  },
  {
    name: 'a steady weight',
    inputs: { ...ON_PLAN, weight: { kg_per_week: 0.02 } },
    says: [
      '2 séances faites sur 3, 1 encore à venir.',
      'Ton poids est stable, moins de 0,1 kg par semaine.',
    ],
  },
]

describe('weekOf', () => {
  describe('what the week says', () => {
    test.for(CASES)('$name', ({ inputs, says }) => {
      expect(weekOf(inputsOf(inputs)).says).toStrictEqual(says)
    })

    test('never says more than three sentences, with no long dash nor a colon', () => {
      Arr.map(CASES, ({ inputs }) => {
        const { says } = weekOf(inputsOf({ ...inputs, goals: goals(1, 2) }))
        expect(says.length).toBeGreaterThan(0)
        expect(says.length).toBeLessThanOrEqual(3)
        Arr.map(says, (sentence) => expect(sentence).not.toMatch(/—|:/u))
      })
    })
  })

  test('matches each day’s planned sessions with what was done', () => {
    const strength = plan(day(3), { name: 'Renfo A', sport: 'strength_training', minutes: 40 })
    const missed = plan(day(1), { name: 'Seuil' })
    const done = plan(day(0))
    const bike = run(day(0), { sport: 'road_biking', name: 'Vélo', minutes: 90.4, km: 40.26 })
    const ran = run(day(0), { minutes: 52.6, km: 9.44, load: 71.4 })
    const week = weekOf(
      inputsOf({
        planned: [done, missed, strength],
        activities: [...HISTORY, ran, bike],
        // The morning's words end without a stop: the day's card adds it, as the home does
        decision: 'Fais la séance prévue',
        player: '/renfo/seance?id=A',
      })
    )
    expect(week.days.length).toBe(7)
    expect(week.days[0]?.sessions).toStrictEqual([
      {
        key: `planned:${done.id}`,
        state: 'done',
        name: 'Footing',
        sport: 'running',
        minutes: 53,
        km: 9.4,
        load: 71,
        activity: ran.id,
        schedule: null,
        player: null,
      },
      {
        key: `activity:${bike.id}`,
        state: 'extra',
        name: 'Vélo',
        sport: 'road_biking',
        minutes: 90,
        km: 40.3,
        load: 60,
        activity: bike.id,
        schedule: null,
        player: null,
      },
    ])
    expect(week.days[1]?.sessions[0]).toMatchObject({ state: 'missed', schedule: missed.id })
    expect(week.days[3]).toMatchObject({
      today: true,
      decision: 'Fais la séance prévue.',
      sessions: [
        { state: 'planned', schedule: strength.id, player: '/renfo/seance?id=A', minutes: 40 },
      ],
    })
    expect(Arr.map(week.days, (one) => one.decision !== null)).toStrictEqual([
      false,
      false,
      false,
      true,
      false,
      false,
      false,
    ])
  })

  test('gives a planned session the activity nearest in length, the others beside it', () => {
    const race = plan(day(0), { name: 'Semi', minutes: 105, km: 21.1 })
    const warmUp = run(day(0), { name: 'Échauffement', minutes: 12, km: 2 })
    const half = run(day(0), { name: 'Semi de Lyon', minutes: 104, km: 21.2 })
    const week = weekOf(inputsOf({ planned: [race], activities: [...HISTORY, warmUp, half] }))
    expect(week.days[0]?.sessions).toMatchObject([
      { state: 'done', name: 'Semi', activity: half.id, km: 21.2 },
      { state: 'extra', name: 'Échauffement', activity: warmUp.id },
    ])
  })

  test('gives two planned sessions of a day an activity each, or the only one to both', () => {
    const long = plan(day(0), { name: 'Sortie longue', minutes: 90 })
    const easy = plan(day(0), { name: 'Footing du soir', minutes: null })
    const evening = run(day(0), { minutes: 35 })
    const morning = run(day(0), { minutes: 88 })
    const activitiesOf = (activities: ReadonlyArray<WeekActivity>) =>
      Arr.map(
        weekOf(inputsOf({ planned: [long, easy], activities: [...HISTORY, ...activities] })).days[0]
          ?.sessions ?? [],
        (session) => session.activity
      )
    expect(activitiesOf([evening, morning])).toStrictEqual([morning.id, evening.id])
    expect(activitiesOf([morning])).toStrictEqual([morning.id, morning.id])
  })

  test('names an activity without a name by its sport', () => {
    const week = weekOf(
      inputsOf({ activities: [...HISTORY, run(day(0), { name: null, sport: 'hiking' })] })
    )
    expect(week.days[0]?.sessions[0]).toMatchObject({ state: 'extra', name: 'Rando' })
  })

  test('weighs the week against the four before, each figure with its word', () => {
    const week = weekOf(
      inputsOf({
        ...ON_PLAN,
        activities: [
          ...ON_PLAN.activities,
          run(day(1), { minutes: 120, km: 24, ascent_m: 400, load: 40 }),
        ],
        nights: [
          ...Arr.map(Arr.range(1, 28), (back) => ({ day: day(-back), sleep_s: 7.5 * 3600 })),
          ...nights(6.4, 4),
        ],
      })
    )
    expect(week.reference_weeks).toBe(4)
    expect(week.figures).toStrictEqual([
      { key: 'hours', value: 3.6667, reference: 2.5, word: 'plus que d’habitude', share: null },
      { key: 'distance', value: 42, reference: 27, word: 'plus que d’habitude', share: null },
      { key: 'load', value: 160, reference: 180, word: 'comme d’habitude', share: null },
      { key: 'ascent', value: 480, reference: 120, word: 'plus que d’habitude', share: null },
      { key: 'nights', value: 6.4, reference: 7.5, word: 'moins que d’habitude', share: null },
    ])
  })

  test('counts an ultra in the distance, like any run', () => {
    const ultra = run(day(1), { sport: 'ultra_run', minutes: 480, km: 60 })
    const week = weekOf(inputsOf({ activities: [...HISTORY, run(day(0), { km: 8 }), ultra] }))
    expect(week.figures[1]).toMatchObject({ key: 'distance', value: 68 })
  })

  test('says how far a week still going is, not that it is under its usual', () => {
    const week = weekOf(inputsOf({ activities: [...HISTORY, run(day(0))] }))
    expect(week.figures[0]).toStrictEqual({
      key: 'hours',
      value: 0.8333,
      reference: 2.5,
      word: '33 % de l’habitude',
      share: 0.8333 / 2.5,
    })
    const over = weekOf(inputsOf({ activities: [...HISTORY, run(day(0))], today: day(7) }))
    expect(over.figures[0]).toMatchObject({ word: 'moins que d’habitude', share: null })
  })

  test('reads a load no activity measured as unknown, and a week to come as to come', () => {
    const unknown = weekOf(
      inputsOf({ planned: [plan(day(0))], activities: [...HISTORY, run(day(0), { load: null })] })
    )
    expect(unknown.figures[2]).toStrictEqual({
      key: 'load',
      value: null,
      reference: 180,
      word: 'inconnue',
      share: null,
    })
    expect(unknown.says).toStrictEqual(['La séance prévue est faite.'])
    expect(weekOf(inputsOf({ first_day: null, activities: [] })).change).toBeNull()
    const future = weekOf(inputsOf({ today: day(-3) }))
    expect(Arr.map(future.figures, (figure) => [figure.value, figure.word])).toStrictEqual(
      Arr.replicate([null, 'à venir'], 5)
    )
    expect(future.change).toBeNull()
  })

  test('has no reference before the first data', () => {
    const week = weekOf(inputsOf({ first_day: day(0), activities: [run(day(0))] }))
    expect(week.reference_weeks).toBe(0)
    expect(week.figures[0]).toMatchObject({
      value: 0.8333,
      reference: null,
      word: 'sans référence',
    })
  })

  test('is empty with nothing measured nor planned, this week or before', () => {
    expect(weekOf(inputsOf({ first_day: null, activities: [] })).empty).toBe(true)
    expect(weekOf(inputsOf(ON_PLAN)).empty).toBe(false)
    expect(weekOf(inputsOf({ first_day: null, activities: [], nights: nights(7, 1) })).empty).toBe(
      false
    )
  })

  test('says its method from its own thresholds', () => {
    expect(METHOD).toContain(
      'Une charge au-delà de 1,3 fois sa moyenne monte trop vite, sous 0,8 fois elle baisse (Gabbett, 2016).'
    )
    expect(METHOD).toContain(
      'Une nuit est courte sous 7 h, le minimum conseillé aux adultes (AASM et SRS, 2015).'
    )
  })

  describe('the one thing to change next week', () => {
    test('lightens the load first', () => {
      expect(
        weekOf(inputsOf({ activities: [...HISTORY, run(day(0), { load: 300 })], today: day(8) }))
          .change
      ).toStrictEqual({
        kind: 'load',
        text: 'Allège la semaine prochaine, vise une charge vers 180.',
        why: 'Cette semaine 300, 1,7 fois ta moyenne.',
        link: 'next',
      })
    })

    test('asks for fewer sessions after two missed', () => {
      expect(
        weekOf(
          inputsOf({
            planned: [plan(day(0)), plan(day(2)), plan(day(4))],
            activities: [...HISTORY, run(day(0))],
            nights: nights(6, 5),
            today: day(9),
          })
        ).change
      ).toStrictEqual({
        kind: 'missed',
        text: 'Prévois moins de séances la semaine prochaine, et tiens-les.',
        why: '2 séances manquées sur 3.',
        link: 'next',
      })
    })

    test('asks for no fewer sessions when an illness made them missed', () => {
      const week = weekOf(
        inputsOf({
          planned: [plan(day(0)), plan(day(2)), plan(day(4))],
          activities: [...HISTORY, run(day(0))],
          statuses: [{ ...ill(day(1)), to: day(5) }],
          today: day(9),
        })
      )
      expect(week.says).toStrictEqual([
        '2 séances manquées sur 3 prévues.',
        'Tu as été malade 5 jours cette semaine.',
      ])
      expect(week.change?.kind).toBe('go_on')
    })

    test('asks for sleep when the nights are short', () => {
      expect(weekOf(inputsOf({ ...ON_PLAN, nights: nights(6.5, 4) })).change).toStrictEqual({
        kind: 'sleep',
        text: 'Couche-toi plus tôt pour viser 7 h par nuit.',
        why: 'Tes nuits font 6 h 30 en moyenne cette semaine.',
        link: 'sleep',
      })
    })

    test('tries what a goal needs once the body asks for nothing, before the strength and the meals', () => {
      const lever = {
        goal: PIANO,
        title: 'Apprendre le piano',
        fact: 'Trois fois en 28 jours, tu as manqué de temps.',
        idea: 'Essaie après le déjeuner.',
      }
      const week = {
        ...ON_PLAN,
        today: day(5),
        goals: { ...goals(3, 5), lever },
        strength: { target: 2, done: 0, days_apart: 2 },
        protein: {
          target_g: 140,
          days: Arr.map([0, 1, 2], (offset) => ({ day: day(offset), protein_g: 90 })),
        },
      }
      expect(weekOf(inputsOf(week)).change).toStrictEqual({
        kind: 'goal',
        text: 'Pour «\u00A0Apprendre le piano\u00A0», essaie après le déjeuner.',
        why: 'Trois fois en 28 jours, tu as manqué de temps.',
        link: { goal: PIANO },
      })
      expect(weekOf(inputsOf({ ...week, nights: nights(6.5, 4) })).change?.kind).toBe('sleep')
      expect(weekOf(inputsOf({ ...week, goals: goals(3, 5) })).change?.kind).toBe('strength')
    })

    test('asks for the strength sessions the days left no longer hold', () => {
      const none = { ...ON_PLAN, strength: { target: 2, done: 0, days_apart: 2 } }
      // Two of them still fit from a Thursday on, a day apart: nothing to change yet
      expect(weekOf(inputsOf({ ...none, today: day(0) })).change?.kind).toBe('go_on')
      expect(weekOf(inputsOf(none)).change?.kind).toBe('go_on')
      expect(weekOf(inputsOf({ ...none, today: day(5) })).change).toStrictEqual({
        kind: 'strength',
        text: 'Cale 2 séances de renfo la semaine prochaine.',
        why: '0 sur 2 cette semaine.',
        link: 'strength',
      })
      // Five a day apart: the Wednesday still holds them, the Thursday four
      const daily = { ...ON_PLAN, strength: { target: 5, done: 0, days_apart: 1 } }
      expect(
        Arr.map([2, 3], (at) => weekOf(inputsOf({ ...daily, today: day(at) })).change?.kind)
      ).toStrictEqual(['go_on', 'strength'])
      const planned = weekOf(
        inputsOf({
          ...ON_PLAN,
          planned: [...ON_PLAN.planned, plan(day(4), { sport: 'strength_training' })],
          activities: [...ON_PLAN.activities, run(day(1), { sport: 'strength_training' })],
          strength: { target: 2, done: 1, days_apart: 2 },
        })
      )
      expect(planned.change?.kind).toBe('go_on')
      // Logged in the app alone: the strength history counts it, the watch never saw it
      const logged = weekOf(
        inputsOf({
          ...ON_PLAN,
          planned: [...ON_PLAN.planned, plan(day(4), { sport: 'strength_training' })],
          strength: { target: 2, done: 1, days_apart: 2 },
        })
      )
      expect(logged.change?.kind).toBe('go_on')
    })

    test('asks for protein when the diary falls short of the plan', () => {
      // The day read is not over: its breakfast alone says nothing of it
      const protein = (grams: number, count: number) => ({
        target_g: 140,
        days: Arr.map(Arr.range(0, count - 1), (offset) => ({
          day: day(offset),
          protein_g: grams,
        })),
      })
      expect(weekOf(inputsOf({ ...ON_PLAN, protein: protein(110, 4) })).change).toStrictEqual({
        kind: 'protein',
        text: 'Ajoute des protéines, vise 140 g par jour.',
        why: '110 g par jour en moyenne sur 3 jours notés.',
        link: 'food',
      })
      const breakfast = [...protein(140, 3).days, { day: day(3), protein_g: 25 }]
      expect(
        weekOf(inputsOf({ ...ON_PLAN, protein: { target_g: 140, days: breakfast } })).change?.kind
      ).toBe('go_on')
      expect(weekOf(inputsOf({ ...ON_PLAN, protein: protein(130, 4) })).change?.kind).toBe('go_on')
      expect(weekOf(inputsOf({ ...ON_PLAN, protein: protein(90, 2) })).change?.kind).toBe('go_on')
    })

    test('says to go on when nothing asks for a change', () => {
      expect(weekOf(inputsOf(ON_PLAN)).change).toStrictEqual({
        kind: 'go_on',
        text: 'Rien à changer, continue sur ce rythme.',
        why: 'Aucune séance manquée, charge à 0,7 fois ta moyenne.',
        link: null,
      })
      expect(weekOf(inputsOf({ first_day: day(0), activities: [run(day(0))] })).change?.why).toBe(
        'Aucune séance manquée.'
      )
    })
  })

  test('writes how much the week did of each action with a dose, and of its times', () => {
    const figures = [
      { name: 'Jouer', amount: 100, dose: DOSE, rate: { done: 3, due: 5 } },
      { name: 'Chanter', amount: 20, dose: DOSE, rate: { done: 1, due: 2 } },
      { name: 'Lire', amount: 35, dose: { ...DOSE, unit: 'pages' }, rate: { done: 1, due: 4 } },
    ]
    expect(weekOf(inputsOf({ goals: { ...goals(5, 11), figures } })).goal_figures).toStrictEqual([
      { name: 'Jouer', value: '1 h 40', word: '3 séances sur 5' },
      { name: 'Chanter', value: '20 min', word: '1 séance sur 2' },
      { name: 'Lire', value: '35 pages', word: '1 fois sur 4' },
    ])
    expect(weekOf(inputsOf()).goal_figures).toStrictEqual([])
  })

  test('goes back to the first data and on to the last planned week', () => {
    const week = weekOf(inputsOf())
    expect([week.previous, week.next]).toStrictEqual([day(-7), null])
    const planned = weekOf(inputsOf({ last_planned: day(16) }))
    expect(planned.next).toBe(day(7))
    expect(weekOf(inputsOf({ week: day(14), last_planned: day(16) })).next).toBeNull()
    expect(weekOf(inputsOf({ week: day(-7), today: TODAY })).next).toBe(WEEK)
    expect(weekOf(inputsOf({ first_day: day(2) })).previous).toBeNull()
  })

  test('counts twelve weeks of volume, by sport, the week read the last', () => {
    const week = weekOf(
      inputsOf({
        activities: [
          ...HISTORY,
          run(day(0), { minutes: 60 }),
          run(day(1), { sport: 'gravel_cycling', minutes: 90 }),
          run(day(2), { sport: 'strength_training', minutes: 30 }),
        ],
      })
    )
    expect(week.volume.length).toBe(12)
    expect(week.volume[0]?.week).toBe(day(-77))
    expect(week.volume[11]).toStrictEqual({ week: WEEK, run_h: 1, bike_h: 1.5, other_h: 0.5 })
    expect(week.volume[10]).toStrictEqual({ week: day(-7), run_h: 2.5, bike_h: 0, other_h: 0 })
  })

  test('moves a session from today to the next week’s Sunday', () => {
    const days = weekOf(inputsOf()).move_days
    expect([days[0], days.at(-1), days.length]).toStrictEqual([TODAY, day(13), 11])
    expect(weekOf(inputsOf({ today: day(-3) })).move_days[0]).toBe(WEEK)
    expect(weekOf(inputsOf({ today: day(14) })).move_days).toStrictEqual([])
  })
})

describe('moveRefusal', () => {
  test.for([
    [{ from: day(5), to: day(9), taken: 0 }, null],
    [{ from: day(3), to: day(3), taken: 0 }, 'La séance est déjà ce jour-là.'],
    [{ from: day(1), to: day(4), taken: 0 }, 'Cette séance est passée, elle ne se déplace plus.'],
    [
      { from: day(5), to: day(2), taken: 0 },
      'Ce jour est passé. Choisis aujourd’hui ou un jour à venir.',
    ],
    [
      { from: day(5), to: day(14), taken: 0 },
      'Choisis un jour de cette semaine ou de la suivante.',
    ],
    [
      { from: day(5), to: day(6), taken: 1 },
      'Le dimanche 20 décembre a déjà une séance. Choisis un autre jour.',
    ],
  ] as const)('%o', ([move, refusal]) => {
    expect(moveRefusal({ today: TODAY, ...move })).toBe(refusal)
  })
})

describe('Monday', () => {
  test('takes a Monday only', () => {
    const is = Schema.is(Monday)
    expect([is(WEEK), is(day(1)), is('2026-02-30'), is('lundi')]).toStrictEqual([
      true,
      false,
      false,
      false,
    ])
  })
})
