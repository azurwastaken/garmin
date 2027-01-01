import {
  Array as Arr,
  DateTime,
  Equal,
  Option,
  Record as Rec,
  Result,
  Schema,
  String as Str,
  pipe,
} from 'effect'

import { freeInstants, isInstant } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import { plural } from '../../format.ts'
import type { Action } from '../../goals/goal.ts'
import type { GoalView } from '../../goals/plans.ts'
import {
  CadenceJson,
  FigureJson,
  isTimed,
  LINE_LENGTH,
  MAX_BLOCKS,
  MAX_FIGURES,
  MAX_LINES,
  offered,
  SeriesJson,
  TITLE_LENGTH,
} from '../../goals/screen.ts'
import type { Answer, Block, Blocks, Figure, Kind, Line } from '../../goals/screen.ts'
import type { ScreenView } from '../../goals/screens.ts'
import { isSameText } from '../../words.ts'

import { orNull } from './path.ts'
import { KINDS } from './screen-words.ts'

// The arranging of a goal's screen, without I/O: what one begins with, the moves among the blocks, and a
// block as its form types it.

const Title = { title: Schema.String }

// A block as typed: nothing is checked yet
export const FormJson = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal('session'),
    ...Title,
    // '' when no action can be started
    action: Schema.String,
    prompt: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal('figures'),
    ...Title,
    figures: Schema.Array(FigureJson),
  }),
  Schema.Struct({
    kind: Schema.Literal('chart'),
    ...Title,
    series: SeriesJson,
    weeks: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal('milestones'),
    ...Title,
    completed: Schema.Boolean,
  }),
  Schema.Struct({ kind: Schema.Literal('list'), ...Title, lines: Schema.String }),
  Schema.Struct({ kind: Schema.Literal('question'), ...Title, cadence: CadenceJson }),
  Schema.Struct({ kind: Schema.Literal('note'), ...Title, text: Schema.String }),
])
export type Form = typeof FormJson.Type

export type KnownBlock = Exclude<Block, { readonly kind: 'other' }>

// What a goal gives its blocks
export type Around = Pick<GoalView, 'by' | 'id' | 'measure' | 'milestones'> & {
  readonly actions: ReadonlyArray<Action>
}

export const aroundOf = (goal: GoalView): Around => ({
  ...goal,
  actions: Arr.map(goal.followed?.adherence.actions ?? [], ({ action }) => action),
})

// Those that have a session: ticked by hand, and counted in minutes
export const timedIn = ({ actions }: Around) => Arr.filter(actions, isTimed)

// Whether its first session is still to come: one can be begun, and nothing was ever ticked
export const isUntouched = (goal: GoalView, { numbers }: Pick<ScreenView, 'numbers'>) =>
  numbers.isNew && timedIn(aroundOf(goal)).length > 0

// The kinds this goal can have
export const kindsOf = (around: Around): ReadonlyArray<Kind> =>
  Arr.filter(Rec.keys(KINDS), (kind) => kind !== 'session' || timedIn(around).length > 0)

const FIRST_FIGURES: ReadonlyArray<Figure> = ['regularity_7d', 'volume_7d', 'weeks_held']

// An action's words as a title, which holds fewer: cut after the last word that fits whole
const titleFrom = (text: string) =>
  text.length <= TITLE_LENGTH
    ? text
    : pipe(
        text,
        Str.takeLeft(TITLE_LENGTH + 1),
        Str.replace(/\s+\S*$/u, ''),
        Str.takeLeft(TITLE_LENGTH)
      )

// A new block of a kind, to be changed
export const blankOf = (kind: Kind, around: Around): Form => {
  const can = offered(around)
  switch (kind) {
    case 'session': {
      const [action] = timedIn(around)
      return { kind, title: titleFrom(action?.text ?? ''), action: action?.id ?? '', prompt: '' }
    }
    case 'figures': {
      return {
        kind,
        title: 'Mes repères',
        figures: Arr.filter(FIRST_FIGURES, (figure) => can.figures.includes(figure)),
      }
    }
    case 'chart': {
      const series = can.series.includes('volume') ? 'volume' : 'regularity'
      return { kind, title: 'Évolution', series, weeks: '8' }
    }
    case 'milestones': {
      return { kind, title: 'Jalons', completed: true }
    }
    case 'list': {
      return { kind, title: 'Avant la prochaine séance', lines: '' }
    }
    case 'question': {
      return { kind, title: 'Qu’est-ce qui reste à éclaircir ?', cadence: 'weekly' }
    }
    case 'note': {
      return { kind, title: 'À retenir', text: '' }
    }
  }
}

