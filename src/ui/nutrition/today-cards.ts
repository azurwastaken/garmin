import { Array as Arr, Option, String as Str } from 'effect'
import type { Html } from 'effect/ui/html'

import { daysBetween } from '../../days.ts'
import { fmt, shortDate, unbroken, withYear } from '../../format.ts'
import type { NutritionView } from '../../nutrition/nutrition.ts'
import type { Phase } from '../../nutrition/plan.ts'
import { AppRoute } from '../routes.ts'

import { DAY_LABEL, kg } from './words.ts'

// Beside the weight: what today needs from its type of day, and the plan with its phases

// 31 janvier, with the year when it is not this one's
const dateSaid = (day: string, today: string) => withYear(shortDate, day, today)

export const DayNeed = <M>(h: Html.H<M>, view: NutritionView) => {
  const { day, target, eaten } = view
  const carbs = target.run_carbs_g_per_h
  return h.section
    .class('card weight-need')
    .children(
      h.h2('Ce qu’il te faut aujourd’hui'),
      h.p
        .class('weight-need-figure')
        .children(
          h.strong(fmt(target.kcal)),
          h.small('kcal'),
          h.span(`et ${fmt(target.protein_g)}\u00A0g de protéines`)
        ),
      h.p.class('note').children(unbroken(`${DAY_LABEL[day.type]}, ${day.reason}.`)),
      carbs !== null &&
        h.p
          .class('note')
          .children(
            unbroken(
              `Pendant la sortie, ${fmt(carbs.min)} à ${fmt(carbs.max)} g de glucides par heure.`
            )
          ),
      h.p
        .class('note')
        .children(
          eaten.logged
            ? unbroken(
                `Tu en es à ${eaten.partial.includes('kcal') ? 'au moins ' : ''}${fmt(eaten.kcal)} kcal. Le détail est dans `
              )
            : 'Ce que tu manges se note dans ',
          h.a.attr('href', AppRoute.Food.href()).children('Repas'),
          '.'
        )
    )
}

const PHASE_WORD: Record<Phase['kind'], string> = { deficit: 'déficit', maintenance: 'maintien' }

// The plan in words: today's phase and how long it lasts, the one after (a race's), the aim
export const PlanCard = <M>(h: Html.H<M>, view: NutritionView) => {
  const { phase, plan, today } = view
  const next = Option.getOrUndefined(
    Arr.findFirst(plan.phases, (candidate) => candidate.from > today)
  )
  const left = phase === null ? 0 : daysBetween(today, phase.to) + 1
  const { min, max } = plan.loss_kg_per_week
  return h.section
    .class('card weight-plan')
    .children(
      h.h2('Le plan'),
      h.p.children(
        phase === null
          ? 'Hors plan. Aucune phase ne couvre aujourd’hui.'
          : unbroken(
              `${Str.capitalize(PHASE_WORD[phase.kind])} jusqu’au ${dateSaid(phase.to, today)}, encore ${left} jour${left === 1 ? '' : 's'}.`
            )
      ),
      next !== undefined &&
        h.p.children(
          unbroken(
            `Ensuite, ${PHASE_WORD[next.kind]} du ${dateSaid(next.from, today)} au ${dateSaid(next.to, today)}`
          ),
          next.label === undefined ? '.' : [', pour le ', h.b(next.label), '.']
        ),
      h.p
        .class('note muted')
        .children(
          unbroken(
            `Vers ${kg(plan.target_kg, 1)}, à ${fmt(min, 2)} à ${fmt(max, 2)} kg de moins par semaine en déficit. Convenu le ${dateSaid(plan.agreed, today)} avec le coach.`
          )
        )
    )
}
