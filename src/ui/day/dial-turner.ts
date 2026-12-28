import { Array as Arr, Option, Schema } from 'effect'
import { Mount, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import type { DayView, Moment } from '../../day/day.ts'
import { minuteOf } from '../../days.ts'
import { arrowKey } from '../charts/shared.ts'
import { Icon } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'

import type { Arranged } from './check-in.ts'
import { DialFace, saidOf, TurnDial } from './day-dial.ts'
import { arcsOf, pinsOf, shownOf, stopsOf, underFinger } from './dial.ts'
import type { Stop } from './dial.ts'
import { isDosed, momentVerb, momentWhen } from './moment-look.ts'
import { MomentTick } from './tick.ts'

// The dial in the hand: its centre says one moment and the one thing to do about it. Turning it (a
// finger, the arrow keys) shows another moment.

const DialMessage = UiSchema.TaggedEnum({
  TurnedDial: { minutes: Schema.Finite },
  PressedKey: { index: Schema.Finite },
  ClickedNow: {},
})
type H = Html.H<typeof DialMessage.Type>
type Shown = Pick<Arranged, 'asking' | 'view'>

const stopsOfView = (view: DayView) => stopsOf(view.moments, view.anytime, minuteOf(view.clock))

// Nothing came from the watch yet: the day's action is the connection (brief.ts), and the dial's
// centre, turned to nothing, is it; the other moments are a turn away
const watchFirst = (view: DayView) => view.brief.action?.href === AppRoute.Garmin.href()

// What to do about the moment shown: its box, the day's own action when it is the one of now, or
// the page it opens. An action with a dose has its buttons in the list beside
const Act = (h: H, view: DayView, moment: Moment) => {
  if (moment.tick !== null && !isDosed(moment)) {
    return MomentTick(h, moment, { today: view.today, look: 'button' })
  }
  const { action } = view.brief
  if (moment.state === 'now' && action !== null && !watchFirst(view)) {
    return h.a.class('cta').attr('href', action.href).children(action.label)
  }
  return (
    moment.href !== null &&
    h.a.class('cta quiet').attr('href', moment.href).children(momentVerb(moment))
  )
}

const WatchCentre = (h: H, action: NonNullable<DayView['brief']['action']>) =>
  h.div
    .class('dial-centre')
    .attr('data-place', 'health')
    .children(
      h.h2('Ta montre d’abord'),
      h.p.class('dial-detail').children('Elle remplit tes nuits, tes séances et ton cœur.'),
      h.a.class('cta').attr('href', action.href).children(action.label)
    )

const Centre = (h: H, { view, asking }: Shown, stop: Stop | null) => {
  // No moment at all: the day's own action
  if (stop === null) {
    const { action } = view.brief
    return h.div
      .class('dial-centre')
      .children(
        h.p.class('dial-when').children(view.clock),
        !asking && h.h2('Rien de prévu'),
        action !== null && h.a.class('cta').attr('href', action.href).children(action.label)
      )
  }
  const { moment } = stop
  return h.div
    .class('dial-centre')
    .attrs({ 'data-place': moment.place, 'data-state': moment.state })
    .children(
      h.p
        .class('dial-when')
        .children(
          momentWhen(moment),
          moment.state === 'now' && h.span.class('dial-clock').children(view.clock)
        ),
      h.h2(moment.title),
      moment.detail !== null && h.p.class('dial-detail').children(moment.detail),
      Act(h, view, moment)
    )
}

const valueText = (
  { view, asking }: Shown,
  watch: DayView['brief']['action'],
  stop: Stop | null
) => {
  if (watch !== null) {
    return 'Ta montre d’abord'
  }
  if (stop !== null) {
    return saidOf(stop.moment)
  }
  return asking ? view.clock : 'Rien de prévu'
}

export const DayDial = Html.component({
  name: 'DayDial',
  props: Schema.Struct({ view: Json<DayView>(), asking: Schema.Boolean }),
  // The moment the dial was turned to; null: what is now
  model: Schema.Struct({ chosen: Schema.NullOr(Schema.String) }),
  message: DialMessage,
  // Back finds the dial at now
  restore: (model) => UiStruct.evolve(model, { chosen: null }),
}).make({
  init: () => ({ chosen: null }),
  update: {
    TurnedDial: ($, { minutes }) => {
      const stops = stopsOfView($.props.view)
      const chosen = underFinger(arcsOf($.props.view, stops), pinsOf(stops), minutes)
      return chosen === $.model.chosen ? $.model : { chosen }
    },
    PressedKey: ($, { index }) => ({
      chosen: stopsOfView($.props.view)[index]?.moment.id ?? null,
    }),
    ClickedNow: () => ({ chosen: null }),
  },
  view: (h, model) => {
    const { view } = h.props
    const stops = stopsOfView(view)
    const { action } = view.brief
    const watch = model.chosen === null && watchFirst(view) && action !== null ? action : null
    const stop = watch === null ? shownOf(stops, model.chosen) : null
    const index = Option.getOrElse(
      Arr.findFirstIndex(stops, ({ moment }) => moment.id === stop?.moment.id),
      () => 0
    )
    const now = Arr.some(stops, ({ moment }) => moment.state === 'now')
    return h.section
      .class('dial')
      .attr('aria-label', 'La journée en un cadran')
      .children(
        h.div
          .class('dial-turn')
          .attrs({
            role: 'slider',
            tabindex: '0',
            'aria-label': 'Les moments de la journée',
            'aria-valuemin': '0',
            'aria-valuemax': String(Math.max(0, stops.length - 1)),
            'aria-valuenow': String(index),
            'aria-valuetext': valueText(h.props, watch, stop),
          })
          .on(
            'keydown',
            (pressed) => {
              const next = arrowKey(pressed, stops.length, index, index)
              return next === undefined ? undefined : DialMessage.PressedKey({ index: next })
            },
            { preventDefault: true }
          )
          .onMount(TurnDial().pipe(Mount.map((minutes) => DialMessage.TurnedDial({ minutes }))))
          .children(DialFace(h, view, stops, stop?.moment.id ?? null)),
        watch === null ? Centre(h, h.props, stop) : WatchCentre(h, watch),
        // Back to what matters, once turned away from it
        watch === null &&
          (watchFirst(view) || (now && stop?.moment.state !== 'now')) &&
          h.button
            .attrs({ type: 'button', 'aria-label': 'Revenir à maintenant' })
            .class('dial-back')
            .on('click', DialMessage.ClickedNow())
            .children(Icon(h, 'undo-2', 18))
      )
  },
})
