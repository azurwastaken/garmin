import { Schema } from 'effect'
import { UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { fieldNumber, typedAmount } from '../../numbers.ts'

const AmountInputMessage = UiSchema.TaggedEnum({ UpdatedText: { text: Schema.String }, Left: {} })
const AmountInputEvents = UiSchema.TaggedEnum({ Typed: { value: Schema.NullOr(Schema.Finite) } })

// Nothing and zero are the same amount: a field emptied stays empty where its page keeps a 0
const reads = (text: string, value: number | null) => (typedAmount(text) ?? 0) === (value ?? 0)

// A number typed. A field's value is written back after each key, so the text stays as typed while it
// reads as the value: « 52, » is 52 on its way to 52,5. Any other value (a step, a limit) replaces it.
export const AmountInput = Html.component({
  name: 'AmountInput',
  props: Schema.Struct({ label: Schema.String, value: Schema.NullOr(Schema.Finite) }),
  // What is being typed, until the field is left
  model: Schema.Struct({ text: Schema.NullOr(Schema.String) }),
  message: AmountInputMessage,
  events: AmountInputEvents,
}).make({
  init: () => ({ text: null }),
  update: {
    UpdatedText: ($, { text }) =>
      $.evolve({ text }).emit(AmountInputEvents.Typed({ value: typedAmount(text) })),
    Left: ($) => $.evolve({ text: null }),
  },
  view: (h, { text }) =>
    h.input
      .attrs({ inputmode: 'decimal', 'aria-label': h.props.label })
      .value(text !== null && reads(text, h.props.value) ? text : fieldNumber(h.props.value))
      .on('input', ({ value }) => AmountInputMessage.UpdatedText({ text: value }))
      .on('blur', AmountInputMessage.Left()),
})
