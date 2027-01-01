import { Array as Arr, Layer, Option, Result, Schema, String as Str, pipe } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import { onDay, plural } from '../../format.ts'
import { amountWords, doseOf } from '../../goals/goal.ts'
import type { Action } from '../../goals/goal.ts'
import type { GoalView } from '../../goals/plans.ts'
import { answerOn, isTimed, NO_LINE, NO_QUESTION } from '../../goals/screen.ts'
import type { Block } from '../../goals/screen.ts'
import type { ScreenView } from '../../goals/screens.ts'
import { Stat } from '../game/parts.ts'
import { Icon } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { markDate } from './coach-words.ts'
import { AnswerQuestion, SetMilestone, TickLine } from './commands.ts'
import { isUntouched } from './draft.ts'
import { anew, ErrorLine, Fold, held, Mark, Noted } from './parts.ts'
import { barsOf, tileOf } from './screen-words.ts'

// The blocks of a goal's own screen (styles/screen.css), in the order they were put: what they show comes with
// the goals, and one thing is written at a time. Looked at before it is applied, its controls do nothing.

type Of<K extends Block['kind']> = Extract<Block, { readonly kind: K }>

// Where one wrote: a block, and its line or its milestone, or the question itself
const Place = { block: InstantSchema, id: InstantSchema }
const Pressed = { ...Place, done: Schema.Boolean }

// One thing written at a time, shown so at once; refused, it is said in its block
const CallJson = UiSchema.TaggedEnum({
  Idle: {},
  Ticking: Pressed,
  Answering: Place,
  Refused: { ...Place, words: Schema.String },
})
type Call = typeof CallJson.Type

const isBusy = ({ _tag }: Call) => _tag !== 'Idle' && _tag !== 'Refused'
const refusalIn = (call: Call, block: Instant) =>
  call._tag === 'Refused' && call.block === block ? call.words : null

// An answer as typed. day, was: as they were at its first letter
const TypedJson = Schema.Struct({
  question: InstantSchema,
  day: Schema.String,
  was: Schema.NullOr(Schema.String),
  text: Schema.String,
})
type Typed = typeof TypedJson.Type

const BoardMessage = UiSchema.TaggedEnum({
  ClickedLine: Pressed,
  ClickedMilestone: Pressed,
  Typed: { answer: TypedJson },
  Submitted: { answer: TypedJson },
  ToggledPast: { question: InstantSchema, open: Schema.Boolean },
  Saved: { said: Schema.String },
  SavedAnswer: { question: InstantSchema },
  Failed: { words: Schema.String },
})
type H = Html.H<typeof BoardMessage.Type>

const Field = Html.ref('Field', 'textarea')
const silent = () => Component.noop

// A block as it is shown: the milestones, which are the goal's, are the lines of theirs
type Aims = Of<'milestones'> & { readonly lines: GoalView['milestones'] }
type Shown = Aims | Exclude<Block, Of<'milestones'>>

const BoardModel = Schema.Struct({
  call: CallJson,
  typed: Schema.Array(TypedJson),
  // The blocks as they were shown when one last typed or pressed
  kept: Json<ReadonlyArray<Shown>>(),
  // The questions whose past answers are open
  past: Schema.Array(InstantSchema),
  said: Schema.String,
})
type Model = typeof BoardModel.Type

interface Around {
  readonly goal: GoalView
  readonly screen: ScreenView
  readonly today: string
  // Only looked at, before it is applied
  readonly preview: boolean
}

const has = (some: ReadonlyArray<{ readonly id: Instant }> | null, id: Instant) =>
  Arr.some(some ?? [], (one) => one.id === id)

