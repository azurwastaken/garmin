import { Array as Arr, Effect, Layer, Option, Result, Schema } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import type { MemoryView } from '../../api/views.ts'
import { addDays, parisWall } from '../../days.ts'
import { dueTyped } from '../../memory/due.ts'
import type { Due } from '../../memory/due.ts'
import type { Thing } from '../../memory/thing.ts'
import { Icon } from '../kit/icons.ts'
import { failureOf } from '../rpc.ts'

import { ChangeThing, ForgetThings, REFETCH_BUDGET } from './commands.ts'
import { shelvesOf } from './shelves.ts'
import { rowWhen } from './words.ts'

// A thing to remember on its row: a tap to say it is done, its words and its moment, and behind
// one quiet button the rest: to tomorrow, its words, its day and its clock put right, or the thing
// forgotten.

const TypedJson = Schema.Struct({
  text: Schema.String,
  day: Schema.String,
  clock: Schema.String,
})
type Typed = typeof TypedJson.Type

const ThingLineMessage = UiSchema.TaggedEnum({
  ClickedTick: {},
  ClickedTomorrow: {},
  ToggledEdit: { open: Schema.Boolean },
  ChangedFields: { typed: TypedJson },
  SubmittedEdit: {},
  ClickedForget: {},
  CompletedConfirm: { confirmed: Schema.Boolean },
  SucceededWrite: {},
  FailedWrite: { reason: Schema.String },
})

type H = Html.H<typeof ThingLineMessage.Type>

// The browser's own yes or no, as /connexions asks before a logout
const Confirm = Command.make('Confirm', { args: { question: Schema.String } }, ({ question }) =>
  // oxlint-disable-next-line eslint/no-alert -- the browser's own dialog is the question asked
  Effect.sync(() => globalThis.confirm(question))
)

// The fields as the thing has them
const typedOf = (thing: Thing): Typed => ({
  text: thing.text,
  day: thing.due?.day ?? '',
  clock: thing.due?.clock ?? '',
})

const Field = (
  h: H,
  label: string,
  attrs: { readonly type: string; readonly maxlength?: string },
  value: string,
  pending: boolean,
  changed: (value: string) => Typed
) =>
  h.label(
    label,
    h.input
      .attrs(attrs)
      .value(value)
      .disabled(pending)
      .on('input', ({ value: typed }) => ThingLineMessage.ChangedFields({ typed: changed(typed) }))
  )

