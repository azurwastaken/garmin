import { fmt } from '../../format.ts'
import type { NutritionPlan, DayType } from '../../nutrition/plan.ts'
import { MIN_SLOPE_SPAN_DAYS, MIN_SLOPE_WEIGH_INS } from '../../nutrition/trend.ts'
import type { Status, Trend } from '../../nutrition/trend.ts'

// The words the weight page shares: a weight, a day's type, the status of the trend, its sentence

export const DAY_LABEL: Record<DayType, string> = {
  rest: 'Jour de repos',
  easy: 'Jour facile',
  quality: 'Jour de qualité',
  long: 'Sortie longue',
}

export const kg = (value: number, digits = 1) => `${fmt(value, digits)} kg`
const perWeek = (value: number) => `${fmt(value, 2)} kg / semaine`

// The status as words too, never as a color alone, with the plan's own thresholds
export const statusText = (
  status: Status,
  plan: NutritionPlan
): { readonly label: string; readonly tone: 'good' | 'wait' | 'bad'; readonly advice: string } => {
  const { min, max } = plan.loss_kg_per_week
  switch (status) {
    case 'on-track': {
      return {
        label: 'Dans la cible',
        tone: 'good',
        advice: `Entre ${fmt(min, 2)} et ${fmt(max, 2)} kg perdus par semaine : continue ainsi.`,
      }
    }
    case 'too-fast': {
      return {
        label: 'Perte trop rapide',
        tone: 'bad',
        advice: `Plus de ${fmt(max, 2)} kg par semaine : tu risques de perdre du muscle et de te blesser. Mange un peu plus les jours faciles.`,
      }
    }
    case 'slow': {
      return {
        label: 'Plus lent que la cible',
        tone: 'wait',
        advice: `Moins de ${fmt(min, 2)} kg par semaine : ça avance, mais sous la cible.`,
      }
    }
    case 'stalled': {
      return {
        label: 'Stagnation',
        tone: 'wait',
        advice: `Moins de ${fmt(plan.stall_kg_per_week, 2)} kg par semaine après ${plan.stall_after_days} jours de déficit : à revoir avec le coach.`,
      }
    }
    case 'too-few': {
      return {
        label: 'Pas assez de pesées',
        tone: 'wait',
        advice: `Il faut au moins ${MIN_SLOPE_WEIGH_INS} pesées et ${MIN_SLOPE_SPAN_DAYS} jours de moyennes sur 7 jours dans la phase pour une tendance fiable : pèse-toi le matin, plusieurs fois par semaine.`,
      }
    }
    case 'maintenance': {
      return {
        label: 'Maintien',
        tone: 'good',
        advice: 'Phase de maintien : le poids doit rester stable.',
      }
    }
    case 'no-phase': {
      return {
        label: 'Hors plan',
        tone: 'wait',
        advice: 'Aucune phase du plan ne couvre aujourd’hui.',
      }
    }
  }
}

export const trendLine = (trend: Trend) =>
  trend.kind === 'measured'
    ? `${trend.kg_per_week > 0 ? '+' : ''}${perWeek(trend.kg_per_week)}`
    : 'pas assez de pesées'

// A pace as said: 280 g, 1 kg, 1,2 kg; rounded to 10 g before the unit is chosen, so 996 g is 1 kg
const paceOf = (kgPerWeek: number) => {
  const grams = Math.round(Math.abs(kgPerWeek) * 100) * 10
  return grams < 1000 ? `${fmt(grams)}\u00A0g` : `${fmt(grams / 1000, 1)}\u00A0kg`
}

// A pace under this is no change
const STABLE_KG_PER_WEEK = 0.05

// The page's sentence: the weight as a trend in words, against what the plan aims at, kindly
export const weightLead = (
  status: Status,
  trend: Trend,
  plan: Pick<NutritionPlan, 'stall_after_days'>
) => {
  if (trend.kind !== 'measured') {
    return 'Pas encore assez de pesées pour une tendance. Pèse-toi le matin, plusieurs fois par semaine.'
  }
  const change = trend.kg_per_week
  const pace =
    Math.abs(change) < STABLE_KG_PER_WEEK
      ? 'Ton poids est stable'
      : `Tu ${change < 0 ? 'perds' : 'prends'} ${paceOf(change)} par semaine`
  // Stable or gaining, while the plan wants a loss: no « ça avance »
  const losing = change <= -STABLE_KG_PER_WEEK
  switch (status) {
    case 'on-track': {
      return `${pace}, c’est ce que tu visais.`
    }
    case 'too-fast': {
      return `${pace}, plus vite que prévu. Mange un peu plus les jours faciles, pour garder ton muscle.`
    }
    case 'slow': {
      return losing
        ? `${pace}, un peu moins que visé. Ça avance quand même.`
        : `${pace}, le plan vise plutôt une perte. Ça se rattrape, un jour à la fois.`
    }
    case 'stalled': {
      return `${pace}, après plus de ${plan.stall_after_days} jours de déficit. C’est le moment d’en parler avec le coach.`
    }
    case 'maintenance': {
      return `${pace}. En maintien, c’est un poids stable qu’on cherche.`
    }
    case 'no-phase': {
      return `${pace}. Aucune phase du plan ne couvre aujourd’hui.`
    }
    case 'too-few': {
      return `${pace}, à confirmer avec quelques pesées de plus.`
    }
  }
}
