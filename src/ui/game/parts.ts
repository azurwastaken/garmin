import { Array as Arr } from 'effect'
import type { Html } from 'effect/ui/html'

import type { Metric } from '../../game/ranks.ts'
import { Glyph, Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'
import type { Home } from '../sub-page.ts'

// The small parts the /progression page's views share, and the pages under it (styles/game.css)

// A measure: its name, then its figure
export const Stat = <M>(h: Html.H<M>, { label, value, unit }: Metric, icon?: IconName) =>
  h.div
    .class('game-stat')
    .children(
      h.span(icon !== undefined && Icon(h, icon, 17), label),
      ' ',
      h.b(unit === null ? value : [value, ' ', h.small(unit)])
    )

// The words of a link or of a button that leads further
export const further = <M>(h: Html.H<M>, words: string) => [words, Icon(h, 'arrow-right', 17)]

// Where the seasons' pages go back to
export const PROGRESSION: Home = { href: AppRoute.Progression.href(), name: 'Progression' }

// Twenty rays, one of five longer
const RAYS = Arr.makeBy(20, (ray) => ({
  d: `M36 5v${ray % 5 === 0 ? 5 : 2}`,
  transform: `rotate(${18 * ray} 36 36)`,
}))

// An icon in its seal: whole and with its rays once earned, dotted before
export const Seal = <M>(
  h: Html.H<M>,
  name: IconName,
  { size, earned }: { readonly size: number; readonly earned: boolean }
) =>
  h.svg
    .class('game-seal')
    .attrs({
      viewBox: '0 0 72 72',
      width: String(size),
      height: String(size),
      'aria-hidden': 'true',
    })
    .children(
      h.circle.attrs({
        cx: '36',
        cy: '36',
        r: '34',
        'stroke-dasharray': earned ? undefined : '2 5',
      }),
      h.circle.attrs({ cx: '36', cy: '36', r: '25', 'stroke-width': '1' }),
      earned && Arr.map(RAYS, (ray) => h.path.attrs(ray)),
      Glyph(h, name, { x: 36, y: 36, size: 30 })
    )
