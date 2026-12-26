import { Layer, Schema, Array as Arr, Option } from 'effect'
import { Command, Component, UiRpc, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json, WebRpcs } from '../../api/rpcs.ts'
import { ClockSchema, DRINK_KINDS, DRINKS, InstantSchema, Mg } from '../../caffeine/intake.ts'
import type { DrinkKind } from '../../caffeine/intake.ts'
import {
  DAY_LIMIT_MG,
  DOSE_LIMIT_MG,
  MORNING_LIGHT_MIN,
  SHORT_SLEEP_EXTRA_KCAL,
} from '../../caffeine/kinetics.ts'
import type { CaffeineToday } from '../../caffeine/kinetics.ts'
import { fmt, hours, plural } from '../../format.ts'
import { Icon } from '../kit/icons.ts'
import { CaffeineTag } from '../queries/tags.ts'
import { AppRoute } from '../routes.ts'
import { Api } from '../rpc.ts'

// The Café card (/cafe, and the home page's day in one line): one tap per usual drink on its drawn
// cup, any other with its mg and time, today's intakes (each deletable, the last tap undoable),
// the day's warnings (its limit, a strong dose, last night against SHORT_NIGHT_H). /cafe says the
// caffeine in the body and the cut-off above it. Every write goes through the API; the queries
// carrying the caffeine tag then read again, and the card's `today` comes back in its props.

// The drink one tap logs where only one is offered (« Dis-moi »'s « Café »): the first of the card's quick drinks
export const USUAL_DRINK: DrinkKind = 'double_long'

const QUICK: ReadonlyArray<DrinkKind> = [
  USUAL_DRINK,
  'espresso',
  'double_espresso',
  'filter',
  'capsule',
  'black_tea',
]

const Kind = Schema.Literals(DRINK_KINDS)

export const CafeCardMessage = UiSchema.TaggedEnum({
  SubmittedQuick: { kind: Kind },
  ToggledQuick: {},
  SelectedKind: { kind: Kind },
  UpdatedMg: { mg: Schema.String },
  UpdatedTime: { time: Schema.String },
  SubmittedOther: {},
  ClickedDelete: { time: InstantSchema },
  SucceededLogCaffeine: { time: Schema.String },
  SucceededDeleteCaffeine: {},
  FailedWrite: { reason: Schema.String },
})

type CafeMessage = typeof CafeCardMessage.Type

export class LogCaffeine extends UiRpc.CommandService<LogCaffeine>()('caffeine/LogCaffeine', {
  group: WebRpcs,
  client: Api,
  tag: 'LogCaffeine',
  invalidates: () => [CaffeineTag],
}) {}

export class DeleteCaffeine extends UiRpc.CommandService<DeleteCaffeine>()(
  'caffeine/DeleteCaffeine',
  {
    group: WebRpcs,
    client: Api,
    tag: 'DeleteCaffeine',
    invalidates: () => [CaffeineTag],
  }
) {}

// A write holds the card until the day is read again, so the intake it saved is in the list when
// its undo shows; no longer than this
const REFETCH_BUDGET = '10 seconds'

// Last night against SHORT_NIGHT_H: a word before the watch syncs it, and on a short night with
// SHORT_NIGHT_INTAKES intakes today, the loop it starts and how to break it; nothing otherwise
const ShortNightNote = <M>(h: Html.H<M>, today: CaffeineToday) => {
  const night = today.short_night
  if (night.kind === 'unknown') {
    return h.p
      .class('note')
      .children("La nuit dernière n'est pas encore synchronisée par la montre.")
  }
  if (night.kind === 'fine' || !night.warning) {
    return null
  }
  const slept = hours(night.sleep_h * 3600)
  const noMore = today.cutoff_passed
    ? `plus de café aujourd'hui (le seuil de ${today.cutoff.clock} est passé)`
    : `plus de café après ${today.cutoff.clock}`
  return h.div
    .class('tip cafe-tip')
    .children(
      h.p
        .class('status wait')
        .children(`Nuit courte (${slept}) et déjà ${plural(today.intakes.length, 'boisson')}`),
      h.p
        .class('note')
        .children(
          `La caféine masque la fatigue sans la rembourser, et elle repousse l'endormissement. Le mieux : ${noMore}, ${MORNING_LIGHT_MIN.min} à ${MORNING_LIGHT_MIN.max} min dehors à la lumière du jour dans l'heure qui suit le réveil (la lumière du matin avance l'horloge interne), et viser le coucher de ${today.bedtime.clock} ce soir. Dormir trop peu fait manger environ ${SHORT_SLEEP_EXTRA_KCAL} kcal de plus par jour (Al Khatib et al. 2017).`
        )
    )
}

