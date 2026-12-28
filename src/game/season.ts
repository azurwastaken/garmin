import {
  Array as Arr,
  Equal,
  Number as Num,
  Option,
  Order,
  Result,
  Schema,
  String as Str,
  Struct,
  pipe,
} from 'effect'

import { InstantSchema } from '../caffeine/intake.ts'
import type { Instant } from '../caffeine/intake.ts'
import { addDays, daysBetween, isDay, laterDay, parisWall } from '../days.ts'
import { dayMonthYear, quoted } from '../format.ts'
import type { Span } from '../goals/adherence.ts'
import { freeInstant } from '../goals/goal.ts'
import type { Changed } from '../json-files.ts'
import { StatusDay } from '../morning/status.ts'
import { Text } from '../nutrition/plan.ts'
import { SlugSchema } from '../races/slug.ts'

// A season, without I/O: a block of 4 to 16 weeks, the goals put in front, the races and the milestones
// that are its tests (its « boss »), a note, and what one kept of it once over. That alone is written
// (data/seasons.json, see seasons.ts), never what comes of it: bosses.ts and season-report.ts work it out
// from the days at each read. A refusal is a French sentence, for the page

export const BossRefJson = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('race'), slug: SlugSchema }),
  Schema.Struct({
    kind: Schema.Literal('milestone'),
    goal: InstantSchema,
    milestone: InstantSchema,
  }),
])
export type BossRef = typeof BossRefJson.Type

export const MAX_FOCUS = 2
export const MAX_BOSSES = 6
export const SummaryJson = Text(2000)

const FIELDS = {
  name: Text(120),
  from: StatusDay.annotate({ description: 'Its first day' }),
  to: StatusDay.annotate({
    description: 'Its last day, included: 28 to 112 days in all, none of another season',
  }),
  focus_goals: Schema.Array(InstantSchema)
    .check(Schema.isMaxLength(MAX_FOCUS), Schema.isUnique())
    .annotate({ description: 'The ids of the goals in front, two at most, all of them' }),
  bosses: Schema.Array(BossRefJson)
    .check(Schema.isMaxLength(MAX_BOSSES), Schema.isUnique())
    .annotate({ description: 'Its tests, six at most, all of them: races and dated milestones' }),
  note: Schema.NullOr(Text(500)),
}

const SeasonJson = Schema.Struct({
  id: InstantSchema,
  ...FIELDS,
  review: Schema.NullOr(Schema.Struct({ written_on: StatusDay, summary: SummaryJson })),
})
export type Season = typeof SeasonJson.Type

export const SeasonsJson = Schema.Array(SeasonJson).check(
  Schema.makeFilter(
    (seasons) =>
      Arr.every(
        seasons,
        ({ from, to }, index) => from <= to && (seasons[index - 1]?.to ?? '') < from
      ) || 'seasons: in the order of the dates, never two at once'
  )
)
export type SeasonList = ReadonlyArray<Season>

// What is said of a season: what is left out stays as it was, or is still to say for a new one
export const SeasonEditJson = Schema.Struct({
  ...FIELDS,
  review: SummaryJson.annotate({ description: 'What one keeps of it, once its last day is over' }),
}).mapFields(Struct.map(Schema.optionalKey))
export type SeasonEdit = typeof SeasonEditJson.Type

const GONE = 'Cette saison n’existe plus.'
const TOO_EARLY = 'Le bilan s’écrit une fois la saison terminée.'
const LENGTH = { minimum: 28, maximum: 112 }

const lengthOf = ({ from, to }: Span) => daysBetween(from, to) + 1

export type SeasonField = 'from' | 'name' | 'to'
export interface Problem {
  readonly field: SeasonField
  readonly words: string
}

// A season as it is typed, '' while a field is empty, against the others: the first thing wrong with it, in
// the order of the form; null: it may be saved
export const seasonProblem = (
  draft: Pick<Season, 'from' | 'name' | 'to'>,
  others: SeasonList
): Problem | null => {
  if (Str.trim(draft.name) === '') {
    return { field: 'name', words: 'Donne un nom à ta saison.' }
  }
  if (!isDay(draft.from) || !isDay(draft.to)) {
    return {
      field: isDay(draft.from) ? 'to' : 'from',
      words: 'Choisis les deux dates de la saison.',
    }
  }
  if (draft.to <= draft.from) {
    return { field: 'to', words: 'La fin doit être après le début de la saison.' }
  }
  if (!Num.between(lengthOf(draft), LENGTH)) {
    return {
      field: 'to',
      words: 'Ta saison doit durer de 4 à 16 semaines, soit de 28 à 112 jours.',
    }
  }
  return pipe(
    Arr.findFirst(others, ({ from, to }) => from <= draft.to && draft.from <= to),
    Option.map(({ name, from, to }): Problem => ({
      field: 'from',
      words: `Ces dates chevauchent ${quoted(name)} (${dayMonthYear(from)} au ${dayMonthYear(to)}). Choisis une autre période.`,
    })),
    Option.getOrNull
  )
}

// What a season may take, of the parts that are on, null for one that is off. until: a race's own day, the
// day a milestone was reached or its goal closed, null while it is open
interface Choice<Ref> {
  readonly ref: Ref
  readonly name: string
  readonly until: string | null
}
export type GoalChoice = Choice<Instant>
// day: null for a milestone without a date, which stays in a season that has it and enters no other
export type BossChoice = Choice<BossRef> & { readonly day: string | null }
export interface Choices {
  readonly goals: ReadonlyArray<GoalChoice> | null
  readonly races: ReadonlyArray<BossChoice> | null
  readonly milestones: ReadonlyArray<BossChoice> | null
}

