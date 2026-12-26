import { String as Str } from 'effect'

import { BEDTIME_LEFT_MG, DAY_LIMIT_MG } from '../../caffeine/kinetics.ts'
import type { CaffeineToday } from '../../caffeine/kinetics.ts'

// What /cafe answers first: « je peux encore en prendre un ? »

// A clock as it is said: 13 h 52, 14 h, 7 h 05
export const clockSaid = (clock: string) => {
  const [hour, minute = ''] = Str.split(clock, ':')
  const h = String(Number(hour))
  return minute === '00' ? `${h}\u00A0h` : `${h}\u00A0h\u00A0${minute}`
}

// The answer: no past the day's limit or the cut-off, not advised when tonight is already over the
// sleep's threshold, else yes until the cut-off
export const cafeLead = (
  today: Pick<CaffeineToday, 'over_day_limit' | 'cutoff_passed' | 'cutoff' | 'bedtime_mg'>
) => {
  const cutoff = clockSaid(today.cutoff.clock)
  if (today.over_day_limit) {
    return `Non, plus aujourd’hui. Tu as passé les ${DAY_LIMIT_MG}\u00A0mg.`
  }
  if (today.cutoff_passed) {
    return `Non, plus aujourd’hui. Passé ${cutoff}, un café serait encore là au coucher.`
  }
  if (today.bedtime_mg > BEDTIME_LEFT_MG) {
    return `Mieux vaut pas. Il t’en restera déjà ${today.bedtime_mg}\u00A0mg au coucher, plus que les ${BEDTIME_LEFT_MG}\u00A0mg qui laissent bien dormir.`
  }
  return `Oui, jusqu’à ${cutoff}.`
}
