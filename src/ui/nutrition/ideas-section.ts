import { Array as Arr, String as Str, pipe } from 'effect'
import type { Html } from 'effect/ui/html'

import { fmt, unbroken } from '../../format.ts'
import { FOODS } from '../../nutrition/ideas.ts'
import type { DayIdeas, Slot } from '../../nutrition/ideas.ts'
import { SNACK_WINDOW_H } from '../../nutrition/levers.ts'

const SLOT_LABEL: Record<Slot, string> = {
  breakfast: 'Petit-déjeuner',
  lunch: 'Déjeuner au bureau',
  snack: `Collation ${SNACK_WINDOW_H.from}–${SNACK_WINDOW_H.to} h`,
  dinner: 'Dîner',
}

// A day of breakfast, lunch, snack and dinner for today's target (said above it, on /repas): each
// meal's portions, kcal and protein, the day's total. A fold, open while nothing is noted today
export const IdeasSection = <M>(
  h: Html.H<M>,
  { ideas, open }: { readonly ideas: DayIdeas; readonly open: boolean }
) =>
  h.section.class('card folds food-ideas').children(
    h.details.open(open).children(
      h.summary(h.h2('Idées pour aujourd’hui')),
      h.p
        .class('sub')
        .children(
          'Une journée à ta cible, sans four. Le déjeuner tient dans une boîte pour le micro-ondes du bureau.'
        ),
      ideas.kind === 'none'
        ? h.p.class('note').children('Aucune combinaison du catalogue ne tient ta cible du jour.')
        : [
            h.ul.class('lines food-ideas-list').children(
              Arr.map(ideas.meals, (meal) =>
                h.li.key(meal.slot).children(
                  h.span.class('line-main').children(
                    h.small.class('muted').children(SLOT_LABEL[meal.slot]),
                    h.h3(meal.name),
                    h.span.class('muted').children(
                      pipe(
                        meal.portions,
                        Arr.map(
                          ({ food, g }) => `${fmt(g)}\u00A0g ${Str.toLowerCase(FOODS[food].name)}`
                        ),
                        Arr.join(', ')
                      )
                    )
                  ),
                  h.span
                    .class('num')
                    .children(
                      unbroken(`${fmt(meal.kcal)} kcal`),
                      h.small(unbroken(`${fmt(meal.protein_g)} g de protéines`))
                    )
                )
              )
            ),
            h.p
              .class('note')
              .children(
                unbroken(
                  `En tout ${fmt(ideas.kcal)} kcal et ${fmt(ideas.protein_g)} g de protéines.`
                )
              ),
          ]
    )
  )
