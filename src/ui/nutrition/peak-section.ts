import { Array as Arr, Option, pipe } from 'effect'
import type { Html } from 'effect/ui/html'

import { fmt, fullDate, unbroken } from '../../format.ts'
import type { Lever, LeverKey } from '../../nutrition/levers.ts'
import type { NutritionView } from '../../nutrition/nutrition.ts'
import {
  BIA_ERROR_POINTS,
  LEAN_WINDOW_DAYS,
  MIN_LEAN_WEIGH_INS,
  RUNNER_BODY_FAT_PCT,
} from '../../nutrition/peak.ts'
import type { Goal } from '../../nutrition/peak.ts'

import { kg } from './words.ts'

// The peak weight and its levers

const range = (low: number, high: number) =>
  low === high ? kg(low) : `${fmt(low, 1)} à ${kg(high)}`

// When a goal comes at the pace under way, and whether before the deficit ends; after it, the phase
// that follows names when
const goalLines = (
  goal: Goal,
  { phase, plan: { phases } }: Pick<NutritionView, 'phase' | 'plan'>
): Array<string> => {
  switch (goal.kind) {
    case 'reached': {
      return ['Atteint.']
    }
    case 'no-pace': {
      return [
        `Encore ${range(goal.gap_kg.min, goal.gap_kg.max)} ; le plan ne prévoit pas de ${goal.way === 'up' ? 'prise' : 'perte'}.`,
      ]
    }
    case 'dated': {
      const { fastest, slowest, pace } = goal
      const when =
        slowest === null
          ? `au plus tôt le ${fullDate(fastest.by)}`
          : `entre le ${fullDate(fastest.by)} et le ${fullDate(slowest.by)}`
      const weeks =
        slowest === null
          ? `${fmt(fastest.weeks, 1)} semaines au moins`
          : `${fmt(fastest.weeks, 1)} à ${fmt(slowest.weeks, 1)} semaines`
      const lines = [
        `Encore ${range(goal.gap_kg.min, goal.gap_kg.max)} : ${weeks} à ${fmt(pace.min, 2)}–${fmt(pace.max, 2)} kg par semaine, ${when}.`,
      ]
      if (goal.deficit === null || phase === null) {
        return lines
      }
      const until = `(jusqu’au ${fullDate(phase.to)})`
      const label = Option.getOrUndefined(
        Arr.findFirst(phases, (next) => next.from > phase.to)
      )?.label
      switch (goal.deficit) {
        case 'within': {
          return [...lines, `Possible dans le déficit en cours ${until}.`]
        }
        case 'fastest-only': {
          return [
            ...lines,
            `Au mieux dans le déficit en cours ${until}, au rythme le plus rapide ; sinon ${label === undefined ? 'après lui' : `plutôt après ${label}`}.`,
          ]
        }
        case 'after': {
          return [
            ...lines,
            `Au-delà du déficit en cours ${until}${label === undefined ? '' : ` : plutôt après ${label}`}.`,
          ]
        }
      }
    }
  }
}

