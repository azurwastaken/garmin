import { Array as Arr, Layer, Option, Result, Schema, String as Str, pipe } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import type { Goal, Milestone, MilestoneChange } from '../../goals/goal.ts'
import type { GoalView } from '../../goals/plans.ts'
import { further } from '../game/parts.ts'
import { Icon } from '../kit/icons.ts'
import { AppRoute, milestonesId } from '../routes.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { markDate, marksSaid, marksWords, paceWords } from './coach-words.ts'
import { EditGoal, SetMilestone } from './commands.ts'
import { DayDot } from './day-dot.ts'
import { ErrorLine, Fold, held, KnownFold } from './parts.ts'

// Where a goal leads, one line of its card (styles/coach.css): what its pace comes to, the next thing
// to do, and the first results on the way. Ticking one, changing it and taking it away are three
// controls apart; one thing is written at a time, in its own place.

type Aimed = Pick<GoalView, 'by' | 'id' | 'measure' | 'milestones' | 'next_step' | 'pace'>

// A milestone as typed; by '': without a date
const typedFields = { text: Schema.String, by: Schema.String }
// was: as its form opened, so that a field left alone is not sent
const heldFields = { milestone: InstantSchema, was: Schema.Struct(typedFields), ...typedFields }

// What is being written; a milestone about to go keeps what was typed of it, for « Annuler »
const EditJson = UiSchema.TaggedEnum({
  Step: { text: Schema.String },
  Addition: typedFields,
  Change: heldFields,
  Removal: heldFields,
})
type Edit = typeof EditJson.Type
type MarkEdit = Extract<Edit, { readonly _tag: 'Addition' | 'Change' }>
type HeldEdit = Extract<Edit, { readonly _tag: 'Change' | 'Removal' }>

// From its form to the question of taking it away, and back
const removalOf = ({ milestone, was, text, by }: HeldEdit) =>
  EditJson.Removal({ milestone, was, text, by })
const changeOf = ({ milestone, was, text, by }: HeldEdit) =>
  EditJson.Change({ milestone, was, text, by })

// Under way: what is being written, or a milestone ticked, shown so at once
const WriteJson = UiSchema.TaggedEnum({
  Edit: {},
  Tick: { milestone: InstantSchema, done: Schema.Boolean },
})

// Where a failure is said
const PlaceJson = Schema.Literals(['edit', 'list'])

const PathMessage = UiSchema.TaggedEnum({
  Toggled: { open: Schema.Boolean },
  Opened: { edit: EditJson },
  Typed: { edit: EditJson },
  Closed: {},
  Submitted: {},
  SavedStep: {},
  // focus: the milestone whose pencil takes it; null: the button that adds one
  SavedMilestone: { said: Schema.String, focus: Schema.NullOr(InstantSchema) },
  ClickedMark: { milestone: InstantSchema, done: Schema.Boolean },
  SavedTick: { said: Schema.String },
  FailedWrite: { at: PlaceJson, reason: Schema.String },
})
type H = Html.H<typeof PathMessage.Type>

// Where the focus goes: a form's field as it opens, or the way back when something is about to go;
// what opened it as it closes
const Field = Html.ref('Field', 'input')
const Keep = Html.ref('Keep', 'button')
const StepPencil = Html.ref('StepPencil', 'button')
const Pencil = Html.ref('Pencil', 'button')
const Add = Html.ref('Add', 'button')
const silent = () => Component.noop
const focusField = HtmlCommand.focus(Field, silent)
const focusKeep = HtmlCommand.focus(Keep, silent)
const focusStep = HtmlCommand.focus(StepPencil, silent)
const focusMilestone = (id: Instant | null) =>
  HtmlCommand.focus(id === null ? Add : Pencil.at(id), silent)

const NO_TEXT = 'Indique le jalon à atteindre.'

// What was typed, null when nothing was
export const orNull = (value: string) => {
  const text = Str.trim(value)
  return text === '' ? null : text
}

