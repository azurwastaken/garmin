import { Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { FoodDayView } from '../../api/views.ts'
import { addDays } from '../../days.ts'
import { longDay, withYear } from '../../format.ts'
import { AddFood } from '../food/add-food.ts'
import { DayFoods, DayTotals } from '../food/day-foods.ts'
import { lastRead } from '../last-read.ts'
import { WeekCard } from '../nutrition/eaten-section.ts'
import { GetFoodDay } from '../queries/get-food-day.ts'
import { AppRoute } from '../routes.ts'

// The food diary of a day (?day=, today by default; a day to come shows today): what is left of its
// target, a food added from a photo, a sentence, the recents or by hand, its foods by meal, and the
// week. The nutrition part's.

// A day's page: today's has no ?day=
const hrefOf = (day: string, today: string) =>
  day === today ? AppRoute.Food.href() : AppRoute.Food.href({ search: { day } })

const DayNav = <M>(h: Html.H<M>, { day, today }: FoodDayView) =>
  h.nav
    .class('periods day-nav')
    .attr('aria-label', 'Jour')
    .children(
      // Yesterday is said of today only
      h.a
        .attr('href', hrefOf(addDays(day, -1), today))
        .children(day === today ? '← Hier' : '← Veille'),
      h.a
        .attr('href', hrefOf(today, today))
        .attr('aria-current', day === today ? 'page' : undefined)
        .class(day === today && 'on')
        .children('Aujourd’hui'),
      day < today && h.a.attr('href', hrefOf(addDays(day, 1), today)).children('Lendemain →')
    )

const Loaded = <M>(h: Html.H<M>, view: FoodDayView) => [
  h.div
    .class('heading')
    .children(
      h.div(h.h1('Repas'), h.p.class('sub').children(withYear(longDay, view.day, view.today))),
      DayNav(h, view)
    ),
  // Another day with nothing noted has nothing to weigh: « La journée » says it
  (view.day === view.today || view.eaten.logged) &&
    DayTotals(h, view.eaten, view.target, view.day === view.today),
  AddFood(h, {
    // A day of its own: another day's page starts its list afresh
    key: view.day,
    props: {
      day: view.day,
      today: view.today,
      meal: view.meal,
      recents: view.recents,
      assistant: view.assistant,
    },
  }),
  DayFoods(h, { key: view.day, props: { day: view.day, eaten: view.eaten } }),
  WeekCard(h, { days: view.days, day: view.day, today: view.today }),
]

const FoodPageNoDeps = Html.component({
  name: 'FoodPage',
  props: Schema.Struct({ route: AppRoute.subset(['Food']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    food: {
      query: GetFoodDay,
      args: ({ props }) => {
        const { day } = props.route.search
        return day === undefined ? {} : { day }
      },
    },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Repas')],
  // The heading is the view's, with the day and its links: before the first read, the title alone
  view: (h) =>
    h.main.children(
      Option.isNone(AsyncResult.value(h.queries.food)) && h.h1('Repas'),
      lastRead(h, h.queries.food, 'Le journal des repas ne se charge pas.', (value) =>
        Loaded(h, value)
      )
    ),
})

export const FoodPage = FoodPageNoDeps.pipe(Component.provide(GetFoodDay.layer))