export const PeakCard = <M>(h: Html.H<M>, view: NutritionView) => {
  const { peak } = view
  if (peak.kind === 'no-weigh-in') {
    return h.div
      .class('tile')
      .children(
        h.div.class('label').children('Poids de forme'),
        h.div.class('value').children('–'),
        h.p
          .class('note')
          .children(unbroken(`Aucune pesée du ${fullDate(peak.from)} au ${fullDate(peak.to)}.`))
      )
  }
  const target = h.p
    .class('note')
    .children(
      h.b(unbroken(`Cible proche du plan : ${kg(peak.target.kg.min, 1)}`)),
      unbroken(
        ` (moyenne actuelle ${kg(peak.weight_kg)}). ${Arr.join(goalLines(peak.target, view), ' ')}`
      )
    )
  if (peak.kind === 'too-few') {
    return h.div
      .class('tile')
      .children(
        h.div.class('label').children('Poids de forme'),
        h.div.class('value').children('–'),
        h.p
          .class('note')
          .children(
            unbroken(
              `Il faut au moins ${MIN_LEAN_WEIGH_INS} pesées avec la masse grasse sur ${LEAN_WINDOW_DAYS} jours : ${peak.weigh_ins.with_fat} du ${fullDate(peak.from)} au ${fullDate(peak.to)}.`
            )
          ),
        target
      )
  }
  const goal = peak.peak
  return h.div
    .class('tile')
    .children(
      h.div.class('label').children('Poids de forme · long terme'),
      h.div.class('value').children(`${fmt(goal.kg.min, 1)}–${fmt(goal.kg.max, 1)}`, h.small('kg')),
      h.p
        .class('note')
        .children(
          unbroken(
            `Ta masse maigre, ${kg(peak.lean_kg)} (${kg(peak.weight_kg)} à ${fmt(peak.body_fat_pct, 1)} % de graisse, ${peak.weigh_ins.with_fat} pesées du ${fullDate(peak.from)} au ${fullDate(peak.to)}), gardée, à ${RUNNER_BODY_FAT_PCT.min}–${RUNNER_BODY_FAT_PCT.max} % de graisse : la fourchette d’un coureur d’endurance.`
          )
        ),
      h.p
        .class('note')
        .children(
          unbroken(
            `La balance mesure la graisse par impédance, à ±${BIA_ERROR_POINTS} points près : avec cette erreur, la fourchette va de ${kg(peak.bia_kg.min)} à ${kg(peak.bia_kg.max)}. Une fourchette, pas un chiffre.`
          )
        ),
      h.p.class('note').children(unbroken(Arr.join(goalLines(goal, view), ' '))),
      target,
      h.p
        .class('note muted')
        .children(
          unbroken(
            `Plancher : ${kg(goal.kg.min)} (${RUNNER_BODY_FAT_PCT.min} % de graisse), ne vise pas en dessous. Manger trop peu pour ton entraînement (faible disponibilité énergétique, RED-S) coûte de la fatigue, des blessures et de la performance.`
          )
        )
    )
}

const LEVER_TITLE: Record<LeverKey, string> = {
  'rest-days': 'Jours de repos',
  breakfast: 'Petit-déjeuner et alcool',
  'batch-cooking': 'L’invité mystère',
  'frozen-veg': 'Surgelés et légumineuses',
  snack: 'Collation de fin d’après-midi',
  protein: 'Protéines',
  strength: 'Renforcement',
  running: 'Volume de course à pied',
  steps: 'Pas au quotidien',
  sleep: 'Sommeil',
}

// The status as words, with a colour only where the data judges
const LEVER_STATUS: Record<Lever['status'], { readonly word: string; readonly tone: string }> = {
  room: { word: 'À travailler', tone: 'status wait' },
  fine: { word: 'Tenu', tone: 'status good' },
  untracked: { word: 'Non suivi', tone: 'muted' },
  'no-data': { word: 'Pas de données', tone: 'muted' },
}

// A lever's number with its unit and window, and its effect
const leverFacts = (lever: Lever) => {
  const { measured, kcal_per_day: kcal } = lever
  const value =
    measured === null
      ? null
      : `${fmt(measured.value, 2)} ${measured.unit} · du ${fullDate(measured.from)} au ${fullDate(measured.to)}`
  const effect =
    kcal === null
      ? null
      : `effet ≈ ${kcal.min === kcal.max ? fmt(kcal.max) : `${fmt(kcal.min)} à ${fmt(kcal.max)}`} kcal / jour`
  return pipe(
    [value, effect],
    Arr.filter((part) => part !== null),
    Arr.join(' · '),
    unbroken
  )
}

export const LeversCard = <M>(h: Html.H<M>, levers: ReadonlyArray<Lever>) =>
  h.div.children(
    h.h3('Leviers'),
    h.p
      .class('sub')
      .children(
        'Classés : d’abord ce que tes données montrent à travailler, l’effet le plus grand en tête'
      ),
    h.ol.class('levers').children(
      Arr.map(levers, (lever) => {
        const facts = leverFacts(lever)
        return h.li
          .key(lever.key)
          .children(
            h.div
              .class('lever-head')
              .children(
                h.h3(LEVER_TITLE[lever.key]),
                h.span
                  .class(LEVER_STATUS[lever.status].tone)
                  .children(LEVER_STATUS[lever.status].word)
              ),
            facts !== '' && h.p.class('note muted').children(facts),
            h.p.class('note').children(unbroken(lever.text))
          )
      })
    )
  )
