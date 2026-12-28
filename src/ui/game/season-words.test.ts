import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import type { BossSeen } from '../../game/bosses.ts'
import type { GoalHeld, SeasonRecord, SeasonReport } from '../../game/season-report.ts'
import type { SeasonsView } from '../../game/seasons.ts'

import {
  aboutWords,
  badgeOf,
  bossesTitle,
  bossLine,
  bossName,
  changesWords,
  focusWords,
  fullRange,
  heldLabel,
  howWords,
  lengthSaid,
  moreRecords,
  moreSeasons,
  pointsWords,
  outcomeWords,
  prepWords,
  rangeWords,
  recordLines,
  resultLine,
  reviewLead,
  SAID,
  seasonLead,
  tagWords,
  timeWords,
} from './season-words.ts'
import {
  BOOK,
  CHAPTER,
  GONE,
  HELD,
  QUAYS,
  RAN,
  RECORDS,
  REPORT,
  SEASONS,
  SUMMER,
  TODAY,
  UNDER_WAY,
  WINTER,
  WOODS,
} from './testing-seasons.ts'

const LATER = '2027-01-25'
const over = { weeks: 12, state: 'over' } as const

describe('the page’s sentence', () => {
  const lead = (head: SeasonsView['head'], today = TODAY) =>
    seasonLead({ ...SEASONS, head, today }, null)
  const withTests = (...bosses: ReadonlyArray<BossSeen>) => lead({ ...UNDER_WAY, bosses })

  test('without a season is another’s, or says that the last one is gone', () => {
    expect(lead(null)).toBeNull()
    expect(seasonLead({ ...SEASONS, head: null }, 'created')).toBeNull()
    expect(seasonLead({ ...SEASONS, head: null }, 'deleted')).toBe('La saison a été supprimée.')
  })

  test('of one that is over says when, then that its review can be read', () => {
    const head = { ...UNDER_WAY, time: over }
    expect(lead(head, LATER)).toBe('Ta saison s’est terminée le 24 janvier.')
    // From a year away, its year too
    expect(lead(head, '2028-01-24')).toBe('Ta saison s’est terminée le 24 janvier 2027.')
    const season = { ...WINTER, review: SUMMER.review }
    expect(lead({ ...head, season }, LATER)).toBe('Tu peux relire le bilan de ta dernière saison.')
    // What was done is said above it, not here
    expect(seasonLead({ ...SEASONS, head, today: LATER }, 'deleted')).toBe(
      'Ta saison s’est terminée le 24 janvier.'
    )
  })

  test('of one to come says when it starts', () => {
    const time = { weeks: 12, state: 'ahead', in_days: 1 } as const
    expect(lead({ ...UNDER_WAY, time }, '2026-11-01')).toBe(
      'Ta prochaine saison commence le 2 novembre.'
    )
  })

  test('under way is its next dated test', () => {
    expect(withTests(CHAPTER, WOODS, QUAYS, BOOK)).toBe(
      'Ton prochain rendez-vous est dans 8 jours.'
    )
    expect(withTests({ ...QUAYS, in_days: 1 })).toBe('Ton prochain rendez-vous est demain.')
    expect(withTests({ ...QUAYS, in_days: 0 })).toBe(
      'Ta course «\u00A010 km des quais\u00A0» a lieu aujourd’hui.'
    )
    expect(withTests({ ...BOOK, in_days: 0 })).toBe(
      'Ton jalon «\u00A0Finir le deuxième livre\u00A0» est prévu aujourd’hui.'
    )
  })

  test('with none left to come is a race won today, else its pace', () => {
    const won = { ...QUAYS, state: 'defeated', on: TODAY, time_s: 2978 } as const
    const calm = 'Tu avances à ton rythme cette saison.'
    expect(withTests(CHAPTER, won)).toBe(
      'Tu as terminé la course «\u00A010 km des quais\u00A0» aujourd’hui.'
    )
    expect(withTests({ ...won, on: '2026-12-25' })).toBe(calm)
    expect(withTests({ ...CHAPTER, on: TODAY })).toBe(calm)
    expect(withTests()).toBe(calm)
    // One without a date is no appointment, and hides no race won today
    const undated = { ...BOOK, day: null, in_days: null }
    expect(withTests(undated)).toBe(calm)
    expect(withTests(won, undated)).toBe(
      'Tu as terminé la course «\u00A010 km des quais\u00A0» aujourd’hui.'
    )
    expect(withTests(won, BOOK)).toBe('Ton prochain rendez-vous est dans 15 jours.')
  })

  test('is not what was done, said on its own', () => {
    expect(SAID).toStrictEqual({
      created: 'La saison a été créée.',
      changed: 'La saison a été modifiée.',
      deleted: 'La saison a été supprimée.',
    })
  })
})

