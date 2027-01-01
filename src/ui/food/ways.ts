import type { Html } from 'effect/ui/html'

import type { FoodDayView } from '../../api/views.ts'
import type { MealKind } from '../../meals/meal.ts'
import { Icon } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'
import { PlateLink } from '../sub-page.ts'

// The other ways to a meal (styles/plate.css): a food by its bar code, today's by the last one noted. Then
// the way to the weight, which the food is for

export const Ways = <M>(
  h: Html.H<M>,
  {
    day,
    today,
    meal,
    chosen,
    again,
  }: Pick<FoodDayView, 'again' | 'day' | 'today'> & {
    // The meal being noted: the one chosen, else the clock's; on another day, none before one is chosen
    readonly meal: MealKind | null
    readonly chosen: MealKind | null
  }
) => {
  const last = meal === null || day !== today ? null : again[meal]
  return h.section
    .key('ways')
    .class('card plate-ways')
    .children(
      h.h2('Ajouter un repas'),
      h.div.class('plate-actions').children(
        h.a
          .class('cta small')
          .attr(
            'href',
            AppRoute.FoodCode.href({
              search: { day: day === today ? undefined : day, meal: chosen ?? undefined },
            })
          )
          .children(Icon(h, 'scan-barcode', 18), 'Code-barres'),
        meal !== null &&
          last !== null &&
          h.a
            .class('cta quiet small')
            .attr('href', AppRoute.FoodAgain.href({ params: { day: last, meal } }))
            .children(Icon(h, 'repeat-2', 18), 'Reprendre un repas')
      ),
      PlateLink(h, {
        href: AppRoute.Nutrition.href(),
        icon: 'scale',
        words: 'Voir le poids et les mesures',
      })
    )
}
