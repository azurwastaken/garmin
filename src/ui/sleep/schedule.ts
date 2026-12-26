import { Array as Arr, Number as Num, Option, Schema } from 'effect'
import { Mount, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { clock } from '../../format.ts'
import { arrowKey, FollowPointer, shortDay } from '../charts/shared.ts'
import { PointHint } from '../map/race-map.ts'

import type { Column } from './columns.ts'
import { axisOf } from './night.ts'

// Bed and wake times over the period: a column a night (a week past 120 nights) from falling asleep
// to waking, the evening on top, and the period's mean night behind them as a band. Drawn in HTML,
// its words keep their size on a phone. A night is read under the pointer or a finger, or with the
// arrow keys, on the line under the drawing (as a race's profile is); every night is in its table.

type Known = Column & { readonly bed_min: number; readonly wake_min: number }
const isKnown = (column: Column): column is Known =>
  column.bed_min !== null && column.wake_min !== null

// A night in one sentence
const nightSaid = (column: Column) =>
  isKnown(column)
    ? `${column.label} : couché ${clock(column.bed_min)}, levé ${clock(column.wake_min)}`
    : `${column.label} : pas de donnée`

const ScheduleMessage = UiSchema.TaggedEnum({
  MovedPointer: { share: Schema.NullOr(Schema.Finite) },
  // The night an arrow key, Home or End leads to
  PressedKey: { index: Schema.Finite },
  BlurredSchedule: {},
})

export const Schedule = Html.component({
  name: 'Schedule',
  props: Schema.Struct({
    columns: Json<ReadonlyArray<Column>>(),
    usual: Schema.Struct({
      bed_min: Schema.NullOr(Schema.Finite),
      wake_min: Schema.NullOr(Schema.Finite),
    }),
  }),
  model: Schema.Struct({ hover: Schema.NullOr(Schema.Finite) }),
  message: ScheduleMessage,
}).make({
  init: () => ({ hover: null }),
  update: {
    // The columns share the list's width: the share says which one is under the pointer
    MovedPointer: ($, { share }) => {
      const count = $.props.columns.length
      return $.evolve({
        hover:
          share === null || count === 0
            ? null
            : Num.clamp(Math.floor(share * count), { minimum: 0, maximum: count - 1 }),
      })
    },
    PressedKey: ($, { index }) => $.evolve({ hover: index }),
    BlurredSchedule: ($) => $.evolve({ hover: null }),
  },
  view: (h, { hover }) => {
    const { columns } = h.props
    const known = Arr.filter(columns, isKnown)
    const first = known[0]
    if (first === undefined) {
      return h.p.class('note muted').children('Aucune heure de coucher sur la période.')
    }
    const { bed_min: bed, wake_min: wake } = h.props.usual
    const band = bed !== null && wake !== null ? { bed, wake } : null
    const axis = axisOf([
      first.bed_min,
      ...Arr.flatMap(known, (column) => [column.bed_min, column.wake_min]),
    ])
    const at = (minutes: number) => `${((minutes - axis.from) / (axis.to - axis.from)) * 100}%`
    const size = (from: number, to: number) => `${((to - from) / (axis.to - axis.from)) * 100}%`
    const last = Option.getOrUndefined(Arr.last(columns))
    const hovered = hover === null ? undefined : columns[hover]
    // The arrows start from the last night measured
    const lastKnown = Option.getOrElse(Arr.findLastIndex(columns, isKnown), () => 0)
    return h.figure.class('schedule').children(
      band !== null &&
        h.figcaption
          .class('legend')
          .children(
            h.span(
              h.i.attr('aria-hidden', 'true'),
              `Ta nuit moyenne, ${clock(band.bed)} à ${clock(band.wake)}`
            )
          ),
      h.div.class('schedule-plot').children(
        Arr.map(axis.ticks, (tick) =>
          h.span
            .key(`h${tick}`)
            .class('schedule-hour')
            .attr('aria-hidden', 'true')
            .style({ top: at(tick * 60) })
            .children(clock(tick * 60))
        ),
        band !== null &&
          h.span
            .class('schedule-band')
            .style({ top: at(band.bed), height: size(band.bed, band.wake) }),
        h.ol
          .class('schedule-columns')
          .attrs({
            'aria-label': 'Heures de coucher et de lever : flèches gauche et droite pour les lire',
            tabindex: '0',
          })
          .style({ gap: columns.length > 60 ? '1px' : '3px' })
          .on(
            'keydown',
            (pressed) => {
              const index = arrowKey(pressed, columns.length, hover, lastKnown)
              return index === undefined ? undefined : ScheduleMessage.PressedKey({ index })
            },
            { preventDefault: true }
          )
          .on('blur', ScheduleMessage.BlurredSchedule())
          .onMount(
            FollowPointer().pipe(Mount.map((share) => ScheduleMessage.MovedPointer({ share })))
          )
          .children(
            Arr.map(columns, (column, index) =>
              h.li
                .key(column.key)
                .class(index === hover && 'on')
                .children(
                  isKnown(column) &&
                    h.i.attr('aria-hidden', 'true').style({
                      top: at(column.bed_min),
                      height: size(column.bed_min, column.wake_min),
                    }),
                  h.span.class('sr-only').children(nightSaid(column))
                )
            )
          )
      ),
      h.div
        .class('schedule-days')
        .attr('aria-hidden', 'true')
        .children(
          h.span(shortDay(columns[0]?.key ?? first.key)),
          last !== undefined && h.span(shortDay(last.key))
        ),
      h.p
        .class('hud-readout')
        .attr('aria-live', 'polite')
        .children(hovered === undefined ? PointHint(h, 'les nuits') : nightSaid(hovered)),
      h.details
        .class('table-view')
        .children(
          h.summary('Tableau'),
          h.table(
            h.thead(
              h.tr(
                h.th('Nuit'),
                h.th.class('num').children('Coucher'),
                h.th.class('num').children('Lever')
              )
            ),
            h.tbody(
              Arr.map(columns, (column) =>
                h.tr
                  .key(column.key)
                  .children(
                    h.td(column.label),
                    h.td
                      .class('num')
                      .children(column.bed_min === null ? '–' : clock(column.bed_min)),
                    h.td
                      .class('num')
                      .children(column.wake_min === null ? '–' : clock(column.wake_min))
                  )
              )
            )
          )
        )
    )
  },
})
