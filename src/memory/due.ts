import { Array as Arr, Option, Order, Result, Schema, String as Str, pipe } from 'effect'

import { ClockSchema } from '../caffeine/intake.ts'
import { addDays, isDay, parisWall } from '../days.ts'
import { StatusDay } from '../morning/status.ts'

import { clocksIn, pad } from './clocks.ts'
import type { Clock } from './clocks.ts'
import { doneIn, foldedOf, writtenOf } from './done.ts'
import { DATE, MOVED, namedIn, weekdayOf } from './named.ts'
import type { Named, Said } from './named.ts'

// The day, and the clock when one is said, of a thing to remember, read out of what the user
// wrote in French, without I/O (RULES « Memory »). Nothing is guessed: what it cannot read has no
// date, and the page says back what was understood. Neither Effect nor Intl parses a French date.
//
// Four steps: every day the line names, each where it stands; the days side by side made one; the
// earliest of those due; its clock. The days are named.ts's, the clocks clocks.ts's; here, which
// one is due and its clock.

export const DueJson = Schema.Struct({ day: StatusDay, clock: Schema.NullOr(ClockSchema) })
export type Due = typeof DueJson.Type

// --- Which one is due

// Days side by side: only spaces, « le », « de » or « du » between them. Each blank is read one
// way only, after a word or at the start: a group that holds \s+ and repeats tries every way to cut
// a long blank, and one line pasted from a table would stop the server
const BESIDE = /^\s*(?:(?:le|de|du)(?![a-z])\s*)*$/u

// Two days side by side made one: a weekday in its week, a day N in its month, or the more
// precise kept; two of one kind stay two
const combined = (a: Named, b: Named): Option.Option<Named> => {
  const place = { start: a.start, end: b.end }
  const weekday = a.weekday ?? b.weekday
  const week = a.week === undefined ? b.week : a.week
  if (weekday !== undefined && week !== undefined) {
    return Option.some({
      ...place,
      rank: DATE,
      day: week === null ? null : addDays(week, (weekday + 6) % 7),
    })
  }
  const nth = a.nth ?? b.nth
  const month = a.month === undefined ? b.month : a.month
  if (nth !== undefined && month !== undefined) {
    const day = month === null ? '' : `${Str.slice(month, 0, 8)}${pad(nth)}`
    return Option.some({ ...place, rank: DATE, day: isDay(day) ? day : null })
  }
  if (a.rank === b.rank) {
    return Option.none()
  }
  return Option.some({ ...(a.rank > b.rank ? a : b), ...place })
}

// Two days that say the same day, with a comma, a dash, a colon or a bracket between, or side by
// side: « mardi, 12 janvier 14h », « demain (vendredi) 10h », « demain 25/12 à 10h »
const APART = /^\s*(?:(?:[,:()[\]-]|(?:le|de|du)(?![a-z]))\s*)*$/u
const fallsOn = (day: Named, date: string) =>
  day.weekday !== undefined && weekdayOf(date) === day.weekday
const sameDay = (a: Named, b: Named) =>
  a.day !== null && b.day !== null && (a.day === b.day || fallsOn(a, b.day) || fallsOn(b, a.day))
const sameOne = (a: Named, b: Named): Option.Option<Named> =>
  sameDay(a, b)
    ? Option.some({ ...(a.rank >= b.rank ? a : b), start: a.start, end: b.end })
    : Option.none()

const joined = (text: string, days: ReadonlyArray<Named>) =>
  Arr.reduce(days, Arr.empty<Named>(), (one, next) =>
    pipe(
      Arr.last(one),
      Option.flatMap((last) => {
        const gap = Str.slice(text, last.end, next.start)
        if (BESIDE.test(gap)) {
          return Option.orElse(combined(last, next), () => sameOne(last, next))
        }
        return APART.test(gap) ? sameOne(last, next) : Option.none()
      }),
      Option.match({
        onNone: () => [...one, next],
        onSome: (both) => [...Arr.dropRight(one, 1), both],
      })
    )
  )

type DueDay = Named & { readonly day: string }
const isDue = (day: Named): day is DueDay => day.day !== null
const earliest = (dues: ReadonlyArray<Due>) =>
  Option.getOrNull(
    Arr.head(
      Arr.sort(
        dues,
        Order.mapInput(Order.String, (due: Due) => due.day)
      )
    )
  )

interface Now {
  readonly day: string
  readonly clock: string
}

// In a clause that says something done, a day that is today is due only with a clock still ahead:
// « pris mon comprimé ce matin » is no thing to do
const doneAlready = (due: Due, now: Now) =>
  due.day === now.day && (due.clock === null || due.clock < now.clock)

// Whether the clause at a place says something done, for a day or for a lone clock (done.ts)
type SaysDone = (place: number, lone: boolean) => boolean

// --- Its clock

const distance = (clock: Clock, day: Named) =>
  Math.max(clock.start - day.end, day.start - clock.end, 0)
const nearestDay = (clock: Clock, days: ReadonlyArray<Named>) =>
  Arr.reduce(days, Option.none<Named>(), (best, day) =>
    Option.isSome(best) && distance(clock, best.value) <= distance(clock, day)
      ? best
      : Option.some(day)
  )

