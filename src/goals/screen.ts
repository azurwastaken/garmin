import {
  Array as Arr,
  Equal,
  Option,
  Result,
  Schema,
  SchemaTransformation,
  String as Str,
  pipe,
} from 'effect'

import type { Question } from '../assistant/claude-code.ts'
import { freeInstants, InstantSchema } from '../caffeine/intake.ts'
import type { Instant } from '../caffeine/intake.ts'
import { mondayOf } from '../days.ts'
import type { Changed } from '../json-files.ts'
import { StatusDay } from '../morning/status.ts'
import { Text } from '../nutrition/plan.ts'
import { isSameText } from '../words.ts'

import { byDay, doseOf, methodsOf } from './goal.ts'
import type { Action, Goal } from './goal.ts'
import { isSession } from './levers.ts'

// A goal's own screen, without I/O: its blocks as they were arranged, and what is noted in them. The two
// never meet: an arrangement replaces the blocks whole, a line ticked or an answer is added beside them.

export const FigureJson = Schema.Literals([
  'regularity_7d',
  'regularity_28d',
  'volume_7d',
  'volume_28d',
  'weeks_held',
  'measure',
  'pace',
])
export type Figure = typeof FigureJson.Type
export const SeriesJson = Schema.Literals(['regularity', 'volume', 'measure'])
export type Series = typeof SeriesJson.Type
export const CadenceJson = Schema.Literals(['daily', 'weekly'])
export type Cadence = typeof CadenceJson.Type

export const MAX_BLOCKS = 8
export const MAX_LINES = 20
export const MAX_FIGURES = 4
// The answers a question shows
export const MAX_SHOWN = 60

export const TITLE_LENGTH = 80
const TitleJson = Text(TITLE_LENGTH)
const FiguresJson = Schema.Array(FigureJson).check(
  Schema.isBetweenLength(1, MAX_FIGURES),
  Schema.isUnique()
)
const WeeksJson = Schema.Int.check(Schema.isBetween({ minimum: 4, maximum: 16 }))

const session = { kind: Schema.Literal('session'), title: TitleJson }
const figures = {
  kind: Schema.Literal('figures'),
  title: Schema.NullOr(TitleJson),
  figures: FiguresJson,
}
const chart = {
  kind: Schema.Literal('chart'),
  title: TitleJson,
  series: SeriesJson,
  weeks: WeeksJson,
}
const milestones = {
  kind: Schema.Literal('milestones'),
  title: TitleJson,
  completed: Schema.Boolean,
}
const list = { kind: Schema.Literal('list'), title: TitleJson }
const question = { kind: Schema.Literal('question'), title: Text(200), cadence: CadenceJson }
const note = { kind: Schema.Literal('note'), title: TitleJson }

export const LINE_LENGTH = 160
const LineJson = Schema.Struct({ id: InstantSchema, text: Text(LINE_LENGTH) })
export type Line = typeof LineJson.Type
const id = InstantSchema

const KNOWN = [
  Schema.Struct({ id, ...session, action: InstantSchema, prompt: Schema.NullOr(Text(300)) }),
  Schema.Struct({ id, ...figures }),
  Schema.Struct({ id, ...chart }),
  Schema.Struct({ id, ...milestones }),
  Schema.Struct({
    id,
    ...list,
    lines: Schema.Array(LineJson).check(Schema.isMaxLength(MAX_LINES)),
  }),
  Schema.Struct({ id, ...question }),
  Schema.Struct({ id, ...note, text: Schema.NullOr(Text(1000)) }),
] as const

export const KindJson = Schema.Literals([
  'session',
  'figures',
  'chart',
  'milestones',
  'list',
  'question',
  'note',
])
export type Kind = typeof KindJson.Type
const isKnown = Schema.is(KindJson)

// Of a kind that a later version of the app wrote: kept as it came, drawn by nobody. One of these kinds that
// breaks its own bounds is not one of them
const LaterKind = Schema.String.check(
  Schema.makeFilter((kind) => !isKnown(kind) || 'a block within the bounds of its kind')
)
const RawJson = Schema.StructWithRest(Schema.Struct({ id, kind: LaterKind }), [
  Schema.Record(Schema.String, Schema.Json),
])
const OtherJson = RawJson.pipe(
  Schema.decodeTo(
    Schema.toType(Schema.Struct({ id, kind: Schema.Literal('other'), raw: RawJson })),
    SchemaTransformation.transform({
      decode: (raw) => ({ id: raw.id, kind: 'other' as const, raw }),
      encode: ({ raw }) => raw,
    })
  )
)

const BlockJson = Schema.Union([...KNOWN, OtherJson])
export type Block = typeof BlockJson.Type
export type Blocks = ReadonlyArray<Block>

