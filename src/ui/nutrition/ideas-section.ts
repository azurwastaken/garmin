import { Array as Arr, String as Str, pipe } from 'effect'
import type { Html } from 'effect/ui/html'

import { fmt, unbroken } from '../../format.ts'
import { FOODS } from '../../nutrition/ideas.ts'
import type { DayIdeas, Slot } from '../../nutrition/ideas.ts'
import { SNACK_WINDOW_H } from '../../nutrition/levers.ts'
import type { DayTarget, DayType } from '../../nutrition/plan.ts'

import { DAY_LABEL } from './words.ts'

const SLOT_LABEL: Record<Slot, string> = {
  breakfast: 'Petit-déjeuner',
  lunch: 'Déjeuner au bureau',
  snack: `Collation ${SNACK_WINDOW_H.from}–${SNACK_WINDOW_H.to} h`,
  dinner: 'Dîner',
}

// A day of breakfast, lunch, snack and dinner for today's target: each meal's portions, kcal and
// protein, the day's against the target
export const IdeasSection = <M>(
  h: Html.H<M>,
  {
    ideas,
    target,
    type,
  }: { readonly ideas: DayIdeas; readonly target: DayTarget; readonly type: DayType }
) => {
  const aim = unbroken(`${fmt(target.kcal)} kcal et ${fmt(target.protein_g)} g de protéines`)
  const carbs = target.run_carbs_g_per_h
  return h.section.class('card weight-ideas').children(
    h.h2('Idées pour aujourd’hui'),
    h.p
      .class('sub')
      .children(
        `Une journée pour ta cible de ${Str.toLowerCase(DAY_LABEL[type])}, sans four. Le déjeuner tient dans une boîte pour le micro-ondes du bureau.`
      ),
    ideas.kind === 'none'
      ? h.p.class('note').children(`Aucune combinaison du catalogue ne tient ${aim}.`)
      : [
          h.ul.class('lines weight-ideas-list').children(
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
              h.b(
                unbroken(
                  `En tout ${fmt(ideas.kcal)} kcal et ${fmt(ideas.protein_g)} g de protéines`
                )
              ),
              unbroken(
                `, pour ${aim}.${
                  ideas.scale === 1
                    ? ''
                    : ` Les portions sont celles des recettes ×\u00A0${fmt(ideas.scale, 2)}.`
                }${
                  carbs === null
                    ? ''
                    : ` Sans les glucides de la sortie, ${fmt(carbs.min)} à ${fmt(carbs.max)} g par heure.`
                }`
              )
            ),
        ]
  )
}
