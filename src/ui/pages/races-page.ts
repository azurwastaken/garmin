import { Layer, Schema, Array as Arr, Option, Order, String as Str, pipe } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { RacesView } from '../../api/views.ts'
import { daysBetween } from '../../days.ts'
import { fmt, hours, unbroken } from '../../format.ts'
import { SlugSchema } from '../../races/slug.ts'
import { Icon } from '../kit/icons.ts'
import { RaceProfile } from '../map/race-profile.ts'
import {
  climbsOf,
  countdownOf,
  dateSaid,
  nextRace,
  racesLead,
  whenSaid,
} from '../map/race-words.ts'
import { GetToday } from '../map/today.ts'
import { marksOf } from '../map/track.ts'
import { GetRace } from '../queries/get-race.ts'
import { GetRaces } from '../queries/get-races.ts'
import { AppRoute } from '../routes.ts'

// The races one trains for: the next one large, its countdown and its profile, then the others
// down a line of time, the past ones folded, and the upload of a new one's GPX: a plain multipart
// form posted to the server (server/upload.ts), which writes the file in data/races/ and
// redirects to the race's page, or back here with what it refused

const ERRORS: Record<string, string> = {
  size: 'Fichier trop gros : 20 Mo au plus.',
  fields: 'Il faut un nom (avec au moins une lettre ou un chiffre), une date et un fichier GPX.',
  gpx: 'Ce fichier n’est pas un GPX lisible.',
  exists: 'Une course de ce nom existe déjà cette année.',
  file: 'La course n’a pas pu être enregistrée sur le disque.',
  terrain: 'Le GPX n’a pas d’altitudes et les tuiles d’élévation n’ont pas répondu : réessaie.',
}

type Listed = Extract<RacesView[number], { readonly _tag: 'Race' }>
type Broken = Extract<RacesView[number], { readonly _tag: 'Broken' }>

const MONTHS = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
]

const hrefOf = (race: Listed) => AppRoute.Race.href({ params: { slug: race.slug } })