const milestoneTyped = ({ text, by }: Pick<MarkEdit, 'by' | 'text'>) => {
  const said = orNull(text)
  return said === null ? Result.fail(NO_TEXT) : Result.succeed({ text: said, by: orNull(by) })
}

// The edit under way, unless its milestone went from elsewhere meanwhile
const standing = (edit: Edit | null, milestones: ReadonlyArray<Milestone>): Edit | null =>
  edit === null || !('milestone' in edit) || Arr.some(milestones, ({ id }) => id === edit.milestone)
    ? edit
    : null

const addedTo = (before: ReadonlyArray<Milestone>, after: ReadonlyArray<Milestone>) =>
  pipe(
    after,
    Arr.findFirst(({ id }) => !Arr.some(before, (one) => one.id === id)),
    Option.match({ onNone: () => null, onSome: ({ id }) => id })
  )

// Once one is gone, the one that takes its place, else the last one left
const besides = (milestones: ReadonlyArray<Milestone>, gone: Instant) => {
  const [before, after] = Arr.span(milestones, ({ id }) => id !== gone)
  return pipe(
    Arr.get(after, 1),
    Option.orElse(() => Arr.last(before)),
    Option.match({ onNone: () => null, onSome: ({ id }) => id })
  )
}

interface Writing {
  readonly pending: boolean
  readonly error: string | null
}

const PencilButton = (
  h: H,
  props: { readonly ref: typeof StepPencil; readonly label: string; readonly edit: Edit }
) =>
  h.button
    .ref(props.ref)
    .attrs({ type: 'button', 'aria-label': props.label })
    .class('icon-button')
    .on('click', PathMessage.Opened({ edit: props.edit }))
    .children(Icon(h, 'pencil', 18))

const TextField = (
  h: H,
  field: {
    readonly label: string
    readonly example?: string
    readonly value: string
    readonly changed: (text: string) => Edit
  },
  { pending, error }: Writing
) =>
  h.label.class('dose-field').children(
    field.label,
    h.input
      .ref(Field)
      .attrs({
        type: 'text',
        maxlength: '200',
        autocomplete: 'off',
        placeholder: field.example,
        readonly: pending ? '' : undefined,
        'aria-invalid': error === NO_TEXT ? 'true' : undefined,
      })
      .value(field.value)
      .on('input', ({ value }) => PathMessage.Typed({ edit: field.changed(value) }))
  )

// What ends what is being written: its own button, then the way back
const EditButtons = (h: H, words: string, { pending }: Writing) => [
  h.button
    .attrs({ type: 'submit', 'aria-disabled': held(pending) })
    .class('primary')
    .children(words),
  h.button
    .attrs({ type: 'button', 'aria-disabled': held(pending) })
    .class('link')
    .on('click', PathMessage.Closed())
    .children('Annuler'),
]

const StepForm = (h: H, text: string, writing: Writing) =>
  h.form
    .key('step form')
    .class('coach-next')
    .on('submit', PathMessage.Submitted())
    .children(
      TextField(
        h,
        {
          label: 'Prochaine étape',
          value: text,
          changed: (value) => EditJson.Step({ text: value }),
        },
        writing
      ),
      ErrorLine(h, writing.error),
      h.div.class('coach-actions').children(EditButtons(h, 'Enregistrer', writing))
    )

const StepLine = (h: H, step: string | null, isFree: boolean) =>
  h.div
    .key('step')
    .class('coach-upcoming')
    .children(
      h.div.children(
        h.p.class('dose-text').children('Prochaine étape'),
        step === null
          ? h.p.children('Note la première chose à faire la prochaine fois.')
          : h.strong(step)
      ),
      isFree &&
        PencilButton(h, {
          ref: StepPencil,
          label: 'Modifier la prochaine étape',
          edit: EditJson.Step({ text: step ?? '' }),
        })
    )

