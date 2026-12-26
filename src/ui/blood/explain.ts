import { Array as Arr, Schema } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import type { Reading } from '../../blood/analysis.ts'
import { parisWall } from '../../days.ts'
import { shortDate, withYear } from '../../format.ts'
import { AskNote } from '../assistant/ask-note.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { ExplainBlood } from './writes.ts'

// Claude's reading of a test on /bilans, asked by its button: what the rules found, explained, and
// what to ask the doctor. The reading comes from the test as read again, never from the model.

const ExplainMessage = UiSchema.TaggedEnum({
  ClickedExplain: {},
  Explained: {},
  FailedExplain: { reason: Schema.String },
})

// The reading as Claude wrote it, and the day it was asked
const Said = <M>(h: Html.H<M>, reading: Reading, today: string) =>
  h.div.children(
    h.p(reading.summary),
    Arr.flatMap(reading.points, (point, index) => [
      h.h3.key(`t${index}`).children(point.title),
      h.p.key(`p${index}`).children(point.text),
    ]),
    reading.questions.length > 0 && h.h3('À demander au médecin'),
    reading.questions.length > 0 &&
      h.ul(
        Arr.map(reading.questions, (question, index) => h.li.key(String(index)).children(question))
      ),
    h.p
      .class('muted')
      .children(`Lue le ${withYear(shortDate, parisWall(Date.parse(reading.at)).day, today)}.`)
  )

const ExplainNoDeps = Html.component({
  name: 'Explain',
  props: Schema.Struct({
    day: Schema.String,
    today: Schema.String,
    reading: Json<Reading | null>(),
    assistant: Schema.Boolean,
  }),
  model: Schema.Struct({ pending: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
  message: ExplainMessage,
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ pending: false, error: null }),
  update: ($, message) =>
    ExplainMessage.match(message, {
      // One question at a time, about the test the page shows now
      ClickedExplain: () =>
        $.model.pending
          ? $.model
          : $.evolve({ pending: true, error: null }).run(
              ExplainBlood.make({ day: $.props.day }).pipe(
                Command.match({
                  onSuccess: () => ExplainMessage.Explained(),
                  onFailure: (error) => ExplainMessage.FailedExplain({ reason: failureOf(error) }),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
      Explained: () => $.evolve({ pending: false }),
      FailedExplain: ({ reason }) => $.evolve({ pending: false, error: reason }),
    }),
  view: (h, model) => {
    const { reading, today, assistant } = h.props
    const asked = reading === null ? 'Demander une lecture' : 'Relire'
    return h.section.class('card tinted blood-reading').children(
      h.h2('La lecture de Claude'),
      reading !== null && Said(h, reading, today),
      h.div.class('ask').children(
        assistant &&
          h.button
            .attr('type', 'button')
            .class('secondary')
            .disabled(model.pending)
            .on('click', ExplainMessage.ClickedExplain())
            .children(model.pending ? 'Lecture…' : asked),
        AskNote(h, {
          assistant,
          leaves:
            'Les valeurs, leurs dates, leurs écarts et ce qui peut les fausser (séance dure, maladie, compléments) partent chez Anthropic. Pas ton nom.',
          without:
            'Pour lire ici, Health a besoin de ton abonnement Claude. En attendant, demande à Claude dans son app de lire ce bilan, il le trouve ici.',
        }),
        model.error !== null && h.p.class('error').attr('role', 'alert').children(model.error)
      )
    )
  },
})

export const Explain = ExplainNoDeps.pipe(Component.provide(ExplainBlood.layer))
