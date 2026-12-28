import { Array as Arr } from 'effect'
import type { Html } from 'effect/ui/html'

import { unbroken } from '../../format.ts'
import { TOP } from '../../game/ranks.ts'
import type { PillarRank } from '../../game/ranks.ts'
import { Ring } from '../day/board-marks.ts'
import { Icon } from '../kit/icons.ts'
import type { PlaceKey } from '../nav.ts'
import { milestonesHref } from '../routes.ts'

import { further, Stat } from './parts.ts'

// The levels, a line a domain that opens on the measures behind it (styles/game.css)

const BODY: Record<Exclude<PillarRank['kind'], 'goal'>, PlaceKey> = {
  endurance: 'sport',
  strength: 'day',
  recovery: 'health',
}

// The place whose colour a domain takes; the goals, listed first, take one of two in turn
const placeOf = (kind: PillarRank['kind'], index: number): PlaceKey => {
  if (kind !== 'goal') {
    return BODY[kind]
  }
  return index % 2 === 0 ? 'ahead' : 'meals'
}

// The level in its ring, which fills up to the next one. Its ends are round while they are apart
const LevelRing = <M>(h: Html.H<M>, { level, progress }: PillarRank) => {
  const percent = Math.round(100 * progress)
  return h.span
    .class('game-ring', percent > 0 && percent < 98 && 'game-ring-open')
    .attr('aria-hidden', 'true')
    .children(Ring(h, percent), h.b(String(level)))
}

export const Domains = <M>(h: Html.H<M>, pillars: ReadonlyArray<PillarRank>) =>
  h.div
    .key('domains')
    .class('card')
    .children(
      Arr.map(pillars, (rank, index) =>
        h.details
          .key(rank.id ?? rank.kind)
          .class('game-domain')
          .attr('data-place', placeOf(rank.kind, index))
          .children(
            h.summary(
              h.span.class('sr-only').children(`Niveau ${rank.level} sur ${TOP}.`),
              ' ',
              LevelRing(h, rank),
              h.span
                .class('game-domain-text')
                .children(
                  h.span.class('game-label').children(rank.label),
                  ' ',
                  h.span.class('game-tier').children(rank.tier),
                  ' ',
                  h.span.class('game-gate').children(unbroken(rank.gate))
                ),
              Icon(h, 'chevron-down', 18)
            ),
            h.div.class('game-measures').children(
              h.p.class('game-window').children(rank.window),
              Arr.map(rank.metrics, (metric) => Stat(h, metric)),
              rank.id !== null &&
                h.a
                  .class('game-link')
                  .attr('href', milestonesHref(rank.id))
                  .children(further(h, 'Voir les jalons'))
            )
          )
      )
    )
