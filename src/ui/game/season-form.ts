import { Array as Arr, Equal, Layer, Schema, String as Str } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import { addDays, daysBetween } from '../../days.ts'
import { dayMonth, quoted } from '../../format.ts'
import {
  BossRefJson,
  byDates,
  MAX_BOSSES,
  MAX_FOCUS,
  nextSpan,
  seasonProblem,
  seasonsOn,
} from '../../game/season.ts'
import type { Choices, GoalChoice, Season, SeasonField, SeasonList } from '../../game/season.ts'
import { ErrorLine, held, KnownFold } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import { AppRoute, BOSSES_ID, seasonHref } from '../routes.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { bossKey } from './bosses.ts'
import { DeleteSeason, SaveSeason } from './commands.ts'
import { offeredBosses, offeredGoals } from './season-offers.ts'
import type { Offer } from './season-offers.ts'
import { lengthSaid } from './season-words.ts'

// A season's form (styles/season.css): its name, its dates and a note, the goals it puts in front, its
// tests. What is wrong is said on one line under the dates, its field taking the focus. Then the way to
// delete it, asked in place. The page takes one on from there

const typedFields = {
  name: Schema.String,
  // '' while a date is empty
  from: Schema.String,
  to: Schema.String,
  note: Schema.String,
}
const FieldJson = Schema.Literals(['name', 'from', 'to', 'note'])
const SeasonFieldJson = Schema.Literals(['name', 'from', 'to'])

// asking: whether to delete it
const StageJson = Schema.Literals(['typing', 'saving', 'asking', 'deleting'])
type Stage = typeof StageJson.Type
const isBusy = (stage: Stage) => stage === 'saving' || stage === 'deleting'
const isRemoval = (stage: Stage) => stage === 'asking' || stage === 'deleting'

const ModelJson = Schema.Struct({
  typed: Schema.Struct(typedFields),
  focus: Schema.Array(InstantSchema),
  bosses: Schema.Array(BossRefJson),
  // Whether the list of the tests is
  open: Schema.Boolean,
  stage: StageJson,
  // Said where the stage is; field: the one it is about, null for what the server refused
  error: Schema.NullOr(
    Schema.Struct({ field: Schema.NullOr(SeasonFieldJson), words: Schema.String })
  ),
  said: Schema.String,
})
type Model = typeof ModelJson.Type

const FormMessage = UiSchema.TaggedEnum({
  Typed: { field: FieldJson, value: Schema.String },
  ClickedTwelve: {},
  TickedGoal: { goal: InstantSchema },
  TickedBoss: { boss: BossRefJson },
  ToggledBosses: { open: Schema.Boolean },
  Submitted: {},
  Saved: { season: Json<Season>() },
  Failed: { reason: Schema.String },
  ClickedLeave: {},
  ClickedRemoval: {},
  GaveUpRemoval: {},
  ConfirmedRemoval: {},
  Deleted: {},
})
type H = Html.H<typeof FormMessage.Type>

// href: where one goes once it is saved
const SeasonFormEvents = UiSchema.TaggedEnum({
  Saved: { href: Schema.String },
  Deleted: {},
  Left: {},
})

// Where the focus goes: to what is wrong, to the length once it is put right, to the way back when it is
// about to go, and to what asked for that when it stays
const Field = Html.ref('Field', 'input')
const Length = Html.ref('Length', 'span')
const Keep = Html.ref('Keep', 'button')
const Remove = Html.ref('Remove', 'button')
const silent = () => Component.noop
const focusField = (field: SeasonField) => HtmlCommand.focus(Field.at(field), silent)
const focusLength = HtmlCommand.focus(Length, silent)
const focusKeep = HtmlCommand.focus(Keep, silent)
const focusRemove = HtmlCommand.focus(Remove, silent)

const TWELVE_WEEKS = 84
const NAME_ID = 'season-removal'

