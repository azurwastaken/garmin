import { Array as Arr } from 'effect'
import { Html } from 'effect/ui/html'

import type { Feature } from '../../features.ts'
import { quoted } from '../../format.ts'
import { CATEGORY_LABELS } from '../../profile/fact.ts'
import type { Fact, FactCategory, KeptFact } from '../../profile/fact.ts'
import { KnownFold } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'

import { addedOn, SOURCES } from './profile-words.ts'
import type { KeptCategory } from './profile-words.ts'

// What the tab « À mon sujet » is made of (styles/profile.css). What opens a form is a link: the form has
// its address, and the browser's Back closes it

// Where the focus comes back: on what opened a form
export const Add = Html.ref('Add', 'a')
export const Pencil = Html.ref('Pencil', 'a')
export const Bin = Html.ref('Bin', 'a')

const ADD = AppRoute.Profile.href({ search: { form: 'add' } })
const formHref = (form: 'edit' | 'erase', { id }: Fact) =>
  AppRoute.Profile.href({ search: { form, id } })

const ICONS: Record<FactCategory, IconName> = {
  schedule: 'calendar-days',
  equipment: 'dumbbell',
  nutrition: 'utensils',
  training: 'activity',
  goals: 'flag',
  health: 'heart-pulse',
  learned: 'sprout',
}

const FactLine = <M>(h: Html.H<M>, fact: KeptFact, today: string) =>
  h.li.key(fact.id).children(
    h.p(fact.text),
    h.div.class('profile-line').children(
      h.small(`${SOURCES[fact.source]} · ${addedOn(fact, today)}`),
      h.span(
        h.a
          .ref(Pencil.at(fact.id))
          .class('icon-button')
          .attrs({ href: formHref('edit', fact), 'aria-label': `Modifier ${quoted(fact.text)}` })
          .children(Icon(h, 'pencil', 18)),
        h.a
          .ref(Bin.at(fact.id))
          .class('icon-button')
          .attrs({ href: formHref('erase', fact), 'aria-label': `Effacer ${quoted(fact.text)}` })
          .children(Icon(h, 'trash-2', 18))
      )
    )
  )

// What is kept, a fold a category
export const Categories = <M>(
  h: Html.H<M>,
  props: {
    readonly categories: ReadonlyArray<KeptCategory>
    readonly open: ReadonlyArray<FactCategory>
    readonly today: string
    readonly toggled: (category: FactCategory, open: boolean) => M
  }
) =>
  h.section
    .key('categories')
    .class('card')
    .children(
      h.div.class('profile-line').children(
        h.h2('Par thème'),
        h.a
          .ref(Add)
          .class('game-link')
          .attr('href', ADD)
          .children(Icon(h, 'plus', 18), 'Ajouter')
      ),
      Arr.map(props.categories, ({ category, facts }) =>
        h.div.key(category).children(
          KnownFold(
            h,
            {
              icon: ICONS[category],
              words: CATEGORY_LABELS[category],
              count: facts.length,
              open: Arr.contains(props.open, category),
              toggled: (open) => props.toggled(category, open),
            },
            [
              h.ul
                .class('profile-facts')
                .children(Arr.map(facts, (fact) => FactLine(h, fact, props.today))),
            ]
          )
        )
      )
    )

const AddFirst = <M>(h: Html.H<M>, look: 'cta' | 'cta quiet') =>
  h.a
    .ref(Add)
    .class(look)
    .attr('href', ADD)
    .children(Icon(h, 'plus', 18), 'Ajouter une information')

// Nothing kept, while a proposal waits, or nothing at all
export const NothingKept = <M>(h: Html.H<M>) =>
  h.section
    .key('categories')
    .class('card')
    .children(h.h2('Rien en mémoire'), AddFirst(h, 'cta quiet'))
export const Nothing = <M>(h: Html.H<M>) =>
  h.section
    .key('nothing')
    .class('card game-paper profile-sheet')
    .children(
      h.p.class('kicker').children(Icon(h, 'notebook-tabs', 16), 'À mon sujet'),
      h.h2('Rien en mémoire pour l’instant'),
      h.p(
        'Tu peux préciser tes horaires, le matériel que tu as chez toi ou ce qui t’aide à tenir une habitude.'
      ),
      AddFirst(h, 'cta')
    )

// What the coach does with it all: the answers, and the goals while they are on
export const Help = <M>(h: Html.H<M>, features: ReadonlyArray<Feature>) =>
  h.aside
    .class('profile-help')
    .children(
      h.div.children(
        h.span.class('dose-emblem').children(Icon(h, 'shield-check', 20)),
        h.h3('Ce que le coach utilise')
      ),
      h.p(
        `Tes informations enregistrées peuvent servir à adapter les réponses${
          Arr.contains(features, 'goals') ? ' et les objectifs' : ''
        }. Tu peux les modifier ou les effacer à tout moment.`
      ),
      h.small(
        'Les propositions en attente restent à part. Les rappels datés ont leur propre onglet.'
      )
    )
