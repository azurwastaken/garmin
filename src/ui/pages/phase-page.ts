import { Layer, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { NO_GAIN } from '../../nutrition/plan.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { GoTo, Leave } from '../leave.ts'
import { SetGain } from '../nutrition/commands.ts'
import { PhaseForm } from '../nutrition/phase-form.ts'
import { GetNutrition } from '../queries/get-nutrition.ts'
import { AppRoute } from '../routes.ts'
import { kept } from '../rpc.ts'
import { Nowhere, PageHead } from '../sub-page.ts'

// The gain of the plan under way, its two bounds put right. The nutrition part's (see features.ts).

const TITLE = 'Phase de poids'

const PhasePageNoDeps = Html.component({
  name: 'PhasePage',
  props: Schema.Struct({ route: AppRoute.subset(['Phase']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
  // The weight's own span, which one comes from
  queries: { nutrition: { query: GetNutrition, args: () => ({ span: 90 as const }) } },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title(TITLE)],
  view: (h) =>
    h.main.children(
      Option.isNone(AsyncResult.value(h.queries.nutrition)) && TitleAlone(h, TITLE),
      lastRead(h, h.queries.nutrition, 'Le poids ne se charge pas.', ({ phase }) =>
        phase?.kind === 'surplus'
          ? [
              PageHead(h, TITLE, 'Modifier la phase du plan'),
              PhaseForm(h, { props: { route: h.props.route, gain: phase.gain_kg_per_week } }),
            ]
          : Nowhere(h, {
              title: TITLE,
              lead: NO_GAIN,
              home: { href: AppRoute.Nutrition.href(), name: 'Poids' },
            })
      )
    ),
})

export const PhasePage = PhasePageNoDeps.pipe(
  Component.provide(Layer.mergeAll(Leave.layer, GoTo.layer, kept(SetGain)))
)
