import type { Energy } from '../../day/day.ts'
import { fmt } from '../../format.ts'

// The figures the arrangements of the home page share, in the same words. A total with a food
// without its kcal or its proteins is a lower bound: « au moins » what is eaten, « environ » what is
// left, as the food page says it.

const unsure = (energy: Energy, nutrient: Energy['partial'][number]) =>
  energy.partial.includes(nutrient)

// What is left to eat, beyond the plan, eaten without a plan or to aim at: the figure and its words
export const energyFigure = (energy: Energy) => {
  const { eaten_kcal: eaten, target_kcal: target } = energy
  const about = unsure(energy, 'kcal')
  if (eaten === null || target === null) {
    return eaten === null
      ? { value: fmt(target), unit: 'kcal à viser' }
      : { value: fmt(eaten), unit: about ? 'kcal au moins' : 'kcal mangées' }
  }
  const left = target - eaten
  return left >= 0
    ? { value: fmt(left), unit: about ? 'kcal à manger, environ' : 'kcal à manger' }
    : { value: fmt(-left), unit: about ? 'kcal de plus, au moins' : 'kcal de plus' }
}

// « Protéines 80 g sur 130 », « 130 g de protéines à viser »; null without a target
export const proteinSaid = (energy: Energy) => {
  const { protein_g, protein_target_g } = energy
  if (protein_target_g === null) {
    return null
  }
  return protein_g === null
    ? `${fmt(protein_target_g)} g de protéines à viser`
    : `Protéines ${unsure(energy, 'protein_g') ? 'au moins ' : ''}${fmt(protein_g)} g sur ${fmt(protein_target_g)}`
}

// « 1 200 sur 2 600 », « au moins 2 700 sur 2 400 »
export const eatenSaid = (energy: Energy, eaten: number, target: number) =>
  `${unsure(energy, 'kcal') ? 'au moins ' : ''}${fmt(eaten)} sur ${fmt(target)}`
