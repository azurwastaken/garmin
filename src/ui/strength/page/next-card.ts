import { Array as Arr, Option, String as Str, pipe } from 'effect'
import type { Html } from 'effect/ui/html'

import { dayLabel, dayLetter, fmt, longDay, plural } from '../../../format.ts'
import { doseLabel, runId } from '../../../strength/dose.ts'
import { kgLabel } from '../../../strength/loads.ts'
import type { LoadAdvice } from '../../../strength/loads.ts'
import type { Prescribed, Variant } from '../../../strength/program.ts'
import { programSteps, sessionMinutes } from '../../../strength/steps.ts'
import type { StrengthView } from '../../../strength/strength.ts'
import { Icon } from '../../kit/icons.ts'
import { AppRoute } from '../../routes.ts'
import { firstTempoSaid, keptWhole } from '../words.ts'

import { PlaceNote, Start } from './parts.ts'
import { firstSentence, plannedWords, spokenDay, stripOf } from './words.ts'
import type { StripDay } from './words.ts'

// The page's first card, the next session with its start; then the week, its sessions done and
// those to come, on two rows of seven days

// The proposal or the programme's plan of the next session, for its exercises and its length
const nextPlan = (view: StrengthView) => {
  const { next } = view
  // Nothing next, or a day with no session of the programme
  if (next === null) {
    return null
  }
  if (next.session === null) {
    return null
  }
  const proposed = pipe(
    [...view.weeks[0].sessions, ...view.weeks[1].sessions],
    Arr.findFirst((each) => each.day === next.day && each.session === next.session),
    Option.getOrUndefined
  )
  const plan =
    proposed?.plan ??
    Option.getOrUndefined(Arr.findFirst(view.plans, (each) => each.session.id === next.session))
  return plan === undefined ? null : { plan, proposed }
}

// The load to put on, in figures: « 12 kg », « par main » beside
const Load = <M>(h: Html.H<M>, advice: LoadAdvice | undefined) =>
  advice?.kg === null || advice === undefined
    ? null
    : h.span
        .class('renfo-load')
        .children(kgLabel(advice.kg), advice.per_hand && h.small('par main'))

const Move = <M>(h: Html.H<M>, view: StrengthView, exercise: Prescribed) => {
  const flag = Option.getOrUndefined(
    Arr.findFirst(view.flags, (each) => each.exercise_id === exercise.id)
  )
  return h.li
    .key(exercise.id)
    .children(
      h.div
        .class('line-main')
        .children(
          exercise.name,
          h.small(keptWhole(doseLabel(exercise))),
          flag !== undefined &&
            h.span
              .class('renfo-soft')
              .children(Icon(h, 'bandage', 16), `Version douce. ${flag.regression}`)
        ),
      Load(h, view.loads[runId(exercise)])
    )
}

const VARIANTS: ReadonlyArray<Variant> = ['gym', 'maison']
const VARIANT_LABEL: Record<Variant, string> = { gym: 'Salle', maison: 'Maison' }

// Where the session is done: the page reads again for the other place
const Places = <M>(h: Html.H<M>, variant: Variant) =>
  h.nav
    .class('periods')
    .attr('aria-label', 'Lieu')
    .children(
      Arr.map(VARIANTS, (each) =>
        h.a
          .key(each)
          .attr('href', AppRoute.Strength.href({ search: { variant: each } }))
          .attr('aria-current', each === variant ? 'page' : undefined)
          .class(each === variant && 'on')
          .children(VARIANT_LABEL[each])
      )
    )

// A session of one's own, or the one left open in this browser
const FreeLink = <M>(h: Html.H<M>, isOpen: boolean) =>
  h.a
    .class('cta quiet')
    .attr('href', AppRoute.StrengthFree.href())
    .children(Icon(h, 'plus', 18), isOpen ? 'Reprendre la séance libre' : 'Séance libre')

// The next session: when, its name, how long, where and its start, its exercises at a glance
export const NextCard = <M>(h: Html.H<M>, view: StrengthView, free: boolean) => {
  const { next } = view
  if (next === null) {
    return h.section
      .class('card renfo-next')
      .children(
        h.p.class('renfo-when').children('Rien de prévu'),
        h.h2('Pas de séance ces deux semaines'),
        h.p.class('note').children('Une séance à la maison se lance quand tu veux, juste à côté.'),
        h.div.class('renfo-go').children(Places(h, view.variant), FreeLink(h, free))
      )
  }
  const found = nextPlan(view)
  const near = next.day === view.today || spokenDay(next.day, view.today) === 'demain'
  const when = Str.capitalize(near ? spokenDay(next.day, view.today) : longDay(next.day))
  const warning = found?.proposed?.warning ?? null
  const place = next.session === null ? undefined : view.places[next.session]
  // What the lines above say whole already is not said again
  const more = Arr.filter(
    [place?.why ?? null, warning],
    (text): text is string => text !== null && firstSentence(text) !== text
  )
  const tempo =
    found === null ? null : firstTempoSaid(Arr.map(found.plan.exercises, (each) => each.tempo))
  return h.section.class('card renfo-next').children(
    h.div
      .class('renfo-when')
      .children(
        h.span(when),
        h.span.class('tag').children(next.from === 'calendar' ? 'Sur ta montre' : 'Proposée')
      ),
    h.h2(found?.plan.session.name ?? next.title),
    found !== null &&
      h.p
        .class('renfo-meta')
        .children(
          `Séance ${found.plan.session.id} · ${fmt(sessionMinutes(programSteps(found.plan.exercises, found.plan.variant)))} min · ${plural(found.plan.exercises.length, 'exercice')}`
        ),
    h.div.class('renfo-go').children(
      Places(h, view.variant),
      next.session !== null &&
        Start(h, {
          source: 'program',
          id: next.session,
          variant: view.variant,
          label: 'Commencer',
        }),
      FreeLink(h, free)
    ),
    next.session !== null && PlaceNote(h, place, { short: true }),
    found !== null &&
      h.ul
        .class('lines renfo-moves')
        .children(Arr.map(found.plan.exercises, (exercise) => Move(h, view, exercise))),
    tempo !== null && h.p.class('note renfo-tempo').children(tempo),
    warning !== null && h.p.class('renfo-warn').children(firstSentence(warning)),
    Arr.isReadonlyArrayNonEmpty(more) &&
      h.details.class('renfo-why').children(
        h.summary('Pourquoi'),
        Arr.map(more, (text) => h.p.key(text).class('note').children(text))
      ),
    h.p
      .class('note muted')
      .children(
        next.from === 'calendar'
          ? 'Ta montre l’aura à sa prochaine synchronisation.'
          : 'Pas encore sur ta montre. Demande à Claude d’envoyer la semaine.'
      )
  )
}

