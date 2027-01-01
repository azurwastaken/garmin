import { describe, expect, test } from 'vitest'

import { DAY } from '../day/testing.ts'
import { PIANO, playing } from '../goals/testing.ts'

import type { MorningEvent } from './events.ts'
import { messageOf } from './words.ts'

// The same words in the app, on a phone and to an ntfy server

const morning = (extra: Partial<MorningEvent> = {}): MorningEvent => ({
  reason: 'morning',
  light: 'orange',
  day: DAY,
  session: { id: 7, name: 'Seuil 3×10', kind: 'quality', minutes: 50 },
  move_to: null,
  alone: true,
  ...extra,
})
const TUESDAY = '2026-12-08'

describe('the morning’s', () => {
  test('says its light, the session and how long it is', () => {
    const { session } = morning()
    expect(messageOf(morning(), 'nudge')).toStrictEqual({
      reason: 'morning',
      title: 'Séance du jour',
      text: 'Ton bilan du matin est orange. Une séance de qualité de 50\u00A0min est prévue aujourd’hui.',
      act: { kind: 'link', label: 'Revoir la séance', href: '/semaine' },
    })
    const saying = (extra: Partial<MorningEvent>) => messageOf(morning(extra), 'nudge').text
    expect(saying({ light: 'red', session: { ...session, kind: 'long', minutes: 180 } })).toBe(
      'Ton bilan du matin est rouge. Une sortie longue de 3\u00A0h est prévue aujourd’hui.'
    )
    expect(saying({ session: { ...session, kind: 'strength', minutes: null } })).toBe(
      'Ton bilan du matin est orange. Une séance de renfo est prévue aujourd’hui.'
    )
    expect(saying({ session: { ...session, kind: 'easy', minutes: 45 } })).toBe(
      'Ton bilan du matin est orange. Une séance facile de 45\u00A0min est prévue aujourd’hui.'
    )
  })

  test('is a draft once the decision names a day, where drafts are asked for', () => {
    const moved = morning({ light: 'red', move_to: TUESDAY })
    expect(messageOf(moved, 'drafts')).toStrictEqual({
      reason: 'morning',
      title: 'Brouillon du coach',
      text: 'Tu peux décaler la séance de qualité prévue aujourd’hui.',
      act: {
        kind: 'draft',
        session: 'Seuil 3×10 · 50\u00A0min',
        move: { schedule_id: 7, name: 'Seuil 3×10', from: DAY, to: TUESDAY },
        to: 'Mardi 8 décembre',
        confirm: 'Confirmer mardi',
        keep: 'Garder aujourd’hui',
        done: {
          title: 'Séance déplacée · mardi 8 décembre',
          text: 'Tu as confirmé le brouillon du coach.',
        },
      },
    })
    // Beside another one left today, once moved: which of them it was
    expect(messageOf({ ...moved, alone: false }, 'drafts').act).toMatchObject({
      session: 'Seuil 3×10 · 50\u00A0min',
      done: { title: 'Séance déplacée · mardi 8 décembre', text: 'Seuil 3×10 · 50\u00A0min' },
    })
    expect(messageOf(moved, 'nudge').act.kind).toBe('link')
    expect(messageOf(morning({ light: 'red' }), 'drafts').act.kind).toBe('link')
  })

  test('says a session as the app does, without a length it does not know, and moves it by its own name', () => {
    const session = { ...morning().session, name: 'Seuil - lun. 07/12 - 3×10', minutes: null }
    const { act } = messageOf(morning({ session, move_to: TUESDAY }), 'drafts')
    expect(act).toMatchObject({ session: 'Seuil · 3×10', move: { name: session.name } })
  })
})

describe('the goal’s', () => {
  const goalOf = (left: number, extra: Parameters<typeof playing>[0] = {}) =>
    messageOf(
      {
        reason: 'priority',
        goal: PIANO,
        action: playing({ text: 'Étudier', ...extra }),
        rate: { done: 1, due: 5 },
        left,
      },
      'nudge'
    )

  test('leads to the goal it speaks of', () => {
    expect(goalOf(1)).toStrictEqual({
      reason: 'priority',
      title: 'Objectif de la semaine',
      text: '«\u00A0Étudier\u00A0» · 1 séance sur 5 cette semaine. Il ne te reste qu’aujourd’hui.',
      act: {
        kind: 'link',
        label: 'Voir mon objectif',
        href: '/objectifs?goal=2026-10-05T08%3A00%3A00.000Z#objectif-2026-10-05T08:00:00.000Z',
      },
    })
  })

  test.for([
    [2, {}, '1 séance sur 5 cette semaine. Il ne te reste qu’aujourd’hui et demain.'],
    [
      3,
      {},
      '1 séance sur 5 cette semaine. Il te reste une séance par jour jusqu’à dimanche inclus.',
    ],
    [
      3,
      { dose: null },
      '1 fois sur 5 cette semaine. Cette action reste à faire chaque jour jusqu’à dimanche inclus.',
    ],
  ] as const)('says the days left, today counted: %i', ([left, extra, words]) => {
    expect(goalOf(left, extra).text).toBe(`«\u00A0Étudier\u00A0» · ${words}`)
  })
})

describe('the evening’s', () => {
  const evening = (...rest: ReadonlyArray<string>) =>
    messageOf({ reason: 'evening', day: DAY, actions: ['Étudier', ...rest] }, 'nudge')

  test('names one action, and counts several', () => {
    expect(evening()).toStrictEqual({
      reason: 'evening',
      title: 'Bilan du soir',
      text: 'Il te reste «\u00A0Étudier\u00A0» à cocher aujourd’hui.',
      act: { kind: 'link', label: 'Ouvrir le bilan', href: `/?bilan=${DAY}#bilan` },
    })
    expect(evening('Lire').text).toBe('Il te reste deux actions à cocher aujourd’hui.')
  })
})