// A block as its form begins
export const formOf = (block: KnownBlock, around: Around): Form => {
  switch (block.kind) {
    case 'session': {
      const { title, action, prompt } = block
      const can = timedIn(around)
      const isThere = Arr.some(can, ({ id }) => id === action)
      return {
        kind: block.kind,
        title,
        // The one it was on left: the first there is
        action: isThere ? action : (can[0]?.id ?? ''),
        prompt: prompt ?? '',
      }
    }
    case 'figures': {
      return { kind: block.kind, title: block.title ?? '', figures: block.figures }
    }
    case 'chart': {
      const { kind, title, series, weeks } = block
      return { kind, title, series, weeks: String(weeks) }
    }
    case 'milestones': {
      const { kind, title, completed } = block
      return { kind, title, completed }
    }
    case 'list': {
      const { kind, title, lines } = block
      return {
        kind,
        title,
        lines: Arr.join(
          Arr.map(lines, ({ text }) => text),
          '\n'
        ),
      }
    }
    case 'question': {
      const { kind, title, cadence } = block
      return { kind, title, cadence }
    }
    case 'note': {
      return { kind: block.kind, title: block.title, text: block.text ?? '' }
    }
  }
}

// What is wrong with a form, and the field to put right; null: said, and nothing to go to
export interface Lack {
  readonly field: 'action' | 'lines' | 'title' | 'weeks' | null
  readonly words: string
}

const lack = (field: Lack['field'], said: string) => Result.fail<Lack>({ field, words: said })

// A form once changed: a fifth figure is not taken, and it is said at once
export const typedOver = (
  before: Form,
  after: Form
): { readonly form: Form; readonly lack: Lack | null } =>
  after.kind === 'figures' && after.figures.length > MAX_FIGURES
    ? { form: before, lack: { field: null, words: 'Choisis quatre chiffres au maximum.' } }
    : { form: after, lack: null }

// The lines as typed, each on the one that said the same before it, whose tick it keeps: as it was, else
// nearly so, when that one is no longer there as it was
const linesOf = (
  typed: ReadonlyArray<string>,
  held: ReadonlyArray<Line>,
  ids: ReadonlyArray<Instant>
): ReadonlyArray<Line> =>
  pipe(
    Arr.zip(typed, ids),
    Arr.mapAccum(held, (left, [text, id]) =>
      pipe(
        Arr.findFirst(left, (line) => line.text === text),
        Option.orElse(() =>
          Arr.findFirst(left, (line) => isSameText(line.text, text) && !typed.includes(line.text))
        ),
        Option.match({
          onNone: () => [left, { id, text }] as const,
          onSome: (line) =>
            [Arr.filter(left, (one) => one !== line), { id: line.id, text }] as const,
        })
      )
    ),
    ([, lines]) => lines
  )

const WEEKS = /^(?:[4-9]|1[0-6])$/u
const LINES = `${MAX_LINES} lignes de ${LINE_LENGTH} caractères maximum.`

// The block of that id a form makes. was: as it is, null for a new one; ids: free ones, for its new lines
export const blockOf = (
  form: Form,
  {
    id,
    was,
    ids,
  }: { readonly id: Instant; readonly was: Block | null; readonly ids: ReadonlyArray<Instant> }
): Result.Result<KnownBlock, Lack> => {
  const title = orNull(form.title)
  if (form.kind === 'figures') {
    const { kind, figures } = form
    return figures.length === 0
      ? lack(null, 'Choisis au moins un chiffre.')
      : Result.succeed({ id, kind, title, figures })
  }
  if (title === null) {
    return lack('title', 'Donne un titre au bloc.')
  }
  switch (form.kind) {
    case 'session': {
      const { kind, action, prompt } = form
      return isInstant(action)
        ? Result.succeed({ id, kind, title, action, prompt: orNull(prompt) })
        : lack('action', 'Aucune action de ta méthode ne se compte en minutes.')
    }
    case 'chart': {
      const { kind, series } = form
      const weeks = Str.trim(form.weeks)
      return WEEKS.test(weeks)
        ? Result.succeed({ id, kind, title, series, weeks: Number(weeks) })
        : lack('weeks', 'Choisis entre 4 et 16 semaines.')
    }
    case 'milestones': {
      const { kind, completed } = form
      return Result.succeed({ id, kind, title, completed })
    }
    case 'list': {
      const typed = Arr.filterMap(Str.split(form.lines, '\n'), (line) =>
        Result.fromNullishOr(orNull(line), () => line)
      )
      const held = was?.kind === 'list' ? was.lines : []
      return typed.length > MAX_LINES || Arr.some(typed, (line) => line.length > LINE_LENGTH)
        ? lack('lines', LINES)
        : Result.succeed({ id, kind: form.kind, title, lines: linesOf(typed, held, ids) })
    }
    case 'question': {
      const { kind, cadence } = form
      return Result.succeed({ id, kind, title, cadence })
    }
    case 'note': {
      return Result.succeed({ id, kind: form.kind, title, text: orNull(form.text) })
    }
  }
}