describe('the review’s sentence', () => {
  const lead = (some: Partial<SeasonReport>) => reviewLead({ ...REPORT, ...some }, LATER)
  const kept = (goal: GoalHeld, done: number, unit = goal.unit) => ({
    ...goal,
    unit,
    rate: { ...goal.rate, done },
  })
  const allWon = [CHAPTER, CHAPTER, CHAPTER, CHAPTER]
  const [record] = RECORDS

  test('counts the tests won and the records, once a goal was held', () => {
    expect(lead({})).toBe(
      'Tu as terminé ta saison avec trois boss vaincus et trois records personnels.'
    )
    expect(record === undefined ? '' : lead({ bosses: [CHAPTER], records: [record] })).toBe(
      'Tu as terminé ta saison avec un boss vaincu et un record personnel.'
    )
  })

  test('without a record names the first goal held', () => {
    const records = { records: [] }
    expect(lead(records)).toBe(
      'Tu as vaincu trois boss sur quatre et tenu 48 séances pour «\u00A0Lire vingt livres\u00A0».'
    )
    expect(lead({ ...records, held: [kept(HELD, 0), kept(RAN, 1)] })).toBe(
      'Tu as vaincu trois boss sur quatre et tenu 1 séance pour «\u00A0Courir 10 km\u00A0».'
    )
    expect(lead({ ...records, bosses: allWon })).toBe(
      'Tu as vaincu les quatre boss de ta saison et tenu 48 séances pour «\u00A0Lire vingt livres\u00A0».'
    )
    expect(lead({ ...records, bosses: [CHAPTER, WOODS] })).toBe(
      'Tu as vaincu un boss sur deux et tenu 48 séances pour «\u00A0Lire vingt livres\u00A0».'
    )
  })

  test('without a goal held is the tests won, records or not', () => {
    const none = { held: [kept(HELD, 0)] }
    expect(lead(none)).toBe('Tu as vaincu trois des quatre boss de ta saison.')
    expect(lead({ held: [], bosses: [CHAPTER, WOODS, GONE, GONE] })).toBe(
      'Tu as vaincu un des quatre boss de ta saison.'
    )
    expect(lead({ ...none, bosses: allWon })).toBe('Tu as vaincu les quatre boss de ta saison.')
    expect(lead({ ...none, bosses: [CHAPTER] })).toBe('Tu as vaincu le boss de ta saison.')
  })

  test('without a test won is what was held, each in its unit', () => {
    const lost = { bosses: [WOODS] }
    expect(lead({ ...lost, held: [HELD, RAN] })).toBe(
      'Tu as tenu 48 séances pour «\u00A0Lire vingt livres\u00A0» et 30 pour «\u00A0Courir 10 km\u00A0».'
    )
    expect(lead({ ...lost, held: [HELD, kept(RAN, 30, 'days')] })).toBe(
      'Tu as tenu 48 séances pour «\u00A0Lire vingt livres\u00A0» et 30 jours pour «\u00A0Courir 10 km\u00A0».'
    )
    expect(lead({ ...lost, held: [HELD, kept(RAN, 0)] })).toBe(
      'Tu as tenu 48 séances sur 60 pour «\u00A0Lire vingt livres\u00A0».'
    )
    expect(lead({ bosses: [], held: [kept(HELD, 1, 'times')] })).toBe(
      'Tu as tenu 1 fois sur 60 pour «\u00A0Lire vingt livres\u00A0».'
    )
  })

  test('is the records alone, or asks what stays', () => {
    const none = { held: [], bosses: [WOODS] }
    const line = 'Ta saison s’est terminée le 24 janvier. Que veux-tu en retenir ?'
    expect(lead(none)).toBe('Tu as battu trois records personnels cette saison.')
    expect(lead({ ...none, records: [...RECORDS, ...RECORDS, ...RECORDS, ...RECORDS] })).toBe(
      'Tu as battu 12 records personnels cette saison.'
    )
    expect(record === undefined ? '' : lead({ ...none, records: [record] })).toBe(
      'Tu as battu un record personnel cette saison.'
    )
    expect(lead({ ...none, records: [] })).toBe(line)
  })
})