// The blocks to show: the screen's, and, as it was and at the rank it had, each that left it, or that lost the
// line pressed, while an answer typed, a call or a refusal waits in it
const shownOf = (
  { goal, screen }: Around,
  { call, typed, kept }: Pick<Model, 'call' | 'kept' | 'typed'>
): ReadonlyArray<Shown> => {
  const waiting = new Set([
    ...(call._tag === 'Idle' ? [] : [call.block]),
    ...Arr.map(typed, ({ question }) => question),
  ])
  const isWhole = (block: Shown) =>
    call._tag === 'Idle' ||
    call.block !== block.id ||
    !('lines' in block) ||
    has(block.lines, call.id)
  const whole = pipe(
    screen.blocks ?? [],
    Arr.map((block): Shown =>
      block.kind === 'milestones' ? { ...block, lines: goal.milestones } : block
    ),
    Arr.filter(isWhole)
  )
  return Arr.reduce(kept, whole, (shown, block, rank) =>
    waiting.has(block.id) && !has(shown, block.id)
      ? Option.getOrElse(Arr.insertAt(shown, Math.min(rank, shown.length), block), () => shown)
      : shown
  )
}

// The action a session starts, or why there is none
const startOf = ({ followed }: GoalView, id: Instant): Result.Result<Action, string> =>
  pipe(
    Arr.findFirst(followed?.adherence.actions ?? [], ({ action }) => action.id === id),
    Option.match({
      onNone: () => Result.fail('Une action a quitté ta méthode. Sa séance est masquée.'),
      onSome: ({ action }) =>
        isTimed(action)
          ? Result.succeed(action)
          : Result.fail('Une action ne se compte plus en minutes. Sa séance est masquée.'),
    })
  )

// The next session, on the paper of what is to be done, and the way to its player; none once its action cannot
// be started
const Session = (h: H, block: Of<'session'>, { goal, preview }: Around) =>
  Result.match(startOf(goal, block.action), {
    onFailure: () => null,
    onSuccess: (action) => {
      const dose = doseOf(action)
      return h.section
        .key(block.id)
        .class('card game-paper screen-next')
        .children(
          h.div(
            h.p
              .class('kicker')
              .children(
                Icon(h, 'timer', 16),
                `Séance guidée${dose === null ? '' : ` · ${amountWords(dose.target, dose.unit)}`}`
              ),
            h.h3(block.title),
            block.prompt !== null && h.p.class('dose-text').children(block.prompt)
          ),
          h.a
            .class('cta')
            // Only looked at, it leads nowhere: a fieldset does not stop a link
            .attrs(
              preview
                ? { role: 'link', 'aria-disabled': 'true' }
                : { href: AppRoute.Guided.href({ search: { goal: goal.id, action: action.id } }) }
            )
            .children(Icon(h, 'play', 18), 'Commencer')
        )
    },
  })

const NOTHING_YET = 'Ces chiffres apparaîtront après tes premières séances.'
const NO_DATA = 'Pas encore de données sur cette période.'

const Figures = (h: H, block: Of<'figures'>, { goal, screen, today }: Around) => {
  const tiles = Arr.map(block.figures, (figure) => ({
    figure,
    ...tileOf(figure, screen.numbers, goal, today),
  }))
  return h.section
    .key(block.id)
    .class('card')
    .children(
      block.title !== null && h.h3(block.title),
      h.dl
        .class('screen-figures')
        .children(
          Arr.map(tiles, ({ figure, name, said }) =>
            h.div.key(figure).children(h.dt(name), h.dd(said ?? '–'))
          )
        ),
      Arr.every(tiles, ({ said }) => said === null) &&
        h.p.class('dose-text').children(isUntouched(goal, screen) ? NOTHING_YET : NO_DATA)
    )
}

const Weeks = (h: H, block: Of<'chart'>, { goal, screen }: Around) => {
  const bars = barsOf(block, screen.numbers, goal)
  const said = Arr.map(bars, (bar) => bar?.said ?? 'pas de données')
  const name = (index: number) => `Semaine ${index + 1}`
  return h.section
    .key(block.id)
    .class('card')
    .children(
      h.h3(block.title),
      ...(Arr.every(bars, (bar) => bar === null)
        ? [h.p.class('dose-text').children(NO_DATA)]
        : [
            h.div
              .class('screen-line')
              .children(
                h.span(`${block.weeks} semaines`),
                ' ',
                h.b.class('screen-value').children(Option.getOrNull(Arr.last(said)))
              ),
            h.div
              .class('screen-bars')
              .attrs({
                role: 'img',
                'aria-label': `${Arr.join(
                  Arr.map(said, (words, index) => `${name(index)}, ${words}`),
                  '. '
                )}.`,
              })
              .children(
                // Nothing done, or nothing known: a mark at the foot
                Arr.map(bars, (bar, index) => {
                  const week = h.i.key(String(index))
                  return bar === null || bar.height === 0
                    ? week.class('screen-mark').children(bar === null ? '–' : '0')
                    : week.style({ '--share': `${bar.height}%` })
                })
              ),
            h.div
              .class('screen-line')
              .children(
                h.span(`Il y a ${plural(block.weeks - 1, 'semaine')}`),
                ' ',
                h.span('Cette semaine')
              ),
            Fold(
              h,
              { icon: null, words: 'Détail par semaine' },
              Arr.map(said, (words, index) =>
                Stat(h, { label: name(index), value: words, unit: null })
              )
            ),
          ])
    )
}

