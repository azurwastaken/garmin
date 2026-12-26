import { Array as Arr, Number as Num, Option, String as Str, pipe } from 'effect'
import type { Html } from 'effect/ui/html'

import { plainNames } from '../../anatomy/area.ts'
import { PAIN_COLOR_VAR, painLevel } from '../../anatomy/catalog.ts'
import { daysBetween } from '../../days.ts'
import { dayLabel } from '../../format.ts'
import { PAIN_KIND_LABEL, PAIN_WHEN_LABEL } from '../../journal/body-terms.ts'
import type { BodyPin, StructureTrend } from '../../journal/history.ts'
import { Icon } from '../kit/icons.ts'

import { RevealStage } from './reveal-panel.ts'
import { levelWord, noteAge, openFirst, physioSays, physioShort, trendWords } from './words.ts'

// The body map's pane: the period's pains by area, the worst now first, each with its level, its
// trend as a line and what a physio's rule of thumb makes of it; an area opened, its notes. View
// functions of the page's `h`: the page maps each action to its own message.

// The history line's box, in its own units: room above the dots for their figures, under the base
// for the period's two ends
const WIDTH = 312
const HEIGHT = 88
const PAD = 8
const TOP = 22
const BASE = 64

// An area's pains over the period as one line: x by day from `from` to `to`, y from 0 to 10
const historyPoints = (
  series: ReadonlyArray<{ readonly day: string; readonly pain: number }>,
  period: { readonly from: string; readonly to: string }
): ReadonlyArray<readonly [x: number, y: number]> => {
  const span = Num.max(daysBetween(period.from, period.to), 1)
  return Arr.map(series, ({ day, pain }) => [
    Num.round(
      PAD +
        ((WIDTH - 2 * PAD) *
          Num.clamp(daysBetween(period.from, day), { minimum: 0, maximum: span })) /
          span,
      1
    ),
    Num.round(BASE - ((BASE - TOP) * pain) / 10, 1),
  ])
}

// An area's history as one line over the period: each note a dot with its figure, the period's
// first and last days under the base
const HistoryLine = <M>(
  h: Html.H<M>,
  trend: StructureTrend,
  period: { readonly from: string; readonly to: string }
) => {
  const points = historyPoints(trend.series, period)
  const edge = (day: string, x: number, anchor: 'start' | 'end') =>
    h.svgText.attrs({ x: String(x), y: String(HEIGHT - 4), 'text-anchor': anchor }).children(day)
  return h.svg
    .class('body-history')
    .attrs({
      viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
      role: 'img',
      'aria-label': `Ses notes sur la période : ${pipe(
        trend.series,
        Arr.map(({ day, pain }) => `${pain} sur 10 le ${dayLabel(day)}`),
        Arr.join(', ')
      )}`,
    })
    .children(
      h.line.class('body-history-base').attrs({
        x1: String(PAD),
        x2: String(WIDTH - PAD),
        y1: String(BASE),
        y2: String(BASE),
      }),
      points.length > 1 &&
        h.polyline.attrs({
          points: pipe(
            points,
            Arr.map(([x, y]) => `${x},${y}`),
            Arr.join(' ')
          ),
        }),
      // By position: two notes of one day are two dots
      Arr.map(Arr.zip(points, trend.series), ([[x, y], { pain }], index) =>
        h.g.key(String(index)).children(
          h.circle.attrs({ cx: String(x), cy: String(y), r: '4' }).style(levelColor(pain)),
          h.svgText
            .class('body-history-figure')
            .attrs({ x: String(x), y: String(y - 10), 'text-anchor': 'middle' })
            .children(String(pain))
        )
      ),
      edge(dayLabel(period.from), PAD, 'start'),
      edge(dayLabel(period.to), WIDTH - PAD, 'end')
    )
}

const levelColor = (pain: number) => ({
  color: `var(${PAIN_COLOR_VAR[painLevel(pain)]})`,
  fill: `var(${PAIN_COLOR_VAR[painLevel(pain)]})`,
})

// A level as a figure in its colour, with its word for whoever does not see the colour
const Level = <M>(h: Html.H<M>, pain: number) =>
  h.span
    .class('body-level')
    .style(levelColor(pain))
    .children(h.b(String(pain)), h.small('/10'))

// « Modérée · en baisse, 7 puis 4 », « Légère · une note, lun. 21 déc. »
const rowTrend = (trend: StructureTrend) => {
  const words = trendWords(trend)
  const said = `${Str.toLowerCase(Str.slice(words, 0, 1))}${Str.slice(words, 1)}`
  const when = trend.series.length > 1 ? '' : `, ${dayLabel(trend.last_day)}`
  return `${Str.capitalize(levelWord(trend.latest_pain))} · ${said}${when}`
}

const nameOf = (trend: StructureTrend) => Str.capitalize(trend.names?.label ?? trend.structure)

// What one says first (« Mollet droit »), the anatomical name under it when it is another; without
// an everyday name, the catalog's label
const titleOf = (trend: StructureTrend) => {
  const plain = trend.names === null ? null : plainNames(trend.names.label)
  return plain === null
    ? { title: nameOf(trend), anatomical: null }
    : { title: Str.capitalize(plain.area.name), anatomical: plain.anatomical }
}

// « Ta note a 11 jours »
const ageWords = (age: number) => `Ta note a ${age} jours`

