import { Array as Arr, Order } from 'effect'
import type { Html } from 'effect/ui/html'

import type { BossAhead, BossSeen, Counted } from '../../game/bosses.ts'
import type { BossRef, Choices, Season } from '../../game/season.ts'
import type { SeasonSeen } from '../../game/seasons.ts'
import { Bar, share } from '../day/figures.ts'
import { Fold, Words } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import { bossesHref } from '../routes.ts'

import { further } from './parts.ts'
import {
  aboutWords,
  badgeOf,
  bossLine,
  bossName,
  howWords,
  outcomeWords,
  prepWords,
} from './season-words.ts'

// The tests of the season at the head: the next one with what prepares it, then a line each for the others
// (styles/season.css)

// The day it was decided or is due; '' for one gone, or missed without a day
const dayOf = (boss: BossSeen) => {
  if (boss.state === 'missing') {
    return ''
  }
  return boss.day ?? (boss.state === 'defeated' ? boss.on : '')
}

export const bossKey = (ref: BossRef) =>
  ref.kind === 'race' ? ref.slug : `${ref.goal} ${ref.milestone}`

// Those that are decided, the latest first
export const latestFirst = (bosses: ReadonlyArray<BossSeen>) =>
  Arr.sortWith(bosses, dayOf, Order.flip(Order.String))

// Where it stands, an icon and a word; a milestone to reach without a date has nothing to say
export const BossBadge = <M>(h: Html.H<M>, boss: BossSeen) => {
  const badge = badgeOf(boss)
  return (
    badge !== null &&
    h.span
      .class('boss-status')
      .attr('data-state', boss.state)
      .children(Icon(h, badge.icon, 16), Words(h, badge.words))
  )
}

export const BossName = <M>(h: Html.H<M>, name: string, line: string | null) =>
  h.span.class('boss-name').children(name, ...(line === null ? [] : [' ', h.small(line)]))

const ChooseLink = <M>(h: Html.H<M>, { id }: Season, words: string) =>
  h.a.class('game-link').attr('href', bossesHref(id)).children(further(h, words))

const Prepared = <M>(h: Html.H<M>, prep: Counted) =>
  h.div
    .class('boss-work')
    .children(
      h.div(h.span('Depuis le début de la saison'), ' ', h.strong(prepWords(prep))),
      prep.asked !== null && Bar(h, share(prep.done, prep.asked))
    )

// What it is about, what came of it, and what was done for it since the season began
const Details = <M>(h: Html.H<M>, boss: BossSeen, season: Season, today: string) => {
  const outcome = outcomeWords(boss, today)
  return h.div
    .class('boss-details')
    .children(
      boss.state !== 'missing' && h.p.class('game-note').children(aboutWords(boss.of)),
      outcome !== null && h.p.class('dose-text').children(outcome),
      boss.state === 'missing' && ChooseLink(h, season, 'Modifier la saison'),
      boss.state !== 'missing' && boss.prep?.state === 'counted' && Prepared(h, boss.prep)
    )
}

const Next = <M>(h: Html.H<M>, boss: BossAhead, season: Season, today: string) =>
  h.div
    .key('next')
    .class('boss-now')
    .children(
      h.div
        .class('season-heading')
        .children(h.p.class('kicker').children('Prochain boss'), BossBadge(h, boss)),
      h.h2(boss.name),
      h.p.class('game-note').children(bossLine(boss, today)),
      Details(h, boss, season, today),
      boss.prep !== null &&
        Fold(h, { icon: null, words: 'Voir la préparation' }, [
          h.p.class('dose-text').children(howWords(boss.prep, { day: boss.day, to: season.to })),
        ])
    )

// None left to come, or none chosen yet
const NoneAhead = <M>(h: Html.H<M>, season: Season, hasSome: boolean) =>
  h.div
    .key('none')
    .class('boss-now')
    .children(
      h.p.class('kicker').children('Boss de la saison'),
      h.h2(hasSome ? 'Aucun boss en attente' : 'Aucune échéance choisie'),
      h.p
        .class('dose-text')
        .children(
          hasSome
            ? 'Tu peux relire chaque résultat ci-dessous.'
            : 'Choisis une course ou un jalon de tes objectifs pour suivre ta préparation.'
        ),
      ChooseLink(h, season, hasSome ? 'Modifier les boss' : 'Choisir un boss')
    )

const Other = <M>(h: Html.H<M>, boss: BossSeen, season: Season, today: string) =>
  h.details
    .key(bossKey(boss.ref))
    .class('dose-fold boss-fold')
    .children(
      h.summary(BossName(h, bossName(boss), bossLine(boss, today)), ' ', BossBadge(h, boss)),
      h.div.class('dose-inside').children(Details(h, boss, season, today))
    )

// None drawn when the parts it reads are off, whatever it holds
export const Bosses = <M>(
  h: Html.H<M>,
  { season, bosses }: SeasonSeen,
  { today, choices }: { readonly today: string; readonly choices: Choices }
) => {
  const isOff = choices.races === null && choices.milestones === null
  const isHidden = bosses.length === 0 && season.bosses.length > 0
  if (isOff || isHidden) {
    return false
  }
  const [next, ...later] = Arr.filter(bosses, (boss) => boss.state === 'ahead')
  const decided = Arr.filter(bosses, (boss) => boss.state !== 'ahead')
  return h.section
    .class('card season-bosses')
    .children(
      next === undefined ? NoneAhead(h, season, bosses.length > 0) : Next(h, next, season, today),
      ...Arr.map([...later, ...latestFirst(decided)], (boss) => Other(h, boss, season, today))
    )
}
