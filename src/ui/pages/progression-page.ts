import { Array as Arr, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { unbroken } from '../../format.ts'
import type { GameView } from '../../game/game.ts'
import { Domains } from '../game/domains.ts'
import { Feats, LatestFeat } from '../game/feats.ts'
import { Seal, further } from '../game/parts.ts'
import { LatestRecord, Records } from '../game/records.ts'
import { earnedOf, isFirstDay, leadOf, recordsToCome, TAB_WORDS, TabJson } from '../game/words.ts'
import type { Tab } from '../game/words.ts'
import type { IconName } from '../kit/icons.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { GetProgression } from '../queries/get-progression.ts'
import { milestonesHref } from '../routes.ts'

// Where each domain stands, on a level of its own from one to ten, what the next one asks and the
// measures behind it; the records; the rare feats. Three views under the page's sentence, the latest
// of the two others beside. The game part's (see features.ts).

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

const Loaded = (h: H, view: GameView, chosen: Tab) => {
  // Without the goals nor the strength, the levels alone
  const isWhole = view.feats.length > 0
  const tab = isWhole ? chosen : 'domains'
  return [
    h.header
      .key('head')
      .class('page-head')
      .children(h.div(h.h1(TITLE), h.p.class('lead').children(unbroken(leadOf(view, tab))))),
    h.div
      .key('view')
      .class('game-grid')
      .children(
        h.div.class('game-main').children(isWhole && Tabs(h, tab), Shown(h, view, tab)),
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

export const ProgressionPage = Html.component({
  name: 'ProgressionPage',
  model: Schema.Struct({ tab: TabJson }),
  message: ProgressionMessage,
  queries: { progression: { query: GetProgression, args: () => ({}) } },
}).make({
  init: () => ({ tab: 'domains' as const }),
  update: { ChoseTab: ($, { tab }) => $.evolve({ tab }).run(...showTab(tab)) },
  head: () => [Head.title(TITLE)],
  // The heading is the view's, with its sentence: before the first read, the title alone
  view: (h, { tab }) =>
    h.main.children(
      Option.isNone(AsyncResult.value(h.queries.progression)) && TitleAlone(h, TITLE),
      lastRead(h, h.queries.progression, 'La progression ne se charge pas.', (view) =>
        Loaded(h, view, tab)
      )
    ),
})
