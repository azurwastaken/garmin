import { BEDTIME_LEFT_MG, DAY_LIMIT_MG } from '../../caffeine/kinetics.ts'
import type { CaffeineToday } from '../../caffeine/kinetics.ts'
import { clockSaid } from '../../format.ts'

// What /cafe answers first: « je peux encore prendre un café ? »

// The answer: none past the day's limit or the cut-off, not advised when tonight is already over the
// sleep's threshold, else one until the cut-off
export const cafeLead = (
  today: Pick<CaffeineToday, 'over_day_limit' | 'cutoff_passed' | 'cutoff' | 'bedtime_mg'>
) => {
  const cutoff = clockSaid(today.cutoff.clock)
  if (today.over_day_limit) {
    return `Plus de café aujourd’hui, tu as passé les ${DAY_LIMIT_MG}\u00A0mg.`
  }
  if (today.cutoff_passed) {
    return `Plus de café aujourd’hui. Passé ${cutoff}, il serait encore là au coucher.`
  }
  if (today.bedtime_mg > BEDTIME_LEFT_MG) {
    return `Mieux vaut t’en passer. Il t’en restera déjà ${today.bedtime_mg}\u00A0mg au coucher, plus que les ${BEDTIME_LEFT_MG}\u00A0mg qui laissent bien dormir.`
  }
  return `Tu peux en prendre un jusqu’à ${cutoff}.`
}
