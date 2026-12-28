import { Array as Arr, Result, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { quoted } from '../format.ts'
import { PIANO } from '../goals/testing.ts'
import { SlugSchema } from '../races/slug.ts'

import {
  nextSpan,
  savedSeason,
  seasonProblem,
  SeasonEditJson,
  SeasonsJson,
  seasonsOn,
  timeOf,
  withoutSeason,
} from './season.ts'
import type { BossRef, Choices, Season, SeasonEdit } from './season.ts'

// « Cap sur l’hiver », from Monday the 2nd of November 2026 to Sunday the 24th of January 2027, and its
// neighbours

const idOf = (at: string) => instantOf(Date.parse(at))
const WINTER: Season = {
  id: idOf('2026-10-30T18:00:00Z'),
  name: 'Cap sur l’hiver',
  from: '2026-11-02',
  to: '2027-01-24',
  focus_goals: [],
  bosses: [],
  note: null,
  review: null,
}
const LAKE: Season = {
  ...WINTER,
  id: idOf('2026-12-01T18:00:00Z'),
  name: 'Retour au lac',
  from: '2027-01-25',
  to: '2027-04-18',
}
const TRAILS: Season = {
  ...WINTER,
  id: idOf('2026-12-02T18:00:00Z'),
  name: 'Sur les sentiers',
  from: '2027-04-19',
  to: '2027-07-11',
}
const SUMMER: Season = {
  ...WINTER,
  id: idOf('2026-06-01T18:00:00Z'),
  name: 'Un été dehors',
  from: '2026-06-01',
  to: '2026-08-23',
}

const QUAYS: BossRef = { kind: 'race', slug: SlugSchema.make('quais-2027') }
const STUDY = idOf('2026-10-06T08:00:00Z')
const YIELD: BossRef = { kind: 'milestone', goal: PIANO, milestone: STUDY }
const NAMED = { name: 'Une étude', day: '2027-01-10', until: null }

const CHOICES: Choices = {
  goals: [{ ref: PIANO, name: 'Apprendre le piano', until: null }],
  races: [{ ref: QUAYS, name: '10 km des quais', day: '2027-01-03', until: '2027-01-03' }],
  milestones: [{ ref: YIELD, ...NAMED }],
}
const AT = Date.parse('2026-12-26T11:00:00Z')

const saved = (
  edit: SeasonEdit,
  {
    on = [WINTER],
    id = null,
    choices = CHOICES,
    at = AT,
  }: {
    readonly on?: ReadonlyArray<Season> | null
    readonly id?: Season['id'] | null
    readonly choices?: Choices
    readonly at?: number
  } = {}
) => savedSeason(on, id, edit, choices, at)
const said = (result: ReturnType<typeof saved>) =>
  Result.match(result, { onFailure: (words) => words, onSuccess: ({ answer }) => answer })
const names = (seasons: ReadonlyArray<Season>) => Arr.map(seasons, ({ name }) => name)

describe('what is wrong with a season as it is typed', () => {
  const problem = (draft: Partial<Season>, others: ReadonlyArray<Season> = []) => {
    const found = seasonProblem(
      { name: 'Une saison', from: '2026-11-02', to: '2027-01-24', ...draft },
      others
    )
    return found === null ? null : [found.field, found.words]
  }
  const DATES = 'Choisis les deux dates de la saison.'
  const ORDER = 'La fin doit être après le début de la saison.'
  const LENGTH = 'Ta saison doit durer de 4 à 16 semaines, soit de 28 à 112 jours.'

  test('one thing at a time, in the order of the form', () => {
    expect(problem({})).toBeNull()
    expect(problem({ name: ' ', from: '', to: '' })).toStrictEqual([
      'name',
      'Donne un nom à ta saison.',
    ])
    expect(problem({ from: '', to: '' })).toStrictEqual(['from', DATES])
    expect(problem({ to: '' })).toStrictEqual(['to', DATES])
    // Neither a day of the calendar nor one of our years
    expect(problem({ from: '2026-02-30' })).toStrictEqual(['from', DATES])
    expect(problem({ to: '12027-01-24' })).toStrictEqual(['to', DATES])
    expect(problem({ to: '2026-11-01' })).toStrictEqual(['to', ORDER])
    expect(problem({ to: '2026-11-02' })).toStrictEqual(['to', ORDER])
  })

  test('four weeks at least, sixteen at most', () => {
    expect(problem({ to: '2026-11-28' })).toStrictEqual(['to', LENGTH])
    expect(problem({ to: '2026-11-29' })).toBeNull()
    expect(problem({ to: '2027-02-21' })).toBeNull()
    expect(problem({ to: '2027-02-22' })).toStrictEqual(['to', LENGTH])
  })

  test('never a day of another, on either side of it', () => {
    const lasting = (from: string, to: string) => problem({ from, to }, [SUMMER, WINTER])
    const overlap = [
      'from',
      `Ces dates chevauchent ${quoted(WINTER.name)} (2 nov. 2026 au 24 janv. 2027). Choisis une autre période.`,
    ]
    expect(lasting('2027-01-25', '2027-04-18')).toBeNull()
    expect(lasting('2027-01-24', '2027-04-18')).toStrictEqual(overlap)
    expect(lasting('2026-10-04', '2026-11-01')).toBeNull()
    expect(lasting('2026-10-05', '2026-11-02')).toStrictEqual(overlap)
    // Inside it, and around it
    expect(lasting('2026-11-30', '2026-12-31')).toStrictEqual(overlap)
    expect(lasting('2026-10-20', '2027-02-01')).toStrictEqual(overlap)
  })
})

describe('a season saved', () => {
  const lake = { name: 'Retour au lac', from: '2027-01-25', to: '2027-04-18' }

  test('is among the others by date, new or put right', () => {
    const first = Result.getOrThrow(saved(lake, { on: null }))
    expect(first).toStrictEqual({
      next: [first.answer],
      answer: {
        ...lake,
        id: '2026-12-26T11:00:00.000Z',
        focus_goals: [],
        bosses: [],
        note: null,
        review: null,
      },
    })
    const summer = { name: 'Avant', from: '2026-09-01', to: '2026-10-31' }
    expect(names(Result.getOrThrow(saved(summer, { on: [SUMMER, WINTER] })).next)).toStrictEqual([
      'Un été dehors',
      'Avant',
      'Cap sur l’hiver',
    ])
    const later = { from: '2027-07-12', to: '2027-09-12' }
    const { next } = Result.getOrThrow(saved(later, { on: [WINTER, LAKE, TRAILS], id: LAKE.id }))
    expect(names(next)).toStrictEqual(['Cap sur l’hiver', 'Sur les sentiers', 'Retour au lac'])
    expect(Schema.is(SeasonsJson)(next)).toBe(true)
  })

  test('has an id of its own, two at the same instant too', () => {
    const on = [{ ...WINTER, id: idOf('2026-12-26T11:00:00.000Z') }]
    expect(said(saved(lake, { on }))).toMatchObject({ id: '2026-12-26T11:00:00.001Z' })
  })

  test('says what it lacks, and what is wrong with it', () => {
    expect(said(saved({}))).toBe('Donne un nom à ta saison.')
    expect(said(saved({ name: 'Sans dates' }))).toBe('Choisis les deux dates de la saison.')
    expect(said(saved({ ...lake, from: WINTER.to }))).toMatch(/^Ces dates chevauchent/u)
    expect(said(saved({ name: 'Ailleurs' }, { id: LAKE.id }))).toBe('Cette saison n’existe plus.')
    expect(said(saved({ name: 'Ailleurs' }, { on: null, id: LAKE.id }))).toBe(
      'Cette saison n’existe plus.'
    )
  })

  test('changes what is said alone, and does not overlap itself', () => {
    const written = {
      ...WINTER,
      focus_goals: [PIANO],
      bosses: [QUAYS],
      note: 'Courir léger',
      review: { written_on: '2027-01-25', summary: 'Tenue.' },
    }
    const put = (edit: SeasonEdit) => said(saved(edit, { on: [written], id: WINTER.id }))
    expect(put({ to: '2027-01-31' })).toStrictEqual({ ...written, to: '2027-01-31' })
    expect(put({ note: null, bosses: [] })).toStrictEqual({ ...written, note: null, bosses: [] })
    expect(put({})).toStrictEqual(written)
  })

  test('takes a review once its last day is over, dated of the day', () => {
    const review = (at: string, edit: SeasonEdit = {}) =>
      said(saved({ review: 'Tenue.', ...edit }, { id: WINTER.id, at: Date.parse(at) }))
    const early = 'Le bilan s’écrit une fois la saison terminée.'
    expect(review('2027-01-24T22:30:00Z')).toBe(early)
    // Midnight is gone in Paris
    expect(review('2027-01-24T23:30:00Z')).toStrictEqual({
      ...WINTER,
      review: { written_on: '2027-01-25', summary: 'Tenue.' },
    })
    expect(review('2027-01-26T10:00:00Z', { to: '2027-01-31' })).toBe(early)
  })
})

describe('what a season may take', () => {
  const taking = (edit: SeasonEdit, choices: Partial<Choices> = {}, had: Partial<Season> = {}) =>
    said(
      saved(edit, {
        on: [{ ...WINTER, ...had }],
        id: WINTER.id,
        choices: { ...CHOICES, ...choices },
      })
    )
  const GOAL_GONE = 'Un des objectifs choisis n’est plus disponible.'
  const BOSS_GONE = 'Un des boss choisis n’est plus disponible.'
  const milestone = (until: string | null, day: string | null = NAMED.day) => ({
    milestones: [{ ref: YIELD, ...NAMED, until, day }],
  })

  test('is what is there, open on its first day', () => {
    const all = { focus_goals: [PIANO], bosses: [QUAYS, YIELD] }
    expect(taking(all)).toStrictEqual({ ...WINTER, ...all })
    expect(taking({ bosses: [YIELD] }, milestone('2026-11-02'))).toMatchObject({ bosses: [YIELD] })
    expect(taking({ bosses: [YIELD] }, milestone('2026-10-15'))).toBe(
      `${quoted(NAMED.name)} était terminé avant le début de la saison. Retire ce choix ou avance le début.`
    )
    const closed = { goals: [{ ref: PIANO, name: 'Le piano', until: '2026-08-10' }] }
    expect(taking({ focus_goals: [PIANO] }, closed)).toContain(
      `${quoted('Le piano')} était terminé`
    )
    // By the first day it is given, not the one on file
    const october = { ...milestone('2026-10-15'), ...closed }
    const both = { focus_goals: [PIANO], bosses: [YIELD] }
    expect(taking({ ...both, from: '2026-08-10', to: '2026-10-31' }, october)).toMatchObject(both)
    expect(taking({ bosses: [YIELD] }, milestone(null, null))).toBe(BOSS_GONE)
    expect(taking({ focus_goals: [idOf('2026-01-01T00:00:00Z')] })).toBe(GOAL_GONE)
    expect(taking({ bosses: [{ ...QUAYS, slug: SlugSchema.make('ailleurs-2027') }] })).toBe(
      BOSS_GONE
    )
  })

  test('nothing of a part that is off, and what it had stays', () => {
    const off: Choices = { goals: null, races: null, milestones: null }
    expect(taking({ focus_goals: [PIANO] }, off)).toBe(GOAL_GONE)
    expect(taking({ bosses: [QUAYS] }, off)).toBe(BOSS_GONE)
    const had = { focus_goals: [PIANO], bosses: [QUAYS, YIELD] }
    expect(taking({ ...had, name: 'Un hiver' }, off, had)).toMatchObject({
      ...had,
      name: 'Un hiver',
    })
    // Without its date, or reached since: it stays, and nothing else comes with it
    expect(taking({ note: 'Doux' }, milestone(null, null), had)).toMatchObject(had)
    expect(taking({ bosses: [YIELD, QUAYS] }, milestone('2026-10-15'), had)).toMatchObject({
      bosses: [YIELD, QUAYS],
    })
    expect(
      taking({ bosses: [YIELD, QUAYS] }, milestone('2026-10-15'), { bosses: [QUAYS] })
    ).toContain(quoted(NAMED.name))
  })

  test('two goals and six tests at most, each once', () => {
    const accepts = (edit: unknown) => Schema.is(SeasonEditJson)(edit)
    const races = (count: number) =>
      Arr.makeBy(count, (nth) => ({ kind: 'race', slug: `course-${nth}` }))
    expect(accepts({ bosses: races(6) })).toBe(true)
    expect(accepts({ bosses: races(7) })).toBe(false)
    expect(accepts({ bosses: [QUAYS, { ...QUAYS }] })).toBe(false)
    expect(accepts({ focus_goals: [PIANO, WINTER.id] })).toBe(true)
    expect(accepts({ focus_goals: [PIANO, PIANO] })).toBe(false)
    expect(accepts({ focus_goals: [PIANO, WINTER.id, LAKE.id] })).toBe(false)
    expect(accepts({ review: '' })).toBe(false)
    expect(accepts({})).toBe(true)
  })
})

describe('a season taken away', () => {
  test('is gone, the others as they were', () => {
    expect(withoutSeason([WINTER, LAKE], WINTER.id)).toStrictEqual(
      Result.succeed({ next: [LAKE], answer: WINTER })
    )
    expect(withoutSeason([LAKE], WINTER.id)).toStrictEqual(
      Result.fail('Cette saison n’existe plus.')
    )
    expect(withoutSeason(null, WINTER.id)).toStrictEqual(Result.fail('Cette saison n’existe plus.'))
  })
})

describe('the file', () => {
  const reads = Schema.is(SeasonsJson)

  test('is in the order of the dates, without two seasons at once', () => {
    expect(reads([])).toBe(true)
    expect(reads([WINTER, LAKE, TRAILS])).toBe(true)
    expect(reads([LAKE, WINTER])).toBe(false)
    expect(reads([WINTER, { ...LAKE, from: WINTER.to }])).toBe(false)
    expect(reads([{ ...WINTER, to: '2026-11-01' }])).toBe(false)
  })
})

describe('the season at the head', () => {
  const on = (seasons: ReadonlyArray<Season>, today = '2026-12-26') => {
    const { head, ahead, past } = seasonsOn(seasons, today)
    return [head?.name, names(ahead), names(past)]
  }

  test('is the one under way, else the next, else the last one over', () => {
    expect(on([SUMMER, WINTER, LAKE, TRAILS])).toStrictEqual([
      'Cap sur l’hiver',
      ['Retour au lac', 'Sur les sentiers'],
      ['Un été dehors'],
    ])
    expect(on([SUMMER, LAKE, TRAILS])).toStrictEqual([
      'Retour au lac',
      ['Sur les sentiers'],
      ['Un été dehors'],
    ])
    expect(on([SUMMER, WINTER], '2027-01-25')).toStrictEqual([
      'Cap sur l’hiver',
      [],
      ['Un été dehors'],
    ])
    expect(on([])).toStrictEqual([undefined, [], []])
  })

  test('from its first day to its last, both in', () => {
    const headOn = (today: string) => on([SUMMER, WINTER, LAKE], today)[0]
    expect(headOn('2026-11-01')).toBe('Cap sur l’hiver')
    expect(headOn('2027-01-24')).toBe('Cap sur l’hiver')
    expect(headOn('2027-01-25')).toBe('Retour au lac')
    expect(on([SUMMER, WINTER], '2027-03-01')[2]).toStrictEqual(['Un été dehors'])
  })
})

describe('where a season stands', () => {
  const at = (today: string) => timeOf(WINTER, today)

  test('its week and the days left, before it, in it and after it', () => {
    expect(at('2026-11-01')).toStrictEqual({ weeks: 12, state: 'ahead', in_days: 1 })
    expect(at('2026-11-02')).toStrictEqual({ weeks: 12, state: 'active', week: 1, left: 83 })
    expect(at('2026-11-08')).toMatchObject({ week: 1 })
    expect(at('2026-11-09')).toMatchObject({ week: 2 })
    expect(at('2026-12-26')).toStrictEqual({ weeks: 12, state: 'active', week: 8, left: 29 })
    expect(at('2027-01-24')).toStrictEqual({ weeks: 12, state: 'active', week: 12, left: 0 })
    expect(at('2027-01-25')).toStrictEqual({ weeks: 12, state: 'over' })
  })

  test('counts a week begun as one', () => {
    const thirty = { from: '2026-11-02', to: '2026-12-01' }
    expect(timeOf(thirty, '2026-12-01')).toStrictEqual({
      weeks: 5,
      state: 'active',
      week: 5,
      left: 0,
    })
  })
})

describe('the dates a new season starts from', () => {
  test('are the twelve weeks after the last one, from today at the earliest', () => {
    expect(nextSpan([WINTER, LAKE], '2026-12-26')).toStrictEqual({
      from: '2027-04-19',
      to: '2027-07-11',
    })
    expect(nextSpan([SUMMER], '2026-12-26')).toStrictEqual({ from: '2026-12-26', to: '2027-03-19' })
    expect(nextSpan([], '2026-12-26')).toStrictEqual({ from: '2026-12-26', to: '2027-03-19' })
  })
})