const drinkOf = (value: string | undefined) =>
  Option.getOrUndefined(Arr.findFirst(DRINK_KINDS, (known) => known === value))

const isMg = Schema.is(Mg)
const isClock = Schema.is(ClockSchema)

// The usual drinks, one tap each: the tapped button names its drink (the submit carries the
// submitter's name and value)
const QuickDrinks = (h: Html.H<CafeMessage>, pending: boolean) =>
  h.form
    .class('cafe-quick')
    .attr('aria-label', 'Ajouter une boisson')
    .on('submit', ({ fields }) => {
      const kind = drinkOf(fields['kind'])
      return kind === undefined ? undefined : CafeCardMessage.SubmittedQuick({ kind })
    })
    .children(
      Arr.map(QUICK, (kind) =>
        h.button
          .key(kind)
          .attrs({ type: 'submit', name: 'kind', value: kind })
          .class('secondary')
          .disabled(pending)
          .children(DRINKS[kind].label, h.small(`${DRINKS[kind].mg} mg`))
      )
    )

// A cup drawn as full as its drink is strong: an espresso low, a double long near the brim
const CUP_BODY = 'M5 9h24v13a9 9 0 0 1-9 9h-6a9 9 0 0 1-9-9z'
const FULL_MG = 160

const Cup = (h: Html.H<CafeMessage>, kind: DrinkKind, mg: number) => {
  const depth = 22 * Math.min(1, mg / FULL_MG)
  return h.svg
    .class('cafe-cup-drawn')
    .attrs({ viewBox: '0 0 38 36', width: '38', height: '36', 'aria-hidden': 'true' })
    .children(
      h.clipPath.attr('id', `cup-${kind}`).children(h.path.attr('d', CUP_BODY)),
      h.rect.class('cafe-cup-fill').attrs({
        x: '5',
        y: (31 - depth).toFixed(1),
        width: '24',
        height: depth.toFixed(1),
        'clip-path': `url(#cup-${kind})`,
      }),
      h.path.class('cafe-cup-line').attr('d', `${CUP_BODY}M29 12h2.5a4.5 4.5 0 0 1 0 9H29M2 34h30`)
    )
}

// The usual drinks, a drawn cup each with its mg: one tap logs it now
const Cups = (h: Html.H<CafeMessage>, pending: boolean) =>
  h.form
    .class('cafe-cups')
    .attr('aria-label', 'Ajouter une boisson')
    .on('submit', ({ fields }) => {
      const kind = drinkOf(fields['kind'])
      return kind === undefined ? undefined : CafeCardMessage.SubmittedQuick({ kind })
    })
    .children(
      Arr.map(QUICK, (kind) => {
        const { label, mg } = DRINKS[kind]
        return h.button
          .key(kind)
          .attrs({ type: 'submit', name: 'kind', value: kind })
          .class('cafe-cup')
          .disabled(pending)
          .children(Cup(h, kind, mg ?? 0), h.span(label), h.small(`${mg} mg`))
      })
    )

const Undo = (
  h: Html.H<CafeMessage>,
  undo: CaffeineToday['intakes'][number] | undefined,
  pending: boolean
) =>
  undo !== undefined &&
  h.p(
    h.button
      .attr('type', 'button')
      .class('link')
      .disabled(pending)
      .on('click', CafeCardMessage.ClickedDelete({ time: undo.time }))
      .children(`Annuler : ${DRINKS[undo.kind].label} de ${undo.clock}`)
  )

const ErrorLine = <M>(h: Html.H<M>, error: string | null) =>
  error !== null && h.p.class('error').attr('role', 'alert').children(error)

