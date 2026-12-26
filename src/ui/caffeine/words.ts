import { BEDTIME_LEFT_MG, DAY_LIMIT_MG } from '../../caffeine/kinetics.ts'
import type { CaffeineToday, Moment } from '../../caffeine/kinetics.ts'
import { clockSaid } from '../../format.ts'

// What /cafe answers first: « je peux encore prendre un café ? »

// The last coffee as the pages draw and name it, what is drunk already counted: the cut-off once it
// is behind, none when one more would take tonight over the sleep's threshold
export const lastCoffee = (
  today: Pick<CaffeineToday, 'cutoff' | 'cutoff_passed' | 'one_more'>
): Moment | null => (today.cutoff_passed ? today.cutoff : today.one_more)

// The answer: none past the day's limit or the cut-off, not advised when tonight is already over the
// threshold or when one more would take it over, else one until the last moment it would not
export const cafeLead = (
  today: Pick<
    CaffeineToday,
    'over_day_limit' | 'cutoff_passed' | 'cutoff' | 'one_more' | 'bedtime_mg'
  >
) => {
  if (today.over_day_limit) {
    return `Plus de café aujourd’hui, tu as passé les ${DAY_LIMIT_MG}\u00A0mg.`
  }
  if (today.cutoff_passed) {
    return `Plus de café aujourd’hui. Passé ${clockSaid(today.cutoff.clock)}, il serait encore là au coucher.`
  }
  if (today.bedtime_mg > BEDTIME_LEFT_MG) {
    return `Mieux vaut t’en passer. Il t’en restera déjà ${today.bedtime_mg}\u00A0mg au coucher, plus que les ${BEDTIME_LEFT_MG}\u00A0mg qui laissent bien dormir.`
  }
  if (today.one_more === null) {
    return `Mieux vaut t’en passer. Avec un café de plus, il t’en resterait plus que les ${BEDTIME_LEFT_MG}\u00A0mg qui laissent bien dormir.`
  }
  return `Tu peux en prendre un jusqu’à ${clockSaid(today.one_more.clock)}.`
}