// Whether it was still open on a season's first day
export const isOpenAt =
  (from: string) =>
  ({ until }: Pick<Choice<unknown>, 'until'>) =>
    until === null || until >= from

// What is wrong with what is added to a season: it is no longer there, or was over before the first day.
// What it had already stays, whatever became of it
const addedProblems = <Ref>(
  added: ReadonlyArray<Ref>,
  among: ReadonlyArray<Choice<Ref>>,
  { from, gone }: { readonly from: string; readonly gone: string }
): ReadonlyArray<string> =>
  Arr.flatMap(added, (ref) =>
    Option.match(
      Arr.findFirst(among, (one) => Equal.equals(one.ref, ref)),
      {
        onNone: () => [gone],
        onSome: (choice) =>
          isOpenAt(from)(choice)
            ? []
            : [
                `${quoted(choice.name)} était terminé avant le début de la saison. Retire ce choix ou avance le début.`,
              ],
      }
    )
  )

type Kept = Changed<SeasonList, Season>

const seasonOf = (seasons: SeasonList, id: Instant): Result.Result<Season, string> =>
  Result.fromOption(
    Arr.findFirst(seasons, (season) => season.id === id),
    () => GONE
  )

export const byDates = Order.mapInput(Order.String, ({ from }: Season) => from)

// A season put on file, a new one for no id: what is not said stays
export const savedSeason = (
  current: SeasonList | null,
  id: Instant | null,
  { review, ...edit }: SeasonEdit,
  choices: Choices,
  at: number
): Result.Result<Kept, string> =>
  Result.gen(function* () {
    const seasons = current ?? []
    const blank: Season = {
      id: freeInstant(new Set(Arr.map(seasons, (season) => season.id)), at),
      name: '',
      from: '',
      to: '',
      focus_goals: [],
      bosses: [],
      note: null,
      review: null,
    }
    const before = id === null ? blank : yield* seasonOf(seasons, id)
    const said = { ...before, ...edit }
    const others = Arr.filter(seasons, (season) => season.id !== before.id)
    const { day: today } = parisWall(at)
    const [wrong] = [
      ...Arr.map(Arr.fromNullishOr(seasonProblem(said, others)), ({ words }) => words),
      ...addedProblems(Arr.difference(said.focus_goals, before.focus_goals), choices.goals ?? [], {
        from: said.from,
        gone: 'Un des objectifs choisis n’est plus disponible.',
      }),
      ...addedProblems(
        Arr.difference(said.bosses, before.bosses),
        Arr.filter(
          [...(choices.races ?? []), ...(choices.milestones ?? [])],
          ({ day }) => day !== null
        ),
        { from: said.from, gone: 'Un des boss choisis n’est plus disponible.' }
      ),
      ...(review !== undefined && today <= said.to ? [TOO_EARLY] : []),
    ]
    if (wrong !== undefined) {
      return yield* Result.fail(wrong)
    }
    const answer: Season = {
      ...said,
      review: review === undefined ? said.review : { written_on: today, summary: review },
    }
    return { next: Arr.sort([...others, answer], byDates), answer }
  })

export const withoutSeason = (
  current: SeasonList | null,
  id: Instant
): Result.Result<Kept, string> =>
  Result.map(seasonOf(current ?? [], id), (answer) => ({
    next: Arr.filter(current ?? [], (season) => season.id !== id),
    answer,
  }))

// head: the season under way, else the next one, else the last one over; ahead: the others to come, the
// nearest first; past: the others over, the latest first
export interface SeasonsOn {
  readonly head: Season | null
  readonly ahead: SeasonList
  readonly past: SeasonList
}

export const seasonsOn = (seasons: SeasonList, today: string): SeasonsOn => {
  const [over, rest] = Arr.span(seasons, ({ to }) => to < today)
  const past = Arr.reverse(over)
  const [next, ...ahead] = rest
  const [last, ...older] = past
  return next === undefined
    ? { head: last ?? null, ahead, past: older }
    : { head: next, ahead, past }
}

export type SeasonTime = { readonly weeks: number } & (
  | { readonly state: 'ahead'; readonly in_days: number }
  // left: the days after this one, 0 on the last
  | { readonly state: 'active'; readonly week: number; readonly left: number }
  | { readonly state: 'over' }
)

// Its weeks run from its first day on, the last one what is left
export const timeOf = ({ from, to }: Span, today: string): SeasonTime => {
  const weekOf = (day: string) => Math.floor(daysBetween(from, day) / 7) + 1
  const weeks = weekOf(to)
  if (today < from) {
    return { weeks, state: 'ahead', in_days: daysBetween(today, from) }
  }
  return today > to
    ? { weeks, state: 'over' }
    : { weeks, state: 'active', week: weekOf(today), left: daysBetween(today, to) }
}

// What a new season is given to start with: twelve weeks, after the last one on file, from today at the
// earliest
export const nextSpan = (seasons: SeasonList, today: string): Span => {
  const from = Arr.reduce(seasons, today, (day, { to }) => laterDay(day, addDays(to, 1)))
  return { from, to: addDays(from, 83) }
}
