import { Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Head, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { FoodDayView } from '../../api/views.ts'
import { addDays } from '../../days.ts'
import { longDay, unbroken, withYear } from '../../format.ts'
import { AddFood } from '../food/add-food.ts'
import { DayHero } from '../food/day-foods.ts'
import { copiedWords, foodLead } from '../food/words.ts'
import { Icon } from '../kit/icons.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { WeekCard } from '../nutrition/eaten-section.ts'
import { IdeasSection } from '../nutrition/ideas-section.ts'
import { NutrientsFold, SupplementsToday } from '../nutrition/supplements-section.ts'
import { GetFoodDay } from '../queries/get-food-day.ts'
import { AppRoute, foodHref } from '../routes.ts'
import { Done } from '../sub-page.ts'

// The food diary of a day (?day=, today by default; a day to come shows today): what was just done on
// a page under it (?said=), once; what is left of its target in one sentence and a ring, today's
// target and where it comes from, the way to add (a sentence, a photo, the foods eaten often, by
// hand), its four meals. Beside them, from 1024px, today's supplements to tick, a day of meal ideas
// (open while nothing is noted), the week, and folded the supplements' nutrients and how it counts.
// Another day is its diary and its week alone. The nutrition part's: the weight, its plan and its peak
// are /nutrition's.

// The day shown between the one before and the one after; back to today from another
const DayNav = <M>(h: Html.H<M>, { day, today }: FoodDayView) =>
  h.nav
    .class('kicker food-days')
    .attr('aria-label', 'Jour')
    .children(
      // Yesterday is said of today only
      h.a
        .class('icon-button')
        .attrs({
          href: foodHref(addDays(day, -1), today),
          'aria-label': day === today ? 'Hier' : 'Veille',
        })
        .children(Icon(h, 'chevron-left', 20)),
      h.span
        .class('food-day-name')
        .children(day === today ? `Aujourd’hui, ${longDay(day)}` : withYear(longDay, day, today)),
      day < today &&
        h.a
          .class('icon-button')
          .attrs({ href: foodHref(addDays(day, 1), today), 'aria-label': 'Lendemain' })
          .children(Icon(h, 'chevron-right', 20)),
      day < today && h.a.attr('href', foodHref(today, today)).children('Aujourd’hui')
    )

// How the page counts, folded at its end
const Method = <M>(h: Html.H<M>) =>
  h.details.children(
    h.summary('Comment c’est calculé'),
    h.p.children(
      'La cible du jour est la base de ton plan, plus ce que brûlent tes séances. Une séance prévue est estimée d’après tes dernières du même sport. Une fois faite, c’est la mesure de ta montre qui compte, moins ce que ton corps aurait brûlé au repos pendant ce temps.'
    ),
    h.p.children(
      'Un total « au moins » (≥) compte un aliment qui ne donne pas tout, ce qu’il reste est alors dit « environ ». Les barres des glucides et des lipides montrent leur part des kcal mangées, car le plan ne leur donne pas de cible.'
    ),
    h.p.children(
      'Les idées de repas partent de recettes dont les portions grandissent ou rapetissent pour tenir ta cible. Leurs kcal et leurs protéines viennent de la table CIQUAL de l’ANSES.'
    ),
    h.p.children(
      'Un jour sans rien de noté (–) n’est pas un jour sans manger. Les aliments venus de Yazio se changent dans Yazio.'
    )
  )

// A toggle of the ideas, with how the page itself would have them: the page's own setting also
// fires it, and is no choice of the reader's
const FoodPageMessage = UiSchema.TaggedEnum({
  ToggledIdeas: { open: Schema.Boolean, unasked: Schema.Boolean },
})

const ModelJson = Schema.Struct({
  // The ideas as the reader left them; null: open while nothing is noted today
  ideasOpen: Schema.NullOr(Schema.Boolean),
  // What was just done, in words
  said: Schema.NullOr(Schema.String),
})

// What the address says was just done; a copy that names no meal says nothing
const saidOf = ({ said, meal }: Extract<AppRoute, { readonly _tag: 'Food' }>['search']) => {
  if (said === 'edited') {
    return 'Aliment corrigé.'
  }
  if (said === 'added') {
    return 'Aliment ajouté.'
  }
  return said === 'repeated' && meal !== undefined ? copiedWords(meal) : null
}

const Loaded = (
  h: Html.H<typeof FoodPageMessage.Type>,
  view: FoodDayView,
  { ideasOpen, said }: typeof ModelJson.Type
) => {
  const isToday = view.day === view.today
  return [
    h.div
      .class('page-head')
      .children(
        h.div(
          DayNav(h, view),
          h.h1('Repas'),
          h.p.class('lead').children(unbroken(foodLead(view.eaten, view.target, isToday)))
        )
      ),
    said !== null && Done(h, said),
    h.div.class('with-pane').children(
      h.div.class('food-main').children(
        // Another day with nothing noted has nothing to weigh: the sentence says it
        (isToday || view.eaten.logged) &&
          DayHero(h, view.eaten, view.target, isToday ? view.type : null),
        AddFood(h, {
          // A day of its own: another day's page starts its list afresh
          key: view.day,
          props: {
            day: view.day,
            today: view.today,
            meal: view.meal,
            recents: view.recents,
            assistant: view.assistant,
            eaten: view.eaten,
            again: view.again,
          },
        })
      ),
      h.div.class('pane').children(
        view.supplements !== null &&
          SupplementsToday(h, { key: view.today, props: { day: view.supplements } }),
        view.ideas !== null &&
          IdeasSection(h, {
            ideas: view.ideas,
            open: ideasOpen ?? !view.eaten.logged,
            toggled: (open) => FoodPageMessage.ToggledIdeas({ open, unasked: !view.eaten.logged }),
          }),
        WeekCard(h, { days: view.days, day: view.day, today: view.today }),
        h.div
          .class('card folds')
          .children(view.supplements !== null && NutrientsFold(h, view.supplements), Method(h))
      )
    ),
  ]
}

export const FoodPage = Html.component({
  name: 'FoodPage',
  props: Schema.Struct({ route: AppRoute.subset(['Food']) }),
  model: ModelJson,
  message: FoodPageMessage,
  queries: {
    food: {
      query: GetFoodDay,
      args: ({ props }) => {
        const { day } = props.route.search
        return day === undefined ? {} : { day }
      },
    },
  },
  // Said once: Back does not bring it again
  restore: (model) => UiStruct.evolve(model, { said: null }),
}).make({
  init: ($) => ({ ideasOpen: null, said: saidOf($.props.route.search) }),
  update: {
    ToggledIdeas: ($, { open, unasked }) => $.evolve({ ideasOpen: open === unasked ? null : open }),
  },
  head: () => [Head.title('Repas')],
  // The heading is the view's, with the day and its links: before the first read, the title alone
  view: (h, model) =>
    h.main.children(
      Option.isNone(AsyncResult.value(h.queries.food)) && TitleAlone(h, 'Repas'),
      lastRead(h, h.queries.food, 'Le journal des repas ne se charge pas.', (value) =>
        Loaded(h, value, model)
      )
    ),
})