describe('a season’s dates', () => {
  test('are said with both years over two, and once within one', () => {
    expect(rangeWords(WINTER, TODAY)).toBe('Du 2 nov. 2026 au 24 janv. 2027')
    const spring = { from: '2027-01-05', to: '2027-03-28' }
    expect(rangeWords(spring, '2027-01-05')).toBe('Du 5 janvier au 28 mars')
    expect(rangeWords(spring, TODAY)).toBe('Du 5 janvier au 28 mars 2027')
    expect(rangeWords({ from: '2027-01-01', to: '2027-01-31' }, '2027-01-05')).toBe(
      'Du 1er au 31 janvier'
    )
    expect(fullRange(spring)).toBe('Du 5 janv. 2027 au 28 mars 2027')
  })

  test('give its length, or what it may be', () => {
    expect(lengthSaid(WINTER)).toBe('12 semaines · 84 jours')
    expect(lengthSaid({ from: '2026-11-02', to: '2027-01-27' })).toBe(
      '12 semaines et 3 jours · 87 jours'
    )
    expect(lengthSaid({ from: '2026-11-02', to: '2026-11-09' })).toBe(
      '1 semaine et 1 jour · 8 jours'
    )
    expect(lengthSaid({ from: '2026-11-02', to: '2026-11-05' })).toBe('4 jours')
    const any = 'De 4 à 16 semaines'
    expect(lengthSaid({ from: '', to: '2027-01-24' })).toBe(any)
    expect(lengthSaid({ from: '2026-11-02', to: '' })).toBe(any)
    expect(lengthSaid({ from: '2026-11-02', to: '2026-11-02' })).toBe(any)
  })

  test('say where it stands', () => {
    const active = { weeks: 12, state: 'active', week: 8 } as const
    expect(timeWords({ ...active, left: 29 })).toStrictEqual({
      before: 'Semaine ',
      figure: '8',
      after: ' sur 12',
      left: '29 jours restants',
    })
    expect(timeWords({ ...active, left: 1 }).left).toBe('1 jour restant')
    expect(timeWords({ ...active, left: 0 }).left).toBe('Dernier jour')
    expect(timeWords({ weeks: 12, state: 'ahead', in_days: 16 })).toStrictEqual({
      before: 'Début dans ',
      figure: '16',
      after: ' jours',
      left: null,
    })
    expect(timeWords({ weeks: 12, state: 'ahead', in_days: 1 }).after).toBe(' jour')
    expect(timeWords(over)).toStrictEqual({
      before: '',
      figure: '12',
      after: ' semaines',
      left: null,
    })
  })

  test('are on the card of a goal, whole to a screen reader', () => {
    expect(tagWords({ name: 'Cap sur l’hiver', week: 8, weeks: 12, goals: [] })).toStrictEqual({
      shown: 'Cap sur l’hiver · Sem. 8 sur 12',
      said: 'Cap sur l’hiver, semaine 8 sur 12',
    })
  })
})