// The ids of a screen, its lines' too
export const idsOf = (blocks: Blocks): ReadonlyArray<Instant> =>
  Arr.flatMap(blocks, (block) => [
    block.id,
    ...(block.kind === 'list' ? Arr.map(block.lines, (line) => line.id) : []),
  ])

export const BlocksJson = Schema.Array(BlockJson).check(
  Schema.isBetweenLength(1, MAX_BLOCKS),
  Schema.makeFilter(
    (blocks) => new Set(idsOf(blocks)).size === idsOf(blocks).length || 'one id a block and a line'
  )
)

const AnswerText = Text(500)
const AnswerJson = Schema.Struct({ question: InstantSchema, day: StatusDay, text: AnswerText })
export type Answer = typeof AnswerJson.Type

const ScreenJson = Schema.Struct({
  goal: InstantSchema,
  // Put aside, its blocks and what was noted in them stay
  shown: Schema.Boolean,
  blocks: BlocksJson,
  done: Schema.Array(InstantSchema),
  // The oldest first
  answers: Schema.Array(AnswerJson),
})
export type Screen = typeof ScreenJson.Type
export const ScreensJson = Schema.Array(ScreenJson)
export type Screens = ReadonlyArray<Screen>

export const screenOf = (current: Screens | null, goal: Instant): Option.Option<Screen> =>
  Arr.findFirst(current ?? [], (one) => one.goal === goal)

const put = (current: Screens | null, screen: Screen): Screens => [
  ...Arr.filter(current ?? [], (one) => one.goal !== screen.goal),
  screen,
]

// The action a session starts: its own, else, once its method was closed or replaced, the present one that
// reads the same; none reads the same: its own, that left. Of a method replaced the day it began nothing is
// kept: the session's title, which begins as its action's words, stands for them
const presentOf = (
  { method, ...goal }: Goal,
  { action: was, title }: { readonly action: Instant; readonly title: string }
): Instant => {
  const now = method?.actions ?? []
  const isOwn = (action: Action) => action.id === was
  return pipe(
    Arr.findFirst(now, isOwn),
    Option.orElse(() =>
      pipe(
        Arr.flatMap(methodsOf({ method: null, ...goal }), ({ actions }) => actions),
        Arr.findFirst(isOwn),
        Option.orElseSome(() => ({ text: title, cue: '' })),
        Option.flatMap(({ text, cue }) => {
          const alike = Arr.filter(now, (action) => isSameText(action.text, text))
          return Option.orElse(
            Arr.findFirst(alike, (action) => isSameText(action.cue, cue)),
            () => Arr.head(alike)
          )
        })
      )
    ),
    Option.match({ onNone: () => was, onSome: (action) => action.id })
  )
}

// One that has a session: ticked by hand, and counted in minutes
export const isTimed = (action: Action) => action.check === null && isSession(action)

// The blocks as they stand today: each session on the present action
export const standing = (goal: Goal, blocks: Blocks): Blocks =>
  Arr.map(blocks, (block) =>
    block.kind === 'session' ? { ...block, action: presentOf(goal, block) } : block
  )

// was: the blocks the draft began from, null when there were none; to null: back to the app's own card
export interface Arrangement {
  readonly was: Blocks | null
  readonly to: Blocks | null
}

// The blocks in place of those it began from, or the card back over them. When others came meanwhile nothing
// changes, and they are the answer: it is for one who has seen them to say they go. Null: done. Sent twice, it
// is done once
export const arranged = (
  current: Screens | null,
  goal: Goal,
  { was, to }: Arrangement
): Changed<Screens, Blocks | null> => {
  const screens = current ?? []
  const screen = Option.getOrNull(screenOf(current, goal.id))
  const now = screen && standing(goal, screen.blocks)
  const isOf = (blocks: Blocks | null) =>
    blocks !== null && Equal.equals(now, standing(goal, blocks))
  const isDone = to === null ? screen?.shown === false : isOf(to)
  if (now !== null && !isOf(was) && !isDone) {
    return { next: screens, answer: now }
  }
  if (to === null) {
    return {
      next: screen === null ? screens : put(screens, { ...screen, shown: false }),
      answer: null,
    }
  }
  const { done, answers } = screen ?? { done: [], answers: [] }
  return {
    next: put(screens, { goal: goal.id, shown: true, blocks: to, done, answers }),
    answer: null,
  }
}

export const NO_LINE = 'Cette ligne n’est plus sur ton écran.'
export const NO_QUESTION = 'Cette question n’est plus sur ton écran.'
export const OF_THE_BODY = 'Les objectifs sportifs utilisent la fiche standard.'

export const LineTickJson = Schema.Struct({ line: InstantSchema, done: Schema.Boolean })
export type LineTick = typeof LineTickJson.Type

