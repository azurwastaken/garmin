import type { Html } from 'effect/ui/html'

import type { FoodDayView } from '../../api/views.ts'
import type { MealKind } from '../../meals/meal.ts'
import { Icon } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'

// The other ways to a meal of today's (styles/plate.css): the last one noted, done again. Then the way to
// the weight, which the food is for

export const Ways = <M>(
  h: Html.H<M>,
  // The meal being noted; none on another day before one is chosen
  {
    day,
    today,
    meal,
    again,
  }: Pick<FoodDayView, 'again' | 'day' | 'today'> & {
    readonly meal: MealKind | null
  }
) => {
  const last = meal === null || day !== today ? null : again[meal]
  return h.section
    .key('ways')
    .class('card plate-ways')
    .children(
      h.h2('Ajouter un repas'),
      meal !== null &&
        last !== null &&
        h.div.class('plate-actions').children(
          h.a
            .class('cta quiet small')
            .attr('href', AppRoute.FoodAgain.href({ params: { day: last, meal } }))
            .children(Icon(h, 'repeat-2', 18), 'Reprendre un repas')
        ),
      h.a
        .class('plate-link')
        .attr('href', AppRoute.Nutrition.href())
        .children(Icon(h, 'scale', 18), 'Voir le poids et les mesures')
    )
}
