import { Array as Arr } from 'effect'
import type { Html } from 'effect/ui/html'

import { addDays } from '../../days.ts'
import type { ExperimentView } from '../../experiments/experiments.ts'
import type { Idea } from '../../experiments/ideas.ts'
import type { Outcome } from '../../experiments/state.ts'
import { unbroken } from '../../format.ts'
import { Fold } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'

import type { Search } from './screens.ts'
import {
  askedWords,
  figureOf,
  gapWords,
  howWords,
  illWords,
  METRICS,
  nounsOf,
  overWords,
  periodWords,
  progressOf,
  rowWords,
  startWords,
  tooFewOf,
  triedDays,
} from './words.ts'
import type { Compared } from './words.ts'

// What /essais draws of a trial, without state (styles/trials.css)

// From one of the page's views to another
export const ViewLink = <M>(
  h: Html.H<M>,
  {
    icon,
    words,
    search,
  }: { readonly icon: IconName; readonly words: string; readonly search: Search }
) =>
  h.a
    .class('game-link')
    .attr('href', AppRoute.Experiments.href({ search }))
    .children(Icon(h, icon, 17), words)

export const Sub = <M>(h: Html.H<M>, words: string) =>
  h.p.class('trial-sub').children(unbroken(words))
export const Text = <M>(h: Html.H<M>, words: string) =>
  h.p.class('dose-text').children(unbroken(words))

export const Status = <M>(h: Html.H<M>, icon: IconName, words: string) =>
  h.p.class('trial-status').children(Icon(h, icon, 17), words)

// Its days: those over, today's, those to come
const Days = <M>(h: Html.H<M>, { state, days, from }: ExperimentView, today: string) => {
  const day = state.kind === 'running' ? state.day : 0
  return h.div.class('trial-days').children(
    h.div
      .class('coach-foot')
      .children(
        h.h3(day === 0 ? startWords(from, today) : `Jour ${day} sur ${days}`),
        day > 0 && h.span.class('trial-sub').children('En cours')
      ),
    h.div
      .class('trial-cells')
      .attr('aria-hidden', 'true')
      .style({ '--cells': String(Math.min(14, days)) })
      .children(
        Arr.makeBy(days, (index) =>
          h.i.key(String(index)).class(index + 1 < day && 'passed', index + 1 === day && 'current')
        )
      )
  )
}

// On paper: what is tried, and its days until the last is over
export const Cover = <M>(h: Html.H<M>, trial: ExperimentView, today: string) => {
  const { measure, state, title, goal_title, intervention, hypothesis } = trial
  const isLive = state.kind === 'planned' || state.kind === 'running'
  return h.section
    .key('cover')
    .class('card game-paper trial-part')
    .children(
      h.p
        .class('kicker')
        .children(Icon(h, METRICS[measure.metric].icon, 16), overWords(trial, today)),
      h.h2.class('trial-name').children(title),
      goal_title !== null && Sub(h, `Objectif · ${goal_title}`),
      isLive && Text(h, intervention),
      isLive && Days(h, trial, today),
      Fold(
        h,
        { icon: null, words: isLive ? 'Ce que je veux vérifier' : 'Ce que je voulais vérifier' },
        [!isLive && Text(h, intervention), Text(h, hypothesis)]
      )
    )
}

// Before the last day is over: how many measures there are, never what they say
export const Progress = <M>(h: Html.H<M>, { measure: { metric }, state }: ExperimentView) => {
  const { count, text } = progressOf(metric, state)
  const { icon, label } = METRICS[metric]
  return h.section
    .key('progress')
    .class('card trial-part')
    .children(h.h2(label), count !== null && Status(h, icon, count), Sub(h, text))
}

export const Foreseen = <M>(h: Html.H<M>, { days, baseline_days }: ExperimentView) => [
  h.h2('La comparaison'),
  Text(
    h,
    `Les ${days} jours de l’essai seront comparés aux ${baseline_days} jours qui précèdent. Les jours de maladie seront écartés.`
  ),
]