// Under what one pressed, a write refused. What left the screen is no error: why it stays is said in a place that
// is there before, so that it is read when it comes
const Refusal = (h: H, block: Instant, words: string | null) => {
  const isLeft = words === NO_LINE || words === NO_QUESTION
  return [
    h.p
      .key('why')
      .class(isLeft ? 'screen-why' : 'sr-only')
      .attrs({ id: h.id('why', block), role: 'status' })
      .children(isLeft && words),
    ErrorLine(h, isLeft ? null : words),
  ] as const
}

const NOTHING_TO_TICK = 'Rien à cocher pour le moment.'

const Marks = (
  h: H,
  block: Of<'list' | 'milestones'>,
  props: {
    readonly marks: ReadonlyArray<{
      readonly id: Instant
      readonly words: string
      readonly by: { readonly day: string; readonly said: string } | null
      readonly done: boolean
      readonly clicked: typeof BoardMessage.Type
    }>
    readonly refusal: string | null
  },
  call: Call
) =>
  h.section
    .key(block.id)
    .class('card')
    .children(
      h.h3(block.title),
      props.marks.length === 0
        ? h.p.key('none').class('dose-text').children(NOTHING_TO_TICK)
        : h.ul
            .key('marks')
            .class('coach-marks')
            .children(
              Arr.map(props.marks, ({ id, words, by, done: was, clicked }) => {
                // Under way, it is shown at once
                const isPressed =
                  call._tag === 'Ticking' && call.block === block.id && call.id === id
                const done = isPressed ? call.done : was
                return h.li
                  .key(id)
                  .children(
                    h.div
                      .class('coach-mark-line')
                      .children(Mark(h, { words, by, done, pending: isBusy(call), clicked }))
                  )
              })
            ),
      ...Refusal(h, block.id, props.refusal)
    )

// One done today stays until tomorrow, though those done are hidden: it can still be undone
const Milestones = (h: H, block: Aims, { today }: Around, call: Call) =>
  Marks(
    h,
    block,
    {
      marks: pipe(
        block.lines,
        Arr.filter(({ done }) => block.completed || done === null || done === today),
        Arr.map(({ id, text, by, done }) => ({
          id,
          words: text,
          by: by === null ? null : { day: by, said: markDate(by, today) },
          done: done !== null,
          clicked: BoardMessage.ClickedMilestone({ block: block.id, id, done: done === null }),
        }))
      ),
      refusal: refusalIn(call, block.id),
    },
    call
  )

const List = (h: H, block: Of<'list'>, { screen }: Around, call: Call) =>
  Marks(
    h,
    block,
    {
      marks: Arr.map(block.lines, ({ id, text }) => {
        const done = screen.done.includes(id)
        return {
          id,
          words: text,
          by: null,
          done,
          clicked: BoardMessage.ClickedLine({ block: block.id, id, done: !done }),
        }
      }),
      refusal: has(screen.blocks, block.id) ? refusalIn(call, block.id) : NO_LINE,
    },
    call
  )

// What its field holds: what is typed, else the period's answer
const answeringOf = (
  block: Of<'question'>,
  { screen, today }: Around,
  typed: Model['typed']
): Typed =>
  Option.getOrElse(
    Arr.findFirst(typed, ({ question }) => question === block.id),
    () => {
      const was = pipe(
        answerOn(Arr.reverse(screen.answers), block, today),
        Option.map(({ text }) => text),
        Option.getOrNull
      )
      return { question: block.id, day: today, was, text: was ?? '' }
    }
  )

