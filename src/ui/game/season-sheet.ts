import { Array as Arr, Number as Num } from 'effect'
import type { Html } from 'effect/ui/html'

import type { Season, SeasonTime } from '../../game/season.ts'
import type { SeasonSeen } from '../../game/seasons.ts'
import { Fold } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'

import { focusWords, KICKERS, rangeWords, timeWords } from './season-words.ts'

// A season on its sheet of paper: its name, its dates, where it stands along a trail of one point a week
// (styles/season.css)

// The way to its form. words: null: its pencil alone; from: where the form goes back to; asked: whether the
// address leads to it, which then takes the focus
export const EditLink = <M>(
  h: Html.H<M>,
  { id, name }: Season,
  props: {
    readonly words: 'Modifier la saison' | 'Modifier' | null
    readonly from?: 'review'
    readonly asked?: boolean
  }
) =>
  h.a
    .class(props.words === null ? 'icon-button' : 'season-edit')
    .attrs({
      href: AppRoute.Season.href({ search: { id, from: props.from } }),
      'aria-label': `Modifier la saison «\u00A0${name}\u00A0»`,
      autofocus: props.asked === true ? '' : undefined,
    })
    .children(Icon(h, 'pencil', 17), props.words)

// Woodcut hills under a pale sun, with their birds
const HILLS = [
  {
    d: 'M1 55 Q26 50 42 57L63 47L75 53L101 36L116 45L149 27L167 34L186 22L214 45L235 38L257 44L285 33L311 43L354 11L381 35L394 32L422 42L447 25L479 40',
    opacity: '.57',
  },
  {
    d: 'm44 75 54-22 19 6 46-19 31 13 53-30 6 5 10 5 27 23 19-4 18-10 14 2 12-10 11 2 19-8 21 9 23 15 37-21 16-2',
  },
  {
    d: 'M192 55l31-5 24-27-5 14 13-4 6 9 8-2 19 15M321 36l33-25-3 15 8-5 10 6M66 74l56-10 21-9 17 2 22-4 19 8',
  },
  {
    d: 'M0 61Q72 88 145 76T258 63Q283 58 305 62T393 54L480 42L480 26Q442 47 405 45T309 57Q265 48 247 53T146 65T0 53Z',
    opacity: '.13',
    fill: 'currentColor',
    stroke: 'none',
  },
  {
    d: 'M0 64Q66 90 131 77T234 65Q266 56 303 61T387 55L479 41M175 77q45-9 85-6M5 74q70 16 114 9M200 80h30m34-15h45m-26 5h35m-230 20h50',
    opacity: '.7',
  },
  { d: 'M263 10q5 0 7 4 2-4 7-4M285 18q3 0 5 3 2-3 5-3' },
]

// Where each fir stands, and how tall it is
const FIRS = [
  [11, 59, 15],
  [22, 62, 21],
  [31, 66, 13],
  [383, 58, 18],
  [393, 59, 12],
  [401, 62, 23],
  [416, 65, 28],
  [425, 60, 15],
  [432, 57, 22],
  [459, 54, 24],
  [470, 54, 33],
] as const
const firPath = ([x, y, tall]: (typeof FIRS)[number]) => {
  const part = (share: number) => Num.round(tall * share, 1)
  return `M${x} ${y - tall}l${part(0.18)} ${part(0.53)}h-2l${part(0.17)} ${part(0.39)}h-${part(0.21)}v3h-2v-3h-${part(0.24)}l${part(0.18)}-${part(0.39)}h-2z`
}

// The weeks walked, this one with them
const walkedOf = (time: SeasonTime) => {
  switch (time.state) {
    case 'ahead': {
      return 0
    }
    case 'active': {
      return time.week
    }
    case 'over': {
      return time.weeks
    }
  }
}

// A point a week, from one edge to the other, gently uphill, the present one in its ring. reach: its
// radius, half its stroke with it
const trailOf = (time: SeasonTime) => {
  const { weeks } = time
  const walked = walkedOf(time)
  return Arr.makeBy(weeks, (index) => {
    const along = index / (weeks - 1)
    const height = 38 * along - 6 * Math.sin(6 * along) + 4 * Math.sin(16 * along)
    const isLast = index + 1 === walked
    const isRinged = isLast && time.state === 'active'
    const r = isLast ? 5.5 : 4
    return {
      x: 12 + 456 * along,
      y: 122 - height,
      r,
      reach: isRinged ? 11 : r + 1,
      isRinged,
      isWalked: index < walked,
    }
  })
}
type Point = ReturnType<typeof trailOf>[number]