const toggled = <A>(list: ReadonlyArray<A>, one: A): ReadonlyArray<A> =>
  Arr.contains(list, one) ? Arr.filter(list, (other) => !Equal.equals(other, one)) : [...list, one]

const orNull = (value: string) => {
  const text = Str.trim(value)
  return text === '' ? null : text
}

interface Around {
  // null: a new one
  readonly season: Season | null
  readonly others: SeasonList
  readonly today: string
  readonly from: 'review' | null
}

// Back to its review when one came from there, else to where it now stands on its page
const hrefOf = (saved: Season, { season, others, today, from }: Around) => {
  const { id } = saved
  if (from === 'review' && saved.to < today) {
    return AppRoute.SeasonReview.href({ search: { id, said: 'changed' } })
  }
  const said = season === null ? 'created' : 'changed'
  // Read again meanwhile, the others hold it too
  const rest = Arr.filter(others, (one) => one.id !== id)
  const { head } = seasonsOn(Arr.sort([...rest, saved], byDates), today)
  return head?.id === id ? AppRoute.Progression.href({ search: { said } }) : seasonHref(id, said)
}

const SeasonInput = (
  h: H,
  props: {
    readonly field: SeasonField
    readonly label: string
    readonly attrs: Readonly<Record<string, string>>
  },
  { typed, stage, error }: Model
) => {
  const { field, label, attrs } = props
  return h.label.class('dose-field').children(
    label,
    h.input
      .ref(Field.at(field))
      .attrs({
        ...attrs,
        required: '',
        readonly: isBusy(stage) ? '' : undefined,
        'aria-invalid': error?.field === field ? 'true' : undefined,
      })
      .value(typed[field])
      .on('input', ({ value }) => FormMessage.Typed({ field, value }))
  )
}

const Info = (h: H, model: Model) => {
  const { typed, stage, error } = model
  const day = { type: 'date' }
  return h.section.class('card season-info').children(
    h.h2('Ta saison'),
    SeasonInput(
      h,
      {
        field: 'name',
        label: 'Nom',
        attrs: {
          type: 'text',
          maxlength: '120',
          autocomplete: 'off',
          placeholder: 'Par exemple, Retour au lac',
        },
      },
      model
    ),
    h.div
      .class('season-dates')
      .children(
        SeasonInput(h, { field: 'from', label: 'Début', attrs: day }, model),
        SeasonInput(h, { field: 'to', label: 'Fin', attrs: day }, model)
      ),
    h.div.class('season-span').children(
      Icon(h, 'calendar-range', 18),
      h.span.ref(Length).attr('tabindex', '-1').children(lengthSaid(typed)),
      daysBetween(typed.from, typed.to) + 1 !== TWELVE_WEEKS &&
        h.button
          .attrs({
            type: 'button',
            'aria-label': 'Régler la fin à 12 semaines du début',
            'aria-disabled': held(isBusy(stage)),
          })
          .class('link')
          .on('click', FormMessage.ClickedTwelve())
          .children('12 semaines')
    ),
    ErrorLine(h, isRemoval(stage) || error === null ? null : error.words),
    h.label
      .key('note')
      .class('dose-field')
      .children(
        'Note (facultative)',
        h.textarea
          .attrs({
            rows: '3',
            maxlength: '500',
            placeholder: 'Ce que tu veux garder en tête…',
            readonly: isBusy(stage) ? '' : undefined,
          })
          .value(typed.note)
          .on('input', ({ value }) => FormMessage.Typed({ field: 'note', value }))
      )
  )
}

const Heading = (h: H, title: string, count: string) =>
  h.div
    .class('season-heading')
    .children(
      h.h2.class('card-title').children(title),
      h.span.class('season-count').children(count)
    )

interface BoxList<Ref> {
  readonly title: string
  readonly offers: ReadonlyArray<Offer<Ref>>
  readonly chosen: ReadonlyArray<Ref>
  readonly max: number
  readonly pending: boolean
  readonly keyOf: (ref: Ref) => string
  readonly ticked: (ref: Ref) => typeof FormMessage.Type
}