// The next race's profile: its course is read on its own, the rest of the card stands meanwhile
const NextProfileNoDeps = Html.component({
  name: 'NextProfile',
  props: Schema.Struct({ slug: SlugSchema, name: Schema.String }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { race: { query: GetRace, args: ({ props }) => ({ slug: props.slug }) } },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.class('race-next-profile').children(
      AsyncResult.match(h.queries.race, {
        onInitial: () => h.div.class('skeleton'),
        onFailure: () => null,
        onSuccess: ({ value }) =>
          value === null
            ? null
            : RaceProfile(h, {
                props: {
                  track: value.track,
                  climbs: climbsOf(value.view),
                  marks: marksOf(
                    value.view.facts.aid_stations ?? [],
                    value.view.facts.cutoffs ?? []
                  ),
                  hover: null,
                  numbered: false,
                  height: 132,
                  label: `Profil de ${h.props.name}`,
                  interactive: false,
                },
              }),
      })
    ),
})

const NextProfile = NextProfileNoDeps.pipe(Component.provide(GetRace.layer))

// The race one trains for: its countdown, its course, how it would go
const NextRace = <M>(h: Html.H<M>, race: Listed, today: string) => {
  const days = daysBetween(today, race.date)
  const { figure, unit } = countdownOf(days)
  return h.section.class('card', 'race-next').children(
    h.div
      .class('race-next-head')
      .children(
        h.div.children(
          h.p.class('race-next-when').children(dateSaid(race.date, today)),
          h.h2.class('as-is').children(h.a.attr('href', hrefOf(race)).children(race.name))
        ),
        h.p
          .class('race-count')
          .children(h.span.class('hero').children(figure, unit !== '' && h.small(unit)))
      ),
    NextProfile(h, { key: race.slug, props: { slug: race.slug, name: race.name } }),
    h.dl
      .class('facts')
      .children(
        h.div(
          h.dt.class('label').children('Distance'),
          h.dd.class('value').children(`${fmt(race.km, 1)} km`)
        ),
        h.div(
          h.dt.class('label').children('Montée'),
          h.dd.class('value').children(`${fmt(race.d_plus)} m`)
        ),
        h.div(
          h.dt.class('label').children('Prévision'),
          h.dd.class('value').children(hours(race.predicted_s))
        )
      ),
    h.a
      .class('cta', 'quiet')
      .attr('href', hrefOf(race))
      .children(race.planned ? 'Voir le plan' : 'Voir le parcours', Icon(h, 'arrow-right', 18))
  )
}

// A race on the line of time: its day, its name and its course, how far it is
const RaceRow = <M>(h: Html.H<M>, race: Listed, today: string) =>
  h.li
    .key(race.slug)
    .class('race-row')
    .children(
      h.a.attr('href', hrefOf(race)).children(
        h.span
          .class('race-date')
          .attr('aria-hidden', 'true')
          .children(
            h.b(String(Number(Str.slice(race.date, 8, 10)))),
            h.small(MONTHS[Number(Str.slice(race.date, 5, 7)) - 1] ?? '')
          ),
        h.span
          .class('line-main')
          .children(
            h.strong.class('as-is').children(race.name),
            h.small(
              h.span.class('sr-only').children(`${dateSaid(race.date, today)}, `),
              `${fmt(race.km, 1)} km, ${fmt(race.d_plus)} m de montée`
            )
          ),
        h.span
          .class('line-side')
          .children(
            h.span.class('race-row-time').children(hours(race.predicted_s)),
            h.small(whenSaid(daysBetween(today, race.date)))
          )
      )
    )

const BrokenRow = <M>(h: Html.H<M>, race: Broken) =>
  h.li
    .key(race.slug)
    .class('race-row', 'broken')
    .children(
      h.span
        .class('line-main')
        .children(h.strong(race.slug), h.small.class('error').children(race.problem))
    )

const Timeline = <M>(h: Html.H<M>, rows: ReadonlyArray<ReturnType<typeof RaceRow<M>>>) =>
  h.ol.class('race-line').children(rows)

// What the upload was refused for, from the address the server redirected to
const Refusal = <M>(h: Html.H<M>, error: string | undefined, detail: string | undefined) => {
  const message = error === undefined ? undefined : ERRORS[error]
  return (
    message !== undefined &&
    h.div
      .class('error')
      .attr('role', 'alert')
      .children(message, detail !== undefined && ` (${detail})`)
  )
}

// A new race: folded until asked for, open when there is none yet or the last upload was refused
const AddRace = <M>(h: Html.H<M>, open: boolean, refusal: ReturnType<typeof Refusal<M>>) =>
  h.details
    .class('race-add')
    .attr('open', open ? '' : undefined)
    .children(
      h.summary(Icon(h, 'plus', 18), 'Ajouter une course'),
      h.form
        .class('stack')
        .attrs({ method: 'post', action: '/races', enctype: 'multipart/form-data' })
        .children(
          h.label(
            'Nom',
            h.input.attrs({
              name: 'name',
              required: '',
              maxlength: '120',
              placeholder: 'Trail des Aiguilles Rouges',
            })
          ),
          h.label('Date', h.input.attrs({ name: 'date', type: 'date', required: '' })),
          h.label(
            'Heure de départ (facultatif)',
            h.input.attrs({ name: 'start_time', type: 'time' })
          ),
          h.label(
            'Fichier GPX (20 Mo au plus)',
            h.input.attrs({
              name: 'gpx',
              type: 'file',
              accept: '.gpx,application/gpx+xml,application/xml',
              required: '',
            })
          ),
          refusal,
          h.button.class('primary').attr('type', 'submit').children('Ajouter')
        ),
      h.p
        .class('note')
        .children('Les ravitaillements et les barrières horaires, demande à Claude de les ajouter.')
    )

const Loaded = <M>(
  h: Html.H<M>,
  races: RacesView,
  today: string,
  refusal: ReturnType<typeof Refusal<M>>
) => {
  const listed = Arr.filter(races, (race): race is Listed => race._tag === 'Race')
  const broken = Arr.filter(races, (race): race is Broken => race._tag === 'Broken')
  const next = nextRace(today, listed)
  const nextSlug = Option.match(next, { onNone: () => '', onSome: (race) => race.slug })
  const coming = pipe(
    listed,
    Arr.filter((race) => race.date >= today && race.slug !== nextSlug),
    Arr.sortWith((race) => race.date, Order.String)
  )
  const past = pipe(
    listed,
    Arr.filter((race) => race.date < today),
    Arr.sortWith((race) => race.date, Order.String),
    Arr.reverse
  )
  return [
    h.header
      .class('page-head')
      .children(
        h.div.children(
          h.h1('Courses'),
          h.p.class('lead').children(unbroken(racesLead(today, listed)))
        )
      ),
    h.div.class('with-pane').children(
      h.div.children(
        Option.match(next, {
          onNone: () =>
            h.div
              .class('empty')
              .children(
                h.p(
                  listed.length === 0
                    ? 'Ici viendra la course que tu prépares, son compte à rebours, son profil et ta prévision.'
                    : 'Pas de course à venir. La prochaine viendra ici, avec son compte à rebours.'
                )
              ),
          onSome: (race) => NextRace(h, race, today),
        })
      ),
      h.div.class('pane').children(
        (coming.length > 0 || broken.length > 0) &&
          h.section
            .class('race-coming')
            .children(
              h.h2('Ensuite'),
              Timeline(h, [
                ...Arr.map(coming, (race) => RaceRow(h, race, today)),
                ...Arr.map(broken, (race) => BrokenRow(h, race)),
              ])
            ),
        past.length > 0 &&
          h.details.class('race-past').children(
            h.summary(`Courues (${past.length})`),
            Timeline(
              h,
              Arr.map(past, (race) => RaceRow(h, race, today))
            )
          ),
        AddRace(h, refusal !== false || listed.length === 0, refusal)
      )
    ),
  ]
}

const RacesPageNoDeps = Html.component({
  name: 'RacesPage',
  props: Schema.Struct({ route: AppRoute.subset(['Races']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    races: { query: GetRaces, args: () => ({}) },
    today: { query: GetToday, args: () => ({}) },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Courses')],
  view: (h) => {
    const { error, detail } = h.props.route.search
    const refusal = Refusal(h, error, detail)
    const loaded = AsyncResult.all({ races: h.queries.races, today: h.queries.today })
    return h.main.children(
      AsyncResult.match(loaded, {
        onInitial: () => [
          h.header.class('page-head').children(h.div.children(h.h1('Courses'))),
          h.div
            .class('skeleton')
            .attr('aria-busy', 'true')
            .children(h.span.class('sr-only').children('Chargement…')),
          AddRace(h, refusal !== false, refusal),
        ],
        onFailure: () => [
          h.header.class('page-head').children(h.div.children(h.h1('Courses'))),
          h.p.attr('role', 'alert').children('Les courses ne se chargent pas.'),
          AddRace(h, true, refusal),
        ],
        onSuccess: ({ value }) => Loaded(h, value.races, value.today, refusal),
      })
    )
  },
})

export const RacesPage = RacesPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetRaces.layer, GetToday.layer))
)
