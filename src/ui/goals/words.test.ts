import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import type { Series, Verdict } from '../../goals/adherence.ts'
import type { ChallengeSeen } from '../../goals/challenges.ts'
import type { Goal } from '../../goals/goal.ts'
import type { Nudge } from '../../goals/nudge.ts'
import { methodOf, pianoGoal, playing, SING, ticksFrom } from '../../goals/testing.ts'

import { PLAY, PLAYING, READ, READING, TODAY, viewOf } from './testing.ts'
import {
  adviceWords,
  byWords,
  checkWords,
  closedWords,
  monthWords,
  percentWords,
  planActionWords,
  goalsLead,
  notedSaid,
  notedWords,
  nowWords,
  otherWords,
  rateWords,
  readWords,
  regularLine,
  regularWords,
  replacedWords,
  measureFieldWords,
  seriesWords,
  shortWords,
  standingWords,
  triedWords,
  valueWords,
  verdictWords,
  volumeWords,
  whyWords,
} from './words.ts'

// What /objectifs and the home page say, word for word: the sentence of each verdict

const [phone] = READING.method?.actions.slice(1) ?? []

const leadOf = (open: Parameters<typeof goalsLead>[0], today = TODAY) => goalsLead(open, today)

describe('the goals’ words', () => {
  test('say each verdict in its own sentence, its title then what to do', () => {
    expect(verdictWords({ kind: 'early' })).toStrictEqual({
      tone: 'wait',
      title: 'Trop tôt pour juger.',
      note: 'Laisse une semaine à ta méthode.',
    })
    expect(verdictWords({ kind: 'unknown' })).toStrictEqual({
      tone: 'wait',
      title: 'Pas assez de données pour juger.',
      note: null,
    })
    expect(verdictWords({ kind: 'change', because: 'not-followed' })).toStrictEqual({
      tone: 'bad',
      title: 'Cette méthode ne prend pas.',
      note: 'Essaie-en une autre.',
    })
    expect(verdictWords({ kind: 'change', because: 'no-result' })).toStrictEqual({
      tone: 'bad',
      title: 'Tu la suis, mais le chiffre ne bouge pas.',
      note: 'Change de méthode.',
    })
    expect(verdictWords({ kind: 'keep' })).toStrictEqual({
      tone: 'good',
      title: 'Ça tient.',
      note: 'Continue.',
    })
    expect(phone).toBeDefined()
    if (phone !== undefined) {
      expect(verdictWords({ kind: 'adapt', action: phone })).toStrictEqual({
        tone: 'wait',
        title: 'C’est « Téléphone hors de la chambre » qui coince.',
        note: 'Rends-la plus facile, ou change son moment.',
      })
    }
  })

  test('count the days kept of the days due, and nothing when nothing was due', () => {
    expect(rateWords({ done: 5, due: 7 })).toBe('5 sur 7')
    expect(rateWords({ done: 0, due: 0 })).toBeNull()
  })

  test('says what to write in a measure’s field, with its unit when its name lacks it', () => {
    expect(measureFieldWords({ label: 'Livres finis', unit: 'livres' })).toBe(
      'Livres finis à ce jour'
    )
    expect(measureFieldWords({ label: 'Poids', unit: 'kg' })).toBe('Poids à ce jour, en kg')
    expect(measureFieldWords({ label: 'Tractions', unit: '' })).toBe('Tractions à ce jour')
    expect(percentWords({ done: 13, due: 20 })).toBe('65')
    expect(percentWords({ done: 2, due: 3 })).toBe('67')
    expect(percentWords({ done: 0, due: 0 })).toBe('–')
    // A closed goal's method, as it ended
    expect(monthWords({ done: 28, due: 28 })).toBe('100 % sur ses 28 derniers jours.')
    expect(monthWords({ done: 0, due: 0 })).toBe('trop peu de jours connus pour un taux.')
  })

  test('say what the data say and how an action is checked', () => {
    expect(valueWords('steps', 8240)).toBe('8\u202F240 pas')
    expect(valueWords('sleep_h', 7.5)).toBe('7 h 30')
    // A bedtime in minutes from noon: 672 is 23:12, 750 is 00:30
    expect(valueWords('bedtime', 672)).toBe('23:12')
    expect(valueWords('bedtime', 750)).toBe('00:30')
    expect(valueWords('meals_logged', 3)).toBe('3 repas')
    expect(nowWords('bedtime', 672)).toBe('Couché à 23:12')
    expect(nowWords('sleep_h', 7.5)).toBe('Cette nuit 7 h 30')
    expect(nowWords('steps', 8240)).toBe('8\u202F240 pas')
    expect(checkWords({ metric: 'bedtime', before: '23:30' })).toBe('couché avant 23:30')
    expect(checkWords({ metric: 'sleep_h', at_least: 7.5 })).toBe('au moins 7,5 h')
    expect(
      planActionWords({ text: 'Marcher', cue: 'après le déjeuner', per_week: 5, check: null })
    ).toBe('après le déjeuner. 5 fois par semaine')
    // All of what is saved with it
    expect(
      planActionWords({
        text: 'Lire',
        cue: 'après le dîner',
        per_week: 5,
        check: null,
        dose: { unit: 'min', target: 45, short: 10, step: 5 },
      })
    ).toBe('après le dîner. 5 fois par semaine, version courte 10 min, pas de 5 min')
  })

  test('write a day with its year only when it is not today’s', () => {
    expect(whyWords('je dors mieux sans écran')).toBe('Parce que je dors mieux sans écran.')
    expect(whyWords('je dors mieux !')).toBe('Parce que je dors mieux !')
    expect(byWords('2026-12-31', '2026-12-24')).toBe('D’ici le 31 décembre, dans 7 jours')
    expect(byWords('2026-12-25', '2026-12-24')).toBe('D’ici le 25 décembre, demain')
    expect(byWords('2026-12-24', '2026-12-24')).toBe('D’ici le 24 décembre, aujourd’hui')
    expect(byWords('2027-01-21', '2026-12-24')).toBe('D’ici le 21 janvier 2027, dans 4 semaines')
    expect(byWords('2027-03-01', '2026-12-24')).toBe('D’ici le 1er mars 2027, dans 2 mois')
    expect(byWords('2026-12-01', '2026-12-24')).toBe('D’ici le 1er décembre, la date est passée')
    expect(closedWords({ kind: 'reached', on: '2026-02-03' }, '2026-12-24')).toBe(
      'Atteint le 3 février'
    )
    expect(closedWords({ kind: 'dropped', on: '2025-02-03' }, '2026-12-24')).toBe(
      'Abandonné le 3 février 2025'
    )
    const tried = {
      name: 'Le soir',
      actions: [],
      former: [],
      from: '2026-11-02',
      until: '2026-12-01',
    }
    expect(triedWords({ ...tried, share: 0.64 }, '2026-12-24')).toBe(
      'Du 2 novembre au 1er décembre, tenue à 64 %.'
    )
    expect(triedWords({ ...tried, share: null }, '2027-01-02')).toBe(
      'Du 2 novembre au 1er décembre 2026, trop peu de jours connus pour un taux.'
    )
  })

  test('say how each open goal goes, three at most, and nothing without one', () => {
    const view = (title: string, verdict: Verdict | null) => ({
      title,
      followed:
        verdict === null
          ? null
          : {
              name: 'La méthode',
              why: null,
              from: '2026-12-01',
              forms: [],
              adherence: {
                actions: [],
                week: { done: 0, due: 0 },
                month: { done: 0, due: 0 },
                age: 20,
                settled: 20,
              },
              verdict,
              nudge: null,
              lever: null,
            },
    })
    expect(leadOf([])).toBeNull()
    expect(leadOf([view('Lire', { kind: 'keep' }), view('Cuisiner', null)])).toBe(
      'Lire tient bien. Cuisiner n’a pas encore commencé.'
    )
    expect(phone).toBeDefined()
    if (phone !== undefined) {
      expect(leadOf([view('Dormir', { kind: 'adapt', action: phone })])).toBe(
        'Dormir coince sur « Téléphone hors de la chambre ».'
      )
    }
    expect(
      leadOf([
        view('Lire', { kind: 'early' }),
        view('Marcher', { kind: 'unknown' }),
        view('Courir', { kind: 'change', because: 'not-followed' }),
        view('Peser', { kind: 'change', because: 'no-result' }),
      ])
    ).toBe(
      'Lire vient de commencer. Marcher manque de jours connus pour juger. Courir ne prend pas. Et 1 de plus.'
    )
    expect(leadOf([view('Peser', { kind: 'change', because: 'no-result' })])).toBe(
      'Peser est suivi, sans résultat.'
    )
    expect(shortWords(view('Lire', { kind: 'keep' }))).toStrictEqual({
      tone: 'good',
      word: 'Ça tient',
    })
    expect(shortWords(view('Lire', null))).toStrictEqual({ tone: 'wait', word: 'Sans méthode' })
    expect(shortWords(view('Lire', { kind: 'change', because: 'no-result' }))).toStrictEqual({
      tone: 'bad',
      word: 'À changer',
    })
  })

  test('say what is left of the week of a goal alone with one action, while it can be held', () => {
    const lead = (goal: Goal) => leadOf([viewOf(goal)])
    const whole = (day: string) => ({ action: PLAY, day, amount: 45 })
    // Three of five on a Thursday, today and three days left
    const three: Goal = { ...PLAYING, ticks: [...PLAYING.ticks, whole('2026-12-23')] }
    const four: Goal = { ...three, ticks: [...three.ticks, whole(TODAY)] }
    const asked = (goal: Goal, to: { per_week: number; unit?: string; from?: string }): Goal => {
      const from = to.from ?? '2026-11-16'
      const action = {
        id: PLAY,
        from,
        text: 'Jouer',
        cue: 'après le café',
        per_week: to.per_week,
        check: null,
        dose: { unit: to.unit ?? 'min', target: 45, short: 10, step: 5 },
      }
      return {
        ...goal,
        method: { name: 'Un peu', why: null, from, actions: [action], former: [] },
      }
    }
    expect(lead(three)).toBe('Encore deux séances pour tenir ta semaine.')
    expect(lead(four)).toBe('Encore une séance pour tenir ta semaine.')
    expect(lead(asked(four, { per_week: 4 }))).toBe('Tu as tenu tes quatre séances cette semaine.')
    expect(lead(asked(four, { per_week: 1 }))).toBe('Tu as tenu ta séance cette semaine.')
    expect(lead(asked(three, { per_week: 5, unit: 'pages' }))).toBe(
      'Encore deux fois pour tenir ta semaine.'
    )
    expect(lead(asked(three, { per_week: 3, unit: 'pages' }))).toBe('Ta semaine est tenue.')
    // Every day left is needed: today and the three after it
    expect(lead(asked(three, { per_week: 7, from: '2026-12-21' }))).toBe(
      'Encore quatre séances pour tenir ta semaine.'
    )
    // Begun on Tuesday, nothing done: five times are asked of the four days left
    expect(lead({ ...asked(PLAYING, { per_week: 7, from: '2026-12-22' }), ticks: [] })).toBe(
      'Il reste quatre jours. Tu ne peux plus atteindre cinq séances cette semaine.'
    )
    // Begun on Monday, one day missed and today done: four times are asked of the three days left
    expect(
      lead({
        ...asked(PLAYING, { per_week: 7, from: '2026-12-21' }),
        ticks: [whole('2026-12-21'), whole('2026-12-22'), whole(TODAY)],
      })
    ).toBe('Il reste trois jours. Tu ne peux plus atteindre sept séances cette semaine.')
    // Two actions, both as well kept: the week of one would not be the goal's
    const both: Goal = {
      ...three,
      method: three.method && {
        ...three.method,
        actions: Arr.flatMap(three.method.actions, (one) => [one, { ...one, id: READ }]),
      },
      ticks: Arr.flatMap(three.ticks, (tick) => [tick, { ...tick, action: READ }]),
    }
    expect(lead(both)).toBe('Apprendre le piano tient bien.')
    // A method that asks for a decision says so first, and two goals each say how they go
    expect(lead(PLAYING)).toBe('Apprendre le piano coince sur « Jouer ».')
    expect(leadOf([viewOf(three), viewOf(READING)])).toBe(
      'Apprendre le piano tient bien. Lire tous les soirs coince sur « Téléphone hors de la chambre ».'
    )
  })

  describe('of what is tried on an action, or of why it slipped', () => {
    const { followed, ...rest } = viewOf(PLAYING)
    const withNudge = (nudge: Nudge, verdict = followed?.verdict ?? null) => ({
      ...rest,
      followed: followed && { ...followed, nudge, verdict },
    })
    const challenge = (extra: Partial<ChallengeSeen> = {}): Nudge => ({
      kind: 'challenge',
      challenge: {
        id: PLAY,
        action: PLAY,
        lever: 'move_slot',
        idea: 'Essaie après le déjeuner.',
        from: '2026-12-21',
        until: '2026-12-27',
        rate: { done: 3, due: 5 },
        whole: false,
        open: 3,
        before: null,
        ...extra,
        state: 'active',
      },
    })
    const over = (
      state: 'expired' | 'won',
      done: number,
      on: string,
      { due = 5, whole = false } = {}
    ): Nudge => ({
      kind: 'challenge',
      challenge: {
        id: PLAY,
        action: PLAY,
        lever: 'move_slot',
        idea: 'Essaie après le déjeuner.',
        from: '2026-12-14',
        until: '2026-12-20',
        rate: { done, due },
        whole,
        open: 0,
        before: null,
        state,
        over: on,
      },
    })
    const lead = (nudge: Nudge) => leadOf([withNudge(nudge)])

    test('say how a challenge goes before what its method makes of it', () => {
      expect(lead(challenge())).toBe('Tu as déjà tenu trois séances.')
      expect(lead(challenge({ rate: { done: 0, due: 5 }, open: 5 }))).toBe(
        'Ton défi se termine le 27 décembre.'
      )
      expect(
        lead(challenge({ from: TODAY, until: '2026-12-30', rate: { done: 0, due: 5 }, open: 7 }))
      ).toBe('Ton défi commence aujourd’hui.')
      expect(lead(challenge({ rate: { done: 1, due: 5 } }))).toBe('Tu peux continuer à ton rythme.')
      expect(lead(over('won', 5, '2026-12-19'))).toBe('Tu as tenu tes cinq séances en six jours.')
      expect(lead(over('won', 1, '2026-12-16', { due: 1 }))).toBe(
        'Tu as tenu ton défi en trois jours.'
      )
      expect(lead(over('expired', 4, '2026-12-20'))).toBe('Quatre séances sur cinq en sept jours.')
      expect(lead(over('expired', 0, '2026-12-20'))).toBe('Ton défi de sept jours est terminé.')
      // Short ones do not count once the target was brought down
      expect(lead(challenge({ whole: true }))).toBe('Tu as déjà tenu trois séances entières.')
      expect(lead(over('won', 5, '2026-12-19', { whole: true }))).toBe(
        'Tu as tenu tes cinq séances entières en six jours.'
      )
      expect(lead(over('expired', 1, '2026-12-20', { whole: true }))).toBe(
        'Une séance entière sur cinq en sept jours.'
      )
    })

    test('say that it holds, found again or won, only while the last seven days do', () => {
      const said = (goal: Goal, today = TODAY) => {
        const view = viewOf(goal, { today })
        return [leadOf([view], today), shortWords(view).word]
      }
      // 9 of 20, another moment on the 10th, then 4 of 5 twice, and nothing since the 23rd
      const evening = playing({ from: '2026-12-10', cue: 'le soir' })
      const morning = { ...playing(), until: '2026-12-09' }
      const method = methodOf([evening], { former: [morning] })
      const found = pianoGoal({
        method,
        ticks: ticksFrom('2026-11-12', 'kk..... kk.k... kk..... kk..... kkkk... .kk.kk.'),
      })
      const holds = ['Tes deux dernières semaines tiennent.', 'Ça tient']
      expect(said(found)).toStrictEqual(holds)
      expect(said(found, '2026-12-29')).toStrictEqual([
        'Apprendre le piano coince sur «\u00A0Jouer\u00A0».',
        'À ajuster',
      ])
      // Moved again on the 24th: nothing was due of it by the 25th, two times by the 28th
      const moved = pianoGoal({
        ...found,
        method: methodOf([playing({ from: TODAY, cue: 'le matin' })], {
          former: [morning, { ...evening, until: '2026-12-23' }],
        }),
      })
      expect(said(moved, '2026-12-25')).toStrictEqual(holds)
      expect(said(moved, '2026-12-28')).toStrictEqual([
        'Encore cinq séances pour tenir ta semaine.',
        'Vient de commencer',
      ])
      // Another method that day: the rhythm was the one before's
      const other = pianoGoal({
        ...found,
        method: methodOf([playing({ id: SING, from: TODAY })], { from: TODAY }),
        past: [{ ...method, until: '2026-12-23', ended: 'replaced' }],
      })
      expect(said(other)).toStrictEqual([
        'Encore trois séances pour tenir ta semaine.',
        'Vient de commencer',
      ])
      // A challenge won on the 23rd, and nothing since
      const won = pianoGoal({
        ticks: ticksFrom('2026-11-12', 'kk..... kk.k... kk..... kk..... kk..... .kkk.kk'),
        challenges: [
          { id: SING, action: playing().id, lever: 'anchor_cue', idea: '', from: '2026-12-18' },
        ],
      })
      const kept = 'Tu as tenu tes cinq séances en six jours.'
      expect(said(won)).toStrictEqual([kept, 'Ça tient'])
      expect(said(won, '2026-12-29')).toStrictEqual([kept, 'À changer'])
      // Whatever its method's own verdict
      const { followed: held } = viewOf(won)
      const still = { kind: 'change', because: 'no-result' } as const
      expect(shortWords({ followed: held && { ...held, verdict: still } }).word).toBe('Ça tient')
    })

    test('say that a week can no longer be held while its question is asked', () => {
      const lost: Goal = {
        ...PLAYING,
        ticks: Arr.filter(PLAYING.ticks, ({ day }) => day < '2026-12-21'),
      }
      expect(viewOf(lost).followed?.nudge?.kind).toBe('ask')
      expect(leadOf([viewOf(lost)])).toBe(
        'Il reste quatre jours. Tu ne peux plus atteindre cinq séances cette semaine.'
      )
      // On its last day, done or not
      const last = (ticks: Goal['ticks']) =>
        leadOf([viewOf({ ...lost, ticks }, { today: '2026-12-27' })], '2026-12-27')
      expect(last(lost.ticks)).toBe(
        'Il reste un jour. Tu ne peux plus atteindre cinq séances cette semaine.'
      )
      expect(last([...lost.ticks, { action: PLAY, day: '2026-12-27', amount: 45 }])).toBe(
        'Tu ne peux plus atteindre cinq séances cette semaine.'
      )
      // Of two actions, the week of one is not the goal's
      const both: Goal = {
        ...lost,
        method: lost.method && {
          ...lost.method,
          actions: Arr.flatMap(lost.method.actions, (one) => [one, { ...one, id: READ }]),
        },
        ticks: Arr.flatMap(lost.ticks, (tick) => [tick, { ...tick, action: READ }]),
      }
      expect(leadOf([viewOf(both)])).toBe('Apprendre le piano coince sur «\u00A0Jouer\u00A0».')
    })

    test('say it in the list in a word of its own', () => {
      const short = (nudge: Nudge) => shortWords(withNudge(nudge))
      const lost: Nudge = { kind: 'ask', action: PLAY, day: '2026-12-23' }
      expect(short(challenge())).toStrictEqual({ tone: null, word: 'Défi en cours' })
      expect(short(over('expired', 4, '2026-12-20'))).toStrictEqual({
        tone: null,
        word: 'Défi terminé',
      })
      // Not of an action that left since: its card says nothing of it either, nor does the page
      const left = challenge({ action: READ })
      expect(short(left)).toStrictEqual({ tone: 'wait', word: 'À ajuster' })
      expect(lead(left)).toBe(leadOf([viewOf(PLAYING)]))
      // One action of several is enough
      const reading = viewOf(READING).followed
      expect(shortWords({ followed: reading && { ...reading, nudge: left } }).word).toBe(
        'Défi en cours'
      )
      // Whatever its method's own verdict
      expect(shortWords(withNudge(lost, { kind: 'keep' }))).toStrictEqual({
        tone: 'wait',
        word: 'À ajuster',
      })
      expect(shortWords(viewOf(PLAYING))).toStrictEqual({ tone: 'wait', word: 'À ajuster' })
    })
  })

  test('say where what a check reads comes from', () => {
    expect(readWords('protein_g').said).toBe('Lu dans tes repas notés')
    expect(readWords('steps').said).toBe('Lu sur ta montre')
  })

  test('say the weeks in a row, and how the last finished one stands in it', () => {
    expect(Arr.map([0, 1, 2, 12], seriesWords)).toStrictEqual([
      'Semaine dernière',
      '1 semaine tenue',
      '2 semaines de suite',
      '12 semaines de suite',
    ])
    type Last = NonNullable<Series['last']>
    const stood = (stands: Last['stands'], weeks: number, due = 5, unit = 'min') =>
      standingWords({ weeks, last: { rate: { done: Math.min(4, due), due }, stands } }, unit)
    expect(stood('held', 1)).toBe('Tu as tenu les cinq séances prévues.')
    expect(stood('held', 4, 1)).toBe('Tu as tenu la séance prévue.')
    expect(stood('held', 4, 3, 'pages')).toBe('Tu as tenu les trois jours prévus.')
    expect(stood('held', 4, 1, 'pages')).toBe('Tu as tenu le jour prévu.')
    expect(stood('joker', 4)).toBe(
      'Un joker a protégé ta série la semaine dernière. Le total reste à 4 sur 5.'
    )
    expect(stood('lost', 0)).toBe('Tu n’avais plus de joker. Ta série repart de zéro.')
    // No row to end: neither a joker nor a zero to speak of
    expect(stood('missed', 0)).toBe('Ta série commencera à la prochaine semaine tenue.')
    expect(stood('passed', 4)).toBe(
      'Moins de la moitié des jours sont renseignés. Ta série reste à 4 semaines.'
    )
    expect(stood('passed', 1)).toBe('Cette semaine ne compte pas. Ta série reste à une semaine.')
    expect(stood('passed', 0)).toBe('Cette semaine ne compte pas dans ta série.')
  })

  test('say the days that held, never more than asked', () => {
    expect(regularWords({ done: 4, due: 5 })).toStrictEqual({ figure: '4', of: 'sur 5' })
    expect(regularWords({ done: 6, due: 5 })).toStrictEqual({ figure: '5', of: 'sur 5' })
    // Begun today, nothing is due yet
    expect(regularWords({ done: 0, due: 0 })).toStrictEqual({ figure: '–', of: null })
    expect(regularWords({ done: 1, due: 0 })).toStrictEqual({ figure: '1', of: null })
    // Cut short for the eye, said whole to a screen reader
    expect(regularLine({ done: 4, due: 5 }, 2)).toStrictEqual({
      shown: 'Régularité · 4 sur 5 · 2 sem. de suite',
      said: 'Régularité · 4 sur 5 · 2 semaines de suite',
    })
    expect(regularLine({ done: 4, due: 5 }, 1)).toStrictEqual({
      shown: 'Régularité · 4 sur 5 · 1 sem. tenue',
      said: 'Régularité · 4 sur 5 · 1 semaine tenue',
    })
    expect(regularLine({ done: 0, due: 0 }, 0)).toBe('Régularité · –')
  })

  test('say how much was done of what was asked, in the unit of the dose', () => {
    expect(volumeWords({ done: 145, due: 225, unit: 'min' })).toStrictEqual({
      figure: '2 h 25',
      of: 'sur 3 h 45',
    })
    expect(volumeWords({ done: 35, due: 100, unit: 'pages' })).toStrictEqual({
      figure: '35',
      of: 'sur 100 pages',
    })
    expect(volumeWords({ done: 20, due: 0, unit: 'min' })).toStrictEqual({
      figure: '20 min',
      of: null,
    })
    expect(volumeWords({ done: 2.5, due: 0, unit: 'pages' })).toStrictEqual({
      figure: '2,5',
      of: 'pages',
    })
  })

  test('say what a step of the dose rests on, and what taking it does', () => {
    const dose = { unit: 'min', target: 45, short: 10, step: 5 }
    expect(
      adviceWords({ action: PLAY, way: 'up', to: 50, whole: { done: 8, due: 10 } }, dose)
    ).toStrictEqual({
      why: 'Sur les 14 derniers jours, tu as atteint 45 min 8 fois sur 10.',
      act: 'Monter à 50 min',
    })
    expect(
      adviceWords(
        { action: PLAY, way: 'down', to: 15, whole: { done: 2, due: 10 } },
        { unit: 'pages', target: 20, short: 5, step: 5 }
      )
    ).toStrictEqual({
      why: 'Sur les 14 derniers jours, tu as atteint 20 pages 2 fois sur 10.',
      act: 'Descendre à 15 pages',
    })
    expect(
      adviceWords({ action: PLAY, way: 'down', to: 40, whole: { done: 0, due: 10 } }, dose).why
    ).toBe('Sur les 14 derniers jours, tu n’as pas atteint 45 min.')
  })

  test('say what a new amount replaces', () => {
    expect(replacedWords(null, 'min')).toBe('Aucune durée notée ce jour-là.')
    expect(replacedWords(null, 'pages')).toBe('Aucune quantité notée ce jour-là.')
    expect(replacedWords(45, 'min')).toBe('45 min déjà notées. La nouvelle durée les remplacera.')
    expect(replacedWords(1, 'min')).toBe('1 min déjà notée. La nouvelle durée la remplacera.')
    expect(replacedWords(20, 'pages')).toBe(
      'Tu as noté 20 pages. Une nouvelle saisie remplace ce total.'
    )
  })

  test('say what an amount makes of its day, on the page then to a screen reader', () => {
    const dose = { unit: 'min', target: 45, short: 10, step: 5 }
    expect(notedWords('kept', 45, dose)).toStrictEqual({
      title: 'Fait · 45 min',
      note: 'Cible atteinte',
    })
    expect(notedWords('saved', 10, dose)).toStrictEqual({
      title: 'Sauvé · 10 min',
      note: 'La journée compte.',
    })
    expect(notedWords('open', 6, dose)).toStrictEqual({
      title: 'En cours · 6 min',
      note: 'Encore 4 min pour sauver le jour.',
    })
    expect(notedSaid('kept', 45, 'min')).toBe('Fait. 45 min')
    expect(notedSaid('saved', 2.5, 'pages')).toBe('Sauvé. 2,5 pages')
    expect(notedSaid('open', 6, 'min')).toBe('Sous le minimum. 6 min')
    expect([otherWords('min'), otherWords('pages')]).toStrictEqual([
      'Autre durée',
      'Autre quantité',
    ])
  })
})