// A box each; once as many as may be are chosen, the others wait
const Boxes = <Ref>(h: H, props: BoxList<Ref>) => {
  const { title, offers, chosen, max, pending, keyOf, ticked } = props
  return h.div
    .class('season-options')
    .attrs({ role: 'group', 'aria-label': title })
    .children(
      Arr.map(offers, ({ ref, name, line }) => {
        const isChosen = Arr.contains(chosen, ref)
        return h.label
          .key(keyOf(ref))
          .class('season-choice')
          .children(
            h.input
              .attrs({ type: 'checkbox', 'aria-disabled': held(pending) })
              .checked(isChosen)
              .disabled(!isChosen && chosen.length >= max)
              .on('change', ticked(ref)),
            Icon(h, 'check', 16),
            h.span.children(name, ...(line === null ? [] : [' ', h.small(line)]))
          )
      })
    )
}

const FOCUS = 'Objectifs en avant'

const GoalBoxes = (h: H, goals: ReadonlyArray<GoalChoice>, model: Model, props: Around) => {
  const { typed, focus, stage } = model
  const { season, today } = props
  const first = typed.from === '' ? today : typed.from
  const offers = offeredGoals(goals, first, Arr.union(season?.focus_goals ?? [], focus))
  const words =
    offers.length === 0
      ? `Tu peux ${season === null ? 'créer' : 'garder'} ta saison sans objectif et en ajouter un plus tard.`
      : 'Choisis jusqu’à deux objectifs pour cette saison.'
  return h.section
    .key('goals')
    .class('card season-choices')
    .children(
      offers.length === 0 ? h.h2(FOCUS) : Heading(h, FOCUS, `${focus.length} sur ${MAX_FOCUS}`),
      h.p.class('game-note').children(words),
      offers.length > 0 &&
        Boxes(h, {
          title: FOCUS,
          offers,
          chosen: focus,
          max: MAX_FOCUS,
          pending: isBusy(stage),
          keyOf: (goal) => goal,
          ticked: (goal: Instant) => FormMessage.TickedGoal({ goal }),
        })
    )
}

const BOSSES = 'Boss de la saison'

// What the parts that are on may give; null: neither is
const testWords = ({ races, milestones }: Choices) => {
  if (races === null) {
    return milestones === null
      ? null
      : {
          note: 'Tu peux choisir jusqu’à six jalons déjà datés.',
          none: 'Aucun jalon daté sur cette période.',
        }
  }
  return milestones === null
    ? {
        note: 'Tu peux choisir jusqu’à six courses.',
        none: 'Aucune course sur cette période.',
      }
    : {
        note: 'Choisis jusqu’à six courses ou jalons déjà datés.',
        none: 'Aucune course ni aucun jalon daté sur cette période.',
      }
}

const BossBoxes = (
  h: H,
  choices: Choices,
  model: Model,
  props: Around & { readonly boss: boolean }
) => {
  const words = testWords(choices)
  if (words === null) {
    return false
  }
  const { typed, bosses, open, stage } = model
  const offers = offeredBosses(choices, typed, Arr.union(props.season?.bosses ?? [], bosses))
  const picked = Arr.filter(offers, ({ ref }) => Arr.contains(bosses, ref))
  return h.section
    .key('bosses')
    .class('card season-choices')
    .children(
      Heading(h, BOSSES, `${bosses.length} sur ${MAX_BOSSES}`),
      h.p.class('game-note').children(words.note),
      KnownFold(
        h,
        {
          icon: null,
          words: 'Choisir les boss',
          id: BOSSES_ID,
          asked: props.boss,
          open,
          toggled: (isOpen) => FormMessage.ToggledBosses({ open: isOpen }),
        },
        [
          offers.length === 0
            ? h.p
                .class('dose-text')
                .children(`${words.none} Tu peux enregistrer la saison sans boss.`)
            : Boxes(h, {
                title: BOSSES,
                offers,
                chosen: bosses,
                max: MAX_BOSSES,
                pending: isBusy(stage),
                keyOf: bossKey,
                ticked: (boss) => FormMessage.TickedBoss({ boss }),
              }),
        ]
      ),
      ...Arr.map(open ? [] : picked, ({ ref, name, day, line }) =>
        h.div
          .key(bossKey(ref))
          .class('season-picked')
          .children(h.span(name), ' ', h.small(day === null ? line : dayMonth(day)))
      )
    )
}

