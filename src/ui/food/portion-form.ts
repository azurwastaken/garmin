import { Array as Arr, Result, Schema, String as Str } from 'effect'
import { Component, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { PORTION_FIELDS, PortionJson } from '../../food/food.ts'
import type { PortionField, Wrong } from '../../food/food.ts'
import {
  missingWords,
  portionHeld,
  portionShown,
  portionTyped,
  TypedPortionJson,
} from '../../food/portion.ts'
import type { Known, Macro, TypedPortion } from '../../food/portion.ts'
import { fmt } from '../../format.ts'
import { typedNumber } from '../../numbers.ts'
import { Stat } from '../game/parts.ts'
import { Fold } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import { FormEnd, FormField, SentJson } from '../sub-page.ts'

import { unitSaid } from './words.ts'

// The form of a portion (styles/plate.css): the amount eaten, the figures it is worked out of, and beside
// them what that amount holds (food/portion.ts). Of a food of the diary put right, or of a product
// completed. What becomes of what it sends is its parent's, who says it by `sent`

const FIGURES = [
  { figure: 'kcal', name: 'Énergie', unit: 'kcal' },
  { figure: 'protein', name: 'Protéines', unit: 'g' },
  { figure: 'carb', name: 'Glucides', unit: 'g' },
  { figure: 'fat', name: 'Lipides', unit: 'g' },
] as const

// What its figures are for
const basisOf = ({ quantity }: Known) => {
  if (quantity === null) {
    return 'En tout'
  }
  return quantity.unit === 'portion' ? 'Pour une portion' : `Pour 100\u00A0${quantity.unit}`
}

const PortionFormMessage = UiSchema.TaggedEnum({
  Typed: { field: Schema.Literals(PORTION_FIELDS), value: Schema.String },
  Submitted: {},
  PressedCancel: {},
})
type H = Html.H<typeof PortionFormMessage.Type>

// Touched: what was refused is no longer what is typed
const PortionFormEvents = UiSchema.TaggedEnum({
  Portioned: { portion: PortionJson, typed: TypedPortionJson },
  Touched: {},
  Cancelled: {},
})

// Where the focus goes: to what is wrong, or to what has changed
const Field = Html.ref('Field', 'input')
const Notice = Html.ref('Notice', 'div')
const silent = () => Component.noop
const focusField = (field: PortionField) => HtmlCommand.focus(Field.at(field), silent)
const focusNotice = HtmlCommand.focus(Notice, silent)

// What was typed before the food changed elsewhere, kept to read beside what it is now
const Lost = (h: H, typed: TypedPortion, known: Known) => {
  const said = (value: string) => (Str.trim(value) === '' ? '–' : Str.trim(value))
  return [
    h.div
      .ref(Notice)
      .class('plate-changed')
      .attrs({ role: 'alert', tabindex: '-1' })
      .children(
        Icon(h, 'history', 18),
        h.div(
          h.h3('Cet aliment a changé entre-temps.'),
          h.p
            .class('dose-text')
            .children('Voici ses valeurs actuelles. Ta saisie n’a pas été enregistrée.')
        )
      ),
    h.div.class('plate-lost').children(
      Fold(h, { icon: null, words: 'Revoir ma saisie' }, [
        known.quantity !== null &&
          Stat(h, {
            label: 'Quantité mangée',
            value: said(typed.amount),
            unit: unitSaid(known.quantity.unit, typedNumber(typed.amount) ?? 0),
          }),
        h.p.class('kicker').children(basisOf(known)),
        h.div(
          Arr.map(FIGURES, ({ figure, name, unit }) =>
            Stat(h, { label: name, value: said(typed[figure]), unit })
          )
        ),
      ])
    ),
  ]
}

export const PortionForm = Html.component({
  name: 'PortionForm',
  props: Schema.Struct({
    name: Schema.String,
    known: Json<Known>(),
    // The macros that may stay unknown
    optional: Json<ReadonlyArray<Macro>>(),
    submit: Schema.String,
    sent: SentJson,
    // What was typed of it before it changed elsewhere
    lost: Schema.NullOr(TypedPortionJson),
  }),
  model: Schema.Struct({ typed: TypedPortionJson, wrong: Json<Wrong | null>() }),
  message: PortionFormMessage,
  events: PortionFormEvents,
}).make({
  init: ($) => {
    const model = { typed: portionShown($.props.known), wrong: null }
    return $.props.lost === null ? model : $.set(model).run(focusNotice)
  },
  update: ($, message) => {
    const { known, optional, sent } = $.props
    const { typed } = $.model
    if (sent._tag === 'Sending') {
      return $.model
    }
    return PortionFormMessage.match(message, {
      Typed: ({ field, value }) =>
        $.evolve({ typed: { ...typed, [field]: value }, wrong: null }).emit(
          PortionFormEvents.Touched()
        ),
      Submitted: () =>
        Result.match(portionTyped(typed, known, optional), {
          onFailure: (wrong) => $.evolve({ wrong }).run(focusField(wrong.field)),
          onSuccess: (portion) => $.emit(PortionFormEvents.Portioned({ portion, typed })),
        }),
      PressedCancel: () => $.emit(PortionFormEvents.Cancelled()),
    })
  },
  view: (h, { typed, wrong }) => {
    const { name, known, optional, submit, sent, lost } = h.props
    const { quantity } = known
    const held = portionHeld(typed, known)
    const missing = missingWords(known, optional)
    const isHeld = sent._tag === 'Sending'
    const field = (of: PortionField, label: string) =>
      FormField(h, {
        label,
        value: typed[of],
        ref: Field.at(of),
        attrs: { inputmode: 'decimal', autocomplete: 'off' },
        isHeld,
        isWrong: wrong?.field === of,
        typed: (value) => PortionFormMessage.Typed({ field: of, value }),
      })
    return h.div.class('with-pane plate').children(
      h.form
        .class('card plate-form')
        .attr('novalidate', '')
        .on('submit', PortionFormMessage.Submitted())
        .children(
          h.h2(name),
          lost === null
            ? missing !== null &&
                h.p.class('note plate-note').children(Icon(h, 'circle-alert', 18), missing)
            : Lost(h, lost, known),
          quantity !== null &&
            field(
              'amount',
              `Quantité mangée (${quantity.unit === 'portion' ? 'portions' : quantity.unit})`
            ),
          h.p.class('kicker').children(basisOf(known)),
          h.div
            .class('plate-fields')
            .children(
              Arr.map(FIGURES, ({ figure, name: label, unit }) =>
                field(figure, `${label} (${unit})`)
              )
            ),
          FormEnd(h, {
            words: submit,
            icon: 'check',
            isHeld,
            error: wrong?.words ?? (sent._tag === 'Refused' ? sent.words : null),
            left: PortionFormMessage.PressedCancel(),
          })
        ),
      h.section
        .class('card plate-portion')
        .children(
          h.h2('Pour ta portion'),
          h.div
            .class('plate-figures')
            .children(
              Arr.map(FIGURES, ({ figure, name: label, unit }) =>
                Stat(h, { label, value: fmt(held[figure], 1), unit })
              )
            ),
          quantity !== null && h.p.class('note').children('Les valeurs suivent la quantité mangée.')
        )
    )
  },
})