export const lineDone = (
  current: Screens | null,
  goal: Instant,
  { line, done }: LineTick
): Result.Result<Changed<Screens, null>, string> =>
  pipe(
    screenOf(current, goal),
    Option.filter(({ blocks }) =>
      Arr.some(
        blocks,
        (block) => block.kind === 'list' && Arr.some(block.lines, (one) => one.id === line)
      )
    ),
    Option.match({
      onNone: () => Result.fail(NO_LINE),
      onSome: (screen) => {
        const others = Arr.filter(screen.done, (one) => one !== line)
        return Result.succeed({
          next: put(current, { ...screen, done: done ? [...others, line] : others }),
          answer: null,
        })
      },
    })
  )

const periodOf = (cadence: Cadence, day: string) => (cadence === 'daily' ? day : mondayOf(day))

// What was answered in the period of a day: the last answer given in it
export const answerOn = (
  answers: ReadonlyArray<Answer>,
  { id: asked, cadence }: { readonly id: Instant; readonly cadence: Cadence },
  day: string
): Option.Option<Answer> =>
  Arr.findLast(
    answers,
    (one) => one.question === asked && periodOf(cadence, one.day) === periodOf(cadence, day)
  )

// was: the period's answer as the page showed it, null for none
export const AnsweringJson = Schema.Struct({
  question: InstantSchema,
  day: StatusDay,
  text: AnswerText,
  was: Schema.NullOr(Schema.String),
})
export type Answering = typeof AnsweringJson.Type

// The period's answer, in place of the one the page showed; one given meanwhile elsewhere stays beside it
export const answered = (
  current: Screens | null,
  goal: Instant,
  { question: asked, day, text, was }: Answering,
  today: string
): Result.Result<Changed<Screens, null>, string> =>
  Result.gen(function* () {
    if (day > today) {
      return yield* Result.fail('Un jour à venir ne se note pas.')
    }
    const found = pipe(
      screenOf(current, goal),
      Option.flatMap((screen) =>
        pipe(
          Arr.findFirst(screen.blocks, (block) => block.id === asked),
          Option.flatMap((block) =>
            block.kind === 'question' ? Option.some({ screen, block }) : Option.none()
          )
        )
      )
    )
    if (Option.isNone(found)) {
      return yield* Result.fail(NO_QUESTION)
    }
    const { screen, block } = found.value
    const held = Option.getOrNull(answerOn(screen.answers, block, day))
    if (held?.text === text) {
      return { next: current ?? [], answer: null }
    }
    const others =
      held?.text === was ? Arr.filter(screen.answers, (one) => one !== held) : screen.answers
    return {
      next: put(current, {
        ...screen,
        answers: Arr.sort([...others, { question: asked, day, text }], byDay),
      }),
      answer: null,
    }
  })

// What a goal can be counted by: a volume once an action has a dose, its measure, a date to go to
interface Counted {
  readonly by: string | null
  readonly measure: object | null
  readonly actions: ReadonlyArray<Pick<Action, 'dose'>>
}

export const offered = ({ by, measure, actions }: Counted) => {
  const hasDose = Arr.some(actions, (action) => doseOf(action) !== null)
  const without = new Set<Figure>([
    ...(hasDose ? [] : (['volume_7d', 'volume_28d'] as const)),
    ...(measure === null ? (['measure'] as const) : []),
    ...(by === null || (measure === null && !hasDose) ? (['pace'] as const) : []),
  ])
  return {
    figures: Arr.filter(FigureJson.literals, (figure) => !without.has(figure)),
    series: Arr.filter(
      SeriesJson.literals,
      (one) => (one !== 'volume' || hasDose) && (one !== 'measure' || measure !== null)
    ),
  }
}

// What may be proposed: a kind, a title, its options; a session on an action, named as `action` says
const ideaWith = <A extends Schema.Top>(action: A) =>
  Schema.Union([
    Schema.Struct({ ...session, action }),
    Schema.Struct(figures),
    Schema.Struct(chart),
    Schema.Struct(milestones),
    Schema.Struct(list),
    Schema.Struct(question),
    Schema.Struct(note),
  ])
// Claude names an action by its number: no id goes, none comes back
const SuggestionJson = Schema.Struct({
  blocks: Schema.Array(ideaWith(Schema.Int)).check(Schema.isBetweenLength(1, MAX_BLOCKS)),
})
export type Suggestion = typeof SuggestionJson.Type
export const IdeaJson = ideaWith(InstantSchema)
export type Idea = typeof IdeaJson.Type

