import { Array as Arr, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, UiSchema, UiStruct } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { InstantSchema } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import { unbroken } from '../../format.ts'
import type { GameView } from '../../game/game.ts'
import type { SeasonsView } from '../../game/seasons.ts'
import { Bosses } from '../game/bosses.ts'
import { Domains } from '../game/domains.ts'
import { Feats, LatestFeat } from '../game/feats.ts'
import { Seal, further } from '../game/parts.ts'
import { LatestRecord, Records } from '../game/records.ts'
import { SeasonLists } from '../game/season-lists.ts'
import { EndedSheet, SeasonSheet } from '../game/season-sheet.ts'
import { SAID, seasonLead } from '../game/season-words.ts'
import { earnedOf, isFirstDay, leadOf, recordsToCome, TAB_WORDS, TabJson } from '../game/words.ts'
import type { Tab } from '../game/words.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { GetProgression } from '../queries/get-progression.ts'
import { GetSeasons } from '../queries/get-seasons.ts'
import { AppRoute, milestonesHref, SaidJson } from '../routes.ts'
import type { Said } from '../routes.ts'

// The season under way with its tests, else the next one or the last, and the others under it. Then where
// each domain stands, on a level of its own from one to ten, what the next one asks and the measures behind
// it; the records; the rare feats: three views, the latest of the two others beside. The game part's (see
// features.ts).

const TITLE = 'Progression'

const ProgressionMessage = UiSchema.TaggedEnum({ ChoseTab: { tab: TabJson } })
type H = Html.H<typeof ProgressionMessage.Type>

const TabButton = Html.ref('TabButton', 'button')
const silent = () => Component.noop
// Chosen from a card beside, under the view on a phone, its button takes the focus and comes in sight
const showTab = (tab: Tab) => [
  HtmlCommand.focus(TabButton.at(tab), silent, { preventScroll: true }),
  HtmlCommand.scrollIntoView(TabButton.at(tab), silent, { block: 'nearest' }),
]

const Tabs = (h: H, shown: Tab) =>
  h.div
    .key('tabs')
    .class('game-tabs')
    .attrs({ role: 'group', 'aria-label': TITLE })
    .children(
      Arr.map(TabJson.literals, (tab) =>
        h.button
          .key(tab)
          .ref(TabButton.at(tab))
          .attrs({ type: 'button', 'aria-pressed': `${tab === shown}` })
          .on('click', ProgressionMessage.ChoseTab({ tab }))
          .children(TAB_WORDS[tab])
      )
    )

// Before the first record, or on the first day of the feats. href: the way to a goal's milestones, open
const Awaited = (
  h: H,
  props: {
    readonly icon: IconName
    readonly title: string
    readonly text: string
    readonly href: string | null
  }
) =>
  h.div
    .key('awaited')
    .class('card game-awaited')
    .children(
      Seal(h, props.icon, { size: 80, earned: false }),
      h.h2(props.title),
      h.p.class('dose-text').children(props.text),
      props.href !== null &&
        h.a.class('game-link').attr('href', props.href).children(further(h, 'Voir les jalons'))
    )

// The first goal with a level, « ton objectif » of a first day
const firstGoal = ({ pillars }: GameView) => Arr.head(Arr.flatMapNullishOr(pillars, ({ id }) => id))

const Shown = (h: H, view: GameView, tab: Tab) => {
  const { pillars, records, feats } = view
  const hasGoals = Arr.some(feats, ({ id }) => id === 'first_boss')
  const href = Option.getOrNull(Option.map(firstGoal(view), milestonesHref))
  // To who has a goal without a milestone yet, or the strength alone
  const isAwaited =
    earnedOf(feats).length === 0 && isFirstDay(pillars) && (!hasGoals || href !== null)
  switch (tab) {
    case 'domains': {
      return Domains(h, pillars)
    }
    case 'records': {
      return records.goals.length + records.lifts.length > 0
        ? Records(h, records)
        : Awaited(h, {
            icon: 'trophy',
            title: 'Tes records',
            text: recordsToCome(feats),
            href,
          })
    }
    case 'feats': {
      return isAwaited
        ? Awaited(h, {
            icon: 'sprout',
            title: 'Ton premier haut fait',
            text: hasGoals
              ? 'Commence par valider un jalon de ton objectif. Tu verras ici la date à laquelle tu l’as atteint.'
              : 'Tu peux obtenir le haut fait «\u00A0Huit semaines de renfo\u00A0» en suivant le rythme de ton programme pendant huit semaines de suite.',
            href,
          })
        : Feats(h, view)
    }
  }
}

const Help = (h: H, view: GameView) =>
  h.div
    .key('help')
    .class('card folds')
    .children(
      h.details(
        h.summary('Comment lire les niveaux ?'),
        h.p(
          'Le nombre dans chaque anneau indique ton niveau sur dix. Le trait montre le chemin vers le suivant. Chaque domaine avance séparément.'
        ),
        h.p(
          Option.isSome(firstGoal(view)) &&
            'Pour un objectif, il faut à la fois assez de pratique et des jalons validés. ',
          'Les niveaux de sport et de récupération suivent les périodes indiquées.'
        )
      )
    )