describe('a test', () => {
  test('is named, dated and about something', () => {
    expect(bossName(QUAYS)).toBe('10 km des quais')
    expect(bossLine(QUAYS, TODAY)).toBe('Course · 3 janvier')
    expect(bossLine(BOOK, TODAY)).toBe('Jalon · 10 janvier')
    expect(bossLine({ ...BOOK, day: null, in_days: null }, TODAY)).toBe('Jalon')
    expect(aboutWords(QUAYS.of)).toBe('10 km')
    expect(aboutWords({ kind: 'race', km: 21.1 })).toBe('21,1 km')
    expect(aboutWords(BOOK.of)).toBe('Lire vingt livres')
  })

  test('that is gone says which it was', () => {
    expect(bossName(GONE)).toBe('Course indisponible')
    expect(bossName({ ref: BOOK.ref, state: 'missing' })).toBe('Jalon indisponible')
    expect(bossLine(GONE, TODAY)).toBeNull()
  })

  test('has a badge, but for a milestone still to win without a date', () => {
    expect(badgeOf({ ...QUAYS, in_days: 0 })?.words).toBe('Aujourd’hui')
    expect(badgeOf({ ...QUAYS, in_days: 1 })?.words).toStrictEqual({ shown: 'J-1', said: 'Demain' })
    expect(badgeOf(QUAYS)).toStrictEqual({
      icon: 'calendar-days',
      words: { shown: 'J-8', said: 'Dans 8 jours' },
    })
    expect(badgeOf(CHAPTER)).toStrictEqual({ icon: 'circle-check', words: 'Vaincu' })
    expect(badgeOf(WOODS)).toStrictEqual({ icon: 'minus', words: 'Manqué' })
    expect(badgeOf(GONE)).toStrictEqual({ icon: 'circle-help', words: 'Introuvable' })
    expect(badgeOf({ ...BOOK, day: null, in_days: null })).toBeNull()
  })

  test('says what came of it', () => {
    const won = { ...QUAYS, state: 'defeated', on: '2027-01-03', time_s: 2978 } as const
    const said = (boss: BossSeen) => outcomeWords(boss, TODAY)
    expect(said(won)).toBe('Ta montre a enregistré la sortie le 3 janvier.')
    expect(said(CHAPTER)).toBe('Tu as validé ce jalon le 20 novembre.')
    const early = (on: string, day: string | null) => said({ ...CHAPTER, on, day })
    expect(early('2026-12-26', '2026-12-30')).toBe(
      'Tu as validé ce jalon le 26 décembre, quatre jours en avance.'
    )
    expect(early('2026-12-26', '2026-12-27')).toBe(
      'Tu as validé ce jalon le 26 décembre, un jour en avance.'
    )
    expect(early('2026-12-26', '2027-01-21')).toBe(
      'Tu as validé ce jalon le 26 décembre, 26 jours en avance.'
    )
    expect(early('2026-12-26', '2026-12-20')).toBe('Tu as validé ce jalon le 26 décembre.')
    expect(early('2026-12-26', null)).toBe('Tu as validé ce jalon le 26 décembre.')
    expect(said(WOODS)).toBe('La date est passée sans résultat enregistré.')
    expect(said({ ...BOOK, state: 'missed' })).toBe('La date est passée sans validation du jalon.')
    expect(said(GONE)).toBe(
      'La course liée est introuvable. Tu peux modifier la saison pour choisir une autre course.'
    )
    expect(said({ ref: BOOK.ref, state: 'missing' })).toBe(
      'Le jalon lié est introuvable. Tu peux modifier la saison pour choisir un autre jalon.'
    )
    expect(said(QUAYS)).toBeNull()
  })

  test('on the review has its day, and the time of a race', () => {
    const won = { ...QUAYS, state: 'defeated', on: '2027-01-03', time_s: 2978 } as const
    expect(resultLine(won, LATER)).toBe('3 janvier · 49 min 38')
    expect(resultLine({ ...won, time_s: 6730 }, LATER)).toBe('3 janvier · 1 h 52 min 10')
    expect(resultLine({ ...won, time_s: 3605 }, LATER)).toBe('3 janvier · 1 h 00 min 05')
    expect(resultLine({ ...won, time_s: 2999.5 }, LATER)).toBe('3 janvier · 50 min 00')
    expect(resultLine({ ...won, time_s: 3599.6 }, LATER)).toBe('3 janvier · 1 h 00 min 00')
    expect(resultLine({ ...won, time_s: null }, LATER)).toBe('3 janvier')
    expect(resultLine(CHAPTER, LATER)).toBe('20 novembre')
    expect(resultLine(WOODS, LATER)).toBe('6 décembre')
    expect(resultLine({ ...CHAPTER, day: null }, LATER)).toBeNull()
    expect(resultLine(GONE, LATER)).toBeNull()
  })
})

