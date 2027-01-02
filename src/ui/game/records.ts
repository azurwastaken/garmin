import { Array as Arr, Option } from 'effect'
import type { Html } from 'effect/ui/html'

import { lengthWords } from '../../day/words.ts'
import { fmt, plural, quoted, shortDate, withYear } from '../../format.ts'
import type { GameView } from '../../game/game.ts'
import type { GoalRecords, LiftRecord } from '../../game/records.ts'
import { Fold } from '../goals/parts.ts'

import { further, Stat } from './parts.ts'
import { latestWeek, weekFigure } from './words.ts'

// The best of each goal and of each lift, and the latest best week beside the other views
// (styles/game.css)

// The first goal's on paper; the next ones under their own name
const GoalCard = <M>(h: Html.H<M>, record: GoalRecords, isFirst: boolean) => {
  const { id, title, best_week, longest_row, longest } = record
  return h.div
    .key(id)
    .class('card game-records', isFirst && 'game-paper')
    .children(
      isFirst && h.p.class('kicker').children(title),
      h.h2(isFirst ? 'Records personnels' : title),
      Stat(h, { label: 'Meilleure semaine', ...weekFigure(best_week) }, 'calendar-days'),
      longest_row !== null &&
        Stat(
          h,
          {
            label: 'Série la plus longue',
            value: fmt(longest_row),
            unit: longest_row > 1 ? 'semaines' : 'semaine',
          },
          'flag'
        ),
      longest !== null &&
        Stat(
          h,
          { label: 'Séance la plus longue', value: lengthWords(longest.minutes), unit: null },
          'timer'
        )
    )
}

const kilos = (load: number | null) => (load === null ? '–' : `${fmt(load, 1)} kg`)

const LiftTable = <M>(h: Html.H<M>, lifts: ReadonlyArray<LiftRecord>) =>
  h.table(
    h.thead(
      h.tr(
        Arr.map(['Exercice', 'Charge', 'Force estimée'], (title) =>
          h.th.key(title).attr('scope', 'col').children(title)
        )
      )
    ),
    h.tbody(
      Arr.map(lifts, ({ key, name, top_kg, e1rm_kg }) =>
        h.tr
          .key(key)
          .children(
            h.th.attr('scope', 'row').children(name),
            h.td(kilos(top_kg)),
            h.td(kilos(e1rm_kg))
          )
      )
    )
  )

// The heaviest lifts, shown before the fold
const SHOWN = 10

const Lifts = <M>(h: Html.H<M>, lifts: ReadonlyArray<LiftRecord>) => {
  // One or two more are not worth a fold
  const [first, others] = Arr.splitAt(lifts, lifts.length > SHOWN + 2 ? SHOWN : lifts.length)
  return h.div
    .key('lifts')
    .class('card game-records')
    .children(
      h.h2('Renfo'),
      LiftTable(h, first),
      others.length > 0 &&
        Fold(h, { icon: null, words: `Les ${fmt(others.length)} autres mouvements` }, [
          LiftTable(h, others),
        ]),
      Fold(h, { icon: null, words: `Que signifie ${quoted('force estimée')} ?` }, [
        h.p
          .class('dose-text')
          .children(
            'Une estimation de la charge sur une répétition, calculée à partir du poids et du nombre de répétitions de tes séries.'
          ),
      ])
    )
}

export const Records = <M>(h: Html.H<M>, { goals, lifts }: GameView['records']) => [
  ...Arr.map(goals, (record, index) => GoalCard(h, record, index === 0)),
  lifts.length > 0 && Lifts(h, lifts),
]

// The latest best week of a goal, on its Monday; nothing before there is one
export const LatestRecord = <M>(
  h: Html.H<M>,
  { records, today }: Pick<GameView, 'records' | 'today'>,
  toRecords: M
) =>
  Option.match(latestWeek(records.goals), {
    onNone: () => null,
    onSome: ({ title, best_week }) => {
      const { week, times, minutes } = best_week
      const { value, unit } = weekFigure(best_week)
      const isTimed = minutes !== null
      return h.div
        .key('record')
        .class('card game-paper game-aside')
        .children(
          h.p.class('kicker').children(`Record personnel · ${withYear(shortDate, week, today)}`),
          h.h2(isTimed ? 'Ta plus longue semaine' : 'Ta meilleure semaine'),
          h.p.class('game-big').children(value, unit !== null && h.small(` ${unit}`)),
          h.p
            .class('game-note')
            .children(isTimed && times > 0 ? `${title} · ${plural(times, 'séance')}` : title),
          h.button
            .attr('type', 'button')
            .class('game-link')
            .on('click', toRecords)
            .children(further(h, 'Tous les records'))
        )
    },
  })
