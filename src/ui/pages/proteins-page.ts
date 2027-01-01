import { Option, Schema, String as Str } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { daysBetween } from '../../days.ts'
import { fmt, shortDate, spanWords } from '../../format.ts'
import { PROTEIN_DAYS } from '../../nutrition/eaten.ts'
import type { ProteinDays } from '../../nutrition/eaten.ts'
import type { NutritionView } from '../../nutrition/nutrition.ts'
import { Stat } from '../game/parts.ts'
import { Icon } from '../kit/icons.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { notedWords } from '../nutrition/words.ts'
import { GetNutrition } from '../queries/get-nutrition.ts'
import { AppRoute } from '../routes.ts'
import { PageHead, PlateLink } from '../sub-page.ts'

// The protein eaten a day, over the days before today whose food is noted whole; the plan's while they are
// too few (nutrition/eaten.ts). The nutrition part's (see features.ts).

const TITLE = 'Protéines'

const spanOf = ({ from, to }: ProteinDays) => daysBetween(from, to) + 1

// How many days it is made of, and what becomes of the others
const daysWords = (protein: ProteinDays) => {
  const { noted, mean_g } = protein
  const others = spanOf(protein) - noted
  const said = `${notedWords(noted)}.`
  if (mean_g === null) {
    return `${said} La moyenne sera disponible à partir de ${PROTEIN_DAYS} jours.`
  }
  if (others === 0) {
    return said
  }
  return others === 1
    ? `${said} L’autre jour ne compte pas dans la moyenne.`
    : `${said} Les ${others} autres jours ne comptent pas dans la moyenne.`
}

const Paper = <M>(h: Html.H<M>, { protein, plan }: NutritionView) => {
  const { mean_g } = protein
  return h.section
    .key('paper')
    .class('card plate-paper plate-slim')
    .children(
      h.p
        .class('kicker')
        .children(Icon(h, 'utensils', 16), `Les ${spanOf(protein)} derniers jours`),
      h.h2(mean_g === null ? 'Repère du plan' : 'Moyenne des jours notés'),
      h.div.class('plate-figures').children(
        Stat(h, {
          label: mean_g === null ? 'Prévu par le plan' : 'Moyenne par jour',
          value: fmt(mean_g ?? plan.protein_g),
          unit: 'g',
        })
      ),
      h.p.class('note').children(daysWords(protein)),
      h.p
        .class('dose-text')
        .children(
          'Une journée compte si les protéines sont indiquées pour chaque aliment et si le total atteint au moins 50\u00A0% des calories prévues hors séance.'
        ),
      PlateLink(h, {
        href: AppRoute.Nutrition.href(),
        icon: 'arrow-left',
        words: 'Retour au poids',
      })
    )
}

export const ProteinsPage = Html.component({
  name: 'ProteinsPage',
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
      lastRead(h, h.queries.nutrition, 'Les protéines ne se chargent pas.', (view) => {
        const { from, to } = view.protein
        return [
          PageHead(h, TITLE, Str.capitalize(spanWords(shortDate, from, to, view.today))),
          Paper(h, view),
        ]
      })
    ),
})
