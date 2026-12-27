import type { Html } from 'effect/ui/html'

import type { Moment } from '../../day/day.ts'
import { DoseEntry } from '../goals/dose-entry.ts'

// A goal's action with a dose has its buttons in the day's lists, in place of a row and its box; null
// for every other moment
export const DoseRow = <M>(h: Html.H<M>, moment: Moment, today: string) =>
  moment.tick?.of !== 'action' || moment.tick.dose === null
    ? null
    : h.li
        .key(moment.id)
        .class('dose-box dose-home')
        .attr('data-place', moment.place)
        .children(
          DoseEntry(h, {
            key: moment.tick.dose.asked.unit,
            props: {
              goal: moment.tick.goal,
              action: moment.tick.action,
              text: moment.title,
              detail: moment.detail ?? '',
              href: moment.href,
              today,
              dose: moment.tick.dose,
            },
          })
        )
