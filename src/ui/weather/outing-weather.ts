import { Array as Arr, Schema, String as Str, pipe } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Mount, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { DayView } from '../../day/day.ts'
import type { Outing } from '../../day/outing.ts'
import { WatchClock } from '../clock.ts'
import { Icon } from '../kit/icons.ts'
import { GetDay } from '../queries/get-day.ts'

// The weather of the run or the walk still to do, one line in every arrangement of the home page.

const FOR: Record<Outing['kind'], string> = { run: 'Pour courir', walk: 'Pour marcher' }

// What there is to say of the day as this page holds it: nothing without its data, once the day's
// last read failed (offline), nor once its hours are behind
const saidOf = (day: AsyncResult.AsyncResult<DayView, unknown>, now: number | null) => {
  const outing = AsyncResult.isSuccess(day) ? day.value.outing : null
  const weather = outing?.weather ?? null
  const isPast = now !== null && weather !== null && now >= weather.until
  return outing === null || weather === null || isPast ? null : [FOR[outing.kind], ...weather.parts]
}

// A part stays whole: the line wraps between two of them, the dot at the end of the first
const inOneLine = (parts: ReadonlyArray<string>) =>
  pipe(parts, Arr.map(Str.replaceAll(' ', '\u00A0')), Arr.join('\u00A0· '))

// Who gives the figures: their licence asks for a link beside them
const SOURCES = {
  'Open-Meteo': 'https://open-meteo.com/',
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'Copernicus (CAMS)': 'https://atmosphere.copernicus.eu/',
} as const
export const WeatherSource = <M>(h: Html.H<M>, name: keyof typeof SOURCES) =>
  h.a
    .class('weather-source')
    .attrs({ href: SOURCES[name], target: '_blank', rel: 'noopener noreferrer' })
    .children(name)

const OutingWeatherMessage = UiSchema.TaggedEnum({ Ticked: { now: Schema.Finite } })

export const OutingWeather = Html.component({
  name: 'OutingWeather',
  // The browser's clock; null before its first tick
  model: Schema.Struct({ now: Schema.NullOr(Schema.Finite) }),
  message: OutingWeatherMessage,
  queries: { day: { query: GetDay, args: () => ({}) } },
  restore: false,
}).make({
  init: () => ({ now: null }),
  update: (_, { now }) => ({ now }),
  view: (h, { now }) => {
    const said = saidOf(h.queries.day, now)
    return h.p
      .class('weather')
      .onMount(WatchClock().pipe(Mount.map((at) => OutingWeatherMessage.Ticked({ now: at }))))
      .children(
        said !== null && Icon(h, 'cloud-sun', 18),
        said !== null &&
          h.span.children(inOneLine(said), '\u00A0· ', WeatherSource(h, 'Open-Meteo'))
      )
  },
})
