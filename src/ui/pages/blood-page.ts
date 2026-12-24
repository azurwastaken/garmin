import { Array as Arr, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { BloodView } from '../../api/views.ts'
import type { BloodTestView } from '../../blood/analysis.ts'
import { shortDate, withYear } from '../../format.ts'
import { DeleteTest } from '../blood/delete-test.ts'
import { Explain } from '../blood/explain.ts'
import { ImportTest } from '../blood/import-test.ts'
import { Alerts, ByGroup, placed, RowList } from '../blood/rows.ts'
import { lastRead } from '../last-read.ts'
import { GetBlood } from '../queries/get-blood.ts'
import { AppRoute } from '../routes.ts'

// The blood tests (?day= one of them, the latest by default): each value against the lab's bounds
// and the test before, what can distort it, Claude's reading, and a report imported. The blood
// part's.

const TITLE = 'Prises de sang'

const DayNav = <M>(h: Html.H<M>, test: BloodTestView, today: string) =>
  h.nav
    .class('periods', 'wrap')
    .attr('aria-label', 'Bilans')
    .children(
      Arr.map(test.days, (day) =>
        h.a
          .key(day)
          .attr('href', AppRoute.Blood.href({ search: { day } }))
          .attr('aria-current', day === test.day ? 'page' : undefined)
          .class(day === test.day && 'on')
          .children(withYear(shortDate, day, today))
      )
    )

const Rows = <M>(h: Html.H<M>, test: BloodTestView, today: string) => {
  const { look, fine, unranked } = placed(test.rows)
  return [
    ...Alerts(h, test, today),
    look.length > 0 &&
      h.section.class('card').children(h.h2('À regarder'), RowList(h, 'À regarder', look, today)),
    fine.length > 0 &&
      h.section
        .class('card')
        .children(
          h.details
            .class('blood-more')
            .children(h.summary(`Dans les bornes (${fine.length})`), ByGroup(h, fine, today))
        ),
    unranked.length > 0 &&
      h.section
        .class('card')
        .children(
          h.details
            .class('blood-more')
            .children(
              h.summary(`Sans niveau (${unranked.length})`),
              RowList(h, 'Sans niveau', unranked, today)
            )
        ),
  ]
}

// The import is one instance in both layouts: what is being checked stays when the first test lands
const Loaded = <M>(h: Html.H<M>, { today, test, assistant }: BloodView) => [
  h.div
    .class('heading')
    .children(
      h.div(
        h.h1(TITLE),
        h.p
          .class('sub')
          .children(
            'Tes analyses face aux bornes du labo et à ta dernière prise. Ce n’est pas un diagnostic.'
          )
      ),
      test !== null && DayNav(h, test, today)
    ),
  test === null && h.p.class('muted').children('Aucun bilan pour l’instant.'),
  ...(test === null
    ? []
    : [
        ...Rows(h, test, today),
        Explain(h, {
          key: test.day,
          props: { day: test.day, today, reading: test.reading, assistant },
        }),
      ]),
  ImportTest(h, { props: { today, assistant } }),
  test !== null && DeleteTest(h, { key: test.day, props: { day: test.day, today } }),
]

const BloodPageNoDeps = Html.component({
  name: 'BloodPage',
  props: Schema.Struct({ route: AppRoute.subset(['Blood']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    blood: {
      query: GetBlood,
      args: ({ props }) => {
        const { day } = props.route.search
        return day === undefined ? {} : { day }
      },
    },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title(TITLE)],
  // The heading is the view's, with the tests' days: before the first read, the title alone
  view: (h) =>
    h.main.children(
      Option.isNone(AsyncResult.value(h.queries.blood)) && h.h1(TITLE),
      lastRead(h, h.queries.blood, 'Les prises de sang ne se chargent pas.', (value) =>
        Loaded(h, value)
      )
    ),
})

export const BloodPage = BloodPageNoDeps.pipe(Component.provide(GetBlood.layer))
