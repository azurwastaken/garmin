import { String as Str } from 'effect'
import type { Html } from 'effect/ui/html'

import { fmt } from '../../format.ts'
import { Icon } from '../kit/icons.ts'

import { stepped, typedStep } from './run.ts'

// A number typed or stepped one tap at a time: a load, the reps done, a machine's steps. Big, in
// the player: the figure read at arm's length, its two buttons a thumb wide.
export const Stepper = <M>(
  h: Html.H<M>,
  options: {
    readonly label: string
    readonly value: number | null
    readonly step: number
    readonly unit: string
    readonly onChange: (value: number | null) => M
    readonly big?: boolean
  }
) => {
  const { label, value, step, unit, onChange } = options
  return h.div.class('stepper', options.big === true && 'big').children(
    h.span.class('stepper-label').children(label),
    h.div.class('stepper-row').children(
      h.button
        .attrs({ type: 'button', 'aria-label': `${label} : moins ${fmt(step, 2)}` })
        .class('stepper-button')
        .on('click', onChange(stepped(value, -step)))
        .children(Icon(h, 'minus', 24)),
      h.span.class('stepper-value').children(
        h.input
          .attrs({ inputmode: 'decimal', 'aria-label': label })
          .value(value === null ? '' : Str.replace(String(value), '.', ','))
          .on('input', ({ value: typed }) => onChange(typedStep(typed))),
        h.span.class('stepper-unit').children(unit)
      ),
      h.button
        .attrs({ type: 'button', 'aria-label': `${label} : plus ${fmt(step, 2)}` })
        .class('stepper-button')
        .on('click', onChange(stepped(value, step)))
        .children(Icon(h, 'plus', 24))
    )
  )
}
