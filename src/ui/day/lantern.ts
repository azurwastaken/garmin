import type { Html } from 'effect/ui/html'

import type { Lantern } from '../../game/lantern.ts'

// The lantern, as it was drawn: its light and its flame grow with the days held, its sentence says how
// many (game/lantern.ts). Nothing of it moves nor is tapped.

// How much light, and the flame's size, a stage each
const GLOW = [0.12, 0.28, 0.48, 0.73, 1] as const
const FLAME = [5, 10, 16, 24, 31] as const

const Lamp = <M>(h: Html.H<M>, stage: Lantern['stage']) => {
  const glow = GLOW[stage]
  const path = (d: string) => h.path.attrs({ d })
  return h.svg
    .class('lantern-lamp')
    .attrs({
      viewBox: '0 0 160 148',
      'aria-hidden': 'true',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '3',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    })
    .children(
      h.defs(
        h.radialGradient
          .attr('id', 'lantern-light')
          .children(
            h.stop.class('ray').attr('stop-opacity', '.96'),
            h.stop.attrs({ offset: '.48', 'stop-opacity': '.49' }),
            h.stop.attrs({ offset: '1', 'stop-opacity': '0' })
          )
      ),
      h.circle.attrs({
        cx: '80',
        cy: '83',
        r: String(32 + 30 * glow),
        stroke: 'none',
        fill: 'url(#lantern-light)',
        opacity: String(glow),
      }),
      // What it stands on, its handle, its glass, its hood and its feet, its frame
      path('M37 125h86m-97 5h40m23 2h48M52 137h36m6 4h16').attrs({
        opacity: '.58',
        'stroke-width': '1.5',
      }),
      path('M51 68C32 29 66 13 80 13s48 16 29 55M73 40v-5q7-4 14 0v5').attr('stroke-width', '2.4'),
      path('M58 62q0 17-3 32q-1 16 14 16h22q15 0 14-16q-3-15-3-32Z')
        .class('body')
        .attr('fill-opacity', String(0.06 + 0.75 * glow)),
      path('M63 51l6-11h22l6 11 13 6v5H50v-5zM58 110H102l6 13H52z').attr('fill', 'currentColor'),
      path('M53 56q-8 0-8 12v26q0 14 15 20m47-58q8 0 8 12v26q0 14-15 20').attr('stroke-width', '4'),
      path('M70 46h20M58 59h44M62 115h36').class('edge').attr('stroke-width', '1.4'),
      path('M68 108l4-7h16l4 7').attr('fill', 'currentColor'),
      h.g
        .attrs({ transform: `translate(80 101) scale(${FLAME[stage] / 28})`, stroke: 'none' })
        .children(
          path('M0 0Q-16-2-7-17L-6-10Q1-18-1-30C19-11 10 0 0 0').class('body'),
          path('M0 0Q-8-3 2-17Q10-2 0 0').class('heart')
        ),
      // The still reflection of its glass
      path('M62 73l-1 14').class('ray').attr('opacity', '.7'),
      stage >= 3 &&
        path('M31 77H20M34 92l-7 3M129 77h11m-14 15 7 3').class('ray').attr('stroke-width', '2'),
      stage === 4 &&
        path('M26 41l11 9m97-9-11 9M9 85h6m130 0h6M80 1v5').class('ray').attr('stroke-width', '2')
    )
}

export const LanternFigure = <M>(h: Html.H<M>, lantern: Lantern | null) =>
  lantern !== null &&
  h.figure
    .key('lantern')
    .class('lantern')
    .children(Lamp(h, lantern.stage), h.figcaption(lantern.sentence))
