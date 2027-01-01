import { Layer, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { lastRead, TitleAlone } from '../last-read.ts'
import { GoTo, Leave } from '../leave.ts'
import { EraseMeasurements, SaveMeasurements } from '../nutrition/commands.ts'
import { MeasureForm } from '../nutrition/measure-form.ts'
import { NOT_LOADED } from '../nutrition/measure-words.ts'
import { GetMeasurements } from '../queries/get-measurements.ts'
import { AppRoute } from '../routes.ts'
import { kept } from '../rpc.ts'

// A day's sheet of measurements, noted, put right or erased (nutrition/measure-form.ts). Done, it gives its
// place in the history to the last sheet's page, which says so. The nutrition part's (see features.ts).

const TITLE = 'Noter les mesures'

const MeasureFormPageNoDeps = Html.component({
  name: 'MeasureFormPage',
  props: Schema.Struct({ route: AppRoute.subset(['MeasureForm']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { measurements: { query: GetMeasurements, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title(TITLE)],
  view: (h) =>
    h.main.children(
      Option.isNone(AsyncResult.value(h.queries.measurements)) && TitleAlone(h, TITLE),
      lastRead(h, h.queries.measurements, NOT_LOADED, (view) => [
        MeasureForm(h, { props: { route: h.props.route, view } }),
      ])
    ),
})

export const MeasureFormPage = MeasureFormPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(Leave.layer, GoTo.layer, kept(SaveMeasurements), kept(EraseMeasurements))
  )
)
