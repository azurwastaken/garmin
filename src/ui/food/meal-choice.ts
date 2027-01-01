import { Array as Arr } from 'effect'
import { Component } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { MEAL_KINDS } from '../../meals/meal.ts'
import type { MealKind } from '../../meals/meal.ts'
import { held } from '../goals/parts.ts'

// Which of the day's four meals a food goes to (styles/food.css)

const SHORT: Record<MealKind, string> = {
  breakfast: 'Petit-déj',
  lunch: 'Déjeuner',
  snack: 'Collation',
  dinner: 'Dîner',
}

const Kind = Html.ref('Kind', 'input')
// To its first, when none is chosen and one must be
export const focusMeals = HtmlCommand.focus(Kind.at('breakfast'), () => Component.noop)

export const MealChoice = <M>(
  h: Html.H<M>,
  meal: MealKind | null,
  chosen: (meal: MealKind) => M,
  isHeld = false
) =>
  h.fieldset.class('food-meal').children(
    h.legend('Pour quel repas'),
    h.div.class('food-meal-choices').children(
      Arr.map(MEAL_KINDS, (kind) =>
        h.label.key(kind).children(
          h.input
            .ref(Kind.at(kind))
            .attrs({ type: 'radio', name: 'food-meal', 'aria-disabled': held(isHeld) })
            .class('sr-only')
            .checked(meal === kind)
            .on('change', chosen(kind)),
          SHORT[kind]
        )
      )
    )
  )
