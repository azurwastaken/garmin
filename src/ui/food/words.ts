import { Array as Arr, Number as Num } from 'effect'

import { fmt } from '../../format.ts'
import type { Eaten } from '../../nutrition/eaten.ts'
import { proteinLags } from '../../nutrition/plan.ts'
import type { DayTarget, DayType } from '../../nutrition/plan.ts'
import { DAY_LABEL } from '../nutrition/words.ts'

// What /repas says of a day, in the coach's words, and the figures its ring and bars draw. A total
// one of the foods does not give is at least what it shows, so what is left of it is about.

type Day = Pick<Eaten, 'logged' | 'kcal' | 'protein_g' | 'carb_g' | 'fat_g' | 'partial'>

const kcal = (value: number) => `${fmt(value)}\u00A0kcal`

// What is left of today: the kcal, then the protein, said apart when it lags behind them
const leftWords = (day: Day, target: DayTarget) => {
  const left = target.kcal - day.kcal
  const about = day.partial.includes('kcal')
  const kcalLeft = `Il te reste ${about ? 'environ ' : ''}${kcal(left)}`
  const protein = target.protein_g - day.protein_g
  if (protein <= 0) {
    return `${kcalLeft}. Tes protéines sont faites.`
  }
  // Said once: « environ » before the kcal holds for the protein after them
  const grams = `${!about && day.partial.includes('protein_g') ? 'environ ' : ''}${fmt(protein)}\u00A0g`
  return proteinLags({ kcal: left, protein_g: protein }, target)
    ? `${kcalLeft}. Il te manque surtout des protéines, ${grams}.`
    : `${kcalLeft}, dont ${grams} de protéines.`
}

// Where the target comes from: the plan's base, and what the sessions add to it
const sourceWords = ({ kcal: total, base_kcal, sessions }: DayTarget) => {
  if (sessions.length === 0) {
    return 'C’est ta base, sans séance.'
  }
  const whose = sessions.length === 1 ? 'ta séance' : 'tes séances'
  const guesses = Arr.filter(sessions, (session) => session.estimated)
  const all = guesses.length === sessions.length
  const part =
    guesses.length === 0 || all
      ? ''
      : `, dont ${fmt(Num.sumAll(Arr.map(guesses, (session) => session.kcal)))} estimés`
  return `C’est ${fmt(base_kcal)} de base, plus ${fmt(total - base_kcal)}${all ? ' estimés' : ''} pour ${whose}${part}.`
}

// Today's target and where it comes from: « Jour facile, 2 210 kcal et 130 g de protéines. C’est
// 1 900 de base, plus 310 pour ta séance. », and what a run asks on the way
export const targetWords = (type: DayType, target: DayTarget) => {
  const carbs = target.run_carbs_g_per_h
  const run =
    carbs === null
      ? ''
      : ` Pendant la sortie, ${fmt(carbs.min)} à ${fmt(carbs.max)}\u00A0g de glucides par heure.`
  return `${DAY_LABEL[type]}, ${kcal(target.kcal)} et ${fmt(target.protein_g)}\u00A0g de protéines. ${sourceWords(target)}${run}`
}

// The page's sentence: what is left of today, or what another day was. Today's target is said
// under the ring, not here
export const foodLead = (day: Day, target: DayTarget, isToday: boolean) => {
  if (!day.logged) {
    return isToday
      ? 'Rien de noté aujourd’hui. Note ton premier repas, le compte se fait seul.'
      : 'Rien de noté ce jour-là. Un jour sans rien de noté n’est pas un jour sans manger.'
  }
  const unsure = day.partial.includes('kcal')
  const left = target.kcal - day.kcal
  if (!isToday) {
    return `Ce jour-là, ${unsure ? 'au moins ' : ''}${kcal(day.kcal)} sur ${fmt(target.kcal)}, et ${fmt(day.protein_g)}\u00A0g de protéines sur ${fmt(target.protein_g)}.`
  }
  if (left < 0) {
    return `Tu es ${unsure ? 'au moins ' : ''}${kcal(-left)} au-dessus de ta cible. Demain repart de zéro.`
  }
  return leftWords(day, target)
}

// The ring: its figure and the words under it, how full it is, and whether past the target
export const ringOf = (day: Day, target: DayTarget, isToday: boolean) => {
  const left = target.kcal - day.kcal
  const share = Math.min(1, day.kcal / Math.max(target.kcal, 1))
  if (!isToday) {
    return { figure: fmt(day.kcal), words: `kcal sur ${fmt(target.kcal)}`, share, over: left < 0 }
  }
  return left < 0
    ? { figure: `+${fmt(-left)}`, words: 'kcal de trop', share, over: true }
    : { figure: fmt(left), words: 'kcal restantes', share, over: false }
}

interface Macro {
  readonly name: string
  // Its grams, and what they are held against
  readonly said: string
  // How full its bar is, 0 to 1
  readonly share: number
}

// kcal in a gram of each
const CARB_KCAL = 4
const FAT_KCAL = 9

// The three macros: the protein against its target, the carbs and the fat by their share of what
// was eaten (the plan gives them none)
export const macrosOf = (day: Day, target: DayTarget): ReadonlyArray<Macro> => {
  // ≥ 80: a food of the day does not give it, as the week's table writes it
  const grams = (nutrient: 'protein_g' | 'carb_g' | 'fat_g') =>
    `${day.partial.includes(nutrient) ? '≥\u00A0' : ''}${fmt(day[nutrient])}`
  const ofKcal = (g: number, per: number) => (day.kcal > 0 ? Math.min(1, (g * per) / day.kcal) : 0)
  const carbs = ofKcal(day.carb_g, CARB_KCAL)
  const fat = ofKcal(day.fat_g, FAT_KCAL)
  return [
    {
      name: 'Protéines',
      said: `${grams('protein_g')} sur ${fmt(target.protein_g)}\u00A0g`,
      share: Math.min(1, day.protein_g / Math.max(target.protein_g, 1)),
    },
    { name: 'Glucides', said: `${grams('carb_g')}\u00A0g`, share: carbs },
    { name: 'Lipides', said: `${grams('fat_g')}\u00A0g`, share: fat },
  ]
}
