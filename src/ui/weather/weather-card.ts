import { Effect, Schema } from 'effect'
import { Command, UiRpc, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { WebRpcs } from '../../api/rpcs.ts'
import { PlaceJson, roundedPlace, zoneSaid } from '../../weather/place.ts'
import type { Place } from '../../weather/place.ts'
import { Icon } from '../kit/icons.ts'
import { lastRead } from '../last-read.ts'
import { GetWeatherPlace } from '../queries/get-weather-place.ts'
import { WeatherTag } from '../queries/tags.ts'
import { AppRoute } from '../routes.ts'
import { Api } from '../rpc.ts'

import { WeatherSource } from './outing-weather.ts'

// The weather of the outings in the settings: what leaves and how often, the switch that asks where
// one is, the zone kept, who gives the figures.

// `rest`: as the server has it; `asking` the browser; `refused`: it gave no position
const Step = Schema.Literals(['rest', 'asking', 'refused'])

const WeatherCardMessage = UiSchema.TaggedEnum({
  Toggled: { on: Schema.Boolean },
  Found: { place: Schema.NullOr(PlaceJson) },
  Saved: {},
  Failed: {},
})

// Where the device is, asked of the browser by the switch alone and rounded before it is anybody's.
// Null: refused, not found in ten seconds, an address that is not secure, a browser without it (a
// Firefox where it was turned off)
export class AskPlace extends Command.Service<AskPlace>()('weather/AskPlace', {
  success: WeatherCardMessage,
  // Asked again, the answer to the question before is no answer to this one
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(() =>
    Effect.callback<Place | null>((resume) => {
      const none = () => resume(Effect.succeed(null))
      if ('geolocation' in navigator) {
        navigator.geolocation.getCurrentPosition(
          ({ coords }) => resume(Effect.succeed(roundedPlace(coords))),
          none,
          { timeout: 10_000 }
        )
      } else {
        none()
      }
    }).pipe(Effect.map((place) => WeatherCardMessage.Found({ place })))
  )
}

// What was tapped is drawn at once, and undone if the server does not answer. The last tap is the last
// word: off cuts a place still on its way, and goes to its end though the page is left meanwhile
export class SetWeatherPlace extends UiRpc.CommandService<SetWeatherPlace>()(
  'weather/SetWeatherPlace',
  {
    group: WebRpcs,
    client: Api,
    tag: 'SetWeatherPlace',
    mode: 'switch',
    invalidates: () => [WeatherTag],
    optimistic: ({ place }) => [GetWeatherPlace.patch({}, () => place)],
    // What a save confirmed stands, without a read that may fail
    writes: (_, { place }) => [GetWeatherPlace.set({}, place)],
  }
) {
  static readonly layerForgetting = this.toLayer(
    Effect.map(Api, (api) => ({ place }: { readonly place: Place | null }) => {
      const sent = api.SetWeatherPlace({ place }).pipe(UiRpc.wrap)
      return place === null ? Effect.uninterruptible(sent) : sent
    })
  )
}

export const WeatherCard = Html.component({
  name: 'WeatherCard',
  // `failures`: how many saves failed since one went
  model: Schema.Struct({ step: Step, failures: Schema.Int }),
  message: WeatherCardMessage,
  queries: { place: { query: GetWeatherPlace, args: () => ({}) } },
  restore: false,
}).make({
  init: () => ({ step: 'rest' as const, failures: 0 }),
  update: ($, message) => {
    const set = (place: Place | null) =>
      $.evolve({ step: 'rest' }).run(
        SetWeatherPlace.make({ place }).pipe(
          Command.match({
            onSuccess: () => WeatherCardMessage.Saved(),
            onFailure: () => WeatherCardMessage.Failed(),
          })
        )
      )
    return WeatherCardMessage.match(message, {
      Toggled: ({ on }) => (on ? $.evolve({ step: 'asking' }).run(AskPlace.make()) : set(null)),
      Found: ({ place }) => {
        // Turned off meanwhile: a place found goes nowhere
        if ($.model.step !== 'asking') {
          return $.model
        }
        return place === null ? $.evolve({ step: 'refused', failures: 0 }) : set(place)
      },
      Saved: () => $.evolve({ failures: 0 }),
      // It takes a refusal's place, and leaves the browser to answer what was asked since
      Failed: () =>
        $.evolve({
          step: $.model.step === 'refused' ? 'rest' : $.model.step,
          failures: $.model.failures + 1,
        }),
    })
  },
  view: (h, { step, failures }) =>
    h.section.class('settings-group').children(
      h.div.class('group-head').children(h.h2('Météo des sorties')),
      h.div.class('group-body', 'card', 'weather-card').children(
        ...lastRead(h, h.queries.place, 'La météo des sorties ne se charge pas.', (place) => [
          h.p
            .class('dose-text')
            .children(
              'Pour la météo, la qualité de l’air et le pollen, Health envoie à Open-Meteo une position arrondie à 0,05° près, soit quelques kilomètres. La position exacte reste sur cet appareil.'
            ),
          h.p
            .class('note')
            .children('Actualisation toutes les trois heures. Sans données, la ligne disparaît.'),
          // What a tap here came to, in one element whatever line comes above: a reader is told
          // what comes into it. Not over the bar: the page says there how its own saves went
          h.p
            .key('status')
            .class('note', 'weather-status')
            .attr('role', 'status')
            .children(
              step === 'refused' && Icon(h, 'map-pin', 18),
              step === 'refused' &&
                h.span(
                  'Position indisponible. Vérifie que la localisation est autorisée, puis réessaie.'
                ),
              // Said until a save goes, in another element at each failure: a reader is told again
              failures > 0 &&
                h.span
                  .key(`${failures}`)
                  .class('error')
                  .children('Les réglages n’ont pas pu être enregistrés.')
            ),
          h.label.class('switch').children(
            h.span
              .class('switch-words')
              .children(
                h.strong('Météo sur l’accueil'),
                h.small(
                  place === null
                    ? 'La localisation sera demandée à l’activation.'
                    : `Zone utilisée · ${zoneSaid(place)}`
                )
              ),
            h.input
              .attrs({ type: 'checkbox', role: 'switch', name: 'weather' })
              .checked(step === 'asking' || place !== null)
              .on('change', ({ checked }) => WeatherCardMessage.Toggled({ on: checked }))
          ),
          h.a
            .class('game-link')
            .attr('href', AppRoute.Home.href())
            .children(Icon(h, 'arrow-right', 18), 'Ouvrir «\u00A0Aujourd’hui\u00A0»'),
          h.footer
            .class('weather-credits')
            .children(
              h.span(WeatherSource(h, 'Open-Meteo'), ' · ', WeatherSource(h, 'CC BY 4.0')),
              h.span('Air et pollen · ', WeatherSource(h, 'Copernicus (CAMS)'))
            ),
        ])
      )
    ),
})
