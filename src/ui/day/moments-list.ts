import { Array as Arr, pipe } from 'effect'
import type { Html } from 'effect/ui/html'

import type { DayView, Moment } from '../../day/day.ts'
import { minuteOf } from '../../days.ts'
import { Icon } from '../kit/icons.ts'

import { stopsOf } from './dial.ts'
import { DoseRow } from './dose-row.ts'
import { isDosed, momentIcon, momentWhen } from './moment-look.ts'
import { pastSaid } from './thread-words.ts'
import { MomentTick } from './tick.ts'

// The day's moments as rows, the same in every arrangement of the home page: what it is, when, the
// box of what can be ticked; the row opens its page.

export const MomentMark = <M>(h: Html.H<M>, moment: Moment, size = 18) =>
  h.span
    .class('moment-mark')
    .attr('data-place', moment.place)
    .children(Icon(h, momentIcon(moment), size))

// A row says no hour for what has none, nor « Fait » beside the box that shows it
const saysWhen = ({ clock, state, tick }: Moment) =>
  clock !== null || (state !== 'ahead' && (state !== 'done' || tick === null))

const Row = <M>(h: Html.H<M>, moment: Moment, today: string) =>
  DoseRow(h, moment, today) ??
  h.li
    .key(moment.id)
    .class('moment')
    .attrs({ 'data-place': moment.place, 'data-state': moment.state })
    .children(
      MomentMark(h, moment),
      h.div
        .class('moment-main')
        .children(
          moment.href === null
            ? h.span.class('moment-title').children(moment.title)
            : h.a.class('moment-title').attr('href', moment.href).children(moment.title),
          moment.detail !== null && h.small(moment.detail)
        ),
      saysWhen(moment) &&
        h.span.class('moment-when', moment.clock === null && 'said').children(momentWhen(moment)),
      MomentTick(h, moment, { today, look: 'box' })
    )

export const MomentRows = <M>(h: Html.H<M>, moments: ReadonlyArray<Moment>, today: string) =>
  h.ol.class('day-moments').children(Arr.map(moments, (moment) => Row(h, moment, today)))

// The day in order: what is now and has no hour is in it, at now; the others without one are free,
// and so is an action with a dose: its buttons stay where they are, before it is noted and after
export const dayOf = (view: DayView) => ({
  timed: pipe(
    stopsOf(view.moments, view.anytime, minuteOf(view.clock)),
    Arr.map(({ moment }) => moment),
    Arr.filter((moment) => !isDosed(moment))
  ),
  free: Arr.filter(view.anytime, (moment) => moment.state !== 'now' || isDosed(moment)),
})

// What is done, on one line until it is asked for
export const DoneFold = <M>(h: Html.H<M>, done: ReadonlyArray<Moment>, view: DayView) =>
  h.details
    .class('day-done')
    .children(
      h.summary(
        h.span
          .class('day-marks')
          .children(
            Arr.map(Arr.take(done, 4), (moment) => MomentMark(h, moment, 15).key(moment.id))
          ),
        h.span(pastSaid(done.length, 0, view.clock))
      ),
      MomentRows(h, done, view.today)
    )
