import { describe, it as test } from '@effect/vitest'
import { Effect, Schema } from 'effect'
import { Html } from 'effect/ui/html'
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'

import { AskNote } from './ask-note.ts'

// The sentence beside a button that asks Claude, with and without the server's sign-in

const Note = Html.component({
  name: 'Note',
  props: Schema.Struct({ assistant: Schema.Boolean }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    AskNote(h, {
      assistant: h.props.assistant,
      leaves: 'Ce que tu envoies part chez Anthropic pour être lu. Health ne garde pas la photo.',
      without: 'Pour lire ici, Health a besoin de ton abonnement Claude.',
    }),
})

const note = Locator.attr('class', 'note ask-sent')

describe('AskNote', () => {
  test.effect('says what leaves, how long Anthropic keeps it, and where that is set', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Note, { assistant: true })
      s.expect(note)
        .toHaveText(
          'Ce que tu envoies part chez Anthropic pour être lu. Health ne garde pas la photo. Anthropic garde l’échange 30 jours, ou 5 ans si ton compte Claude autorise l’entraînement (le réglage).'
        )
        .expect(HtmlLocator.role('link', { name: 'le réglage' }))
        .toHaveAttribute('href', 'https://claude.ai/settings/data-privacy-controls')
    })
  )

  test.effect('says how to do without the sign-in, and nothing of what leaves', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Note, { assistant: false })
      s.expect(note)
        .toHaveText('Pour lire ici, Health a besoin de ton abonnement Claude.')
        .expect(HtmlLocator.role('link'))
        .toBeAbsent()
    })
  )
})
