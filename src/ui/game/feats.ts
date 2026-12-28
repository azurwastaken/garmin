import { Array as Arr, Option } from 'effect'
import type { Html } from 'effect/ui/html'

import { fmt, onDay, unbroken } from '../../format.ts'
import type { Feat } from '../../game/achievements.ts'
import type { GameView } from '../../game/game.ts'
import { Bar } from '../day/figures.ts'
import type { IconName } from '../kit/icons.ts'

import { further, Seal } from './parts.ts'
import { earnedOf } from './words.ts'

// The six rare feats, those earned first and on paper, and the latest one beside the other views
// (styles/game.css)

const ICONS: Record<Feat['id'], IconName> = {
  first_boss: 'flag-triangle-right',
  habit_anchored: 'sprout',
  comeback: 'mountain-snow',
  hours_100: 'book-open',
  strength_15bw: 'dumbbell',
  strength_block_8w: 'calendar-check',
}

// How far one on its way is, in words, and drawn
const Progress = <M>(
  h: Html.H<M>,
  { now, target, unit }: Extract<Feat, { readonly state: 'under_way' }>
) =>
  h.div
    .class('game-progress')
    .children(
      h.span(unbroken(`${fmt(now, 2)} sur ${fmt(target, 2)} ${unit}`)),
      Bar(h, (100 * now) / target)
    )

// toFeats: the way to them all, beside another view
const FeatLine = <M>(h: Html.H<M>, feat: Feat, today: string, toFeats?: M) => {
  const isEarned = feat.state === 'earned'
  return h.div
    .key(feat.id)
    .class('game-feat', isEarned && 'game-earned')
    .children(
      Seal(h, ICONS[feat.id], { size: isEarned ? 64 : 48, earned: isEarned }),
      h.div(
        isEarned && h.p.class('kicker').children(`Obtenu ${onDay(feat.on, today)}`),
        h.h3(feat.title),
        h.p.class('game-note').children(unbroken(feat.detail)),
        feat.state === 'under_way' && Progress(h, feat),
        toFeats !== undefined &&
          h.button
            .attr('type', 'button')
            .class('game-link')
            .on('click', toFeats)
            .children(further(h, 'Voir les hauts faits'))
      )
    )
}

export const Feats = <M>(h: Html.H<M>, { feats, today }: GameView) => {
  const earned = earnedOf(feats)
  const others = Arr.filter(feats, ({ state }) => state !== 'earned')
  return [
    earned.length > 0 &&
      h.div
        .key('earned')
        .class('card game-paper')
        .children(
          h.h2('Hauts faits obtenus'),
          Arr.map(earned, (feat) => FeatLine(h, feat, today))
        ),
    others.length > 0 &&
      h.div
        .key('others')
        .class('card')
        .children(
          h.h2('En cours'),
          Arr.map(others, (feat) => FeatLine(h, feat, today))
        ),
  ]
}

// The latest one earned; nothing before there is one
export const LatestFeat = <M>(h: Html.H<M>, { feats, today }: GameView, toFeats: M) =>
  Option.match(Arr.head(earnedOf(feats)), {
    onNone: () => null,
    onSome: (feat) =>
      h.div
        .key('feat')
        .class('card game-aside')
        .children(h.h2('Dernier haut fait'), FeatLine(h, feat, today, toFeats)),
  })