const Question = (h: H, block: Of<'question'>, around: Around, { call, typed, past }: Model) => {
  const { id, title, cadence } = block
  const refusal = has(around.screen.blocks, id) ? refusalIn(call, id) : NO_QUESTION
  const answer = answeringOf(block, around, typed)
  const answers = Arr.filter(around.screen.answers, (one) => one.question === id)
  return h.section
    .key(id)
    .class('card')
    .children(
      h.p
        .class('kicker')
        .children(
          Icon(h, 'message-square', 16),
          cadence === 'daily' ? 'Question du jour' : 'Question de la semaine'
        ),
      h.h3.class('card-title').children(title),
      h.form
        .class('screen-answer')
        .on('submit', BoardMessage.Submitted({ answer }))
        .children(
          h.label.class('dose-field').children(
            'Ta réponse',
            h.textarea
              .ref(Field.at(id))
              .attrs({
                rows: '2',
                maxlength: '500',
                placeholder: 'Une phrase suffit…',
                'aria-describedby': h.id('why', id),
                readonly: call._tag === 'Answering' && call.block === id ? '' : undefined,
              })
              .value(answer.text)
              .on('input', ({ value }) =>
                BoardMessage.Typed({ answer: { ...answer, text: value } })
              )
          ),
          ...Refusal(h, id, refusal),
          h.button
            .attrs({ type: 'submit', 'aria-disabled': held(isBusy(call)) })
            .class('primary')
            .children('Enregistrer')
        ),
      answers.length > 0 &&
        h.details
          .key('past')
          .class('dose-fold')
          .open(past.includes(id))
          .on('toggle', ({ open }) => BoardMessage.ToggledPast({ question: id, open }))
          .children(
            h.summary('Réponses passées'),
            h.div
              .class('dose-inside')
              .children(
                h.dl
                  .class('screen-past')
                  .children(
                    Arr.map(answers, ({ day, text }, index) =>
                      h.div
                        .key(`${day} ${index}`)
                        .children(h.dt(Str.capitalize(onDay(day, around.today))), h.dd(text))
                    )
                  )
              )
          )
    )
}

const Note = (h: H, { id, title, text }: Of<'note'>) =>
  h.section
    .key(id)
    .class('card')
    .children(
      h.p
        .class('kicker')
        .attrs({ role: 'heading', 'aria-level': '3' })
        .children(Icon(h, 'notebook-pen', 16), title),
      text === null
        ? h.p.class('dose-text').children('Rien à lire pour le moment.')
        : h.p.class('screen-text').children(text)
    )

const BlockTile = (h: H, block: Shown, around: Around, model: Model) => {
  switch (block.kind) {
    case 'session': {
      return Session(h, block, around)
    }
    case 'figures': {
      return Figures(h, block, around)
    }
    case 'chart': {
      return Weeks(h, block, around)
    }
    case 'milestones': {
      return Milestones(h, block, around, model.call)
    }
    case 'list': {
      return List(h, block, around, model.call)
    }
    case 'question': {
      return Question(h, block, around, model)
    }
    case 'note': {
      return Note(h, block)
    }
    case 'other': {
      return null
    }
  }
}

const LATER = 'Un bloc vient d’une autre version de l’app. Il est masqué.'

// Why each block that is hidden is, once each
const hiddenIn = (goal: GoalView, blocks: ReadonlyArray<Block>) =>
  Arr.dedupe(
    Arr.flatMap(blocks, (block) => {
      if (block.kind === 'other') {
        return [LATER]
      }
      return block.kind === 'session' ? Arr.getFailures([startOf(goal, block.action)]) : []
    })
  )

