import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../../caffeine/intake.ts'
import type { ChallengeSeen } from '../../goals/challenges.ts'
import type { ActionInput } from '../../goals/goal.ts'
import type { FormSeen, GoalView } from '../../goals/plans.ts'

import {
  answeredWords,
  askWords,
  challengeWords,
  comebackWords,
  formsCompared,
  markDate,
  marksSaid,
  marksWords,
  paceWords,
  variantWords,
  weeksCompared,
} from './coach-words.ts'
import { PLAY, TODAY } from './testing.ts'

// What a goal's card says of a week lost, of seven days of trying, of two forms of an action and of
// where its pace leads, word for word, on Thursday 24 December 2026

// An action of 45 minutes, and one without a dose
const TIMED = { dose: { unit: 'min', target: 45, short: 10, step: 5 } }
const PLAIN = {}

describe('why an action slipped', () => {
  test('is asked of a séance, or of whatever else the action is', () => {
    expect(askWords(TIMED)).toBe('Pourquoi as-tu sauté une séance\u00A0?')
    expect(askWords(PLAIN)).toBe('Qu’est-ce qui a bloqué ?')
  })

  test('is said back, and nothing is held against who let it go by', () => {
    expect(answeredWords('no_time')).toBe('Tu as répondu «\u00A0Pas le temps\u00A0».')
    expect(answeredWords(null)).toBe('Tu peux reprendre dès la prochaine fois.')
  })
})

const CHALLENGE = {
  id: instantOf(Date.parse('2026-12-21T07:00:00.000Z')),
  action: PLAY,
  lever: 'move_slot',
  idea: 'Essaie après le déjeuner.',
  from: '2026-12-21',
  until: '2026-12-27',
  whole: false,
  before: null,
}
const active = (extra: Partial<ChallengeSeen> = {}): ChallengeSeen => ({
  ...CHALLENGE,
  rate: { done: 3, due: 5 },
  open: 3,
  ...extra,
  state: 'active',
})
const over = (
  state: 'expired' | 'won',
  done: number,
  extra: Partial<Pick<ChallengeSeen, 'before' | 'whole'>> = {}
): ChallengeSeen => ({
  ...CHALLENGE,
  from: '2026-12-14',
  until: '2026-12-20',
  rate: { done, due: 5 },
  open: 0,
  ...extra,
  state,
  over: '2026-12-20',
})

