import { Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { unbroken } from '../../format.ts'
import type { SeasonReport } from '../../game/season-report.ts'
import { PROGRESSION } from '../game/parts.ts'
import { BossResults, HeldGoals, SeasonRecords } from '../game/season-figures.ts'
import { ReviewCard } from '../game/season-review.ts'
import { SeasonSheet } from '../game/season-sheet.ts'
import { reviewLead, SAID } from '../game/season-words.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { GetSeasonReview } from '../queries/get-season-review.ts'
import { AppRoute } from '../routes.ts'
import { Nowhere } from '../sub-page.ts'

// A season that is over: what it comes to, in a sentence, then its sheet and its goals beside what one keeps
// of it, its tests and its records. The game part's (see features.ts).

const TITLE = 'Bilan de saison'

const Lost = <M>(h: Html.H<M>) =>
  Nowhere(h, {
    title: 'Bilan introuvable',
    lead: 'Pas de saison terminée à cette adresse.',
    home: PROGRESSION,
  })

const Loaded = <M>(
  h: Html.H<M>,
  report: SeasonReport,
  props: { readonly today: string; readonly assistant: boolean; readonly said: boolean }
) => {
  const { season, weeks, focus, held, bosses, records } = report
  const { today, assistant } = props
  return [
    h.header
      .key('head')
      .class('page-head')
      .children(
        h.div(h.h1(TITLE), h.p.class('lead').children(unbroken(reviewLead(report, today))))
      ),
    props.said &&
      h.p.key('notice').class('season-notice').attr('role', 'status').children(SAID.changed),
    h.div
      .key('summary')
      .class('season-summary')
      .children(
        h.div
          .class('season-col')
          .children(
            SeasonSheet(h, { season, time: { weeks, state: 'over' }, focus }, today),
            held.length > 0 && HeldGoals(h, { props: { held } })
          ),
        h.div
          .class('season-col')
          .children(
            ReviewCard(h, { props: { season, today, assistant } }),
            bosses.length > 0 && BossResults(h, bosses, today),
            records.length > 0 && SeasonRecords(h, { props: { records } })
          )
      ),
  ]
}

export const SeasonReviewPage = Html.component({
  name: 'SeasonReviewPage',
  props: Schema.Struct({ route: AppRoute.subset(['SeasonReview']) }),
  // Whether it was just changed, said once
  model: Schema.Struct({ said: Schema.Boolean }),
  message: Schema.Never,
  queries: {
    review: {
      query: GetSeasonReview,
      args: ({ props }) => {
        const { id } = props.route.search
        return id === undefined ? undefined : { id }
      },
    },
  },
  restore: () => ({ said: false }),
}).make({
  init: ($) => ({ said: $.props.route.search.said === 'changed' }),
  update: ($) => $.model,
  head: () => [Head.title(TITLE)],
  view: (h, { said }) => {
    const { review } = h.queries
    if (h.props.route.search.id === undefined) {
      return h.main.children(Lost(h))
    }
    return h.main.children(
      Option.isNone(AsyncResult.value(review)) && TitleAlone(h, TITLE),
      lastRead(h, review, 'Le bilan ne se charge pas.', ({ today, report, assistant }) =>
        report === null ? Lost(h) : Loaded(h, report, { today, assistant, said })
      )
    )
  },
})
