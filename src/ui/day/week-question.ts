import { Schema } from 'effect'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import type { CheckIn } from '../../day/day.ts'
import { weekdayName } from '../../format.ts'
import { isSession } from '../../goals/levers.ts'
import { ActionNudge } from '../goals/nudge.ts'
import { Icon } from '../kit/icons.ts'

// Why the week was lost, in the evening's check-in: the control of its goal's card
// (goals/nudge.ts), once a week a goal. One question a visit: the first one keeps its place once it
// is answered, and is taken away when its day was noted elsewhere (styles/check-in.css); another
// goal's waits.

export const WeekQuestion = Html.component({
  name: 'WeekQuestion',
  props: Schema.Struct({ ask: Json<CheckIn['ask']>(), day: Schema.String }),
  model: Schema.Struct({ first: Json<CheckIn['ask']>() }),
  message: Schema.Never,
  restore: false,
}).make({
  init: ({ props }) => ({ first: props.ask }),
  update: ($) => $.model,
  view: (h, { first }) => {
    if (first === null) {
      return h.div
    }
    const { goal, row, day } = first
    const { ask } = h.props
    const weekday = weekdayName(day)
    return h.div.class('card check-in-ask').children(
      h.p.class('kicker').children(Icon(h, 'history', 18), `Cette semaine · ${row.action.text}`),
      h.p
        .class('sub')
        .children(isSession(row.action) ? `Pour la séance de ${weekday}.` : `Pour ${weekday}.`),
      ActionNudge(h, {
        key: 'nudge',
        props: {
          goal,
          row,
          // Not asked any more, its control says the answer given here, or nothing
          nudge:
            ask?.goal === goal && ask.day === day
              ? { kind: 'ask', action: row.action.id, day }
              : null,
          today: h.props.day,
        },
      })
    )
  },
})