describe('seven days of trying', () => {
  test('say how many times, of how many, and what is left of them', () => {
    expect(challengeWords(active(), TIMED, TODAY)).toStrictEqual({
      title: 'Défi en cours',
      of: 'sur 5 séances',
      dates: 'Du 21 au 27 décembre',
      left: 'Encore 3 jours',
      line: 'Essaie après le déjeuner. Encore deux séances pour tenir ton défi.',
    })
    expect(challengeWords(active({ rate: { done: 2, due: 3 } }), PLAIN, TODAY)).toMatchObject({
      of: 'sur 3 jours',
      line: 'Essaie après le déjeuner. Encore une fois pour tenir ton défi.',
    })
    // Six days after the first one, one, then the last
    expect(challengeWords(active({ from: TODAY, until: '2026-12-30' }), TIMED, TODAY).left).toBe(
      'Encore 6 jours'
    )
    expect(challengeWords(active({ until: '2026-12-25' }), TIMED, TODAY).left).toBe('Encore 1 jour')
    expect(challengeWords(active({ until: TODAY }), TIMED, TODAY).left).toBe('Dernier jour')
  })

  test('say only what is tried on their first day, until something is done of it', () => {
    const first = { from: TODAY, until: '2026-12-30', open: 7 }
    expect(challengeWords(active({ ...first, rate: { done: 0, due: 5 } }), TIMED, TODAY).line).toBe(
      'Essaie après le déjeuner.'
    )
    expect(
      challengeWords(active({ ...first, rate: { done: 1, due: 5 }, open: 6 }), TIMED, TODAY).line
    ).toBe('Essaie après le déjeuner. Encore quatre séances pour tenir ton défi.')
    // From the second day on, done or not
    expect(challengeWords(active({ rate: { done: 0, due: 3 } }), TIMED, TODAY).line).toBe(
      'Essaie après le déjeuner. Encore trois séances pour tenir ton défi.'
    )
  })

  test('say when they can no longer be held, and that the days still count', () => {
    expect(challengeWords(active({ rate: { done: 1, due: 5 }, open: 3 }), TIMED, TODAY).line).toBe(
      'Tu ne peux plus atteindre cinq séances dans ce défi. Chaque séance compte encore dans ton suivi.'
    )
    expect(challengeWords(active({ rate: { done: 0, due: 4 }, open: 3 }), PLAIN, TODAY).line).toBe(
      'Tu ne peux plus tenir quatre fois dans ce défi. Chaque fois compte encore dans ton suivi.'
    )
  })

  test('say that only the whole of it counts, when a target was brought down', () => {
    expect(challengeWords(active({ whole: true }), TIMED, TODAY).of).toBe('sur 5 séances entières')
    expect(challengeWords(active({ whole: true }), PLAIN, TODAY).of).toBe('sur 5 jours à la cible')
    const once = active({ whole: true, rate: { done: 0, due: 1 } })
    expect(challengeWords(once, TIMED, TODAY).of).toBe('sur 1 séance entière')
    // What is left and what lacked too: the short ones were held
    const lineOf = (extra: Partial<ChallengeSeen>) =>
      challengeWords(active({ whole: true, ...extra }), TIMED, TODAY).line
    expect(lineOf({})).toBe(
      'Essaie après le déjeuner. Encore deux séances entières pour tenir ton défi.'
    )
    expect(lineOf({ open: 1 })).toBe(
      'Tu ne peux plus atteindre cinq séances entières dans ce défi. Chaque séance compte encore dans ton suivi.'
    )
    const ended = over('expired', 4, { whole: true })
    expect(challengeWords(ended, TIMED, TODAY).left).toBe('Il manquait 1 séance entière')
    expect(challengeWords(ended, PLAIN, TODAY).left).toBe('Il manquait 1 jour à la cible')
  })

  test('end on their count, beside the week before when it asked as much', () => {
    expect(
      challengeWords(over('won', 5, { before: { done: 3, due: 5 } }), TIMED, TODAY)
    ).toStrictEqual({
      title: 'Défi réussi',
      of: 'sur 5 séances',
      dates: 'Du 14 au 20 décembre',
      left: 'Objectif atteint',
      line: 'Tu as tenu deux séances de plus que la semaine précédente.',
    })
    expect(
      challengeWords(over('expired', 4, { before: { done: 5, due: 5 } }), TIMED, TODAY)
    ).toMatchObject({
      title: 'Défi terminé',
      left: 'Il manquait 1 séance',
      line: 'Tu as tenu une séance de moins que la semaine précédente.',
    })
    expect(
      challengeWords(over('expired', 3, { before: { done: 3, due: 5 } }), PLAIN, TODAY)
    ).toMatchObject({
      left: 'Il manquait 2 jours',
      line: 'Tu en as tenu autant que la semaine précédente.',
    })
    // Fewer days asked for, or none to tell
    expect(
      challengeWords(over('won', 5, { before: { done: 3, due: 4 } }), TIMED, TODAY).line
    ).toBeNull()
    expect(challengeWords(over('won', 5), TIMED, TODAY).line).toBeNull()
  })

  test('are read beside the seven days before them', () => {
    expect(weeksCompared(over('expired', 4, { before: { done: 2, due: 5 } }), TODAY)).toStrictEqual(
      [
        {
          title: 'La semaine d’avant',
          note: 'Du 7 au 13 décembre',
          rate: { done: 2, due: 5 },
          said: '40 %',
        },
        {
          title: 'Pendant le défi',
          note: 'Du 14 au 20 décembre',
          rate: { done: 4, due: 5 },
          said: '80 %',
        },
      ]
    )
    expect(weeksCompared(over('expired', 4), TODAY)).toStrictEqual([])
  })
})