// What of it the goal can hold: a figure it never has, an action that is none of its own or that its data
// tick are left out
export const ideasOf = (goal: Goal, { blocks }: Suggestion): ReadonlyArray<Idea> => {
  const actions = goal.method?.actions ?? []
  const can = offered({ ...goal, actions })
  return Arr.flatMap(blocks, (block): ReadonlyArray<Idea> => {
    switch (block.kind) {
      case 'session': {
        const action = Option.getOrUndefined(Arr.get(actions, block.action - 1))
        return action !== undefined && isTimed(action) ? [{ ...block, action: action.id }] : []
      }
      case 'figures': {
        const kept = Arr.filter(block.figures, (figure) => can.figures.includes(figure))
        return kept.length === 0 ? [] : [{ ...block, figures: kept }]
      }
      case 'chart': {
        return can.series.includes(block.series) ? [block] : []
      }
      case 'milestones':
      case 'list':
      case 'question':
      case 'note': {
        return [block]
      }
    }
  })
}

const isWorded = ({ kind }: Block) =>
  kind === 'session' ||
  kind === 'list' ||
  kind === 'question' ||
  kind === 'note' ||
  kind === 'other'

// Whether a block a person has is the one an idea is about
const isOf = (idea: Idea) => (block: Block) =>
  block.kind === idea.kind &&
  (block.kind !== 'session' || idea.kind !== 'session' || block.action === idea.action)

const newBlock = (idea: Idea, given: Instant): Block => {
  switch (idea.kind) {
    case 'session': {
      return { id: given, ...idea, prompt: null }
    }
    case 'list': {
      return { id: given, ...idea, lines: [] }
    }
    case 'note': {
      return { id: given, ...idea, text: null }
    }
    case 'figures':
    case 'chart':
    case 'milestones':
    case 'question': {
      return { id: given, ...idea }
    }
  }
}

// A proposal in place of the blocks one has: those that hold one's own words are taken up whole where it
// puts one of their kind, the others follow, and what is too many goes from the proposal alone
export const takenUp = (held: Blocks, ideas: ReadonlyArray<Idea>, at: number): Blocks => {
  const ids = freeInstants(new Set(idsOf(held)), at, ideas.length)
  const [left, placed] = Arr.mapAccum(
    Arr.zip(ideas, ids),
    Arr.filter(held, isWorded),
    (own, [idea, given]) =>
      Option.match(Arr.findFirst(own, isOf(idea)), {
        onNone: () => [own, newBlock(idea, given)] as const,
        onSome: (block) => [Arr.filter(own, (one) => one !== block), block] as const,
      })
  )
  const given = new Set<string>(ids)
  const isNew = (block: Block) => given.has(block.id)
  const spare = placed.length + left.length - MAX_BLOCKS
  const cut = new Set(spare > 0 ? Arr.takeRight(Arr.filter(placed, isNew), spare) : [])
  return [...Arr.filter(placed, (block) => !cut.has(block)), ...left]
}

const encodeJson = Schema.encodeOption(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

const INSTRUCTIONS = Arr.join(
  [
    'You arrange the screen of one goal of a person’s life in their own app, out of the blocks it has. Choose one to eight blocks, their order, their titles and their options. The first one is read first, on a phone: what they will do next. Fewer blocks are better than blocks that say the same thing.',
    'The blocks: session starts one action of their method, by its number in `actions`, one marked timed; figures shows one to four figures; chart draws the last weeks (4 to 16) of one series; milestones lists the goal’s; list is a checklist they will fill; question asks them one thing each day or each week, and keeps their answers; note is a text they will write.',
    'The figures: regularity_7d and regularity_28d, the share of the times due that were done; volume_7d and volume_28d, how much was done, when an action has a dose; weeks_held, the weeks in a row; measure, where the goal’s own measure stands; pace, where the present pace leads by the goal’s date. The app drops those the goal cannot have.',
    'You are given no figure and nothing they wrote in the screen: write none, promise none. Titles in French, with « tu », short and plain; a question is a whole sentence. No medical advice.',
  ],
  '\n\n'
)

// What goes: the goal's name and its date, its actions, its milestones
export const screenQuestion = (goal: Goal): Question<Suggestion> => ({
  instructions: INSTRUCTIONS,
  text: `Here is the goal, as the app has it:\n${Option.getOrElse(
    encodeJson({
      title: goal.title,
      by: goal.by,
      actions: Arr.map(goal.method?.actions ?? [], (action, index) => ({
        number: index + 1,
        text: action.text,
        per_week: action.per_week,
        dose: doseOf(action),
        timed: isTimed(action),
      })),
      milestones: Arr.map(goal.milestones ?? [], ({ text, by, done }) => ({
        text,
        by,
        done: done !== null,
      })),
    }),
    () => Str.empty
  )}`,
  files: [],
  answer: SuggestionJson,
})