// Deleting it: its button, then the question in its place
const Removal = (h: H, season: Season, { stage, error }: Model) =>
  isRemoval(stage)
    ? h.section
        .key('removal')
        .class('card season-kill')
        .attrs({ role: 'group', 'aria-labelledby': NAME_ID })
        .children(
          h.h2.attr('id', NAME_ID).children(`Supprimer ${quoted(season.name)} ?`),
          h.p
            .class('dose-text')
            .children(
              'La saison, sa note et son éventuel bilan seront effacés. Tes objectifs, tes courses et tes séances resteront disponibles.'
            ),
          ErrorLine(h, error?.words ?? null),
          h.div.class('season-actions').children(
            h.button
              .ref(Keep)
              .attrs({ type: 'button', 'aria-disabled': held(stage === 'deleting') })
              .class('secondary small')
              .on('click', FormMessage.GaveUpRemoval())
              .children('Annuler'),
            h.button
              .attrs({ type: 'button', 'aria-disabled': held(stage === 'deleting') })
              .class('link season-remove')
              .on('click', FormMessage.ConfirmedRemoval())
              .children(Icon(h, 'trash-2', 18), 'Supprimer la saison')
          )
        )
    : h.div
        .key('remove')
        .class('season-kill')
        .children(
          h.button
            .ref(Remove)
            .attrs({ type: 'button', 'aria-disabled': held(stage === 'saving') })
            .class('link season-remove')
            .on('click', FormMessage.ClickedRemoval())
            .children(Icon(h, 'trash-2', 18), 'Supprimer la saison')
        )

