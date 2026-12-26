import { describe, expect, test } from 'vitest'

import type { NoteBody } from '../journal/note.ts'

import { painAskOf } from './pain-ask.ts'
import type { PainAskInput } from './pain-ask.ts'
import { activity, DAY } from './testing.ts'

const CALF: PainAskInput['pains'][number] = {
  structure: 'medial_head_of_gastrocnemius_r',
  side: 'right',
  label: 'gastrocnémien médial (mollet), côté droit',
  region: 'leg',
  zone: 'lower_limb',
  latest: 3,
  worst: 4,
  change: -1,
  trend: 'better',
  last_day: DAY,
}

const body: NoteBody = {
  structure: CALF.structure,
  side: 'right',
  pain: 3,
  kind: 'sourde',
  when: ['effort'],
}

// Noted at 07:00 Paris, before the run of 08:00 (47 minutes, pauses included)
const BEFORE = { time: `${DAY}T06:00:00.000Z`, body }
const AFTER = { time: `${DAY}T07:50:00.000Z`, body }

const input = (extra: Partial<PainAskInput> = {}): PainAskInput => ({
  body: true,
  pains: [CALF],
  activities: [activity(1, '08:00')],
  notes: [BEFORE],
  ...extra,
})

describe('the question after a session run with a pain', () => {
  test('asks in the coach’s words, the note to write like the last one', () => {
    expect(painAskOf(input())).toStrictEqual({
      key: `1 ${CALF.structure} right`,
      question: 'Ton mollet droit, après cette sortie\u00A0?',
      after: 'après cette sortie',
      body: { structure: CALF.structure, side: 'right', kind: 'sourde', when: ['effort'] },
    })
  })

  test('asks after a strength session too, not after a ride', () => {
    expect(
      painAskOf(input({ activities: [activity(1, '08:00', { sport: 'strength_training' })] }))
        ?.question
    ).toBe('Ton mollet droit, après cette séance de renfo\u00A0?')
    expect(
      painAskOf(input({ activities: [activity(1, '08:00', { sport: 'cycling' })] }))
    ).toBeNull()
  })

  test('asks nothing once it is noted since, nor with the body map off, nor of a pain gone', () => {
    expect(painAskOf(input({ notes: [BEFORE, AFTER] }))).toBeNull()
    expect(painAskOf(input({ body: false }))).toBeNull()
    expect(painAskOf(input({ pains: [{ ...CALF, latest: 0 }] }))).toBeNull()
    expect(painAskOf(input({ activities: [] }))).toBeNull()
  })

  test('asks nothing of a part a session never loads', () => {
    expect(painAskOf(input({ pains: [{ ...CALF, zone: 'unloaded' }] }))).toBeNull()
  })
})