const MilestoneForm = (h: H, edit: MarkEdit, writing: Writing) =>
  h.form
    .key('form')
    .class('coach-mark-edit')
    .on('submit', PathMessage.Submitted())
    .children(
      h.h4(edit._tag === 'Addition' ? 'Ajouter un jalon' : 'Modifier le jalon'),
      h.div.class('coach-mark-fields').children(
        TextField(
          h,
          {
            label: 'Jalon',
            example: 'Par exemple, finir un chapitre',
            value: edit.text,
            changed: (text) => ({ ...edit, text }),
          },
          writing
        ),
        h.label.class('dose-field').children(
          'Date (facultative)',
          h.input
            .attrs({ type: 'date', readonly: writing.pending ? '' : undefined })
            .value(edit.by)
            .on('input', ({ value }) => PathMessage.Typed({ edit: { ...edit, by: value } }))
        )
      ),
      ErrorLine(h, writing.error),
      h.div.class('coach-actions').children(
        EditButtons(h, edit._tag === 'Addition' ? 'Ajouter' : 'Enregistrer', writing),
        edit._tag === 'Change' &&
          h.button
            .attrs({
              type: 'button',
              'aria-label': 'Supprimer ce jalon',
              'aria-disabled': held(writing.pending),
            })
            .class('icon-button')
            .on('click', PathMessage.Opened({ edit: removalOf(edit) }))
            .children(Icon(h, 'trash-2', 18))
      )
    )

const REMOVED = 'Supprimer ce jalon ?'

const Removal = (h: H, text: string, { pending, error }: Writing) =>
  h.div
    .key('removal')
    .class('coach-mark-edit')
    .attrs({ role: 'group', 'aria-label': REMOVED })
    .children(
      h.h4(REMOVED),
      h.p.class('dose-text').children(`«\u00A0${text}\u00A0» sera retiré de ton objectif.`),
      ErrorLine(h, error),
      h.div.class('coach-actions').children(
        h.button
          .ref(Keep)
          .attrs({ type: 'button', 'aria-disabled': held(pending) })
          .class('secondary')
          .on('click', PathMessage.Closed())
          .children('Annuler'),
        h.button
          .attrs({ type: 'button', 'aria-disabled': held(pending) })
          .class('link coach-remove')
          .on('click', PathMessage.Submitted())
          .children(Icon(h, 'trash-2', 18), 'Supprimer')
      )
    )

const MilestoneLine = (
  h: H,
  { id, text, by }: Milestone,
  props: {
    readonly today: string
    readonly done: boolean
    readonly pending: boolean
    readonly isFree: boolean
  }
) =>
  h.div
    .key('line')
    .class('coach-mark-line')
    .children(
      h.button
        .attrs({
          type: 'button',
          'aria-pressed': `${props.done}`,
          'aria-disabled': held(props.pending),
        })
        .on('click', PathMessage.ClickedMark({ milestone: id, done: !props.done }))
        .children(
          DayDot(h, props.done ? 'kept' : 'open'),
          h.span(text),
          by !== null &&
            h.small(' ', h.time.attr('datetime', by).children(markDate(by, props.today)))
        ),
      props.isFree &&
        PencilButton(h, {
          ref: Pencil.at(id),
          label: `Modifier le jalon « ${text} »`,
          edit: EditJson.Change({
            milestone: id,
            was: { text, by: by ?? '' },
            text,
            by: by ?? '',
          }),
        })
    )