// Without the goals nor the strength, the levels alone
const isWhole = ({ feats }: GameView) => feats.length > 0
const tabOf = (view: GameView, chosen: Tab) => (isWhole(view) ? chosen : 'domains')

const Levels = (h: H, view: GameView, chosen: Tab) => {
  const tab = tabOf(view, chosen)
  return [
    h.div
      .key('view')
      .class('game-grid')
      .children(
        h.div.class('game-main').children(isWhole(view) && Tabs(h, tab), Shown(h, view, tab)),
        h.aside
          .class('game-side')
          .children(
            tab !== 'records' &&
              LatestRecord(h, view, ProgressionMessage.ChoseTab({ tab: 'records' })),
            tab !== 'feats' && LatestFeat(h, view, ProgressionMessage.ChoseTab({ tab: 'feats' })),
            Help(h, view)
          )
      ),
  ]
}

const NoSeason = (h: H, isDeleted: boolean) =>
  h.section
    .key('none')
    .class('card game-paper season-none')
    .children(
      Seal(h, 'tent-tree', { size: 64, earned: true }),
      h.div(
        h.h2(isDeleted ? 'Une nouvelle saison' : 'Ta première saison'),
        h.p.class('game-note').children('Choisis tes rendez-vous pour les semaines à venir.')
      ),
      h.a
        .class('cta small')
        .attr('href', AppRoute.Season.href())
        .children(Icon(h, 'plus', 18), 'Créer une saison')
    )

const SeasonsPart = (
  h: H,
  view: SeasonsView,
  { said, asked }: { readonly said: Said | null; readonly asked: Instant | null }
) => {
  const { today, head, ahead, past, choices } = view
  const top = () => {
    if (head === null) {
      return NoSeason(h, said === 'deleted')
    }
    return head.time.state === 'over'
      ? EndedSheet(h, head, today)
      : h.div
          .key('pair')
          .class('season-pair')
          .children(SeasonSheet(h, head, today), Bosses(h, head, { today, choices }))
  }
  return [
    // Without a season, the page's sentence says it
    said !== null &&
      head !== null &&
      h.p.key('notice').class('season-notice').attr('role', 'status').children(SAID[said]),
    top(),
    ahead.length + past.length > 0 &&
      SeasonLists(h, { key: 'lists', props: { ahead, past, asked, said } }),
  ]
}

const Headline = (h: H, hasSeason: boolean) =>
  h.div
    .key('headline')
    .class('season-headline')
    .children(
      h.h2('Ta progression'),
      hasSeason &&
        h.a
          .class('game-link')
          .attr('href', AppRoute.Season.href())
          .children(further(h, 'Nouvelle saison'))
    )

const isRead = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  Option.isSome(AsyncResult.value(result)) || AsyncResult.isFailure(result)

export const ProgressionPage = Html.component({
  name: 'ProgressionPage',
  props: Schema.Struct({ route: AppRoute.subset(['Progression']) }),
  model: Schema.Struct({
    tab: TabJson,
    // What was just done of a season, said once
    said: Schema.NullOr(SaidJson),
    // The season whose line the address leads to
    asked: Schema.NullOr(InstantSchema),
  }),
  message: ProgressionMessage,
  queries: {
    progression: { query: GetProgression, args: () => ({}) },
    seasons: { query: GetSeasons, args: () => ({}) },
  },
  restore: (model) => UiStruct.evolve(model, { said: null }),
}).make({
  init: ($) => {
    const { said, season } = $.props.route.search
    return { tab: 'domains' as const, said: said ?? null, asked: season ?? null }
  },
  update: { ChoseTab: ($, { tab }) => $.evolve({ tab }).run(...showTab(tab)) },
  head: () => [Head.title(TITLE)],
  // Both reads at once: neither moves what the other shows
  view: (h, { tab, said, asked }) => {
    const { progression, seasons } = h.queries
    if (!isRead(progression) || !isRead(seasons)) {
      return h.main.children(TitleAlone(h, TITLE), h.p.class('muted').children('Chargement…'))
    }
    const levels = AsyncResult.value(progression)
    const own = AsyncResult.value(seasons)
    const lead = own.pipe(
      Option.flatMapNullishOr((view) => seasonLead(view, said)),
      Option.orElse(() => Option.map(levels, (view) => leadOf(view, tabOf(view, tab))))
    )
    return h.main.children(
      h.header
        .key('head')
        .class('page-head')
        .children(
          h.div(
            h.h1(TITLE),
            Option.isSome(lead) && h.p.class('lead').children(unbroken(lead.value))
          )
        ),
      lastRead(h, seasons, 'Les saisons ne se chargent pas.', (view) =>
        SeasonsPart(h, view, { said, asked })
      ),
      Headline(
        h,
        Option.exists(own, ({ head }) => head !== null)
      ),
      lastRead(h, progression, 'La progression ne se charge pas.', (view) => Levels(h, view, tab))
    )
  },
})