// A period's figure, and its bar for a measure out of 100
const Period = <M>(
  h: Html.H<M>,
  props: {
    readonly name: 'Avant' | 'Pendant'
    readonly when: string
    readonly value: number
    readonly unit: Compared['unit']
  }
) => {
  const { name, when, value, unit } = props
  const figure = figureOf(unit, value)
  return h.div.class('trial-period').children(
    h.div
      .class('coach-foot')
      .children(
        h.div(h.h3(name), Sub(h, when)),
        h.div
          .class('trial-figure')
          .children(
            h.b(figure.value, figure.small !== '' && h.small(` ${figure.small}`)),
            figure.per !== '' && Sub(h, figure.per)
          )
      ),
    (unit === 'points' || unit === 'percent') &&
      h.div
        .class('bar', name === 'Avant' && 'trial-prior')
        .attr('aria-hidden', 'true')
        .children(h.i.style({ '--share': `${value}%` }))
  )
}

const Figures = <M>(h: Html.H<M>, trial: ExperimentView, result: Compared, today: string) => {
  const { metric } = trial.measure
  const { unit, before, during, measured } = result
  const { from, baseline_days } = trial
  const days = triedDays(trial)
  const when = (first: string, last: string, count: number) =>
    `${periodWords(first, last, today)} · ${nounsOf(metric, count)}`
  return [
    h.h2(metric === 'sleep_h' ? 'Durée moyenne du sommeil' : METRICS[metric].label),
    Period(h, {
      name: 'Avant',
      when: when(addDays(from, -baseline_days), addDays(from, -1), measured.before),
      value: before,
      unit,
    }),
    Period(h, {
      name: 'Pendant',
      when: when(from, addDays(from, days - 1), measured.during),
      value: during,
      unit,
    }),
    h.div.class('coach-foot trial-gap').children(h.span('Écart'), h.b(gapWords(result))),
  ]
}

// Both periods, or how many measures are missing; how to read them, open once days were left out
export const Comparison = <M>(
  h: Html.H<M>,
  trial: ExperimentView,
  result: Outcome,
  today: string
) => {
  const { metric } = trial.measure
  const isIll = result.ill.before + result.ill.during > 0
  const few = tooFewOf(metric, triedDays(trial), result.measured)
  return h.section
    .key('comparison')
    .class('card trial-part')
    .children(
      ...(result.kind === 'compared'
        ? Figures(h, trial, result, today)
        : [h.h2(few.title), Text(h, few.text)]),
      isIll && Status(h, 'calendar-days', illWords(result.ill)),
      result.kind === 'compared' &&
        result.asked !== null &&
        Status(h, METRICS[metric].icon, askedWords(result.asked)),
      result.kind === 'compared' &&
        Fold(h, { icon: null, words: 'Comment lire le résultat', open: isIll }, [
          ...Arr.map(howWords(metric, result, triedDays(trial)), (words) => Text(h, words)),
          Sub(h, 'Les jours de maladie sont écartés des deux périodes.'),
        ])
    )
}

export const TrialRows = <M>(h: Html.H<M>, trials: ReadonlyArray<ExperimentView>, today: string) =>
  h.ul
    .class('trial-rows')
    .children(
      Arr.map(trials, (one) =>
        h.li
          .key(one.id)
          .children(
            h.a
              .attr('href', AppRoute.Experiments.href({ search: { trial: one.id } }))
              .children(
                h.span(one.title, ' ', h.small(rowWords(one, today))),
                Icon(h, 'chevron-right', 18)
              )
          )
      )
    )

export const IdeaCards = <M>(h: Html.H<M>, ideas: ReadonlyArray<Idea>) =>
  h.div.class('trial-ideas').children(
    Arr.map(ideas, ({ measure, title, hypothesis, days }, index) =>
      h.section
        .key(String(index))
        .class('card game-paper trial-part')
        .children(
          h.p
            .class('kicker')
            .children(Icon(h, METRICS[measure.metric].icon, 16), METRICS[measure.metric].label),
          h.h2(title),
          Text(h, hypothesis),
          Sub(h, `${days} jours`),
          h.a
            .class('cta quiet')
            .attr('href', AppRoute.Experiments.href({ search: { view: 'new', idea: index + 1 } }))
            .children(Icon(h, 'pencil', 18), 'Préparer cet essai')
        )
    )
  )
