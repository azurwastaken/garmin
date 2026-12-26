import { Array as Arr, Schema } from 'effect'

import type { Photo } from '../assistant/attachment.ts'
import type { Question } from '../assistant/claude-code.ts'

import { helpingOf, ReadFoodJson } from './food.ts'
import type { Helping } from './food.ts'

// The food question to Claude, without I/O: a photo (a plate, a label) or a sentence, and what it
// read as helpings for the page to check. Claude names, weighs and reads per 100 g; the app counts.

const FoodAnswerJson = Schema.Struct({
  // Empty when there is nothing to eat on it
  foods: Schema.Array(ReadFoodJson).check(Schema.isMaxLength(20)),
})
export type FoodAnswer = typeof FoodAnswerJson.Type

// How a food is read, measured with the real Claude: the « Dis-moi » question (say/said.ts) asks it
// in the same words
export const FOOD_RULES = `- name: short, in French, as it would be written in a food diary (« Skyr nature », « Riz basmati cuit »);
- grams: the weight eaten (millilitres for a drink, taken as grams); quantity: "given" when the person said it, "printed" when it is read on the pack, "guessed" when you estimate it by eye or from a usual portion;
- per_100g: kcal, carb, protein and fat in 100 g of the food as eaten (cooked when it is cooked), from the label when one is shown, else from usual food tables.
A label's values are copied as printed.`

const INSTRUCTIONS = `You read what one person ate, for their food diary: a sentence they wrote, a photo of a plate, or a photo of a food's label.
List each food eaten, one entry each, at most 20, with:
${FOOD_RULES} Nothing to eat in it: an empty list.`

const PHOTO_ONLY = 'La photo de ce que j’ai mangé.'

export const foodQuestion = (
  input:
    | { readonly text: string; readonly photo: Photo | null }
    | { readonly text: null; readonly photo: Photo }
): Question<FoodAnswer> => ({
  instructions: INSTRUCTIONS,
  text: input.text ?? PHOTO_ONLY,
  files: input.photo === null ? [] : [input.photo],
  answer: FoodAnswerJson,
})

// Claude's foods as helpings, each saying whether its weight was guessed (the page asks for a look)
export const readHelpings = (
  answer: FoodAnswer
): ReadonlyArray<{ readonly helping: Helping; readonly guessed: boolean }> =>
  Arr.map(answer.foods, (food) => ({
    helping: helpingOf(food),
    guessed: food.quantity === 'guessed',
  }))