const ThingLineNoDeps = Html.component({
  name: 'ThingLine',
  props: Schema.Struct({
    thing: Json<Thing>(),
    // The day of the server's clock, whether its date is past, and its moment as its shelf says it
    today: Schema.String,
    late: Schema.Boolean,
    when: Schema.NullOr(Schema.String),
  }),
  model: Schema.Struct({
    open: Schema.Boolean,
    // What was typed in « Modifier », null until then: the thing's own words and date show
    typed: Schema.NullOr(TypedJson),
    pending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: ThingLineMessage,
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ open: false, typed: null, pending: false, error: null }),
  update: ($, message) => {
    const { id, done } = $.props.thing
    // One write at a time: a double tap never sends twice
    const holding = $.evolve({ pending: true, error: null })
    const settled = Command.match({
      onSuccess: () => ThingLineMessage.SucceededWrite(),
      onFailure: (error: { readonly _tag: string; readonly message: string }) =>
        ThingLineMessage.FailedWrite({ reason: failureOf(error) }),
    })
    const change = (edit: { text?: string; due?: Due | null; done?: boolean }) =>
      $.model.pending
        ? $.model
        : holding.run(
            ChangeThing.make({ id, ...edit }).pipe(settled, Command.afterRefetch(REFETCH_BUDGET))
          )
    return ThingLineMessage.match(message, {
      ClickedTick: () => change({ done: done === null }),
      // Its clock stays, its day becomes tomorrow
      ClickedTomorrow: () =>
        change({
          due: { day: addDays($.props.today, 1), clock: $.props.thing.due?.clock ?? null },
        }),
      ToggledEdit: ({ open }) => $.evolve({ open }),
      ChangedFields: ({ typed }) => $.evolve({ typed }),
      SubmittedEdit: () => {
        const typed = $.model.typed ?? typedOf($.props.thing)
        return Result.match(dueTyped(typed), {
          onFailure: (error) => $.evolve({ error }),
          onSuccess: (due) => change({ text: typed.text, due }),
        })
      },
      // Forgotten for good: it asks first
      ClickedForget: () =>
        $.run(
          Confirm.make({ question: `Oublier « ${$.props.thing.text} » ?` }).pipe(
            Command.map((confirmed) => ThingLineMessage.CompletedConfirm({ confirmed }))
          )
        ),
      CompletedConfirm: ({ confirmed }) =>
        !confirmed || $.model.pending
          ? $.model
          : holding.run(
              ForgetThings.make({ ids: [id] }).pipe(settled, Command.afterRefetch(REFETCH_BUDGET))
            ),
      SucceededWrite: () => $.evolve({ pending: false, open: false, typed: null }),
      FailedWrite: ({ reason }) => $.evolve({ pending: false, error: reason }),
    })
  },
  view: (h, model) => {
    const { thing, today, late, when } = h.props
    const typed = model.typed ?? typedOf(thing)
    const done = thing.done !== null
    const tomorrow = addDays(today, 1)
    return h.li
      .class('thing')
      .attrs({ 'data-done': `${done}`, 'data-late': `${late}` })
      .children(
        h.button
          .attrs({
            type: 'button',
            'aria-pressed': `${done}`,
            'aria-label': `Fait : ${thing.text}`,
          })
          .class('tick')
          .disabled(model.pending)
          .on('click', ThingLineMessage.ClickedTick()),
        h.div
          .class('line-main', done && 'done')
          .children(
            h.span.class('thing-text').children(thing.text),
            when !== null && h.small(h.span.class(late && 'thing-late').children(when))
          ),
        h.details
          .class('line-more')
          .attr('aria-label', `Modifier : ${thing.text}`)
          .open(model.open)
          .on('toggle', ({ open }) => ThingLineMessage.ToggledEdit({ open }))
          .children(
            h.summary
              .class('icon-button')
              .children(Icon(h, 'ellipsis', 20), h.span.class('sr-only').children('Plus')),
            h.div.class('thing-more').children(
              h.div.class('thing-moves').children(
                !done &&
                  thing.due?.day !== tomorrow &&
                  h.button
                    .attr('type', 'button')
                    .class('secondary', 'small')
                    .disabled(model.pending)
                    .on('click', ThingLineMessage.ClickedTomorrow())
                    .children(Icon(h, 'move-right', 18), 'À demain'),
                h.button
                  .attrs({ type: 'button', 'aria-label': 'Oublier' })
                  .class('icon-button', 'thing-forget')
                  .disabled(model.pending)
                  .on('click', ThingLineMessage.ClickedForget())
                  .children(Icon(h, 'trash-2', 20))
              ),
              h.form
                .class('line-edit')
                .on('submit', ThingLineMessage.SubmittedEdit())
                .children(
                  Field(
                    h,
                    'Quoi',
                    { type: 'text', maxlength: '2000' },
                    typed.text,
                    model.pending,
                    (text) => ({ ...typed, text })
                  ),
                  Field(h, 'Jour', { type: 'date' }, typed.day, model.pending, (day) => ({
                    ...typed,
                    day,
                  })),
                  Field(h, 'Heure', { type: 'time' }, typed.clock, model.pending, (clock) => ({
                    ...typed,
                    clock,
                  })),
                  h.button
                    .attr('type', 'submit')
                    .class('secondary', 'small')
                    .disabled(model.pending)
                    .children('Enregistrer')
                )
            )
          ),
        model.error !== null && h.p.class('error').attr('role', 'alert').children(model.error)
      )
  },
})

const ThingLine = ThingLineNoDeps.pipe(
  Component.provide(Layer.mergeAll(ChangeThing.layer, ForgetThings.layer))
)

// Every thing's row, bound to the component that lists them and placed by the list that shows
// it: a write that moves a thing to another list (done, a new date) keeps its row, and the read
// again it waits for. Null while the things are not read
export const thingLines = (view: MemoryView | null) => {
  const today = view === null ? '' : parisWall(view.at).day
  const placed = view === null ? null : shelvesOf(view.things, view.at)
  const shelfOf = new Map(
    Arr.flatMap(placed?.shelves ?? [], ({ key, things }) =>
      Arr.map(things, ({ id }) => [id, key] as const)
    )
  )
  const rows = new Map<string, { thing: Thing; today: string; late: boolean; when: string | null }>(
    Arr.map(view?.things ?? [], (thing) => {
      const shelf = shelfOf.get(thing.id) ?? 'done'
      return [
        thing.id,
        { thing, today, late: shelf === 'late', when: rowWhen(thing.due, today, shelf) },
      ]
    })
  )
  return Component.childMany(ThingLine, {
    keys: rows.keys(),
    // A key is one of the rows'
    props: (id) => Option.getOrThrow(Option.fromNullishOr(rows.get(id))),
  })
}
