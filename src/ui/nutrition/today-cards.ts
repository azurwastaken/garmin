import { Array as Arr, Option, String as Str } from 'effect'
import type { Html } from 'effect/ui/html'

import { daysBetween } from '../../days.ts'
import { fmt, shortDate, signed, spanWords, unbroken, withYear } from '../../format.ts'
import type { NutritionView } from '../../nutrition/nutrition.ts'
import { targetOn } from '../../nutrition/plan.ts'
import type { Gain, Phase } from '../../nutrition/plan.ts'
import { Stat } from '../game/parts.ts'
import { Icon } from '../kit/icons.ts'

import { gainWords, kg, statusText } from './words.ts'

// Beside the weight: the plan with its phases

// 31 janvier, with the year when it is not this one's
const dateSaid = (day: string, today: string) => withYear(shortDate, day, today)

const PHASE_WORD: Record<Phase['kind'], string> = {
  deficit: 'déficit',
  maintenance: 'maintien',
  surplus: 'prise de poids',
}

// Today's phase and how long it lasts; a gain is named over it
const phaseWords = (phase: Phase | null, today: string) => {
  if (phase === null) {
    return 'Hors plan. Aucune phase ne couvre aujourd’hui.'
  }
  const left = daysBetween(today, phase.to) + 1
  const until = `jusqu’au ${dateSaid(phase.to, today)}, encore ${left} jour${left === 1 ? '' : 's'}.`
  return unbroken(
    Str.capitalize(phase.kind === 'surplus' ? until : `${PHASE_WORD[phase.kind]} ${until}`)
  )
}

// The gain under way: how it goes, at what pace, against the interval agreed
const Gaining = <M>(h: Html.H<M>, { status, plan, phase, trend }: NutritionView, gain: Gain) => [
  h.p.class('kicker').children(Icon(h, 'scale', 16), Str.capitalize(PHASE_WORD.surplus)),
  h.h2(statusText(status, plan, phase).label),
  trend.kind === 'measured'
    ? Stat(h, { label: 'Tendance', value: signed(trend.kg_per_week, 2), unit: 'kg / sem.' })
    : h.p('Il manque encore des pesées pour estimer le rythme.'),
  h.p.class('note').children(`Intervalle du plan · ${gainWords(gain)}`),
]

// The plan in words: today's phase, the one after (a race's), the aim
export const PlanCard = <M>(h: Html.H<M>, view: NutritionView) => {
  const { phase, plan, today } = view
  const next = Option.getOrUndefined(
    Arr.findFirst(plan.phases, (candidate) => candidate.from > today)
  )
  const target = targetOn(plan, today)
  const { min, max } = plan.loss_kg_per_week
  return h.section
    .class('card weight-plan')
    .children(
      phase?.kind === 'surplus' ? Gaining(h, view, phase.gain_kg_per_week) : h.h2('Le plan'),
      h.p.children(phaseWords(phase, today)),
      next !== undefined &&
        h.p.children(
          unbroken(
            `Ensuite, ${PHASE_WORD[next.kind]} ${spanWords(shortDate, next.from, next.to, today)}`
          ),
          next.label === undefined ? '.' : [', pour le ', h.b(next.label), '.']
        ),
      h.p
        .class('note muted')
        .children(
          unbroken(
            `Vers ${kg(target.kg, 1)}${target.way === 'up' ? '' : `, à ${fmt(min, 2)} à ${fmt(max, 2)} kg de moins par semaine en déficit`}. Convenu le ${dateSaid(plan.agreed, today)} avec le coach.`
          )
        )
    )
}
