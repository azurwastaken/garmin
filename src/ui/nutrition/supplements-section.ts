import { Array as Arr, Effect, Option, Schema, String as Str } from 'effect'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { fmt, nearDay, plural, shortDate, unbroken, withYear } from '../../format.ts'
import type { Moment, NutrientTotal, SupplementDay } from '../../nutrition/supplements.ts'
import { Device } from '../strength/device.ts'

// Today's supplements by moment, each to tick once taken (kept in this browser, for today only),
// their rhythm, a nutrient over its limit beside them; and, folded, every nutrient's daily average
// against its upper limit

const MOMENT_LABEL: Record<Moment, string> = {
  breakfast: 'Petit-déjeuner',
  lunch: 'Déjeuner',
  dinner: 'Dîner',
  bedtime: 'Coucher',
  run: 'Avec la sortie',
}

const NUTRIENT_LABEL: Record<string, string> = {
  magnesium: 'Magnésium',
  vitamin_d: 'Vitamine D',
  vitamin_k2: 'Vitamine K2',
  vitamin_b6: 'Vitamine B6',
  zinc: 'Zinc',
  taurine: 'Taurine',
  ashwagandha: 'Ashwagandha',
  withanolides: 'Withanolides',
  iron: 'Fer',
  epa: 'EPA',
  dha: 'DHA',
}

// A nutrient's French name, or its slug in words
const nutrientName = (slug: string) => NUTRIENT_LABEL[slug] ?? Str.replaceAll(slug, '_', ' ')

// A supplement's rhythm when it is not a daily dose already listed by moment; null for those
const rhythmLine = (item: SupplementDay['items'][number], today: string): string | null => {
  const { schedule, every_days: every } = item
  const each = every > 1 ? `tous les ${every} jours` : 'tous les jours'
  // « demain », « le 2 janvier 2027 »
  const said = (day: string) => nearDay(day, today) ?? `le ${withYear(shortDate, day, today)}`
  const next = (day: string | null) =>
    day === null ? 'plus de prise avant l’arrêt' : `prochaine ${said(day)}`
  switch (schedule.kind) {
    case 'upcoming': {
      return `commence ${said(schedule.next)}, puis ${each}`
    }
    case 'off': {
      return `pas aujourd’hui, ${each}, ${next(schedule.next)}`
    }
    case 'dose': {
      return every > 1 ? `à prendre aujourd’hui, ${each}, ${next(schedule.next)}` : null
    }
  }
}

const SCOPE_LABEL = { supplements: 'compléments seuls', total: 'aliments compris' } as const

const amount = (value: number, unit: string, digits = 0) => `${fmt(value, digits)}\u00A0${unit}`

// What this browser keeps: the intakes ticked, and the day they belong to
const STORE = 'health/supplements'
const Kept = Schema.fromJsonString(
  Schema.Struct({ day: Schema.String, ticked: Schema.Array(Schema.String) })
)
const decodeKept = Schema.decodeUnknownOption(Kept)
const encodeKept = Schema.encodeOption(Kept)

// The intakes ticked today, from what this browser kept: another day's ticks count for nothing
const tickedOf = (stored: string | null, today: string): ReadonlyArray<string> =>
  Option.match(stored === null ? Option.none() : decodeKept(stored), {
    onNone: () => [],
    onSome: (kept) => (kept.day === today ? kept.ticked : []),
  })

// A moment's intakes, each its key: by name, and a second of one name counted (« dinner Fer 2 »)
const intakeKeys = (moment: Moment, take: ReadonlyArray<{ readonly name: string }>) =>
  Arr.map(take, ({ name }, index) => {
    const before = Arr.filter(Arr.take(take, index), (one) => one.name === name).length
    return before === 0 ? `${moment} ${name}` : `${moment} ${name} ${before + 1}`
  })

const RestoreTicks = Command.make(
  'RestoreTicks',
  {},
  Effect.fnUntraced(function* () {
    const device = yield* Device
    return SupplementsTodayMessage.CompletedRestoreTicks({ stored: yield* device.read(STORE) })
  })
)

const KeepTicks = Command.make(
  'KeepTicks',
  { args: { day: Schema.String, ticked: Schema.Array(Schema.String) } },
  Effect.fnUntraced(function* ({ day, ticked }) {
    const device = yield* Device
    yield* device.write(STORE, Option.getOrNull(encodeKept({ day, ticked })))
    return Component.noop
  })
)

const SupplementsTodayMessage = UiSchema.TaggedEnum({
  CompletedRestoreTicks: { stored: Schema.NullOr(Schema.String) },
  ClickedTick: { key: Schema.String },
})

// A nutrient over its limit, said beside the supplements that bring it
const OverLine = <M>(
  h: Html.H<M>,
  total: Extract<NutrientTotal, { readonly status: 'over' | 'under' }>
) =>
  h.p
    .key(`over ${total.nutrient}`)
    .class('tip')
    .children(
      h.span(
        h.b(nutrientName(total.nutrient)),
        `, ${amount(total.per_day, total.unit, 2)} par jour. C’est au-dessus des ${amount(total.limit.amount, total.limit.unit)} (${total.limit.source}), et le risque est ${total.limit.risk}.`
      )
    )