// The clock of the due day: its own, else the clocks given to it, figures over the word of the
// day, the earliest first (« départ 14h04 arrivée 16h02 samedi »). A word of the day said of today whose clock is past (« ce soir » at
// 20:30) gives the day alone: the thing is not late the moment it is kept
const clockOf = (
  due: DueDay,
  days: ReadonlyArray<Named>,
  clocks: ReadonlyArray<Clock>,
  now: Now
) => {
  if (due.clock !== undefined) {
    return due.clock
  }
  const given = Arr.filter(clocks, (clock) => Option.contains(nearestDay(clock, days), due))
  return pipe(
    Arr.sort(
      given,
      Order.combine(
        Order.mapInput(Order.Boolean, (clock: Clock) => clock.word),
        Order.mapInput(Order.String, (clock: Clock) => clock.clock)
      )
    ),
    Arr.head,
    Option.filter(
      ({ clock, word, anchor }) =>
        !(word && anchor !== 'at' && due.day === now.day && clock < now.clock)
    ),
    Option.map(({ clock }) => clock),
    Option.getOrNull
  )
}

// What was moved is where it was moved to: the last day named is the due one, with its own clock
// or the last one of the line (« rdv de mardi 14h décalé à 15h »)
const byPlace = (clocks: ReadonlyArray<Clock>) =>
  Arr.sort(
    clocks,
    Order.mapInput(Order.Number, (clock: Clock) => clock.start)
  )
const movedTo = (days: ReadonlyArray<Named>, clocks: ReadonlyArray<Clock>): Due | null =>
  pipe(
    Arr.last(days),
    Option.filter(isDue),
    Option.map((day) => ({
      day: day.day,
      clock:
        day.clock ?? Option.getOrNull(Option.map(Arr.last(byPlace(clocks)), ({ clock }) => clock)),
    })),
    Option.getOrNull
  )

// A lone clock, in a line that names no day, counts only after « à », « vers » or « avant »:
// today, or tomorrow when it is past; past in a clause that says something done, it is a note.
// After « après » it counts while it is ahead, and not at all once past. Moved, it is the last one
// (« point à 14h décalé à 16h »)
const loneClock = (
  clocks: ReadonlyArray<Clock>,
  now: Now,
  saysDone: SaysDone,
  moved: boolean
): Due | null =>
  pipe(
    Arr.filter(byPlace(clocks), (clock) => clock.anchor !== null),
    moved ? Arr.last : Arr.head,
    Option.flatMap(({ start, clock, anchor }) => {
      if (clock >= now.clock) {
        return Option.some({ day: now.day, clock })
      }
      return anchor === 'after' || saysDone(start, true)
        ? Option.none()
        : Option.some({ day: addDays(now.day, 1), clock })
    }),
    Option.getOrNull
  )

// Before 04:00 on the wall clock the night still belongs to the evening before
const NIGHT_ENDS = '04:00'

// The day and the clock read out of `text`, said at `at` (epoch ms) in Paris; null when it says
// none, or names only days that are not due
export const dueIn = (text: string, at: number): Due | null => {
  const now = parisWall(at)
  const written = writtenOf(text)
  const folded = foldedOf(written)
  const said: Said = {
    text: folded,
    today: now.day,
    evening: now.clock < NIGHT_ENDS ? addDays(now.day, -1) : now.day,
    at,
    anniversary: /anniv/u.test(folded),
    moved: MOVED.test(folded),
  }
  const saysDone = doneIn(written, folded)
  const found = namedIn(said)
  const days = joined(folded, found)
  const clocks = clocksIn(folded, found)
  if (Arr.isReadonlyArrayEmpty(days)) {
    return loneClock(clocks, now, saysDone, said.moved)
  }
  if (said.moved) {
    return movedTo(days, clocks)
  }
  return earliest(
    Arr.filterMap(days, (day): Result.Result<Due, void> => {
      if (!isDue(day)) {
        return Result.failVoid
      }
      const due = { day: day.day, clock: clockOf(day, days, clocks, now) }
      return doneAlready(due, now) && saysDone(day.start, false)
        ? Result.failVoid
        : Result.succeed(due)
    })
  )
}

// A date as typed in the two fields of a thing: both empty is no date; a clock needs its day
export const dueTyped = (typed: {
  readonly day: string
  readonly clock: string
}): Result.Result<Due | null, string> => {
  const day = Str.trim(typed.day)
  const clock = Str.trim(typed.clock)
  if (day === '') {
    return clock === ''
      ? Result.succeed(null)
      : Result.fail('Une heure sans jour ne se garde pas : donne aussi le jour.')
  }
  if (!isDay(day)) {
    return Result.fail(`« ${day} » n’est pas un jour.`)
  }
  if (clock !== '' && !Schema.is(ClockSchema)(clock)) {
    return Result.fail(`« ${Str.trim(typed.clock)} » n’est pas une heure (HH:MM).`)
  }
  return Result.succeed({ day, clock: clock === '' ? null : clock })
}
