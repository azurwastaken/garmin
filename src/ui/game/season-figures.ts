import { Array as Arr, Number as Num, Schema } from 'effect'
import type { Ordering } from 'effect'
import { UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import type { BossSeen } from '../../game/bosses.ts'
import type { GoalHeld, SeasonRecord } from '../../game/season-report.ts'
import { Bar, share } from '../day/figures.ts'
import { KnownFold } from '../goals/parts.ts'
import type { IconName } from '../kit/icons.ts'

import { BossBadge, bossKey, BossName, latestFirst } from './bosses.ts'
import { Stat } from './parts.ts'
import {
  bossesTitle,
  bossName,
  changesWords,
  heldLabel,
  moreRecords,
  pointsWords,
  recordLines,
  resultLine,
} from './season-words.ts'

// A season that is over, in figures (styles/season.css): what was held of each goal in front and what a
// change of method did to it, how each test ended, the records beaten meanwhile

const ToggleMessage = UiSchema.TaggedEnum({ Toggled: { open: Schema.Boolean } })
const OpenJson = Schema.Struct({ open: Schema.Boolean })
const toggled = (open: boolean) => ToggleMessage.Toggled({ open })

const TREND: Record<Ordering.Ordering, IconName> = { [-1]: 'arrow-down', 0: 'minus', 1: 'arrow-up' }

const Held = <M>(h: Html.H<M>, goal: GoalHeld) => {
  const { done, due } = goal.rate
  return h.div
    .class('boss-work')
    .children(
      h.div(h.span(goal.title), ' ', h.strong(`${done} sur ${due}`)),
      Bar(h, share(done, due)),
      h.p.class('game-note').children(heldLabel(goal))
    )
}

// Their changes are open at first, the one thing the bars do not tell
export const HeldGoals = Html.component({
  name: 'HeldGoals',
  props: Schema.Struct({ held: Json<ReadonlyArray<GoalHeld>>() }),
  model: OpenJson,
  message: ToggleMessage,
}).make({
  init: () => ({ open: true }),
  update: { Toggled: ($, { open }) => $.evolve({ open }) },
  view: (h, { open }) => {
    const { held } = h.props
    const changes = Arr.flatMap(held, changesWords)
    return h.section.class('card season-results').children(
      h.h2('Régularité par objectif'),
      ...Arr.map(held, (goal) => Held(h, goal)),
      changes.length > 0 &&
        KnownFold(
          h,
          { icon: null, words: 'Avant et après le changement', open, toggled },
          Arr.flatMap(changes, ({ line, points }) => [
            h.p.class('dose-text').children(line),
            Stat(
              h,
              { label: 'Écart de régularité', ...pointsWords(points) },
              TREND[Num.sign(points)]
            ),
          ])
        )
    )
  },
})

export const BossResults = <M>(h: Html.H<M>, bosses: ReadonlyArray<BossSeen>, today: string) =>
  h.section.class('card season-results').children(
    h.h2(bossesTitle(bosses)),
    ...Arr.map(latestFirst(bosses), (boss) =>
      h.div
        .key(bossKey(boss.ref))
        .class('boss-read')
        .children(BossName(h, bossName(boss), resultLine(boss, today)), ' ', BossBadge(h, boss))
    )
  )

const SHOWN = 3

// The first three, the rest folded
export const SeasonRecords = Html.component({
  name: 'SeasonRecords',
  props: Schema.Struct({ records: Json<ReadonlyArray<SeasonRecord>>() }),
  model: OpenJson,
  message: ToggleMessage,
}).make({
  init: () => ({ open: false }),
  update: { Toggled: ($, { open }) => $.evolve({ open }) },
  view: (h, { open }) => {
    const { records } = h.props
    const lines = Arr.map(recordLines(records), ({ icon, metric }) => Stat(h, metric, icon))
    const [first, rest] = Arr.splitAt(lines, SHOWN)
    return h.section.class('card season-results season-records').children(
      h.div
        .class('season-heading')
        .children(
          h.h2.class('card-title').children('Records de la saison'),
          rest.length > 0 && h.span.class('season-count').children(`${records.length} au total`)
        ),
      ...first,
      rest.length > 0 &&
        KnownFold(
          h,
          {
            icon: null,
            words: open ? 'Replier la liste' : moreRecords(rest.length),
            open,
            toggled,
          },
          rest
        )
    )
  },
})
