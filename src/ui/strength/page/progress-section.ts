import { Array as Arr, Number as Num, pipe } from 'effect'
import type { Html } from 'effect/ui/html'

import { dayLabel, fmt, plural } from '../../../format.ts'
import type { Progression } from '../../../strength/history.ts'
import type { StrengthView } from '../../../strength/strength.ts'
import { LineChart } from '../../charts/line-chart.ts'
import { shortDay } from '../../charts/shared.ts'

import { WATCH_HOW } from './parts.ts'
import { changeWords, progressOf, readingOf } from './words.ts'
import type { Progress } from './words.ts'

// Each movement's progress in one line: its name, its curve, where it is now and how far it came;
// the dated chart on a tap; the programme's first movements, the others folded

const UNIT_LABEL = {
  kg: 'kg, charge max estimée',
  s: 'secondes tenues',
  reps: 'répétitions',
} as const
const UNIT_SHORT = { kg: 'kg', s: 's', reps: 'reps' } as const

// The movements shown before the fold
const SHOWN = 5

// The width and height of a curve, in its own units
const W = 96
const H = 32

// The readings as a line across the box, the last one dotted
const Curve = <M>(h: Html.H<M>, name: string, progress: Progress) => {
  const { values } = progress
  const low = Arr.reduce(values, values[0] ?? 0, (least, value) => Num.min(least, value))
  const high = Arr.reduce(values, values[0] ?? 0, (most, value) => Num.max(most, value))
  const span = high - low
  const at = (value: number, index: number) => ({
    x: values.length < 2 ? W / 2 : (index / (values.length - 1)) * (W - 4) + 2,
    y: span === 0 ? H / 2 : H - 3 - ((value - low) / span) * (H - 6),
  })
  const points = Arr.map(values, at)
  const last = points.at(-1)
  return h.svg
    .class('renfo-curve')
    .attrs({
      viewBox: `0 0 ${W} ${H}`,
      role: 'img',
      'aria-label': `${name}, ${plural(values.length, 'séance')} : de ${fmt(values[0], 1)} à ${fmt(values.at(-1), 1)} ${UNIT_SHORT[progress.unit]}`,
    })
    .children(
      points.length > 1 &&
        h.polyline.attrs({
          points: pipe(
            points,
            Arr.map(({ x, y }) => `${Num.round(x, 1)},${Num.round(y, 1)}`),
            Arr.join(' ')
          ),
        }),
      last !== undefined && h.circle.attrs({ cx: String(last.x), cy: String(last.y), r: '2.5' })
    )
}

const Movement = <M>(h: Html.H<M>, progression: Progression) => {
  const progress = progressOf(progression)
  const title = `${progression.name} (${UNIT_LABEL[progress.unit]})`
  const change = changeWords(progress)
  return h.li.key(progression.key).children(
    h.details.children(
      h.summary
        .class('renfo-move')
        .children(
          h.span
            .class('renfo-move-name')
            .children(progression.name, h.small(UNIT_LABEL[progress.unit])),
          progress.values.length > 0 && Curve(h, progression.name, progress),
          h.span
            .class('renfo-move-now')
            .children(
              h.span
                .class('renfo-figure')
                .children(
                  fmt(progress.last, progress.unit === 'kg' ? 1 : 0),
                  h.small(UNIT_SHORT[progress.unit])
                ),
              change !== null &&
                h.small
                  .class(
                    progress.change !== null && progress.change > 0 && 'up',
                    progress.change !== null && progress.change < 0 && 'down'
                  )
                  .children(change)
            )
        ),
      LineChart(h, {
        key: progression.key,
        props: {
          title,
          color: 'var(--series-1)',
          dots: progression.points.length < 3,
          format: { kind: 'number', digits: 1 },
          points: Arr.map(progression.points, (point) => ({
            key: String(point.activity_id),
            label: dayLabel(point.day),
            tick: shortDay(point.day),
            value: readingOf(progress.unit, point),
          })),
        },
      })
    )
  )
}

export const ProgressSection = <M>(h: Html.H<M>, view: StrengthView) => {
  const { progressions } = view.history
  if (view.history.total === 0 && view.logged.length === 0) {
    return h.section.children(
      h.h2('Tes progrès'),
      h.div
        .class('empty renfo-empty')
        .children(
          h.p(h.strong('Aucune séance de renfo enregistrée.')),
          h.p.children(
            'Tes progrès arrivent ici après ta première séance, mouvement par mouvement, avec la charge conseillée pour la suivante.'
          ),
          h.p.class('note').children(WATCH_HOW)
        )
    )
  }
  const movements = (some: ReadonlyArray<Progression>) =>
    h.ul.class('renfo-movements').children(Arr.map(some, (each) => Movement(h, each)))
  // One or two more are not worth a fold
  const [first, others] = Arr.splitAt(
    progressions,
    progressions.length > SHOWN + 2 ? SHOWN : progressions.length
  )
  return (
    progressions.length > 0 &&
    h.section.children(
      h.h2('Tes progrès'),
      h.p.class('sub').children('Un mouvement par ligne, touche-le pour ses dates.'),
      movements(first),
      others.length > 0 &&
        h.details
          .class('renfo-others')
          .children(h.summary(`Les ${fmt(others.length)} autres mouvements`), movements(others))
    )
  )
}