describe('a rhythm found again', () => {
  const found = {
    since: '2026-12-10',
    on: '2026-12-23',
    before: { done: 9, due: 20 },
  }

  test('is two weeks in a row, against the ones before the change', () => {
    const same = {
      ...found,
      weeks: [
        { done: 4, due: 5 },
        { done: 4, due: 5 },
      ] as const,
    }
    expect(comebackWords(same, [TIMED], TODAY)).toStrictEqual({
      title: 'Depuis le 10 décembre',
      line: 'Deux semaines de suite à 4 séances sur 5. Avant le changement, c’était 9 sur 20.',
    })
    const apart = {
      ...found,
      weeks: [
        { done: 4, due: 5 },
        { done: 5, due: 5 },
      ] as const,
    }
    expect(comebackWords(apart, [TIMED, PLAIN], TODAY).line).toBe(
      'Deux semaines de suite, à 4 fois sur 5 puis 5 sur 5. Avant le changement, c’était 9 sur 20.'
    )
    // As many, of fewer days: one of them ill
    const fewer = [apart.weeks[0], { done: 4, due: 4 }] as const
    expect(comebackWords({ ...found, weeks: fewer }, [TIMED], TODAY).line).toContain(
      'à 4 séances sur 5 puis 4 sur 4.'
    )
    const once = { done: 1, due: 1 }
    expect(comebackWords({ ...found, weeks: [once, once] }, [TIMED], TODAY).line).toContain(
      'à 1 séance sur 1.'
    )
  })
})

const form = (extra: Partial<FormSeen>): FormSeen => ({
  action: PLAY,
  text: 'Jouer',
  cue: 'après le café',
  per_week: 5,
  dose: { unit: 'min', target: 45, short: 10, step: 5 },
  from: '2026-11-26',
  until: null,
  share: 0.5,
  last: { from: '2026-12-10', to: '2026-12-23', rate: { done: 8, due: 10 } },
  ...extra,
})

describe('the forms of an action', () => {
  const evening = form({
    cue: 'après le dîner',
    until: '2026-11-25',
    last: { from: '2026-11-12', to: '2026-11-25', rate: { done: 4, due: 10 } },
  })

  test('are compared over their last fourteen days, up to the present one', () => {
    expect(formsCompared([evening, form({})], TODAY)).toStrictEqual([
      {
        title: 'Après le dîner',
        note: 'Du 12 au 25 novembre · 45 min',
        rate: { done: 4, due: 10 },
        said: '40 % · Aujourd’hui, +40 points',
      },
      {
        title: 'Après le café',
        note: 'Du 10 au 23 décembre · 45 min',
        rate: { done: 8, due: 10 },
        said: 'Forme actuelle · 80 %',
      },
    ])
  })

  test('say a gap as it is, under or level', () => {
    const saidOf = (done: number) =>
      formsCompared(
        [
          { ...evening, last: { from: '2026-11-12', to: '2026-11-25', rate: { done, due: 10 } } },
          form({}),
        ],
        TODAY
      )[0]?.said
    expect(saidOf(9)).toBe('90 % · Aujourd’hui, −10 points')
    expect(saidOf(8)).toBe('80 % · Pareil aujourd’hui')
  })

  test('are named by what they ask when that is what changed, by their times without a dose', () => {
    const scales = form({ text: 'Faire ses gammes', dose: null, until: '2026-11-25' })
    const [first, last] = formsCompared([scales, form({ dose: null })], TODAY)
    expect(first).toMatchObject({
      title: 'Faire ses gammes',
      note: 'Du 10 au 23 décembre · 5 fois par semaine',
    })
    expect(last?.title).toBe('Jouer')
  })

  test('say their times a week too once these changed', () => {
    const both = [form({ until: '2026-11-25' }), form({ per_week: 4 })]
    expect(Arr.map(formsCompared(both, TODAY), ({ note }) => note)).toStrictEqual([
      'Du 10 au 23 décembre · 45 min · 5 fois par semaine',
      'Du 10 au 23 décembre · 45 min · 4 fois par semaine',
    ])
  })

  test('say their short version once it changed, and their moment under other words', () => {
    const notesOf = (...forms: ReadonlyArray<FormSeen>) =>
      Arr.map(formsCompared(forms, TODAY), ({ note }) => note)
    const longer = form({ dose: { ...TIMED.dose, short: 20 }, until: '2026-11-25' })
    expect(notesOf(longer, form({}))).toStrictEqual([
      'Du 10 au 23 décembre · 45 min · version courte 20 min',
      'Du 10 au 23 décembre · 45 min · version courte 10 min',
    ])
    const noon = form({ cue: 'après le déjeuner', until: '2026-11-25' })
    const scales = { ...noon, text: 'Faire ses gammes', until: null }
    expect(notesOf(form({ until: '2026-11-11' }), noon, scales)).toStrictEqual([
      'Du 10 au 23 décembre · après le café · 45 min',
      'Du 10 au 23 décembre · après le déjeuner · 45 min',
      'Du 10 au 23 décembre · après le déjeuner · 45 min',
    ])
  })

  test('are three at most, the latest, and none while one of the two cannot be told', () => {
    const three = formsCompared([evening, evening, evening, form({})], TODAY)
    expect(three).toHaveLength(3)
    expect(formsCompared([evening, evening, form({ last: null })], TODAY)).toStrictEqual([])
    expect(formsCompared([{ ...evening, last: null }, form({})], TODAY)).toStrictEqual([])
    expect(formsCompared([], TODAY)).toStrictEqual([])
  })
})