// From each point to the next, clear of both: they are hollow, whatever ground is under them
const pathOf = (points: ReadonlyArray<Point>) =>
  Arr.join(
    Arr.map(Arr.zip(points, Arr.drop(points, 1)), ([one, next]) => {
      const [across, down] = [next.x - one.x, next.y - one.y]
      const length = Math.hypot(across, down)
      const at = (reach: number) =>
        `${Num.round(one.x + (across * reach) / length, 1)} ${Num.round(one.y + (down * reach) / length, 1)}`
      return `M${at(one.reach)}L${at(length - next.reach)}`
    }),
    ''
  )

// The trail walked so far, whole once the season is over. The dates and the week are said beside it
const Relief = <M>(h: Html.H<M>, time: SeasonTime) => {
  const trail = trailOf(time)
  const walked = walkedOf(time)
  const ring = ({ x, y }: Point, r: number, fill: string) =>
    h.circle.attrs({
      cx: String(Num.round(x, 1)),
      cy: String(Num.round(y, 1)),
      r: String(r),
      'stroke-width': '2',
      fill,
    })
  return h.svg
    .class('season-relief')
    .attrs({ viewBox: '0 0 480 141', 'aria-hidden': 'true' })
    .children(
      h.g.attr('opacity', '.68').children(
        h.circle.attrs({
          cx: '305',
          cy: '27',
          r: '13',
          fill: 'currentColor',
          stroke: 'none',
          opacity: '.21',
        }),
        ...Arr.map(HILLS, (hill) => h.path.attrs(hill)),
        ...Arr.map(FIRS, (fir) =>
          h.path.attrs({ d: firPath(fir), fill: 'currentColor', stroke: 'none' })
        )
      ),
      walked < trail.length &&
        h.path.attrs({
          d: pathOf(Arr.drop(trail, Num.max(walked - 1, 0))),
          'stroke-width': '1.75',
          'stroke-dasharray': '3 5',
          opacity: '.75',
        }),
      walked > 1 && h.path.attrs({ d: pathOf(Arr.take(trail, walked)), 'stroke-width': '2.8' }),
      ...Arr.flatMap(trail, (point) => [
        point.isRinged && ring(point, 10, 'none'),
        ring(point, point.r, point.isWalked ? 'currentColor' : 'none'),
      ])
    )
}

// Under way or to come, beside its tests; over, at the top of its review
export const SeasonSheet = <M>(
  h: Html.H<M>,
  { season, time, focus }: Omit<SeasonSeen, 'bosses'>,
  today: string
) => {
  const { before, figure, after, left } = timeWords(time)
  const isOver = time.state === 'over'
  return h.section.class('card game-paper season-paper').children(
    h.p.class('kicker').children(KICKERS[time.state]),
    h.div
      .class('season-heading')
      .children(h.h2(season.name), !isOver && EditLink(h, season, { words: 'Modifier' })),
    h.p.class('game-note').children(rangeWords(season, today)),
    isOver && EditLink(h, season, { words: 'Modifier la saison', from: 'review' }),
    h.p
      .class('season-time')
      .children(before, h.strong(figure), after, ...(left === null ? [] : [' ', h.small(left)])),
    Relief(h, time),
    season.note !== null && h.p.class('season-note').children(season.note),
    focus.length > 0 &&
      Fold(
        h,
        { icon: 'compass', words: focusWords(focus.length) },
        Arr.map(focus, (title) => h.p.class('dose-text').children(title))
      )
  )
}

// The last one over while no other has begun: its review is what is left to do, or to read
export const EndedSheet = <M>(
  h: Html.H<M>,
  { season, time }: Pick<SeasonSeen, 'season' | 'time'>,
  today: string
) => {
  const isWritten = season.review !== null
  return h.section.class('card game-paper season-finished').children(
    h.div(
      h.p.class('kicker').children(KICKERS.over),
      h.h2(season.name),
      h.p.class('game-note').children(rangeWords(season, today)),
      EditLink(h, season, { words: 'Modifier la saison' })
    ),
    Relief(h, time),
    h.div.class('season-result-link').children(
      h.p
        .class('game-note')
        .children(isWritten ? 'Bilan enregistré' : 'Ton bilan est prêt à compléter.'),
      h.a
        .class('cta small')
        .attr('href', AppRoute.SeasonReview.href({ search: { id: season.id } }))
        .children(
          Icon(h, isWritten ? 'book-open' : 'pencil', 18),
          isWritten ? 'Lire le bilan' : 'Faire le bilan'
        )
    )
  )
}