const BoardNoDeps = Html.component({
  name: 'Board',
  props: Schema.Struct({
    goal: Json<GoalView>(),
    screen: Json<ScreenView>(),
    today: Schema.String,
    // Where its blocks are arranged, for one whose action left
    arrange: Schema.String,
    // Only looked at
    preview: Schema.Boolean,
  }),
  model: BoardModel,
  message: BoardMessage,
  restore: (model) => UiStruct.evolve(model, { call: CallJson.Idle(), said: '' }),
}).make({
  init: () => ({ call: CallJson.Idle(), typed: [], kept: [], past: [], said: '' }),
  update: ($, message) => {
    const { screen, today } = $.props
    const { id } = $.props.goal
    const { call, typed, past } = $.model
    const kept = shownOf($.props, $.model)
    const failed = (error: { readonly _tag: string; readonly message: string }) =>
      BoardMessage.Failed({ words: failureOf(error) })
    const others = (question: Instant) => Arr.filter(typed, (one) => one.question !== question)
    const calling = (next: Call) => $.evolve({ call: next, kept, said: '' })
    // Pressed in what is known to have left: nothing is asked, why is said again
    const again = (why: string) => $.evolve({ said: anew($.model.said, why) })
    const ticked = {
      onSuccess: () => BoardMessage.Saved({ said: 'Liste mise à jour.' }),
      onFailure: failed,
    }
    return BoardMessage.match(message, {
      ClickedLine: ({ block, id: line, done }) => {
        if (isBusy(call)) {
          return $.model
        }
        return has(screen.blocks, block)
          ? calling(CallJson.Ticking({ block, id: line, done })).run(
              TickLine.make({ goal: id, line, done }).pipe(
                Command.match(ticked),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            )
          : again(NO_LINE)
      },
      ClickedMilestone: ({ block, id: milestone, done }) =>
        isBusy(call)
          ? $.model
          : calling(CallJson.Ticking({ block, id: milestone, done })).run(
              SetMilestone.make({
                id,
                change: { milestone, to: { done: done ? today : null } },
              }).pipe(Command.match(ticked), Command.afterRefetch(REFETCH_BUDGET))
            ),
      Typed: ({ answer }) =>
        $.evolve({ typed: [...others(answer.question), answer], kept, said: '' }),
      Submitted: ({ answer: { question, day, was, text } }) => {
        if (isBusy(call)) {
          return $.model
        }
        if (!has(screen.blocks, question)) {
          return again(NO_QUESTION)
        }
        const said = Str.trim(text)
        return said === ''
          ? $.run(HtmlCommand.focus(Field.at(question), silent))
          : calling(CallJson.Answering({ block: question, id: question })).run(
              AnswerQuestion.make({ goal: id, question, day, was, text: said }).pipe(
                Command.match({
                  onSuccess: () => BoardMessage.SavedAnswer({ question }),
                  onFailure: failed,
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            )
      },
      ToggledPast: ({ question, open }) =>
        $.evolve({
          past: open ? Arr.union(past, [question]) : Arr.filter(past, (one) => one !== question),
        }),
      Saved: ({ said }) => $.evolve({ call: CallJson.Idle(), said }),
      SavedAnswer: ({ question }) =>
        $.evolve({
          call: CallJson.Idle(),
          typed: others(question),
          past: Arr.union(past, [question]),
          said: 'Réponse enregistrée.',
        }),
      Failed: ({ words }) =>
        $.evolve({
          call:
            call._tag === 'Idle'
              ? call
              : CallJson.Refused({ block: call.block, id: call.id, words }),
        }),
    })
  },
  view: (h, model) => {
    const { goal, screen, today, arrange, preview } = h.props
    const blocks = shownOf(h.props, model)
    const hidden = hiddenIn(goal, blocks)
    return h.fieldset
      .class('screen-board')
      .disabled(preview)
      .attr('aria-label', preview ? 'Aperçu de l’écran' : undefined)
      .children(
        hidden.length > 0 &&
          h.section
            .key('hidden')
            .class('card screen-gone')
            .children(
              ...Arr.map(hidden, (why) => Noted(h, 'circle-alert', why)),
              h.a
                .key('arrange')
                .class('game-link')
                .attr('href', arrange)
                .children(Icon(h, 'pencil', 18), 'Remplacer ou enlever le bloc')
            ),
        ...Arr.map(blocks, (block) => BlockTile(h, block, { goal, screen, today, preview }, model)),
        h.p.key('said').class('sr-only').attr('role', 'status').children(model.said)
      )
  },
})

export const Board = BoardNoDeps.pipe(
  Component.provide(Layer.mergeAll(TickLine.layer, AnswerQuestion.layerLasting, SetMilestone.layer))
)
