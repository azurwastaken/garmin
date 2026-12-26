import { Layer, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { DayView } from '../../day/day.ts'
import { DEFAULT_HOME } from '../../features.ts'
import type { Feature, Home } from '../../features.ts'
import { HomeBoard } from '../day/home-board.ts'
import { HomeDial } from '../day/home-dial.ts'
import { HomeThread } from '../day/home-thread.ts'
import { lastRead } from '../last-read.ts'
import { GetDay } from '../queries/get-day.ts'
import { GetSettings } from '../queries/get-settings.ts'

// The home page is the day, one for everyone: a part that is off has no moment, no words and no card
// (day/view.ts). The settings choose how it is arranged.

const ARRANGED = { dial: HomeDial, thread: HomeThread, board: HomeBoard } satisfies Record<
  Home,
  unknown
>

const HomeNoDeps = Html.component({
  name: 'HomePage',
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    day: { query: GetDay, args: () => ({}) },
    settings: { query: GetSettings, args: () => ({}) },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Aujourd’hui')],
  view: (h) => {
    const settings = Option.getOrUndefined(AsyncResult.value(h.queries.settings))
    const features: ReadonlyArray<Feature> = settings?.features ?? []
    const home = settings?.home ?? DEFAULT_HOME
    const day: DayView | undefined = Option.getOrUndefined(AsyncResult.value(h.queries.day))
    return h.main
      .class('home')
      .attrs({ 'data-part': day?.part, 'data-home': home })
      .children(
        lastRead(h, h.queries.day, 'Ta journée ne se charge pas.', (view) =>
          ARRANGED[home](h, view, features)
        )
      )
  },
})

export const HomePage = HomeNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetDay.layer, GetSettings.layer))
)
