import { describe, it as test } from '@effect/vitest'
import { Effect } from 'effect'
import { Command, Component } from 'effect/ui'
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'

import { Refused } from '../../api/rpcs.ts'

import { SetStatus, Unwell } from './status-line.ts'

// « Je ne me sens pas bien » alone, through its view: the period it asks for and its refusal. The
// API's tests write it for real.

const unwell = HtmlLocator.role('button', { name: 'Je ne me sens pas bien' })
const ill = SetStatus.make({
  from: '2026-12-07',
  kind: 'ill',
  note: 'Je ne me sens pas bien',
}).pipe(Command.match({ onSuccess: () => Component.noop, onFailure: () => Component.noop }))

describe('Unwell', () => {
  test.effect('sends ill from today with no end, once for a double tap', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Unwell, { today: '2026-12-07' })
      s.click(unwell)
        .expectExact(ill)
        .expect(unwell)
        .toBeDisabled()
        .resolve(SetStatus, {
          saved: { from: '2026-12-07', kind: 'ill', note: 'Je ne me sens pas bien' },
          replaced: null,
        })
        .expectNone()
        .expect(unwell)
        .toBeDisabled(false)
        .expect(HtmlLocator.role('alert'))
        .toBeAbsent()
    })
  )

  test.effect('says why it is refused', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Unwell, { today: '2026-12-07' })
      const refusal =
        'Rien n’est gardé. Une période « malade » est déjà notée depuis le dimanche 6 décembre.'
      s.click(unwell)
        .expectExact(ill)
        .fail(SetStatus, new Refused({ status: 400, message: refusal }))
        .expect(HtmlLocator.role('alert'))
        .toHaveText(refusal)
        .expect(unwell)
        .toBeDisabled(false)
    })
  )
})