// --- The week

const STATE_WORD = {
  done: 'faite',
  watch: 'sur la montre',
  proposed: 'proposée',
  none: '',
} as const

const Day = <M>(h: Html.H<M>, day: StripDay) => {
  const said =
    day.state === 'none'
      ? longDay(day.day)
      : `${longDay(day.day)}, ${day.session === null ? 'séance' : `séance ${day.session}`} ${STATE_WORD[day.state]}`
  return h.li
    .key(day.day)
    .class(`is-${day.state}`, day.today && 'is-today')
    .attr('aria-current', day.today ? 'date' : undefined)
    .children(
      h.span.class('renfo-letter').attr('aria-hidden', 'true').children(dayLetter(day.day)),
      h.span
        .class('renfo-dot')
        .attr('aria-hidden', 'true')
        .children(day.state === 'done' ? Icon(h, 'check', 18) : day.session),
      h.span.class('sr-only').children(said)
    )
}

const Strip = <M>(h: Html.H<M>, title: string, days: ReadonlyArray<StripDay>) =>
  h.div
    .class('renfo-strip')
    .children(
      h.h3(title),
      h.ol.attr('aria-label', title).children(Arr.map(days, (day) => Day(h, day)))
    )

// Why each proposed day, what the rules refused, what no day could take
const Reasons = <M>(h: Html.H<M>, { weeks, program }: StrengthView) => {
  const sessions = Arr.flatMap(weeks, (week) => week.sessions)
  const rejected = Arr.flatMap(weeks, (week) => week.placement.rejected)
  const warned = Arr.filter(sessions, (session) => session.warning !== null).length
  return (
    (sessions.length > 0 || rejected.length > 0) &&
    h.details.class('renfo-reasons').children(
      h.summary(
        'Pourquoi ces jours',
        warned > 0 && h.span.class('renfo-warn').children(` · ${plural(warned, 'alerte')}`)
      ),
      h.ul
        .class('lines')
        .children(
          Arr.map(sessions, (session) =>
            h.li
              .key(session.day)
              .children(
                h.div
                  .class('line-main')
                  .children(
                    h.strong(`${Str.capitalize(dayLabel(session.day))}, séance ${session.session}`),
                    ` ${session.plan.session.name}`,
                    h.small(session.reason),
                    session.pain.length > 0 &&
                      h.p
                        .class('note')
                        .children(
                          `${Str.capitalize(plural(session.pain.length, 'exercice'))} en version douce, pour une douleur à ${program.pain_rule.threshold} sur 10 ou plus.`
                        ),
                    session.warning !== null && h.p.class('note').children(session.warning)
                  )
              )
          )
        ),
      rejected.length > 0 &&
        h.p.class('note').children(
          h.strong('Jours écartés. '),
          pipe(
            rejected,
            Arr.map((each) => `${Str.capitalize(dayLabel(each.day))}, ${each.why}.`),
            Arr.join(' ')
          )
        )
    )
  )
}

export const WeekSection = <M>(h: Html.H<M>, view: StrengthView) => {
  const { target } = view.history
  const done = view.history.weeks.at(-1)?.sessions ?? 0
  const [now, coming] = view.weeks
  const missing = now.placement.missing + coming.placement.missing
  return h.section(
    h.h2('Ta semaine'),
    h.div
      .class('renfo-week-body')
      .children(
        h.div
          .class('renfo-count')
          .children(
            h.p.class('hero').children(fmt(done), h.small(`sur ${plannedWords(target)}`)),
            h.p.class('note').children(`séance${done > 1 ? 's' : ''} cette semaine`)
          ),
        h.div
          .class('renfo-strips')
          .children(
            Strip(h, 'Cette semaine', stripOf(now, view.calendar, view.today)),
            Strip(h, 'La suivante', stripOf(coming, view.calendar, view.today))
          )
      ),
    h.p
      .class('renfo-key')
      .attr('aria-hidden', 'true')
      .children(
        h.span(h.i.class('is-done'), 'faite'),
        h.span(h.i.class('is-watch'), 'sur la montre'),
        h.span(h.i.class('is-proposed'), 'proposée')
      ),
    missing > 0 &&
      h.p
        .class('renfo-warn')
        .children(
          missing > 1
            ? `${fmt(missing)} séances n’ont pas pu être planifiées sur ces deux semaines.`
            : '1 séance n’a pas pu être planifiée sur ces deux semaines.'
        ),
    Reasons(h, view)
  )
}
