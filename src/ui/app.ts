import { Schema, Option, Array as Arr, Layer } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Head, Router, UiSchema } from 'effect/ui'
import { Html, HtmlHead } from 'effect/ui/html'

import { DEFAULT_THEME } from '../features.ts'
import type { SettingsJson, Theme } from '../features.ts'

import { Icon } from './kit/icons.ts'
import { Arrive, Leave, Onward } from './leave.ts'
import { GetLight } from './light.ts'
import { FactFormsLayer } from './memory/done-form.ts'
import { iconOf, pageColorOf, placeOf, placesOf, SETTINGS } from './nav.ts'
import type { Page, Place, PlaceKey } from './nav.ts'
import { AccessPage } from './pages/access-page.ts'
import { ActivitiesPage } from './pages/activities-page.ts'
import { ActivityPage } from './pages/activity-page.ts'
import { AnalysesPage } from './pages/analyses-page.ts'
import { BloodPage } from './pages/blood-page.ts'
import { BodyPage } from './pages/body-page.ts'
import { CaffeinePage } from './pages/caffeine-page.ts'
import { ExperimentsPage } from './pages/experiments-page.ts'
import { FoodAgainPage } from './pages/food-again-page.ts'
import { FoodCodePage } from './pages/food-code-page.ts'
import { FoodEditPage } from './pages/food-edit-page.ts'
import { FoodPage } from './pages/food-page.ts'
import { GarminPage } from './pages/garmin-page.ts'
import { GoalsPage } from './pages/goals-page.ts'
import { GuidedPage } from './pages/guided-page.ts'
import { HomePage } from './pages/home-page.ts'
import { LoginPage } from './pages/login-page.ts'
import { MeasureFormPage } from './pages/measure-form-page.ts'
import { MeasurementPage } from './pages/measurement-page.ts'
import { MeasurementsPage } from './pages/measurements-page.ts'
import { MemoryPage } from './pages/memory-page.ts'
import { NotFound } from './pages/not-found.ts'
import { NutritionPage } from './pages/nutrition-page.ts'
import { PasswordPage } from './pages/password-page.ts'
import { PhasePage } from './pages/phase-page.ts'
import { ProfilePage } from './pages/profile-page.ts'
import { ProgressionPage } from './pages/progression-page.ts'
import { ProjectionsPage } from './pages/projections-page.ts'
import { ProteinsPage } from './pages/proteins-page.ts'
import { RacePage } from './pages/race-page.ts'
import { RacesPage } from './pages/races-page.ts'
import { RunsPage } from './pages/runs-page.ts'
import { ScreenPage } from './pages/screen-page.ts'
import { SeasonPage } from './pages/season-page.ts'
import { SeasonReviewPage } from './pages/season-review-page.ts'
import { SettingsPage } from './pages/settings-page.ts'
import { SetupPage } from './pages/setup-page.ts'
import { SleepPage } from './pages/sleep-page.ts'
import { StrengthExercisesPage } from './pages/strength-exercises-page.ts'
import { StrengthFreePage } from './pages/strength-free-page.ts'
import { StrengthHevyPage } from './pages/strength-hevy-page.ts'
import { StrengthLogPage } from './pages/strength-log-page.ts'
import { StrengthMovesPage } from './pages/strength-moves-page.ts'
import { StrengthMusclesPage } from './pages/strength-muscles-page.ts'
import { StrengthPage } from './pages/strength-page.ts'
import { StrengthSessionPage } from './pages/strength-session-page.ts'
import { StrengthWeeklyPage } from './pages/strength-weekly-page.ts'
import { WeekPage } from './pages/week-page.ts'
import { PagesLayer, prepare } from './prepare.ts'
import { GetSettings } from './queries/get-settings.ts'
import { AppRoute, BARE, FEATURE_OF, UNDER } from './routes.ts'
import { SayBox } from './say/say-box.ts'

// The app's root: the route, the chrome around the page and the page itself. One navigation, the
// five places: along the bottom on a phone, a rail on a tablet, a sidebar with each place's pages on
// a wide screen (styles/shell.css). Under it, over the page, the place's pages where the sidebar
// does not show them. The settings choose the stylesheet and which optional pages exist.

const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute, pressed: Schema.Boolean },
  // What the page reads is there (prepare.ts), or was waited for long enough
  PreparedPage: { route: AppRoute },
})

// The settings as last read: a read that fails (the server restarting) leaves the look and the
// places as they are
const settingsOf = (read: AsyncResult.AsyncResult<SettingsJson, unknown>): SettingsJson =>
  AsyncResult.getOrElse(read, () => ({ theme: DEFAULT_THEME, features: [] }))

// Its own page, or one under it, which its address alone would not tell
const currentOf = ({ route }: Page, current: AppRoute['_tag']) => {
  if (route === current) {
    return 'page'
  }
  return route === UNDER[current] ? 'true' : undefined
}

