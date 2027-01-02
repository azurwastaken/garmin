import { Array as Arr, String as Str } from 'effect'
import type { Html } from 'effect/ui/html'

import { fmt, numberWord } from '../../../format.ts'
import { doseLabel, runId } from '../../../strength/dose.ts'
import { EQUIPMENT_LABEL, kgLabel } from '../../../strength/loads.ts'
import type { LoadAdvice } from '../../../strength/loads.ts'
import type { Prescribed } from '../../../strength/program.ts'
import type { StrengthView } from '../../../strength/strength.ts'
import { keptWhole } from '../words.ts'

import { muscles, PlaceNote, Start, WATCH_HOW } from './parts.ts'

// The programme of the phase, folded: each session's exercises with their dose, their next load,
// what they work and their name on the watch; then what the whole rests on

// The next load in words: "22,5 kg par main", the equipment alone, a test set
const adviceLabel = (advice: LoadAdvice) => {
  if (advice.kg !== null) {
    return `${kgLabel(advice.kg)}${advice.per_hand ? ' par main' : ''}`
  }
  return advice.step_kg === null ? EQUIPMENT_LABEL[advice.equipment] : 'à tester'
}

const Exercise = <M>(
  h: Html.H<M>,
  exercise: Prescribed,
  advice: LoadAdvice | undefined,
  labels: Readonly<Record<string, string>>
) => {
  const secondary = muscles(exercise.secondary, labels)
  return h.li.key(exercise.id).children(
    h.div.class('line-main').children(
      h.strong(exercise.name),
      h.small(`${keptWhole(doseLabel(exercise))} · ${exercise.load}`),
      h.p.class('note').children(exercise.cue),
      h.small(
        muscles(exercise.primary, labels),
        secondary !== '' && `, aussi ${secondary}`,
        '. ',
        exercise.garmin.match === 'closest' ? 'Nom Garmin le plus proche ' : 'Nom Garmin reconnu ',
        // Garmin's key only the watch needs, behind a "?"
        h.abbr
          .class('code-hint')
          .attr('title', `Garmin : ${exercise.garmin.category} / ${exercise.garmin.exercise_name}`)
          .children('?')
      )
    ),
    h.div
      .class('line-side renfo-advice')
      .children(
        advice === undefined
          ? '–'
          : [
              h.strong(adviceLabel(advice)),
              h.small(advice.kg === null ? '' : EQUIPMENT_LABEL[advice.equipment]),
              h.small.class('muted').children(advice.why),
            ]
      )
  )
}

export const ProgramSection = <M>(h: Html.H<M>, view: StrengthView) => {
  const { plans, labels, variant } = view
  const phase = plans[0]?.phase
  return h.details.class('renfo-fold').children(
    h.summary.children(
      h.h2('Le programme'),
      h.span.class('muted').children(`${plans.length} séance${plans.length > 1 ? 's' : ''}`)
    ),
    h.p
      .class('sub')
      .children(
        view.saved
          ? 'Celui convenu avec Claude.'
          : 'Le programme par défaut du 24 novembre 2026, demande à Claude de l’adapter.',
        phase === undefined ? '' : ` Doses de la phase « ${phase.label} ». ${phase.note}`
      ),
    h.p
      .class('note muted')
      .children(
        `Version ${variant === 'gym' ? 'salle' : 'maison'} ici, le lieu se choisit avec la prochaine séance.`
      ),
    Arr.map(plans, (plan) => {
      const other = variant === 'gym' ? 'maison' : 'gym'
      return h.div
        .key(plan.session.id)
        .class('renfo-session')
        .children(
          h.h3(`Séance ${plan.session.id} · ${plan.session.name}`),
          h.p.class('note').children(plan.session.focus),
          PlaceNote(h, view.places[plan.session.id]),
          h.div.class('row renfo-starts').children(
            Start(h, {
              source: 'program',
              id: plan.session.id,
              variant,
              label: variant === 'gym' ? 'À la salle' : 'À la maison',
              quiet: true,
            }).key(variant),
            Start(h, {
              source: 'program',
              id: plan.session.id,
              variant: other,
              label: other === 'gym' ? 'À la salle' : 'À la maison',
              quiet: true,
            }).key(other)
          ),
          h.ul
            .class('lines')
            .children(
              Arr.map(plan.exercises, (exercise) =>
                Exercise(h, exercise, view.loads[runId(exercise)], labels)
              )
            )
        )
    })
  )
}

// How the page decides, and what it rests on
export const Evidence = <M>(
  h: Html.H<M>,
  { pain_rule: rule, sessions_per_week: count, min_hours_apart: hours }: StrengthView['program']
) =>
  h.details
    .class('renfo-fold renfo-evidence')
    .children(
      h.summary(h.h2('Comment c’est construit')),
      h.ul
        .class('renfo-reasons-list')
        .children(
          h.li(
            `Une douleur notée à ${rule.threshold} sur 10 ou plus sur la carte du corps ces ${rule.days} derniers jours fait passer l’exercice qui la charge à sa version douce. Pendant la séance, arrête-toi si la douleur dépasse ${rule.threshold} sur 10.`
          ),
          h.li(
            `${Str.capitalize(numberWord(count) ?? fmt(count))} séance${count > 1 ? 's' : ''} par semaine, ${hours}\u00A0h d’écart, jamais la veille d’une séance de qualité ou de la sortie longue. Les jours durs durs, les jours faciles faciles.`
          ),
          h.li(WATCH_HOW),
          h.li(
            'Le renfo lourd et la pliométrie améliorent l’économie de course. Méta-analyse de Balsalobre-Fernández, Santos-Concejero et Grivas, ',
            h.em('J Strength Cond Res'),
            ' 2016.'
          ),
          h.li(
            'Le renfo lourd et lent (3 s pour descendre, 3 s pour remonter) soigne la tendinopathie rotulienne aussi bien que l’excentrique, avec de meilleurs résultats durables. Kongsgaard et al., ',
            h.em('Scand J Med Sci Sports'),
            ' 2009.'
          )
        )
    )
