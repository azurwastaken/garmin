import { Array as Arr, Option } from 'effect'
import type { Html } from 'effect/ui/html'

import { clock } from '../../format.ts'
import { shortDay } from '../charts/shared.ts'

import type { Column } from './columns.ts'
import { axisOf } from './night.ts'

// Bed and wake times over the period: a column a night (a week past 120 nights) from falling asleep
// to waking, the evening on top, and the period's mean night behind them as a band. Drawn in HTML,
// its words keep their size on a phone; each column names itself (on hover and to a screen reader).

type Known = Column & { readonly bed_min: number; readonly wake_min: number }
const isKnown = (column: Column): column is Known =>
  column.bed_min !== null && column.wake_min !== null

export const Schedule = <M>(
  h: Html.H<M>,
  options: {
    readonly columns: ReadonlyArray<Column>
    readonly usual: { readonly bed_min: number | null; readonly wake_min: number | null }
  }
) => {
  const known = Arr.filter(options.columns, isKnown)
  const first = known[0]
  if (first === undefined) {
    return h.p.class('note muted').children('Aucune heure de coucher sur la période.')
  }
  const { bed_min: bed, wake_min: wake } = options.usual
  const band = bed !== null && wake !== null ? { bed, wake } : null
  const axis = axisOf([
    first.bed_min,
    ...Arr.flatMap(known, (column) => [column.bed_min, column.wake_min]),
  ])
  const at = (minutes: number) => `${((minutes - axis.from) / (axis.to - axis.from)) * 100}%`
  const size = (from: number, to: number) => `${((to - from) / (axis.to - axis.from)) * 100}%`
  const last = Option.getOrUndefined(Arr.last(options.columns))
  return h.figure.class('schedule').children(
    h.div.class('schedule-plot').children(
      Arr.map(axis.ticks, (hour) =>
        h.span
          .key(`h${hour}`)
          .class('schedule-hour')
          .attr('aria-hidden', 'true')
          .style({ top: at(hour * 60) })
          .children(clock(hour * 60))
      ),
      band !== null &&
        h.span
          .class('schedule-band')
          .style({ top: at(band.bed), height: size(band.bed, band.wake) }),
      h.ol
        .class('schedule-columns')
        .attr('aria-label', 'Heures de coucher et de lever')
        .style({ gap: options.columns.length > 60 ? '1px' : '3px' })
        .children(
          Arr.map(options.columns, (column) => {
            const text = isKnown(column)
              ? `${column.label} : ${clock(column.bed_min)} à ${clock(column.wake_min)}`
              : `${column.label} : pas de donnée`
            return h.li
              .key(column.key)
              .attr('title', text)
              .children(
                isKnown(column) &&
                  h.i.attr('aria-hidden', 'true').style({
                    top: at(column.bed_min),
                    height: size(column.bed_min, column.wake_min),
                  }),
                h.span.class('sr-only').children(text)
              )
          })
        )
    ),
    h.div
      .class('schedule-days')
      .attr('aria-hidden', 'true')
      .children(
        h.span(shortDay(options.columns[0]?.key ?? first.key)),
        last !== undefined && h.span(shortDay(last.key))
      ),
    band !== null &&
      h.figcaption
        .class('legend')
        .children(
          h.span(
            h.i.attr('aria-hidden', 'true'),
            `Ta nuit moyenne, ${clock(band.bed)} à ${clock(band.wake)}`
          )
        )
  )
}
