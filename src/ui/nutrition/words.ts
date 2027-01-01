import { fmt, shortDate, signed, unbroken, withYear } from '../../format.ts'
import { aimOf } from '../../nutrition/plan.ts'
import type { DayType, Gain, NutritionPlan, Phase } from '../../nutrition/plan.ts'
import { MIN_SLOPE_SPAN_DAYS, MIN_SLOPE_WEIGH_INS } from '../../nutrition/trend.ts'
import type { Status, Trend } from '../../nutrition/trend.ts'

// The words the weight page and those under it share: a day, a weight, a day's type, the status of the
// trend, its sentence, the days of food

export const DAY_LABEL: Record<DayType, string> = {
  rest: 'Jour de repos',
  easy: 'Jour facile',
  quality: 'Jour de qualité',
  long: 'Sortie longue',
}

// 31 janvier, on one line, with the year when it is not this one's
export const dateSaid = (day: string, today: string) => unbroken(withYear(shortDate, day, today))

export const kg = (value: number, digits = 1) => `${fmt(value, digits)}\u00A0kg`

// The days whose proteins count
export const notedWords = (days: number) => {
  if (days === 0) {
    return 'Aucun jour de repas noté'
  }
  return days === 1 ? '1 jour de repas noté' : `${days} jours de repas notés`
}

// A gain's interval: « +0,15 à +0,25 kg par semaine »
export const gainWords = ({ min, max }: Gain) => `+${fmt(min, 2)} à +${kg(max, 2)} par semaine`

// The status as words too, never as a color alone, with the thresholds of today's phase. A gain too
// fast is no danger, as a loss is
export const statusText = (
  status: Status,
  plan: NutritionPlan,
  phase: Phase | null
): { readonly label: string; readonly tone: 'good' | 'wait' | 'bad'; readonly advice: string } => {
  const aim = aimOf(plan, phase)
  const gaining = aim?.way === 'up'
  const { min, max } = aim?.pace ?? plan.loss_kg_per_week
  switch (status) {
    case 'on-track': {
      return {
        label: gaining ? 'Dans le rythme' : 'Dans la cible',
        tone: 'good',
        advice: `Entre ${fmt(min, 2)} et ${fmt(max, 2)} kg ${gaining ? 'pris' : 'perdus'} par semaine, continue ainsi.`,
      }
    }
    case 'too-fast': {
      return gaining
        ? {
            label: 'Trop vite',
            tone: 'wait',
            advice: `Plus de ${fmt(max, 2)} kg par semaine, le surplus part surtout en graisse. Mange un peu moins les jours faciles.`,
          }
        : {
            label: 'Perte trop rapide',
            tone: 'bad',
            advice: `Plus de ${fmt(max, 2)} kg par semaine, tu risques de perdre du muscle et de te blesser. Mange un peu plus les jours faciles.`,
          }
    }
    case 'slow': {
      return {
        label: gaining ? 'Trop lent' : 'Plus lent que la cible',
        tone: 'wait',
        advice: `Moins de ${fmt(min, 2)} kg ${gaining ? 'pris' : 'perdus'} par semaine, sous la cible du plan.`,
      }
    }
    case 'stalled': {
      return {
        label: 'Stagnation',
        tone: 'wait',
        advice: `Moins de ${fmt(plan.stall_kg_per_week, 2)} kg par semaine après ${plan.stall_after_days} jours de déficit. À revoir avec le coach.`,
      }
    }
    case 'too-few': {
      return {
        label: gaining ? 'Tendance à venir' : 'Pas assez de pesées',
        tone: 'wait',
        advice: `Il faut au moins ${MIN_SLOPE_WEIGH_INS} pesées et ${MIN_SLOPE_SPAN_DAYS} jours de moyennes sur 7 jours dans la phase pour une tendance fiable. Pèse-toi le matin, plusieurs fois par semaine.`,
      }
    }
    case 'maintenance': {
      return {
        label: 'Maintien',
        tone: 'good',
        advice: 'Phase de maintien, le poids doit rester stable.',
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
  trend.kind === 'measured' ? `${signed(trend.kg_per_week, 2)} kg / semaine` : 'pas assez de pesées'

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
  plan: Pick<NutritionPlan, 'loss_kg_per_week' | 'stall_after_days'>,
  phase: Phase | null
) => {
  if (trend.kind !== 'measured') {
    return 'Pas encore assez de pesées pour une tendance. Pèse-toi le matin, plusieurs fois par semaine.'
  }
  const change = trend.kg_per_week
  const pace =
    Math.abs(change) < STABLE_KG_PER_WEEK
      ? 'Ton poids est stable'
      : `Tu ${change < 0 ? 'perds' : 'prends'} ${paceOf(change)} par semaine`
  const gaining = aimOf(plan, phase)?.way === 'up'
  // Stable, or the other way than the plan's: no « ça avance »
  const ahead = (gaining ? change : -change) >= STABLE_KG_PER_WEEK
  switch (status) {
    case 'on-track': {
      return `${pace}, c’est ce que tu visais.`
    }
    case 'too-fast': {
      return `${pace}, plus vite que prévu. Mange un peu ${gaining ? 'moins les jours faciles' : 'plus les jours faciles, pour garder ton muscle'}.`
    }
    case 'slow': {
      return ahead
        ? `${pace}, un peu moins que visé. Ça avance quand même.`
        : `${pace}, le plan vise plutôt une ${gaining ? 'prise' : 'perte'}. Ça se rattrape, un jour à la fois.`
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