describe('a preparation', () => {
  test('is out of what is asked, while more is', () => {
    expect(prepWords({ unit: 'runs', done: 18, asked: 21 })).toBe('18 sur 21 sorties')
    expect(prepWords({ unit: 'runs', done: 0, asked: 1 })).toBe('0 sur 1 sortie')
    expect(prepWords({ unit: 'runs', done: 9, asked: null })).toBe('9 sorties')
    expect(prepWords({ unit: 'minutes', done: 840, asked: 1000 })).toBe('14 h sur 16 h 40')
    expect(prepWords({ unit: 'minutes', done: 45, asked: null })).toBe('45 min')
    expect(prepWords({ unit: 'times', done: 12, asked: 20 })).toBe('12 fois sur 20')
    expect(prepWords({ unit: 'times', done: 12, asked: null })).toBe('12 fois')
  })

  test('says how it is counted', () => {
    const how = (unit: 'minutes' | 'runs' | 'times', asked: number | null) =>
      howWords({ state: 'counted', unit, done: 9, asked }, { day: '2027-01-10', to: WINTER.to })
    expect(how('runs', 21)).toBe(
      'Le total réunit les sorties déjà faites depuis le début de la saison et celles qui restent au calendrier avant la course.'
    )
    expect(how('runs', null)).toBe(
      'Il ne reste aucune sortie au calendrier avant la course. Voici le nombre de sorties déjà faites.'
    )
    expect(how('minutes', 1000)).toBe(
      'Les heures notées depuis le début de la saison sont comparées à la durée prévue pour ce jalon.'
    )
    expect(how('times', 20)).toBe(
      'Les fois notées depuis le début de la saison sont comparées au nombre prévu pour ce jalon.'
    )
    const noted = 'Voici ce que tu as noté depuis le début de la saison.'
    expect(how('minutes', null)).toBe(noted)
    expect(how('times', null)).toBe(noted)
    expect(howWords({ state: 'later' }, { day: '2027-01-10', to: WINTER.to })).toBe(
      'Le décompte commencera au début de la saison.'
    )
  })

  test('is counted up to the season’s end for a test without a day in it', () => {
    const how = (unit: 'minutes' | 'runs' | 'times', asked: number | null, day: string | null) =>
      howWords({ state: 'counted', unit, done: 9, asked }, { day, to: WINTER.to })
    const after = '2027-02-14'
    expect(how('runs', 20, after)).toBe(
      'Le total réunit les sorties déjà faites depuis le début de la saison et celles qui restent au calendrier d’ici la fin de la saison.'
    )
    expect(how('runs', null, after)).toBe(
      'Il ne reste aucune sortie au calendrier d’ici la fin de la saison. Voici le nombre de sorties déjà faites.'
    )
    expect(how('minutes', 1200, after)).toBe(
      'Les heures notées depuis le début de la saison sont comparées à la durée prévue d’ici la fin de la saison.'
    )
    expect(how('times', 60, null)).toBe(
      'Les fois notées depuis le début de la saison sont comparées au nombre prévu d’ici la fin de la saison.'
    )
    // Its last day is in it
    expect(how('times', 60, WINTER.to)).toBe(
      'Les fois notées depuis le début de la saison sont comparées au nombre prévu pour ce jalon.'
    )
  })
})

