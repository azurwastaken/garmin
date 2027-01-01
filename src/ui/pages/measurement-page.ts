import { Array as Arr, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { Entry, MeasurementsView, Part } from '../../nutrition/measure.ts'
import { Icon } from '../kit/icons.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { changeWords, cm, NONE_YET, NOT_LOADED, PART_NAMES } from '../nutrition/measure-words.ts'
import { dateSaid } from '../nutrition/words.ts'
import { GetMeasurements } from '../queries/get-measurements.ts'
import { AppRoute } from '../routes.ts'
import { Nowhere, PageHead, PlateLink, PlateRow } from '../sub-page.ts'

// One part of the body over time: where it stands on the last sheet, then each day it was taken. The
// nutrition part's (see features.ts).

const LIST = { href: AppRoute.Measurements.href(), name: 'Mensurations' }

const Standing = <M>(h: Html.H<M>, { parts, today }: MeasurementsView, last: Entry, part: Part) => {
  const value = last[part]
  const before = Option.match(
    Arr.findFirst(parts, (one) => one.part === part),
    { onNone: () => null, onSome: (one) => one.before }
  )
  const since =
    before === null
      ? 'Première saisie'
      : `${changeWords(before.change_cm)} depuis le ${dateSaid(before.day, today)}`
  return h.section
    .class('card plate-paper')
    .children(
      h.p.class('kicker').children(Icon(h, 'ruler', 16), 'Évolution'),
      h.h2(value === undefined ? 'Mesure absente' : cm(value)),
      h.p.class('note').children(value === undefined ? 'Aucune mesure ce jour-là.' : since)
    )
}

// The last sheet's day, whether it has the part or not, then those that have it: each to its sheet
const Taken = <M>(h: Html.H<M>, { days, today }: MeasurementsView, part: Part) =>
  h.section.class('card plate-ways').children(
    h.h2('Mesures'),
    h.ul.class('plate-rows').children(
      Arr.map(
        Arr.filter(days, (sheet, index) => index === 0 || sheet[part] !== undefined),
        (sheet) => {
          const { day } = sheet
          const value = sheet[part]
          return PlateRow(
            h,
            {
              href: AppRoute.MeasureForm.href({ search: { day: day === today ? undefined : day } }),
              name: dateSaid(day, today),
              words: value === undefined ? '–' : cm(value),
            },
            'pencil'
          )
        }
      )
    ),
    PlateLink(h, { href: LIST.href, icon: 'arrow-left', words: 'Toutes les mesures' })
  )

export const MeasurementPage = Html.component({
  name: 'MeasurementPage',
  props: Schema.Struct({ route: AppRoute.subset(['Measurement']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { measurements: { query: GetMeasurements, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: ({ props }) => [Head.title(PART_NAMES[props.route.params.part])],
  view: (h) => {
    const { part } = h.props.route.params
    const title = PART_NAMES[part]
    return h.main.children(
      Option.isNone(AsyncResult.value(h.queries.measurements)) && TitleAlone(h, title),
      lastRead(h, h.queries.measurements, NOT_LOADED, (view) => {
        const [last] = view.days
        return last === undefined
          ? Nowhere(h, { title, lead: NONE_YET, home: LIST })
          : [
              PageHead(h, title, LIST.name),
              h.div
                .key('part')
                .class('with-pane plate')
                .children(Standing(h, view, last, part), Taken(h, view, part)),
            ]
      })
    )
  },
})