// The period's areas, each a button that opens it
export const PainRows = <M>(
  h: Html.H<M>,
  history: {
    readonly from: string
    readonly to: string
    readonly structures: ReadonlyArray<StructureTrend>
    readonly pins: ReadonlyArray<BodyPin>
  },
  opened: { readonly structure: string; readonly side: string } | null,
  actions: {
    readonly open: (trend: StructureTrend) => M
    // An area whose last note is old, told again from its last figure
    readonly retell: (trend: StructureTrend) => M
  }
) => {
  const regionOf = (trend: StructureTrend) =>
    pipe(
      Arr.findFirst(history.pins, (pin) => pin.body.structure === trend.structure),
      Option.flatMapNullishOr((pin) => pin.region),
      Option.getOrNull
    )
  return h.ul
    .class('body-rows')
    .attr('aria-label', 'Tes douleurs')
    .children(
      Arr.map(openFirst(history.structures, history.to), (trend) => {
        const key = `${trend.structure}/${trend.side}`
        const on =
          opened !== null && opened.structure === trend.structure && opened.side === trend.side
        const { title, anatomical } = titleOf(trend)
        const age = noteAge(trend, history.to)
        return h.li
          .key(key)
          .class(age !== null && 'body-row-old')
          .children(
            h.button
              .attrs({ type: 'button', 'aria-expanded': on ? 'true' : 'false' })
              .class('body-row', on && 'on')
              .on('click', actions.open(trend))
              .children(
                Level(h, trend.latest_pain),
                h.span
                  .class('body-row-main')
                  .children(
                    h.strong(title),
                    anatomical !== null && h.small.class('body-row-anatomy').children(anatomical),
                    h.span.class('body-row-trend').children(rowTrend(trend))
                  ),
                age === null &&
                  h.span
                    .class('tag body-row-physio')
                    .children(
                      Icon(h, 'bandage', 16),
                      physioShort(trend, regionOf(trend), history.to)
                    )
              ),
            // An old note's advice waits for a fresh one: its age, and the way to tell it again
            age !== null &&
              h.div.class('body-row-foot').children(
                h.span.class('tag').children(ageWords(age)),
                h.button
                  .attrs({ type: 'button', 'aria-label': `Redis-moi : ${title}` })
                  .class('secondary small')
                  .on('click', actions.retell(trend))
                  .children('Redis-moi')
              )
          )
      })
    )
}

// One note of an area: its level, its kind and moments, its day, the user's words
const NoteLine = <M>(h: Html.H<M>, pin: BodyPin) => {
  const moments = pipe(
    pin.body.when,
    Arr.map((moment) => PAIN_WHEN_LABEL[moment]),
    Arr.join(', ')
  )
  return h.li
    .key(pin.time)
    .children(
      Level(h, pin.body.pain),
      h.div
        .class('line-main')
        .children(
          h.span
            .class('body-note-what')
            .children(
              Str.capitalize(PAIN_KIND_LABEL[pin.body.kind]),
              moments === '' ? '' : `, ${moments}`
            ),
          h.small(
            dayLabel(pin.day),
            pin.body.since === undefined ? '' : ` · depuis le ${dayLabel(pin.body.since)}`
          ),
          h.p.class('note').children(pin.text)
        )
    )
}

// An area opened: what the physio's rule says, its notes the latest first, and a new note
export const AreaView = <M>(
  h: Html.H<M>,
  area: {
    readonly trend: StructureTrend
    readonly pins: ReadonlyArray<BodyPin>
    readonly period: { readonly from: string; readonly to: string }
  },
  // `retell`: a new note from the last figure, for an area whose last note is old
  actions: { readonly close: M; readonly noteAgain: M; readonly retell: M }
) => {
  const { trend, pins, period } = area
  const { title, anatomical } = titleOf(trend)
  const age = noteAge(trend, period.to)
  const region = pipe(
    Arr.head(pins),
    Option.flatMapNullishOr((pin) => pin.region),
    Option.getOrNull
  )
  return h.section
    .key(`${trend.structure}/${trend.side}`)
    .class('card body-area')
    .onMount(RevealStage())
    .children(
      h.div
        .class('body-panel-head')
        .children(
          h.div(
            h.h2(title),
            anatomical !== null && h.p.class('body-row-anatomy').children(anatomical),
            h.p
              .class('note')
              .children(
                trend.series.length > 1
                  ? `${trendWords(trend)}, ${trend.series.length} notes`
                  : `Une note, ${dayLabel(trend.last_day)}`
              )
          ),
          h.button
            .attrs({ type: 'button', 'aria-label': 'Fermer' })
            .class('icon-button')
            .on('click', actions.close)
            .children(Icon(h, 'x'))
        ),
      h.p
        .class('body-physio')
        .children(
          Icon(h, 'bandage', 18),
          age === null
            ? h.span(
                physioSays(trend, region, period.to),
                ' ',
                h.span.class('muted').children('Une règle de prudence, pas un diagnostic.')
              )
            : h.span(`${ageWords(age)}. Redis-moi où elle en est pour un conseil à jour.`)
        ),
      HistoryLine(h, trend, period),
      h.ul
        .class('lines body-notes')
        .attr('aria-label', 'Ses notes')
        .children(Arr.map(Arr.reverse(pins), (pin) => NoteLine(h, pin))),
      h.button
        .attr('type', 'button')
        .class('primary')
        .on('click', age === null ? actions.noteAgain : actions.retell)
        .children(age === null ? 'Noter à nouveau' : 'Redis-moi')
    )
}
