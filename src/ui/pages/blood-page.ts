import { Array as Arr, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { BloodView } from '../../api/views.ts'
import type { BloodTestView } from '../../blood/analysis.ts'
import { longDay, shortDate, withYear } from '../../format.ts'
import { DeleteTest } from '../blood/delete-test.ts'
import { Explain } from '../blood/explain.ts'
import { ImportTest } from '../blood/import-test.ts'
import { Alerts, ByGroup, placed, RowList } from '../blood/rows.ts'
import { bloodLead } from '../blood/words.ts'
import { lastRead } from '../last-read.ts'
import { GetBlood } from '../queries/get-blood.ts'
import { AppRoute } from '../routes.ts'

// The blood tests (?day= one of them, the latest by default): how many values sit in the lab's
// range, the ones to look at first on a bar of their range, the others by family, folded; Claude's
// reading and what to ask the doctor, a report added one step at a time. The blood part's.

const TITLE = 'Bilans'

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
      h.section
        .class('blood-look')
        .children(
          h.h2('À regarder d’abord'),
          h.p.class('sub').children('Ce que les règles relèvent, pas un diagnostic.'),
          RowList(h, 'À regarder', look, today)
        ),
    (fine.length > 0 || unranked.length > 0) &&
      h.section
        .class('blood-others')
        .children(
          h.h2(look.length > 0 ? 'Les autres, par famille' : 'Tes valeurs, par famille'),
          ...ByGroup(h, fine, today),
          unranked.length > 0 &&
            h.details
              .class('blood-family')
              .children(
                h.summary(
                  h.span.class('blood-family-name').children('Sans norme'),
                  h.span
                    .class('blood-family-count')
                    .children(unranked.length === 1 ? '1 valeur' : `${unranked.length} valeurs`)
                ),
                RowList(h, 'Sans norme', unranked, today)
              )
        ),
  ]
}

// How the page reads a test, folded at its end
const Method = <M>(h: Html.H<M>) =>
  h.details
    .class('blood-method')
    .children(
      h.summary('Comment c’est lu'),
      h.p(
        'La norme est celle que ton labo imprime à côté de chaque valeur. Une valeur hors norme, ou qui a bougé plus que la variation normale d’une prise à l’autre, passe en tête.'
      ),
      h.p(
        'La variation normale vient de l’étude EuBIVAS, les seuils d’alerte de ceux pour lesquels un labo britannique appelle le médecin (RCPath). Ce qui peut fausser une valeur vient de tes séances, de tes compléments et de tes jours malade.'
      ),
      h.p('C’est une lecture par des règles, pas un diagnostic. Ton médecin a le dernier mot.')
    )

const Loaded = <M>(h: Html.H<M>, { today, test, assistant }: BloodView) => {
  return [
    h.header
      .class('page-head')
      .children(
        h.div(
          test !== null &&
            h.p.class('kicker').children(`Prise de sang du ${withYear(longDay, test.day, today)}`),
          h.h1(TITLE),
          h.p
            .class('lead')
            .children(
              test === null
                ? 'Aucun bilan pour l’instant. Ajoute ta dernière prise de sang, tu verras chaque valeur face à la norme de ton labo.'
                : bloodLead(test.rows)
            )
        ),
        test !== null &&
          h.div
            .class('blood-days')
            .children(
              test.days.length > 1 && DayNav(h, test, today),
              DeleteTest(h, { key: test.day, props: { day: test.day, today } })
            )
      ),
    test !== null &&
      h.div.class('with-pane').children(
        h.div.class('blood-main').children(...Rows(h, test, today)),
        h.div.class('pane blood-side').children(
          Explain(h, {
            key: test.day,
            props: { day: test.day, today, reading: test.reading, assistant },
          }),
          Method(h)
        )
      ),
    // Third in both states, so the same instance carries over when the first test lands
    ImportTest(h, { key: 'import', props: { today, assistant, first: test === null } }),
  ]
}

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
    h.main.class('blood-page').children(
      Option.isNone(AsyncResult.value(h.queries.blood)) && h.h1(TITLE),
      lastRead(h, h.queries.blood, 'Les prises de sang ne se chargent pas.', (value) =>
        Loaded(h, value)
      )
    ),
})

export const BloodPage = BloodPageNoDeps.pipe(Component.provide(GetBlood.layer))