describe('a variant of an action', () => {
  const now: ActionInput = {
    text: 'Jouer',
    cue: 'après le café',
    per_week: 5,
    check: null,
    dose: { unit: 'min', target: 45, short: 10, step: 5 },
  }
  const words = (to: Partial<ActionInput>, from: Partial<ActionInput> = {}) => {
    const { title, detail } = variantWords({ ...now, ...to }, { ...now, ...from })
    return [title, detail]
  }

  test('goes by its moment, then says what it asks', () => {
    expect(words({ cue: 'après le déjeuner' })).toStrictEqual([
      'Après le déjeuner',
      '45 min · 5 fois par semaine',
    ])
    expect(words({ per_week: 4, dose: { ...TIMED.dose, target: 35 } })).toStrictEqual([
      'Après le café',
      '35 min · 4 fois par semaine',
    ])
  })

  test('goes by its own words once they are others', () => {
    expect(words({ text: 'Faire ses gammes' })).toStrictEqual([
      'Faire ses gammes',
      'après le café · 45 min · 5 fois par semaine',
    ])
  })

  test('says whatever else changes with it', () => {
    const [, longer] = words({ dose: { ...TIMED.dose, short: 15, step: 10 } })
    expect(longer).toBe('45 min · 5 fois par semaine · version courte 15 min · pas de 10 min')
    const [, pages] = words({ dose: { ...TIMED.dose, unit: 'pages' } })
    expect(pages).toBe('45 pages · 5 fois par semaine · version courte 10 pages · pas de 5 pages')
    expect(words({ dose: null })[1]).toBe('sans durée · 5 fois par semaine')
    // Nothing of what it never had
    expect(words({ dose: null }, { dose: null })[1]).toBe('5 fois par semaine')
    const check = { metric: 'steps', at_least: 8000 } as const
    expect(words({ dose: null, check }, { dose: null })[1]).toContain(' pas')
    expect(words({ dose: null }, { dose: null, check })[1]).toBe('5 fois par semaine · à cocher')
    const less = { ...check, at_least: 6000 }
    expect(words({ dose: null, check: less }, { dose: null, check })[1]).toBe(
      '5 fois par semaine · au moins 6\u202F000 pas'
    )
  })
})