// The home page's: the day's caffeine and the cut-off in one line, the usual drinks behind
// « + café », and only the warnings that ask for a change today
const CafeLine = (
  h: Html.H<CafeMessage>,
  today: CaffeineToday,
  model: { readonly open: boolean; readonly pending: boolean; readonly error: string | null },
  undo: CaffeineToday['intakes'][number] | undefined
) => {
  const night = today.short_night
  return h.div.class('card cafe').children(
    h.div.class('cafe-line-row').children(
      h.p(
        h.a.attr('href', AppRoute.Caffeine.href()).children('Café'),
        ' · ',
        h.strong(`${fmt(today.total_mg)} mg`),
        `, ${plural(today.intakes.length, 'boisson')} · ${today.cutoff_passed ? `seuil de ${today.cutoff.clock} passé` : `le dernier avant ${today.cutoff.clock}`}`
      ),
      h.button
        .attrs({ type: 'button', 'aria-expanded': model.open ? 'true' : 'false' })
        .class('secondary cafe-add')
        .on('click', CafeCardMessage.ToggledQuick())
        .children('+ café')
    ),
    model.open && QuickDrinks(h, model.pending),
    today.over_day_limit &&
      h.p.class('status bad').children(`Plus de ${DAY_LIMIT_MG} mg aujourd'hui`),
    night.kind === 'short' &&
      night.warning &&
      h.p
        .class('status wait')
        .children(
          `Nuit courte (${hours(night.sleep_h * 3600)}) et déjà ${plural(today.intakes.length, 'boisson')}`
        ),
    Undo(h, undo, model.pending),
    ErrorLine(h, model.error)
  )
}