// As many ids as a list may take lines, none of them among these
export const freeBeside = (taken: ReadonlyArray<Instant>, at: number) =>
  freeInstants(new Set(taken), at, MAX_LINES)

// What one begins with without a screen: the next session, the figures, the weeks, the milestones there are.
// Its ids follow the goal's own, the same from one read to the next
export const firstBlocks = (around: Around): Blocks => {
  const kinds: ReadonlyArray<Kind> = ['session', 'figures', 'chart', 'milestones']
  const has = (kind: Kind) =>
    kind === 'milestones' ? around.milestones.length > 0 : kindsOf(around).includes(kind)
  return Arr.getSuccesses(
    Arr.zipWith(
      Arr.filter(kinds, has),
      freeBeside([around.id], DateTime.toEpochMillis(DateTime.makeUnsafe(around.id))),
      (kind, id) => blockOf(blankOf(kind, around), { id, was: null, ids: [] })
    )
  )
}

// was: what it began from, null when there was none; since: what came meanwhile, as long as one has not
// chosen between the two
export interface Draft {
  readonly was: Blocks | null
  readonly since: Blocks | null
  readonly blocks: Blocks
}

// What is being arranged: the draft, unless what is on file says as much
export const draftOf = (draft: Draft | null, onFile: Blocks | null, around: Around): Draft =>
  draft === null || Equal.equals(draft.blocks, onFile)
    ? { was: onFile, since: null, blocks: onFile ?? firstBlocks(around) }
    : draft

// What a write of it goes over
export const overOf = ({ was, since }: Draft): Blocks | null => since ?? was

const indexOf = (blocks: Blocks, id: Instant) =>
  Arr.findFirstIndex(blocks, (block) => block.id === id)

// In its own place, a new one last
export const placed = (blocks: Blocks, block: Block): Blocks =>
  Option.match(indexOf(blocks, block.id), {
    onNone: () => [...blocks, block],
    onSome: (index) => Arr.map(blocks, (one, at) => (at === index ? block : one)),
  })

// A rank up (-1) or down (1); at an end, as it was
export const moved = (blocks: Blocks, id: Instant, by: -1 | 1): Blocks =>
  Option.getOrElse(
    Option.gen(function* () {
      const from = yield* indexOf(blocks, id)
      const block = yield* Arr.get(blocks, from)
      return yield* Arr.insertAt(Arr.remove(blocks, from), from + by, block)
    }),
    () => blocks
  )

export const without = (blocks: Blocks, id: Instant): Blocks =>
  Arr.filter(blocks, (block) => block.id !== id)

export const nameOf = (block: Block) => {
  if (block.kind === 'other') {
    return 'Bloc d’une autre version'
  }
  return block.title ?? KINDS[block.kind].name
}

// What one wrote in a block, in a line; null: nothing
export const writtenIn = (block: Block, answers: ReadonlyArray<Answer>): string | null => {
  switch (block.kind) {
    case 'session': {
      return block.prompt
    }
    case 'list': {
      return orNull(
        Arr.join(
          Arr.map(block.lines, ({ text }) => text),
          ' · '
        )
      )
    }
    case 'note': {
      return block.text
    }
    case 'question': {
      const count = Arr.countBy(answers, (one) => one.question === block.id)
      return count === 0 ? null : plural(count, 'réponse')
    }
    case 'figures':
    case 'chart':
    case 'milestones':
    case 'other': {
      return null
    }
  }
}

// The blocks a write of the draft takes away, of those that hold what one wrote; of a later version's nobody
// knows here what it holds
export const lost = (draft: Draft, answers: ReadonlyArray<Answer>): Blocks =>
  Arr.filter(
    overOf(draft) ?? [],
    (block) =>
      Option.isNone(indexOf(draft.blocks, block.id)) &&
      (block.kind === 'other' || writtenIn(block, answers) !== null)
  )

export const isFull = (blocks: Blocks) => blocks.length >= MAX_BLOCKS