const PathNoDeps = Html.component({
  name: 'Path',
  props: Schema.Struct({
    goal: Json<Aimed>(),
    today: Schema.String,
    // Whether the address asked for its milestones: open at first
    asked: Schema.Boolean,
    // Whether the levels are on, to lead to them
    progression: Schema.Boolean,
  }),
  model: Schema.Struct({
    open: Schema.Boolean,
    edit: Schema.NullOr(EditJson),
    pending: Schema.NullOr(WriteJson),
    error: Schema.NullOr(Schema.Struct({ at: PlaceJson, message: Schema.String })),
    said: Schema.String,
  }),
  message: PathMessage,
  restore: (model) => UiStruct.evolve(model, { pending: null, said: '' }),
}).make({
  init: ($) => ({ open: $.props.asked, edit: null, pending: null, error: null, said: '' }),
  update: ($, message) => {
    const { today } = $.props
    const { id, milestones } = $.props.goal
    const { pending } = $.model
    const edit = standing($.model.edit, milestones)
    const failed =
      (at: typeof PlaceJson.Type) => (error: { readonly _tag: string; readonly message: string }) =>
        PathMessage.FailedWrite({ at, reason: failureOf(error) })
    const sending = $.evolve({ pending: WriteJson.Edit(), error: null, said: '' })
    const writeMilestone = (
      change: MilestoneChange,
      said: string,
      focusOf: (saved: Goal) => Instant | null
    ) =>
      sending.run(
        SetMilestone.make({ id, change }).pipe(
          Command.match({
            onSuccess: (saved) =>
              PathMessage.SavedMilestone({
                said: `${said} ${marksSaid(saved.milestones ?? [])}`,
                focus: focusOf(saved),
              }),
            onFailure: failed('edit'),
          }),
          Command.afterRefetch(REFETCH_BUDGET)
        )
      )
    const lacking = (text: string) =>
      $.evolve({ error: { at: 'edit', message: text } }).run(focusField)
    return PathMessage.match(message, {
      Toggled: ({ open }) => $.evolve({ open }),
      Opened: (opened) =>
        pending?._tag === 'Edit'
          ? $.model
          : $.evolve({ edit: opened.edit, error: null, said: '' }).run(
              opened.edit._tag === 'Removal' ? focusKeep : focusField
            ),
      Typed: (changed) => $.evolve({ edit: changed.edit }),
      Closed: () => {
        if (pending !== null || edit === null) {
          return $.model
        }
        const closed = $.evolve({ edit: null, error: null })
        return EditJson.match(edit, {
          Step: () => closed.run(focusStep),
          Addition: () => closed.run(focusMilestone(null)),
          Change: ({ milestone }) => closed.run(focusMilestone(milestone)),
          // Back to what was typed of it
          Removal: (kept) => $.evolve({ edit: changeOf(kept), error: null }).run(focusField),
        })
      },
      Submitted: () => {
        if (pending !== null || edit === null) {
          return $.model
        }
        return EditJson.match(edit, {
          Step: ({ text }) =>
            sending.run(
              EditGoal.make({ id, next_step: orNull(text) }).pipe(
                Command.match({
                  onSuccess: () => PathMessage.SavedStep(),
                  onFailure: failed('edit'),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
          Addition: (added) =>
            Result.match(milestoneTyped(added), {
              onFailure: lacking,
              onSuccess: (to) =>
                writeMilestone(
                  { milestone: null, to: { ...to, done: null } },
                  'Jalon ajouté.',
                  (saved) => addedTo(milestones, saved.milestones ?? [])
                ),
            }),
          Change: (changed) =>
            Result.match(milestoneTyped(changed), {
              onFailure: lacking,
              onSuccess: ({ text, by }) =>
                writeMilestone(
                  {
                    milestone: changed.milestone,
                    to: {
                      ...(changed.text === changed.was.text ? {} : { text }),
                      ...(changed.by === changed.was.by ? {} : { by }),
                    },
                  },
                  'Jalon modifié.',
                  () => changed.milestone
                ),
            }),
          Removal: ({ milestone }) =>
            writeMilestone({ milestone, to: null }, 'Jalon supprimé.', () =>
              besides(milestones, milestone)
            ),
        })
      },
      SavedStep: () =>
        $.evolve({ edit: null, pending: null, said: 'Prochaine étape enregistrée.' }).run(
          focusStep
        ),
      SavedMilestone: ({ said, focus }) =>
        $.evolve({ edit: null, pending: null, said }).run(focusMilestone(focus)),
      ClickedMark: ({ milestone, done }) =>
        pending === null
          ? $.evolve({
              pending: WriteJson.Tick({ milestone, done }),
              error: null,
              said: '',
            }).run(
              SetMilestone.make({
                id,
                change: { milestone, to: { done: done ? today : null } },
              }).pipe(
                Command.match({
                  onSuccess: (saved) =>
                    PathMessage.SavedTick({ said: marksSaid(saved.milestones ?? []) }),
                  onFailure: failed('list'),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            )
          : $.model,
      SavedTick: ({ said }) => $.evolve({ pending: null, said }),
      FailedWrite: ({ at, reason }) => $.evolve({ pending: null, error: { at, message: reason } }),
    })
  },
  view: (h, model) => {
    const { goal, today, progression } = h.props
    const { milestones } = goal
    const { pending, error } = model
    const edit = standing(model.edit, milestones)
    const isFree = edit === null
    const errorAt = (at: typeof PlaceJson.Type) => (error?.at === at ? error.message : null)
    const writing: Writing = { pending: pending !== null, error: errorAt('edit') }
    const pace = paceWords(goal, today)
    const milestoneParts = (milestone: Milestone) => {
      const { id, text, done } = milestone
      if (edit?._tag === 'Change' && edit.milestone === id) {
        return MilestoneForm(h, edit, writing)
      }
      if (edit?._tag === 'Removal' && edit.milestone === id) {
        return Removal(h, text, writing)
      }
      const ticked = pending?._tag === 'Tick' && pending.milestone === id ? pending.done : null
      return MilestoneLine(h, milestone, {
        today,
        done: ticked ?? done !== null,
        pending: pending !== null,
        isFree,
      })
    }
    return KnownFold(
      h,
      {
        icon: 'flag',
        words: 'Jalons et prochaine étape',
        id: milestonesId(goal.id),
        asked: h.props.asked,
        open: model.open,
        toggled: (open) => PathMessage.Toggled({ open }),
      },
      [
        pace !== null &&
          h.p
            .key('pace')
            .class('coach-pace')
            .children('À ce rythme, ', h.strong(pace.figure), ' ', pace.rest),
        edit?._tag === 'Step'
          ? StepForm(h, edit.text, writing)
          : StepLine(h, goal.next_step, isFree),
        h.div
          .key('head')
          .class('coach-foot')
          .children(h.h3('Jalons'), ' ', milestones.length > 0 && h.b(marksWords(milestones))),
        milestones.length > 0 &&
          h.ol
            .key('list')
            .class('coach-marks')
            .children(
              Arr.map(milestones, (milestone) =>
                h.li.key(milestone.id).children(milestoneParts(milestone))
              )
            ),
        milestones.length === 0 &&
          isFree &&
          h.p
            .key('none')
            .class('dose-text')
            .children('Tu n’as pas encore de jalon. Quel premier résultat aimerais-tu atteindre ?'),
        // A change refused because its milestone is gone has no form left to say it in
        ErrorLine(h, errorAt('list') ?? (isFree ? errorAt('edit') : null)),
        edit?._tag === 'Addition' && MilestoneForm(h, edit, writing),
        isFree &&
          h.div
            .key('add')
            .class('coach-actions')
            .children(
              h.button
                .ref(Add)
                .attr('type', 'button')
                .class(milestones.length === 0 ? 'primary' : 'secondary')
                .on('click', PathMessage.Opened({ edit: EditJson.Addition({ text: '', by: '' }) }))
                .children(
                  Icon(h, 'plus', 18),
                  milestones.length === 0 ? 'Ajouter mon premier jalon' : 'Ajouter un jalon'
                )
            ),
        progression &&
          isFree &&
          h.a
            .key('levels')
            .class('game-link')
            .attr('href', AppRoute.Progression.href())
            .children(further(h, 'Voir ma progression')),
        h.p.key('said').class('sr-only').attr('role', 'status').children(model.said),
        pace !== null &&
          Fold(h, { icon: null, words: 'D’où vient l’estimation ?' }, [
            h.p.class('dose-text').children(pace.source),
          ]),
      ]
    )
  },
})

export const Path = PathNoDeps.pipe(
  Component.provide(Layer.mergeAll(EditGoal.layer, SetMilestone.layer))
)