const PageLink = <M>(h: Html.H<M>, page: Page, current: AppRoute['_tag']) =>
  h.a
    .key(page.href)
    .attr('href', page.href)
    .attr('aria-current', currentOf(page, current))
    .children(page.label)

// The pages of where one is, in the sidebar or, in Refuge, on the bar's second line
const PagesList = <M>(h: Html.H<M>, pages: ReadonlyArray<Page>, current: AppRoute['_tag']) =>
  h.ul.class('place-pages').children(Arr.map(pages, (page) => h.li(PageLink(h, page, current))))

// A place: lit on its pages and on the pages under them (Sport on a session), which its own address
// alone would not tell
const PlaceItem = <M>(
  h: Html.H<M>,
  place: Place,
  options: {
    readonly active: boolean
    readonly path: string
    readonly route: AppRoute['_tag']
    readonly theme: Theme
  }
) => {
  const here = options.path === place.href ? 'page' : 'true'
  return h.li
    .key(place.key)
    .class('place')
    .attr('data-place', place.key)
    .children(
      h.a
        .class('place-link')
        .attr('href', place.href)
        .attr('aria-current', options.active ? here : undefined)
        .children(Icon(h, iconOf(place, options.theme), 22), h.span(place.label)),
      place.pages.length > 1 && PagesList(h, place.pages, options.route)
    )
}

// The current place's pages over the page of each (Séances, Tendances, Renfo); the day keeps its
// first line to itself, its memory is one of its cards
const PagesStrip = <M>(
  h: Html.H<M>,
  place: Place,
  { shown, lit }: { readonly shown: AppRoute['_tag']; readonly lit: AppRoute['_tag'] }
) =>
  shown !== 'Home' &&
  place.pages.length > 1 &&
  Arr.some(place.pages, (page) => page.route === (UNDER[shown] ?? shown)) &&
  h.nav
    .class('strip')
    .attr('aria-label', place.label)
    .children(Arr.map(place.pages, (page) => PageLink(h, page, lit)))

// The settings' menu opens from the sidebar's foot, and on a phone from the page's top
const SettingsButton = <M>(h: Html.H<M>, active: boolean) =>
  h.button
    .class('settings-button')
    .attrs({ type: 'button', popovertarget: 'settings' })
    .attr('data-status', active ? 'active' : undefined)
    .children(Icon(h, 'settings-2', 20), h.span('Réglages'))

// Over the page, where no sidebar shows them: the place's pages; and on a phone the way to the
// settings, on the home page and among them only, so that four pages fit on the line
const TopBar = <M>(
  h: Html.H<M>,
  options: {
    readonly place: Option.Option<Place>
    readonly here: PlaceKey | 'settings' | null
    readonly route: AppRoute['_tag']
    // The page asked for, when it is of this place too
    readonly lit: AppRoute['_tag']
  }
) => {
  const { place, here, route, lit } = options
  const strip = Option.isSome(place) && PagesStrip(h, place.value, { shown: route, lit })
  const settings =
    (route === 'Home' || here === 'settings') && SettingsButton(h, here === 'settings')
  return (strip !== false || settings !== false) && h.div.class('topbar').children(strip, settings)
}

// A plain form: the server ends the session and redirects (see server/session.ts)
const LogoutForm = <M>(h: Html.H<M>) =>
  h.form
    .attrs({ method: 'post', action: '/auth/logout' })
    .children(h.button.attr('type', 'submit').children('Déconnexion'))

// Always at hand: a meal, a coffee, a thing to remember, a question (ui/say). `/` or Ctrl+K opens it
// too, unless one is typing; the sidebar's button shows the key
const SayButton = <M>(h: Html.H<M>, theme: Theme) =>
  h.button
    .class('say-button')
    .attrs({
      type: 'button',
      popovertarget: 'say',
      'aria-label': 'Dis-moi',
      'aria-keyshortcuts': '/ Control+K',
    })
    .children(
      Icon(h, theme === 'refuge' ? 'sparkles' : 'plus', 24),
      h.span('Dis-moi'),
      h.kbd.attr('aria-hidden', 'true').children('/')
    )