describe('the review’s figures', () => {
  test('call what was held by its unit', () => {
    const label = (unit: GoalHeld['unit'], due: number) =>
      heldLabel({ unit, rate: { done: 1, due } })
    expect(label('sessions', 60)).toBe('séances tenues')
    expect(label('sessions', 1)).toBe('séance tenue')
    expect(label('days', 60)).toBe('jours tenus')
    expect(label('days', 1)).toBe('jour tenu')
    expect(label('times', 60)).toBe('fois tenues')
    expect(label('times', 1)).toBe('fois tenue')
  })

  test('put a change of moment beside what it was', () => {
    expect(changesWords(HELD)).toStrictEqual([
      {
        line: 'Pour «\u00A0Lire\u00A0», tu as tenu 6 séances sur 10 après le café, puis 8 sur 10 après le déjeuner.',
        points: 20,
      },
    ])
    expect(changesWords(RAN)).toStrictEqual([])
  })

  test('tell all that a change took, and nothing that stayed', () => {
    const told = (before: object, after: object) =>
      changesWords({
        ...HELD,
        changes: Arr.map(HELD.changes, (change) => ({
          before: { ...change.before, cue: 'Le soir', ...before },
          after: { ...change.after, cue: 'Le soir', ...after },
        })),
      })[0]?.line
    const start = 'Pour «\u00A0Lire\u00A0», tu as tenu'
    const dose = { unit: 'min', target: 45, short: 10, step: 5 }
    expect(told({ dose }, {})).toBe(
      `${start} 6 séances sur 10 avec 45 min, puis 8 sur 10 avec 20 min.`
    )
    expect(told({}, { per_week: 1 })).toBe(
      `${start} 6 séances sur 10 à raison de 5 fois par semaine, puis 8 sur 10 à raison d’une fois par semaine.`
    )
    // Without a length it is no séance: each count says its own
    expect(told({}, { dose: null })).toBe(
      `${start} 6 séances sur 10 avec 20 min, puis 8 fois sur 10 sans durée.`
    )
    expect(told({ dose: { ...dose, unit: 'pages' } }, { dose: null })).toBe(
      `${start} 6 fois sur 10 avec 45 pages, puis 8 sur 10 sans quantité.`
    )
    // Its own words changed: the goal names it
    expect(
      told({ text: 'Lire au lit', cue: 'Au lit', dose, per_week: 7 }, { cue: 'Après le café' })
    ).toBe(
      'Pour «\u00A0Lire vingt livres\u00A0», tu as tenu 6 séances sur 10 avec «\u00A0Lire au lit\u00A0», au lit, avec 45 min, à raison de 7 fois par semaine, puis 8 sur 10 avec «\u00A0Lire\u00A0», après le café, avec 20 min, à raison de 5 fois par semaine.'
    )
  })

  test('say nothing of words typed again', () => {
    const again = Arr.map(HELD.changes, ({ before, after }) => ({
      before: { ...before, text: 'lire', cue: 'Avant d’aller au lit', per_week: 6 },
      after: { ...after, cue: "avant d'aller au lit" },
    }))
    expect(changesWords({ ...HELD, changes: again })[0]?.line).toBe(
      'Pour «\u00A0Lire\u00A0», tu as tenu 6 séances sur 10 à raison de 6 fois par semaine, puis 8 sur 10 à raison de 5 fois par semaine.'
    )
  })

  test('say that less was asked, once there is a change to tell', () => {
    const [change] = HELD.changes
    const told = (before: object, after: object) =>
      changesWords({
        ...HELD,
        changes: Arr.map(Arr.fromNullishOr(change), (one) => ({
          before: { ...one.before, ...before },
          after: { ...one.after, ...after },
        })),
      })[0]?.line
    const start = 'Pour «\u00A0Lire\u00A0», tu as tenu'
    const dose = { unit: 'min', target: 20, short: 5, step: 5 }
    expect(told({}, { dose })).toBe(
      `${start} 6 séances sur 10 après le café, version courte 10 min, puis 8 sur 10 après le déjeuner, version courte 5 min.`
    )
    expect(told({ dose: null }, { dose })).toBe(
      `${start} 6 fois sur 10 après le café, sans durée, puis 8 séances sur 10 après le déjeuner, avec 20 min.`
    )
    // Ten minutes, then ten pages
    expect(told({}, { dose: { ...dose, unit: 'pages', short: 10 } })).toBe(
      `${start} 6 séances sur 10 après le café, avec 20 min, version courte 10 min, puis 8 fois sur 10 après le déjeuner, avec 20 pages, version courte 10 pages.`
    )
    const steps = (at_least: number) => ({ dose: null, check: { metric: 'steps', at_least } })
    expect(told(steps(8000), steps(5000))).toBe(
      `${start} 6 fois sur 10 après le café, au moins 8\u202F000 pas, puis 8 sur 10 après le déjeuner, au moins 5\u202F000 pas.`
    )
    expect(told({ dose: null }, steps(5000))).toBe(
      `${start} 6 fois sur 10 après le café, à cocher, puis 8 sur 10 après le déjeuner, au moins 5\u202F000 pas.`
    )
  })

  test('lose points as they win some', () => {
    const [change] = HELD.changes
    const turned = change === undefined ? [] : [{ before: change.after, after: change.before }]
    expect(changesWords({ ...HELD, changes: turned })[0]?.points).toBe(-20)
    expect(pointsWords(20)).toStrictEqual({ value: '+20', unit: 'points' })
    expect(pointsWords(-20)).toStrictEqual({ value: '−20', unit: 'points' })
    expect(pointsWords(1)).toStrictEqual({ value: '+1', unit: 'point' })
    expect(pointsWords(0)).toStrictEqual({ value: '0', unit: 'point' })
  })

  test('count the tests won', () => {
    expect(bossesTitle(REPORT.bosses)).toBe('3 boss vaincus sur 4')
    expect(bossesTitle([CHAPTER, WOODS])).toBe('1 boss vaincu sur 2')
    expect(bossesTitle([WOODS])).toBe('Boss de la saison')
  })

  test('name each record, with its goal when two have some', () => {
    expect(recordLines(RECORDS)).toStrictEqual([
      {
        icon: 'calendar-days',
        metric: { label: 'Meilleure semaine', value: '3 h 20', unit: null },
      },
      { icon: 'timer', metric: { label: 'Séance la plus longue', value: '1 h 20', unit: null } },
      { icon: 'dumbbell', metric: { label: 'Presse à cuisses', value: '82,5 kg', unit: null } },
    ])
    const other: SeasonRecord = { kind: 'week', title: 'Cuisiner', times: 4, minutes: null }
    expect(Arr.map(recordLines([...RECORDS, other]), ({ metric }) => metric)).toStrictEqual([
      { label: 'Meilleure semaine · Lire vingt livres', value: '3 h 20', unit: null },
      { label: 'Séance la plus longue · Lire vingt livres', value: '1 h 20', unit: null },
      { label: 'Presse à cuisses', value: '82,5 kg', unit: null },
      { label: 'Meilleure semaine · Cuisiner', value: '4', unit: 'fois' },
    ])
  })

  test('open and close their lists in words', () => {
    expect(moreRecords(1)).toBe('Voir le dernier record')
    expect(moreRecords(11)).toBe('Voir les 11 autres records')
    expect(moreSeasons(1)).toBe('Voir l’autre saison à venir')
    expect(moreSeasons(2)).toBe('Voir les 2 autres saisons à venir')
    expect(focusWords(1)).toBe('1 objectif en avant')
    expect(focusWords(2)).toBe('2 objectifs en avant')
  })
})