// The day's caffeine and its quick buttons; compact (the home page): in one line (CafeLine), the
// method's note, the custom drink and the list on /cafe
const CafeCardNoDeps = Html.component({
  name: 'CafeCard',
  props: Schema.Struct({
    today: Json<CaffeineToday>(),
    compact: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({
    // The time of the intake the last tap saved: undoable while it is still today's
    last: Schema.NullOr(Schema.String),
    pending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
    // The one line's drinks unfolded
    open: Schema.Boolean,
    // The custom drink's form, as typed
    kind: Kind,
    mg: Schema.String,
    time: Schema.String,
  }),
  message: CafeCardMessage,
  // Back never brings a write in flight with it
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({
    last: null,
    pending: false,
    error: null,
    open: false,
    kind: 'custom',
    mg: '',
    time: '',
  }),
  update: ($, message) => {
    // One write at a time: a double tap never logs two cups
    const log = (input: Parameters<typeof LogCaffeine.make>[0]) =>
      $.model.pending
        ? $.model
        : $.evolve({ pending: true, error: null }).run(
            LogCaffeine.make(input).pipe(
              Command.match({
                onSuccess: (intake) => CafeCardMessage.SucceededLogCaffeine({ time: intake.time }),
                onFailure: (error) => CafeCardMessage.FailedWrite({ reason: error.message }),
              }),
              Command.afterRefetch(REFETCH_BUDGET)
            )
          )
    return CafeCardMessage.match(message, {
      SubmittedQuick: ({ kind }) => log({ kind }),
      ToggledQuick: () => $.evolve({ open: !$.model.open }),
      SelectedKind: ({ kind }) => $.evolve({ kind }),
      UpdatedMg: ({ mg }) => $.evolve({ mg }),
      UpdatedTime: ({ time }) => $.evolve({ time }),
      // An empty field is absent: the catalog's mg, now. What the browser's own checks let
      // through stops here: a call that does not encode would fail the card, not the write.
      SubmittedOther: () => {
        const mg = $.model.mg === '' ? undefined : Number($.model.mg)
        const time = $.model.time === '' ? undefined : $.model.time
        if (mg !== undefined && !isMg(mg)) {
          return $.evolve({ error: 'La caféine se compte entre 1 et 1000 mg.' })
        }
        if (time !== undefined && !isClock(time)) {
          return $.evolve({ error: "L'heure s'écrit HH:MM." })
        }
        return log({
          kind: $.model.kind,
          ...(mg === undefined ? {} : { mg }),
          ...(time === undefined ? {} : { time }),
        })
      },
      ClickedDelete: ({ time }) =>
        $.model.pending
          ? $.model
          : $.evolve({ pending: true, error: null }).run(
              DeleteCaffeine.make({ time }).pipe(
                Command.match({
                  onSuccess: () => CafeCardMessage.SucceededDeleteCaffeine(),
                  onFailure: (error) => CafeCardMessage.FailedWrite({ reason: error.message }),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
      // The one line folds its drinks back once one is logged
      SucceededLogCaffeine: ({ time }) => $.evolve({ pending: false, last: time, open: false }),
      SucceededDeleteCaffeine: () => $.evolve({ pending: false }),
      FailedWrite: ({ reason }) => $.evolve({ pending: false, error: reason }),
    })
  },
  view: (h, model) => {
    const { today } = h.props
    const undo = Option.getOrUndefined(
      Arr.findFirst(today.intakes, (intake) => intake.time === model.last)
    )
    if (h.props.compact === true) {
      return CafeLine(h, today, model, undo)
    }
    return h.div.class('card cafe').children(
      h.h2('Un café ?'),
      ShortNightNote(h, today),
      today.over_day_limit &&
        h.p.class('status bad').children(`Plus de ${DAY_LIMIT_MG} mg aujourd'hui`),
      today.strong.length > 0 &&
        h.p
          .class('status wait')
          .children(`Plus de ${DOSE_LIMIT_MG} mg d'un coup (${today.strong[0]?.clock})`),
      Cups(h, model.pending),
      h.details.class('cafe-other').children(
        h.summary('Une autre boisson'),
        h.form
          .class('stack')
          .on('submit', CafeCardMessage.SubmittedOther())
          .children(
            h.label(
              'Boisson',
              h.select
                .attr('name', 'kind')
                .value(model.kind)
                .on('change', ({ value }) => {
                  const kind = drinkOf(value)
                  return kind === undefined ? undefined : CafeCardMessage.SelectedKind({ kind })
                })
                .children(
                  Arr.map(DRINK_KINDS, (kind) =>
                    h.option
                      .key(kind)
                      .attr('value', kind)
                      .children(
                        `${DRINKS[kind].label}${DRINKS[kind].mg === null ? '' : ` (${DRINKS[kind].mg} mg)`}`
                      )
                  )
                )
            ),
            h.label(
              'Caféine en mg (vide : celle du catalogue)',
              h.input
                .attrs({
                  name: 'mg',
                  type: 'number',
                  inputmode: 'numeric',
                  min: '1',
                  max: '1000',
                  step: '1',
                })
                .value(model.mg)
                .on('input', ({ value }) => CafeCardMessage.UpdatedMg({ mg: value }))
            ),
            h.label(
              'Heure (vide : maintenant)',
              h.input
                .attrs({ name: 'time', type: 'time' })
                .value(model.time)
                .on('input', ({ value }) => CafeCardMessage.UpdatedTime({ time: value }))
            ),
            h.button
              .attr('type', 'submit')
              .class('primary')
              .disabled(model.pending)
              .children('Ajouter')
          )
      ),

      Undo(h, undo, model.pending),
      ErrorLine(h, model.error),

      h.h3.class('cafe-today').children("Aujourd'hui"),
      today.intakes.length === 0
        ? h.p.class('note').children("Rien de noté aujourd'hui.")
        : h.ul
            .class('lines cafe-list')
            .attr('aria-label', "Aujourd'hui")
            .children(
              Arr.map(today.intakes, (intake) =>
                h.li.key(intake.time).children(
                  h.span.class('cafe-clock').children(intake.clock),
                  h.span
                    .class('line-main')
                    .children(
                      `${DRINKS[intake.kind].label}${intake.note === null ? '' : ` · ${intake.note}`}`
                    ),
                  h.span.class('num').children(`${fmt(intake.mg)} mg`),
                  h.button
                    .attrs({
                      type: 'button',
                      'aria-label': `Supprimer : ${DRINKS[intake.kind].label} de ${intake.clock}`,
                    })
                    .class('icon-button')
                    .disabled(model.pending)
                    .on('click', CafeCardMessage.ClickedDelete({ time: intake.time }))
                    .children(Icon(h, 'trash-2', 18))
                )
              )
            )
    )
  },
})

export const CafeCard = CafeCardNoDeps.pipe(
  Component.provide(Layer.mergeAll(LogCaffeine.layer, DeleteCaffeine.layer))
)
