import { Array as Arr, Order, pipe } from 'effect'
import type { Html } from 'effect/ui/html'

import { clock, hours } from '../../format.ts'
import type { SleepNight, UsualNight } from '../../stats.ts'

// The night as one drawing: from falling asleep to waking on the clock, the usual night behind it,
// its stages laid end to end by their length in one violet ramp (awake apart), and each stage's
// length in words under it. The watch gives each stage's total, not when it came: the method says so.

// The stages, deepest first: their class picks the ramp's step (sleep.css)
export const STAGE_RAMP = [
  { key: 'deep', label: 'Profond' },
  { key: 'rem', label: 'Paradoxal' },
  { key: 'light', label: 'Léger' },
  { key: 'awake', label: 'Éveillé' },
] as const

const stageSeconds = (night: SleepNight, key: (typeof STAGE_RAMP)[number]['key']) =>
  night[`${key}_s`] ?? 0

// The clock's span shown: whole hours, half an hour at least around the night and the usual one
export const axisOf = (minutes: Arr.NonEmptyReadonlyArray<number>) => {
  const from = Math.floor((pipe(minutes, Arr.min(Order.Number)) - 30) / 60) * 60
  const to = Math.ceil((pipe(minutes, Arr.max(Order.Number)) + 30) / 60) * 60
  return { from, to, ticks: Arr.filter(Arr.range(from / 60, to / 60), (h) => h % 2 === 0) }
}

const at = (minutes: number, axis: { readonly from: number; readonly to: number }) =>
  `${((minutes - axis.from) / (axis.to - axis.from)) * 100}%`

// 22 h, 0 h, from an hour after noon
const hourLabel = (hour: number) => `${(hour + 12) % 24} h`

export const NightStrip = <M>(h: Html.H<M>, night: SleepNight, usual: UsualNight) => {
  const { bed_min: bed, wake_min: wake } = night
  if (bed === null || wake === null) {
    return null
  }
  const band =
    usual.bed_min !== null && usual.wake_min !== null
      ? { bed: usual.bed_min, wake: usual.wake_min }
      : null
  const axis = axisOf(band === null ? [bed, wake] : [bed, wake, band.bed, band.wake])
  const span = (from: number, to: number) => ({
    left: at(from, axis),
    width: `calc(${at(to, axis)} - ${at(from, axis)})`,
  })
  return h.div
    .class('night-strip')
    .attr('role', 'img')
    .attr(
      'aria-label',
      `Endormi à ${clock(bed)}, levé à ${clock(wake)}${band === null ? '' : `, d’habitude de ${clock(band.bed)} à ${clock(band.wake)}`}`
    )
    .children(
      h.div
        .class('night-times')
        .attr('aria-hidden', 'true')
        .style({ marginLeft: at(bed, axis), width: span(bed, wake).width })
        .children(h.span(clock(bed)), h.span(clock(wake))),
      h.div.class('night-track').children(
        band !== null && h.span.class('night-usual').style(span(band.bed, band.wake)),
        h.div
          .class('night-bar')
          .style(span(bed, wake))
          .children(
            Arr.map(STAGE_RAMP, (stage) =>
              h.i
                .key(stage.key)
                .class(`stage ${stage.key}`)
                .style({ flexGrow: String(stageSeconds(night, stage.key)) })
            )
          )
      ),
      h.div
        .class('night-ticks')
        .attr('aria-hidden', 'true')
        .children(
          Arr.map(axis.ticks, (hour) =>
            h.span
              .key(String(hour))
              .class(hour * 60 === axis.from && 'opens')
              .style({ left: at(hour * 60, axis) })
              .children(hourLabel(hour))
          )
        )
    )
}

// Each stage's length beside its colour
export const Stages = <M>(h: Html.H<M>, night: SleepNight) =>
  h.ul
    .class('stages')
    .attr('aria-label', 'Les phases de la nuit')
    .children(
      Arr.map(STAGE_RAMP, (stage) =>
        h.li
          .key(stage.key)
          .children(
            h.i.class(`stage ${stage.key}`),
            h.span(stage.label),
            h.b(hours(stageSeconds(night, stage.key)))
          )
      )
    )