describe('the milestones', () => {
  test('are counted, reached or not', () => {
    const marks = (...done: ReadonlyArray<string | null>) => Arr.map(done, (one) => ({ done: one }))
    expect(marksWords(marks(TODAY, null, null))).toBe('1 sur 3')
    expect(marksSaid(marks())).toBe('Aucun jalon.')
    expect(marksSaid(marks(null))).toBe('0 jalon sur 1.')
    expect(marksSaid(marks(TODAY, TODAY, null))).toBe('2 jalons sur 3.')
  })

  test('have their day, with its year from a year away', () => {
    expect(markDate('2027-02-15', TODAY)).toBe('15 févr.')
    expect(markDate('2025-12-25', TODAY)).toBe('25 déc.')
    expect(markDate('2027-12-23', TODAY)).toBe('23 déc.')
    expect(markDate('2027-12-24', TODAY)).toBe('24 déc. 2027')
    expect(markDate('2025-12-24', TODAY)).toBe('24 déc. 2025')
  })
})

describe('where the pace leads', () => {
  const books: GoalView['measure'] = {
    label: 'Livres finis',
    unit: '',
    start: 0,
    target: 20,
    values: [],
    progress: null,
  }
  const paced = (
    pace: GoalView['pace'],
    measure: GoalView['measure'] = null,
    by: string | null = '2027-06-30'
  ) => paceWords({ pace, by, measure }, TODAY)

  test('in hours done until the goal’s date, or in what the dose counts', () => {
    expect(paced({ kind: 'volume', amount: 3720, unit: 'min' })).toStrictEqual({
      figure: '62 h',
      rest: 'd’ici le 30 juin.',
      source:
        'Le rythme des 28 derniers jours est prolongé jusqu’au 30 juin. La durée réelle de chaque séance compte, y compris les versions courtes. Les jours où tu étais malade ou en déplacement ne comptent pas.',
    })
    // An estimate is never said to the minute from an hour up
    expect(paced({ kind: 'volume', amount: 520, unit: 'min' })?.figure).toBe('9 h')
    expect(paced({ kind: 'volume', amount: 42.4, unit: 'min' })?.figure).toBe('42 min')
    // For a goal with a measure too, while that one leads nowhere yet
    expect(paced({ kind: 'volume', amount: 3720, unit: 'min' }, books)).toMatchObject({
      figure: '62 h',
      rest: 'd’ici le 30 juin.',
    })
    const pages = paced({ kind: 'volume', amount: 1240.6, unit: 'pages' })
    expect(pages?.figure).toBe('1\u202F241 pages')
    expect(pages?.source).toContain('La quantité réelle de chaque jour compte')
    // The year from a year away
    const far = paced({ kind: 'volume', amount: 3720, unit: 'min' }, null, '2028-06-30')
    expect(far?.rest).toBe('d’ici le 30 juin 2028.')
  })

  test('to the measure’s value on that day, never past its target', () => {
    expect(paced({ kind: 'measure', amount: 14.2, unit: '' }, books)).toStrictEqual({
      figure: '14,2',
      rest: 'livres finis le 30 juin.',
      source: 'La tendance de tes mesures est prolongée jusqu’au 30 juin.',
    })
    expect(paced({ kind: 'measure', amount: 26, unit: '' }, books)).toMatchObject({
      figure: '20',
      rest: 'livres finis avant le 30 juin.',
    })
    // An acronym keeps its capitals
    const vo2 = { ...books, label: 'VO2 max', start: 48, target: 54 }
    expect(paced({ kind: 'measure', amount: 52.4, unit: '' }, vo2)?.rest).toBe(
      'VO2 max le 30 juin.'
    )
    // Going down
    const weight = { ...books, label: 'Poids', unit: 'kg', start: 78, target: 74 }
    expect(paced({ kind: 'measure', amount: 75.5, unit: 'kg' }, weight)).toMatchObject({
      figure: '75,5 kg',
      rest: 'le 30 juin.',
    })
    expect(paced({ kind: 'measure', amount: 71, unit: 'kg' }, weight)).toMatchObject({
      figure: '74 kg',
      rest: 'avant le 30 juin.',
    })
  })

  test('nowhere without a pace, or without a date', () => {
    expect(paced(null)).toBeNull()
    expect(paced({ kind: 'volume', amount: 60, unit: 'min' }, null, null)).toBeNull()
  })
})
