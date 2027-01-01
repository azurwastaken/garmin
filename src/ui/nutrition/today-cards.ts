import { Array as Arr, Option, String as Str } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import type { Html } from 'effect/ui/html'

import { daysBetween } from '../../days.ts'
import { fmt, plural, shortDate, signed, spanWords, unbroken } from '../../format.ts'
import { valuesOf } from '../../nutrition/measure.ts'
import type { MeasurementsView } from '../../nutrition/measure.ts'
import type { NutritionView } from '../../nutrition/nutrition.ts'
import { targetOn } from '../../nutrition/plan.ts'
import type { Gain, Phase } from '../../nutrition/plan.ts'
import { SOURCE } from '../../withings/measures.ts'
import { Stat } from '../game/parts.ts'
import { Icon } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'
import { PlateLink, PlateRow } from '../sub-page.ts'

import { NOT_LOADED } from './measure-words.ts'
import { dateSaid, gainWords, kg, notedWords, statusText } from './words.ts'

// Beside the weight: the plan with its phases, then the last weigh-in and what goes with it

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
    ? h.div
        .class('plate-figures')
        .children(
          Stat(h, { label: 'Tendance', value: signed(trend.kg_per_week, 2), unit: 'kg / sem.' })
        )
    : h.p.class('dose-text').children('Il manque encore des pesées pour estimer le rythme.'),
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
  const gain = phase?.kind === 'surplus' ? phase.gain_kg_per_week : null
  return h.section
    .class(gain === null ? 'card weight-plan' : 'card plate-paper weight-plan')
    .children(
      gain === null ? h.h2('Le plan') : Gaining(h, view, gain),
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
        ),
      gain !== null &&
        PlateLink(h, { href: AppRoute.Phase.href(), icon: 'pencil', words: 'Modifier la phase' })
    )
}

// How many parts the last sheet has, and its day
const sheetWords = ({ days, today }: MeasurementsView) => {
  const [last] = days
  return last === undefined
    ? 'Aucune mesure'
    : `${plural(valuesOf(last).length, 'mesure')} · ${dateSaid(last.day, today)}`
}

// The last weigh-in, whatever the day, then the ways to the body's measurements, read by their own call,
// and to the protein eaten
export const LastWeighIn = <M>(
  h: Html.H<M>,
  { latest, protein, today }: NutritionView,
  measured: AsyncResult.AsyncResult<MeasurementsView, unknown>
) => {
  const measures = (words: string) =>
    PlateRow(h, { href: AppRoute.Measurements.href(), name: 'Mensurations', words })
  return h.section.class('card plate-ways weight-last').children(
    h.h2('Dernière pesée'),
    latest === null
      ? h.p.class('note').children('Aucune pesée.')
      : [
          h.p
            .class('note')
            .children(
              `${dateSaid(latest.day, today)}${latest.source === SOURCE ? ' · Withings' : ''}`
            ),
          h.div
            .class('plate-figures')
            .children(
              Stat(h, { label: 'Poids', value: fmt(latest.weight_kg, 1), unit: 'kg' }),
              latest.body_fat_pct !== null &&
                Stat(h, { label: 'Masse grasse', value: fmt(latest.body_fat_pct, 1), unit: '%' })
            ),
        ],
    h.ul.class('plate-rows').children(
      Option.match(AsyncResult.value(measured), {
        onNone: () =>
          AsyncResult.isFailure(measured)
            ? h.li(h.p.class('note').children(NOT_LOADED))
            : measures('Chargement…'),
        onSome: (view) => measures(sheetWords(view)),
      }),
      PlateRow(h, {
        href: AppRoute.Proteins.href(),
        name: 'Protéines',
        words: notedWords(protein.noted),
      })
    )
  )
}
