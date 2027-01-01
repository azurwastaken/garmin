import { Array as Arr, Schema } from 'effect'
import { UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import type { Season, SeasonList } from '../../game/season.ts'
import { KnownFold } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import { AppRoute, SaidJson, seasonId } from '../routes.ts'

import { EditLink } from './season-sheet.ts'
import { fullRange, moreSeasons } from './season-words.ts'

// The other seasons, under the one at the head (styles/season.css): the next one, the ones after it folded,
// then those that are over, each with its review

const ListsMessage = UiSchema.TaggedEnum({
  ToggledAhead: { open: Schema.Boolean },
  ToggledPast: { open: Schema.Boolean },
})
type H = Html.H<typeof ListsMessage.Type>

const holds = (seasons: SeasonList, asked: Instant | null) =>
  Arr.some(seasons, ({ id }) => id === asked)

const Row = (h: H, season: Season, isAsked: boolean) =>
  h.div
    .key(season.id)
    .attr('id', seasonId(season.id))
    .class('season-row')
    .children(
      h.div(h.strong(season.name), ' ', h.p.class('game-note').children(fullRange(season))),
      EditLink(h, season, { words: 'Modifier', asked: isAsked })
    )

const PastRow = (h: H, season: Season, isAsked: boolean) =>
  h.div
    .key(season.id)
    .attr('id', seasonId(season.id))
    .class('season-history-row')
    .children(
      h.a
        .class('season-entry')
        .attr('href', AppRoute.SeasonReview.href({ search: { id: season.id } }))
        .children(
          h.span(h.strong(season.name), ' ', h.small(fullRange(season))),
          ' ',
          h.b(
            season.review === null ? 'Faire le bilan' : 'Lire le bilan',
            Icon(h, 'chevron-right', 16)
          )
        ),
      EditLink(h, season, { words: null, asked: isAsked })
    )

export const SeasonLists = Html.component({
  name: 'SeasonLists',
  props: Schema.Struct({
    ahead: Json<SeasonList>(),
    past: Json<SeasonList>(),
    // The season the address leads to, and what was just done of one
    asked: Schema.NullOr(InstantSchema),
    said: Schema.NullOr(SaidJson),
  }),
  // Open at first on the season asked, and on those left once one was deleted
  model: Schema.Struct({ ahead: Schema.Boolean, past: Schema.Boolean }),
  message: ListsMessage,
}).make({
  init: ($) => {
    const { ahead, past, asked, said } = $.props
    return {
      ahead: holds(Arr.drop(ahead, 1), asked),
      past: said === 'deleted' || holds(past, asked),
    }
  },
  update: {
    ToggledAhead: ($, { open }) => $.evolve({ ahead: open }),
    ToggledPast: ($, { open }) => $.evolve({ past: open }),
  },
  view: (h, model) => {
    const { ahead, past, asked, said } = h.props
    const [next, ...later] = ahead
    const isDeleted = said === 'deleted'
    return h.div.class('season-lists').children(
      next !== undefined &&
        h.section
          .key('ahead')
          .class('card season-queue')
          .children(
            h.p.class('kicker').children('À venir'),
            Row(h, next, next.id === asked),
            later.length > 0 &&
              KnownFold(
                h,
                {
                  icon: null,
                  words: model.ahead ? 'Replier les saisons suivantes' : moreSeasons(later.length),
                  open: model.ahead,
                  toggled: (open) => ListsMessage.ToggledAhead({ open }),
                },
                Arr.map(later, (season) => Row(h, season, season.id === asked))
              )
          ),
      past.length > 0 &&
        h.div
          .key('past')
          .class('card folds season-archive')
          .children(
            KnownFold(
              h,
              {
                icon: 'history',
                words: 'Saisons passées',
                asked: isDeleted,
                open: model.past,
                toggled: (open) => ListsMessage.ToggledPast({ open }),
              },
              Arr.map(past, (season) => PastRow(h, season, season.id === asked))
            )
          )
    )
  },
})