export const SupplementsToday = Html.component({
  name: 'SupplementsToday',
  props: Schema.Struct({ day: Json<SupplementDay>() }),
  model: Schema.Struct({ ticked: Schema.Array(Schema.String) }),
  message: SupplementsTodayMessage,
  restore: false,
}).make({
  init: ($) => $.set({ ticked: [] }).run(RestoreTicks.make()),
  update: ($, message) =>
    SupplementsTodayMessage.match(message, {
      CompletedRestoreTicks: ({ stored }) =>
        $.evolve({ ticked: tickedOf(stored, $.props.day.today) }),
      ClickedTick: ({ key }) => {
        const ticked = $.model.ticked.includes(key)
          ? Arr.filter($.model.ticked, (one) => one !== key)
          : Arr.union($.model.ticked, [key])
        return $.evolve({ ticked }).run(KeepTicks.make({ day: $.props.day.today, ticked }))
      },
    }),
  view: (h, model) => {
    const { day } = h.props
    // Keyed by position: two entries may share a name (a product paused, then resumed)
    const rhythms = Arr.flatMap(day.items, (item, index) => {
      const line = rhythmLine(item, day.today)
      return line === null ? [] : [{ key: index, name: item.name, line }]
    })
    const keys = Arr.flatMap(day.moments, ({ moment, take }) => intakeKeys(moment, take))
    const done = Arr.filter(keys, (key) => model.ticked.includes(key)).length
    return h.section.class('card supp-today').children(
      h.div.class('supp-head').children(
        h.h2.class('card-title').children('À prendre aujourd’hui'),
        // Said again at each tick, to who listens too
        keys.length > 0 &&
          h.span
            .class('muted')
            .attr('role', 'status')
            .children(done === keys.length ? 'Tout est pris' : `${done} sur ${keys.length}`)
      ),
      day.items.length === 0 &&
        h.p
          .class('note supp-none')
          .children('Aucun complément enregistré. Demande à Claude d’en ajouter un.'),
      day.items.length > 0 &&
        day.moments.length === 0 &&
        h.p.class('note').children('Rien à prendre aujourd’hui.'),
      Arr.map(day.moments, ({ moment, take }) =>
        h.div
          .key(moment)
          .class('supp-moment')
          .children(
            h.h3(MOMENT_LABEL[moment]),
            h.ul.class('lines').children(
              Arr.map(Arr.zip(take, intakeKeys(moment, take)), ([intake, key]) =>
                // The whole row taps: a label clicks the round box it holds
                h.li.key(key).children(
                  h.label.class('supp-take').children(
                    h.button
                      .attrs({
                        type: 'button',
                        'aria-pressed': `${model.ticked.includes(key)}`,
                        'aria-label': `Pris : ${intake.name}, ${intake.brand}, ${plural(intake.units, intake.unit_name)}`,
                      })
                      .class('tick')
                      .on('click', SupplementsTodayMessage.ClickedTick({ key })),
                    h.span
                      .class('line-main')
                      .children(intake.name, h.small.class('muted').children(intake.brand)),
                    h.span.class('num').children(plural(intake.units, intake.unit_name))
                  )
                )
              )
            )
          )
      ),
      Arr.map(rhythms, ({ key, name, line }) =>
        h.p
          .key(`rhythm ${key}`)
          .class('note')
          .children(h.b(name), unbroken(`, ${line}.`))
      ),
      Arr.flatMap(day.totals.nutrients, (total) =>
        total.status === 'over' ? [OverLine(h, total)] : []
      )
    )
  },
})

// The limit cell: the status as words, never as a colour alone
const LimitCell = <M>(h: Html.H<M>, total: NutrientTotal) =>
  total.status === 'no-limit'
    ? h.span.class('muted').children('pas de limite')
    : [
        h.span
          .class('status', total.status === 'over' ? 'bad' : 'good')
          .children(total.status === 'over' ? 'Au-dessus' : 'Sous la limite'),
        ' ',
        h.span
          .class('muted')
          .children(
            `${amount(total.limit.amount, total.limit.unit)}, ${SCOPE_LABEL[total.limit.scope]}`
          ),
      ]

// Every nutrient of the supplements a day, on average, against its upper limit; folded
export const NutrientsFold = <M>(h: Html.H<M>, day: SupplementDay) => {
  const { from, nutrients } = day.totals
  const cautions = Arr.filter(nutrients, (total) => total.caution !== null)
  return (
    nutrients.length > 0 &&
    h.details.class('supp-nutrients').children(
      h.summary('Les nutriments, par jour en moyenne'),
      h.p
        .class('sub')
        .children(
          from > day.today
            ? unbroken(
                `À partir du ${withYear(shortDate, from, day.today)}, quand tous les compléments auront commencé.`
              )
            : 'Les compléments en cours.'
        ),
      h.div
        .class('table-wrap')
        .children(
          h.table(
            h.thead(
              h.tr(h.th('Nutriment'), h.th.class('num').children('Par jour'), h.th('Limite haute'))
            ),
            h.tbody(
              Arr.map(nutrients, (total) =>
                h.tr
                  .key(total.nutrient)
                  .children(
                    h.td(nutrientName(total.nutrient)),
                    h.td.class('num').children(amount(total.per_day, total.unit, 2)),
                    h.td(LimitCell(h, total))
                  )
              )
            )
          )
        ),
      Arr.map(cautions, (total) =>
        h.p
          .key(`caution ${total.nutrient}`)
          .class('note')
          .children(h.b(nutrientName(total.nutrient)), unbroken(`. ${total.caution}`))
      ),
      h.p
        .class('note muted')
        .children(
          'Limites hautes de l’EFSA pour un adulte. « Aliments compris » veut dire que la limite vaut pour tout ce que tu manges, les compléments n’en sont qu’une part.'
        )
    )
  )
}
