import { describe, it as test } from '@effect/vitest'
import { Effect } from 'effect'
import { Command, Component } from 'effect/ui'
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'

import type { PainAsk } from '../../day/pain-ask.ts'

import { LogAnswer, PainAskCard, UndoAnswer } from './pain-ask.ts'

// The coach's question after a session run with a pain: nothing written before the tap, one note
// like the pain's last one after it, and the way back.

const ASK: PainAsk = {
  key: '1 medial_head_of_gastrocnemius_r right',
  question: 'Ton mollet droit, après cette sortie\u00A0?',
  after: 'après cette sortie',
  body: {
    structure: 'medial_head_of_gastrocnemius_r',
    side: 'right',
    kind: 'sourde',
    when: ['effort'],
  },
}

const NOTE = {
  time: '2026-12-26T09:10:00.000Z',
  day: '2026-12-26',
  text: '4/10 après cette sortie',
  body: { ...ASK.body, pain: 4 },
}

const silent = {
  onSuccess: (_: unknown) => Component.noop,
  onFailure: (_: unknown) => Component.noop,
}
const step = (name: string) => HtmlLocator.role('button', { name })

describe('PainAskCard', () => {
  test.effect('asks in two rows of figures, writes one tap, says so and undoes it', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(PainAskCard, { ask: ASK })
      s.expect(Locator.text(ASK.question))
        .toExist()
        .expect(HtmlLocator.role('button'))
        .toHaveCount(11)
        .expect(HtmlLocator.role('heading'))
        .toBeAbsent()
        .click(step('4 sur 10'))
        .expectExact(
          LogAnswer.make({ text: '4/10 après cette sortie', body: { ...ASK.body, pain: 4 } }).pipe(
            Command.match(silent)
          )
        )
        .expect(step('5 sur 10'))
        .toBeDisabled()
        .resolve(LogAnswer, NOTE)
        .expect(HtmlLocator.role('status'))
        .toHaveText('C’est noté. Annuler')
        .click(step('Annuler'))
        .expectExact(UndoAnswer.make({ time: NOTE.time as never }).pipe(Command.match(silent)))
        .resolve(UndoAnswer, NOTE)
        .expect(step('4 sur 10'))
        .toBeDisabled(false)
    })
  )
})
