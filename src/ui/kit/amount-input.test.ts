// @vitest-environment happy-dom
import { describe, it as test } from '@effect/vitest'
import { Effect, Schema } from 'effect'
import { UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'

import { AmountInput } from './amount-input.ts'

const PageMessage = UiSchema.TaggedEnum({
  Typed: { value: Schema.NullOr(Schema.Finite) },
  ClickedMore: {},
})

// A page that keeps the number, a hundred at the most, and steps it
const Page = Html.component({
  name: 'Page',
  props: Schema.Struct({ empty: Schema.NullOr(Schema.Finite) }),
  model: Schema.Struct({ value: Schema.NullOr(Schema.Finite) }),
  message: PageMessage,
}).make({
  init: () => ({ value: 50 }),
  update: {
    Typed: ($, { value }) =>
      $.evolve({ value: value === null ? $.props.empty : Math.min(100, value) }),
    ClickedMore: ($) => $.evolve({ value: ($.model.value ?? 0) + 2.5 }),
  },
  view: (h, { value }) =>
    h.div(
      AmountInput(h, {
        props: { label: 'Charge', value },
        onEmit: { Typed: ({ value: typed }) => PageMessage.Typed({ value: typed }) },
      }),
      h.output(String(value)),
      h.button.attr('type', 'button').on('click', PageMessage.ClickedMore()).children('Plus')
    ),
})

const field = HtmlLocator.role('textbox', { name: 'Charge' })
const kept = Locator.tag('output')

describe('AmountInput', () => {
  test.effect('keeps what is typed key by key, a comma on its way to a decimal', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, { empty: null })
      yield* play.expect(field).toHaveValue('50')
      yield* play.focus(field)
      for (const [text, value] of [
        ['', 'null'],
        ['0', '0'],
        ['0,', '0'],
        ['0,5', '0.5'],
        ['52', '52'],
        ['52,', '52'],
        ['52,0', '52'],
        ['52,05', '52.05'],
        ['7.25', '7.25'],
      ] as const) {
        yield* play.type(field, text)
        yield* play.expect(field).toHaveValue(text)
        yield* play.expect(kept).toHaveText(value)
      }
      // Left, it is written as the page's other numbers
      yield* play.blur(field)
      yield* play.expect(field).toHaveValue('7,25')
    }).pipe(over(TestHost.layer()))
  )

  test.effect('shows the page’s number once it is another than the one typed', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, { empty: null })
      yield* play.type(field, '52,')
      yield* play.click(HtmlLocator.role('button', { name: 'Plus' }))
      yield* play.expect(field).toHaveValue('54,5')
      yield* play.type(field, '250')
      yield* play.expect(field).toHaveValue('100')
    }).pipe(over(TestHost.layer()))
  )

  test.effect('stays empty while it is typed in, on a page that keeps a zero', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, { empty: 0 })
      yield* play.focus(field)
      yield* play.type(field, '')
      yield* play.expect(kept).toHaveText('0')
      yield* play.expect(field).toHaveValue('')
      yield* play.blur(field)
      yield* play.expect(field).toHaveValue('0')
    }).pipe(over(TestHost.layer()))
  )
})