const AppNoDeps = Html.component({
  name: 'App',
  props: Schema.Struct({ route: AppRoute }),
  // The page shown, and the one asked for until it takes its place. pressed: the last one asked for was by a
  // link, not by Back, a reload or its address: what a page may then start alone, as the camera
  model: Schema.Struct({
    route: AppRoute,
    next: Schema.NullOr(AppRoute),
    pressed: Schema.Boolean,
  }),
  message: AppMessage,
  queries: {
    settings: { query: GetSettings, args: () => ({}) },
    light: { query: GetLight, args: () => ({}) },
  },
}).make({
  init: ($) => ({ route: $.props.route, next: null, pressed: false }),
  update: {
    // A search change (a period, a filter) redraws its page in place, once it is known not to come
    // back to a form that is done (Arrive). Another page shows in one go, once it has its data: its
    // tab is lit at the click, nothing moves, and no click is lost, as each would be under the
    // pictures of a view transition
    ChangedRoute: ($, { route, pressed }) =>
      $.evolve({ next: route, pressed }).run(
        Arrive.make({
          isShown: AppRoute.printPath($.model.route) === AppRoute.printPath(route),
        }).pipe(Command.map(() => AppMessage.PreparedPage({ route })))
      ),
    // Unless another was asked for since
    PreparedPage: ($, { route }) =>
      $.model.next !== null && AppRoute.print($.model.next) === AppRoute.print(route)
        ? $.evolve({ route, next: null })
        : $.model,
  },
  subscriptions: ({ model, queries }) => [
    Router.subscription(AppRoute, model.next ?? model.route, (route, { action }) =>
      AppMessage.ChangedRoute({ route, pressed: action === 'push' })
    ),
    model.next !== null && Router.unsettled,
    prepare(settingsOf(queries.settings)),
  ],
  head: ({ queries }) => {
    const { theme } = settingsOf(queries.settings)
    // The server's while it renders, so always there: golden is what the sheet starts from
    const light = AsyncResult.isSuccess(queries.light) ? queries.light.value : 'golden'
    const color = pageColorOf(theme, light)
    return [
      Head.titleTemplate((title) => `${title} · Health`),
      HtmlHead.lang('fr'),
      HtmlHead.htmlData('data-theme', theme),
      HtmlHead.htmlData('data-light', light),
      HtmlHead.link({ rel: 'stylesheet', href: `/themes/${theme}.css` }),
      // A theme with two pages, light and dark, names no theme-color: a head's meta carries no
      // `media`, and without the tag a browser takes the page's own background. One with a single
      // page names it, else an installed app's bar keeps the manifest's light colour over it.
      HtmlHead.meta({
        name: 'apple-mobile-web-app-status-bar-style',
        content: color === undefined ? 'default' : 'black',
      }),
      ...(color === undefined ? [] : [HtmlHead.meta({ name: 'theme-color', content: color })]),
    ]
  },
  view: (h, { route, next, pressed }) => {
    const { features, theme } = settingsOf(h.queries.settings)
    const feature = FEATURE_OF[route._tag]
    const key = AppRoute.printPath(route)
    // Each page keyed by its path: a new path mounts a fresh page, a search change updates it
    const page =
      feature !== undefined && !features.includes(feature)
        ? NotFound(h)
        : AppRoute.match(route, {
            Home: ({ search }) => HomePage(h, { key, props: { bilan: search.bilan } }),
            Memory: () => MemoryPage(h, { key }),
            Profile: (route) => ProfilePage(h, { key, props: { route } }),
            Week: (route) => WeekPage(h, { key, props: { route } }),
            Activities: (route) => ActivitiesPage(h, { key, props: { route } }),
            Activity: (route) => ActivityPage(h, { key, props: { route } }),
            Runs: (route) => RunsPage(h, { key, props: { route } }),
            Sleep: (route) => SleepPage(h, { key, props: { route } }),
            Races: (route) => RacesPage(h, { key, props: { route } }),
            Race: (route) => RacePage(h, { key, props: { route } }),
            // By their address whole: what a save said, and the line it asked, are that entry's alone
            Goals: (route) => GoalsPage(h, { key: AppRoute.print(route), props: { route } }),
            // One for a goal, whatever the part of it: what is arranged stays from one to the next
            Screen: (route) =>
              ScreenPage(h, { key: `screen ${route.params.goal}`, props: { route } }),
            Progression: (route) =>
              ProgressionPage(h, { key: AppRoute.print(route), props: { route } }),
            // By their season too: what is typed, said or written of one is never another's
            Season: (route) =>
              SeasonPage(h, { key: `${key} ${route.search.id ?? ''}`, props: { route } }),
            SeasonReview: (route) =>
              SeasonReviewPage(h, { key: `${key} ${route.search.id ?? ''}`, props: { route } }),
            Guided: (route) => GuidedPage(h, { key, props: { route } }),
            Experiments: (route) => ExperimentsPage(h, { key, props: { route } }),
            Projections: () => ProjectionsPage(h, { key }),
            Analyses: (route) => AnalysesPage(h, { key, props: { route } }),
            Body: (route) => BodyPage(h, { key, props: { route } }),
            Blood: (route) => BloodPage(h, { key, props: { route } }),
            // By what was just changed too: said of that entry alone
            Strength: (route) =>
              StrengthPage(h, { key: `${key} ${route.search.said ?? ''}`, props: { route } }),
            StrengthSession: (route) => StrengthSessionPage(h, { key, props: { route } }),
            StrengthFree: (route) => StrengthFreePage(h, { key, props: { route } }),
            StrengthWeekly: (route) => StrengthWeeklyPage(h, { key, props: { route } }),
            StrengthMuscles: () => StrengthMusclesPage(h, { key }),
            StrengthLog: (route) => StrengthLogPage(h, { key, props: { route } }),
            StrengthHevy: (route) => StrengthHevyPage(h, { key, props: { route } }),
            StrengthExercises: () => StrengthExercisesPage(h, { key }),
            StrengthMoves: (route) => StrengthMovesPage(h, { key, props: { route } }),
            // By what was just done too: said of that entry alone
            Food: (route) =>
              FoodPage(h, { key: `${key} ${route.search.said ?? ''}`, props: { route } }),
            FoodEdit: (route) => FoodEditPage(h, { key, props: { route } }),
            FoodAgain: (route) => FoodAgainPage(h, { key, props: { route } }),
            // By its address whole: a code read for one day's meal is never another's
            FoodCode: (route) =>
              FoodCodePage(h, { key: AppRoute.print(route), props: { route, pressed } }),
            Nutrition: (route) => NutritionPage(h, { key, props: { route } }),
            Phase: (route) => PhasePage(h, { key, props: { route } }),
            Proteins: () => ProteinsPage(h, { key }),
            // By what was just done too, as the day's foods
            Measurements: (route) =>
              MeasurementsPage(h, { key: `${key} ${route.search.said ?? ''}`, props: { route } }),
            // By its day too: what is typed for one is never another's
            MeasureForm: (route) =>
              MeasureFormPage(h, { key: AppRoute.print(route), props: { route } }),
            Measurement: (route) => MeasurementPage(h, { key, props: { route } }),
            Caffeine: () => CaffeinePage(h, { key }),
            Garmin: (route) => GarminPage(h, { key, props: { route } }),
            Access: () => AccessPage(h, { key }),
            Settings: () => SettingsPage(h, { key }),
            Password: (route) => PasswordPage(h, { key, props: { route } }),
            Login: (route) => LoginPage(h, { key, props: { route } }),
            Setup: (route) => SetupPage(h, { key, props: { route } }),
            NotFound: () => NotFound(h),
          })
    if (BARE.has(route._tag)) {
      return page
    }
    const places = placesOf(features)
    const here: PlaceKey | 'settings' | null = placeOf(route._tag)
    const place = Arr.findFirst(places, (candidate) => candidate.key === here)
    // The navigation answers the click itself: lit on the page asked for, before it shows
    const lit = next ?? route
    const litPlace = placeOf(lit._tag)
    const litPath = AppRoute.printPath(lit)
    // A page takes its place's colour (`data-place`)
    return h.div
      .class('shell')
      .attr('data-place', here ?? undefined)
      .children(
        h.nav
          .class('places')
          .attr('aria-label', 'Navigation')
          .children(
            h.a.class('brand').attr('href', AppRoute.Home.href()).children('Health'),
            h.ul.children(
              Arr.map(places, (candidate) =>
                PlaceItem(h, candidate, {
                  active: candidate.key === litPlace,
                  path: litPath,
                  route: lit._tag,
                  theme,
                })
              )
            ),
            SettingsButton(h, litPlace === 'settings'),
            // Among the settings, their pages on the second line of Refuge's bar, as a place's
            // are. Elsewhere the menu alone leads to them
            litPlace === 'settings' &&
              h.div.class('settings-pages').children(PagesList(h, SETTINGS, lit._tag))
          ),
        // The settings and the way out: a popover (light dismiss, Esc), keyed by the path, so
        // following one of its links closes it
        h.nav
          .key(`settings ${litPath}`)
          .attrs({ id: 'settings', popover: 'auto', 'aria-label': 'Réglages' })
          .class('menu')
          .children(
            Arr.map(SETTINGS, (page) => PageLink(h, page, lit._tag)),
            LogoutForm(h)
          ),
        h.div.class('view').children(
          TopBar(h, {
            place,
            here,
            route: route._tag,
            lit: litPlace === here ? lit._tag : route._tag,
          }),
          page
        ),
        SayButton(h, theme),
        // Its box, the same one from page to page: what is typed, read or not kept yet stays in it
        SayBox(h, { key: 'say' })
      )
  },
})

// The moves from page to page and between the steps of one
const Moves = Layer.mergeAll(Arrive.layer, Leave.layer, Onward.layer)

export const App = AppNoDeps.pipe(
  Component.provide(Layer.mergeAll(FactFormsLayer, GetLight.layer, PagesLayer, Moves))
)