const SeasonFormNoDeps = Html.component({
  name: 'SeasonForm',
  props: Schema.Struct({
    season: Json<Season | null>(),
    others: Json<SeasonList>(),
    choices: Json<Choices>(),
    today: Schema.String,
    // Whether the address leads to its tests, their list open
    boss: Schema.Boolean,
    from: Schema.NullOr(Schema.Literal('review')),
  }),
  model: ModelJson,
  message: FormMessage,
  events: SeasonFormEvents,
  // Back brings what was typed, ready to be sent again
  restore: (model) =>
    UiStruct.evolve(model, { stage: isRemoval(model.stage) ? 'asking' : 'typing', said: '' }),
}).make({
  init: ($) => {
    const { season, others, today, boss } = $.props
    const { from, to } = season ?? nextSpan(others, today)
    return {
      typed: { name: season?.name ?? '', from, to, note: season?.note ?? '' },
      focus: season?.focus_goals ?? [],
      bosses: season?.bosses ?? [],
      open: boss,
      stage: 'typing' as const,
      error: null,
      said: '',
    }
  },
  update: ($, message) => {
    const { season, others } = $.props
    const { typed, focus, bosses, stage } = $.model
    const failed = (error: { readonly _tag: string; readonly message: string }) =>
      FormMessage.Failed({ reason: failureOf(error) })
    const wrong = (field: SeasonField, words: string) =>
      $.evolve({ stage: 'typing', error: { field, words }, said: '' }).run(focusField(field))
    // While a call is under way, only what it answers changes the form
    if (isBusy(stage) && !Arr.contains(['Saved', 'Failed', 'Deleted'], message._tag)) {
      return $.model
    }
    return FormMessage.match(message, {
      Typed: ({ field, value }) =>
        $.evolve({ typed: { ...typed, [field]: value }, error: null, said: '' }),
      ClickedTwelve: () =>
        typed.from === ''
          ? wrong('from', 'Indique le début de la saison.')
          : $.evolve({
              typed: { ...typed, to: addDays(typed.from, TWELVE_WEEKS - 1) },
              error: null,
              said: '',
            }).run(focusLength),
      TickedGoal: ({ goal }) => {
        const chosen = toggled(focus, goal)
        return $.evolve({
          focus: chosen,
          said: `Objectifs sélectionnés, ${chosen.length} sur ${MAX_FOCUS}.`,
        })
      },
      TickedBoss: ({ boss }) => {
        const chosen = toggled(bosses, boss)
        return $.evolve({
          bosses: chosen,
          said: `Boss sélectionnés, ${chosen.length} sur ${MAX_BOSSES}.`,
        })
      },
      ToggledBosses: ({ open }) => $.evolve({ open }),
      Submitted: () => {
        const problem = seasonProblem(typed, others)
        return problem === null
          ? $.evolve({ stage: 'saving', error: null, said: '' }).run(
              SaveSeason.make({
                id: season?.id ?? null,
                season: {
                  name: Str.trim(typed.name),
                  from: typed.from,
                  to: typed.to,
                  focus_goals: focus,
                  bosses,
                  note: orNull(typed.note),
                },
              }).pipe(
                Command.match({
                  onSuccess: (saved) => FormMessage.Saved({ season: saved }),
                  onFailure: failed,
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            )
          : wrong(problem.field, problem.words)
      },
      Saved: (answer) => $.emit(SeasonFormEvents.Saved({ href: hrefOf(answer.season, $.props) })),
      Failed: ({ reason }) =>
        $.evolve({
          stage: isRemoval(stage) ? 'asking' : 'typing',
          error: { field: null, words: reason },
        }),
      ClickedLeave: () => $.emit(SeasonFormEvents.Left()),
      ClickedRemoval: () => $.evolve({ stage: 'asking', error: null, said: '' }).run(focusKeep),
      GaveUpRemoval: () => $.evolve({ stage: 'typing', error: null }).run(focusRemove),
      ConfirmedRemoval: () =>
        season === null
          ? $.model
          : $.evolve({ stage: 'deleting', error: null }).run(
              // Not after the read again: the page leaves at once
              DeleteSeason.make({ id: season.id }).pipe(
                Command.match({ onSuccess: () => FormMessage.Deleted(), onFailure: failed })
              )
            ),
      Deleted: () => $.emit(SeasonFormEvents.Deleted()),
    })
  },
  view: (h, model) => {
    const { season, choices } = h.props
    const { stage, said } = model
    return h.form
      .class('season-form')
      .attr('novalidate', '')
      .on('submit', FormMessage.Submitted())
      .children(
        h.p.key('said').class('sr-only').attr('role', 'status').children(said),
        Info(h, model),
        h.div
          .class('season-col')
          .children(
            choices.goals !== null && GoalBoxes(h, choices.goals, model, h.props),
            BossBoxes(h, choices, model, h.props)
          ),
        h.div.class('season-actions').children(
          h.button
            .attrs({ type: 'submit', 'aria-disabled': held(isBusy(stage)) })
            .class('primary small')
            .children(season === null ? 'Créer la saison' : 'Enregistrer'),
          h.button
            .attrs({ type: 'button', 'aria-disabled': held(isBusy(stage)) })
            .class('link')
            .on('click', FormMessage.ClickedLeave())
            .children('Annuler')
        ),
        season !== null && Removal(h, season, model)
      )
  },
})

export const SeasonForm = SeasonFormNoDeps.pipe(
  Component.provide(Layer.mergeAll(SaveSeason.layer, DeleteSeason.layer))
)
