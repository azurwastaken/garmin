import type { Html } from 'effect/ui/html'

import type { ShownState } from '../../goals/adherence.ts'
import { Icon } from '../kit/icons.ts'

// What a day was for an action, as a mark (styles/dose.css): a tick when it was kept, half a disc when
// its short version saved it, an empty ring when it was missed, a point when it was not due, a dotted
// ring without data. For the eye alone: the words beside it say the same.
export const DayDot = <M>(h: Html.H<M>, state: ShownState) =>
  h.i
    .class('dose-dot')
    .attrs({ 'data-state': state, 'aria-hidden': 'true' })
    .children(state === 'kept' && Icon(h, 'check', 15))
