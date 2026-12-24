import { Array as Arr, Option, Order, Result, Schema, String as Str, pipe } from 'effect'

import { ClockSchema } from '../caffeine/intake.ts'
import { addDays, isDay, parisWall } from '../days.ts'
import { StatusDay } from '../morning/status.ts'
import { fold } from '../words.ts'

import { clocksIn, pad } from './clocks.ts'
import type { Clock } from './clocks.ts'
import { DATE, namedIn } from './named.ts'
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

const joined = (text: string, days: ReadonlyArray<Named>) =>
  Arr.reduce(days, Arr.empty<Named>(), (one, next) =>
    pipe(
      Arr.last(one),
      Option.filter((last) => BESIDE.test(Str.slice(text, last.end, next.start))),
      Option.flatMap((last) => combined(last, next)),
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

// What says something done, for a day that is today: pris, vu (not « vu que »), bu (never « bus »),
// reçu, mangé, payé, appelé, envoyé, donné, « faite », and « fait » only first in the line or right
// after « ai », « été », « déjà » or « bien » (« au fait », « il fait froid » say nothing done). Read
// in the text as written: « mangé » is not « mange »
const DONE_TODAY =
  /(?<!\p{L})(?:(?:pris|reçu|mangé|payé|appelé|envoyé|donné)(?:es?|s)?|vu(?:es?|s)?(?!\p{L})(?!\s+que(?!\p{L}))|bu(?:es?)?|faites?)(?!\p{L})|(?:^\s*|(?<!\p{L})(?:ai|été|déjà|bien)\s+)fait(?!\p{L})/u

// In a line that says something done, a day that is today is due only with a clock still ahead:
// « pris mon comprimé ce matin » is no thing to do
const doneAlready = (due: Due, now: Now) =>
  due.day === now.day && (due.clock === null || due.clock < now.clock)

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
// day, the nearest first. A word of the day said of today whose clock is past (« ce soir » at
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
        Order.mapInput(Order.Number, (clock: Clock) => distance(clock, due))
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

// What says something done, for a lone clock, read in the text as written: « mangé » is not
// « mange », « bus » is not « bu »
const DONE =
  /(?<!\p{L})(?:(?:pris|fait|vu|reçu|mangé|payé|appelé|envoyé|donné)e?s?|bu(?:es?)?|déjà|dernier|dernière)(?!\p{L})/u

// A lone clock, in a line that names no day, counts only after « à », « vers » or « avant »:
// today, or tomorrow when it is past; past in a line that says something done, it is a note.
// After « après » it counts while it is ahead, and not at all once past
const loneClock = (clocks: ReadonlyArray<Clock>, now: Now, written: string): Due | null =>
  pipe(
    Arr.findFirst(clocks, (clock) => clock.anchor !== null),
    Option.flatMap(({ clock, anchor }) => {
      if (clock >= now.clock) {
        return Option.some({ day: now.day, clock })
      }
      return anchor === 'after' || DONE.test(written)
        ? Option.none()
        : Option.some({ day: addDays(now.day, 1), clock })
    }),
    Option.getOrNull
  )

// The day and the clock read out of `text`, said at `at` (epoch ms) in Paris; null when it says
// none, or names only days that are not due
export const dueIn = (text: string, at: number): Due | null => {
  const now = parisWall(at)
  const folded = Str.replaceAll('’', "'")(fold(text))
  const said: Said = { text: folded, today: now.day, at, anniversary: /anniv/u.test(folded) }
  const written = Str.toLowerCase(Str.normalize('NFC')(text))
  const found = namedIn(said)
  const days = joined(folded, found)
  const clocks = clocksIn(folded, found)
  if (Arr.isReadonlyArrayEmpty(days)) {
    return loneClock(clocks, now, written)
  }
  const saysDone = DONE_TODAY.test(written)
  return earliest(
    Arr.filterMap(days, (day): Result.Result<Due, void> => {
      if (!isDue(day)) {
        return Result.failVoid
      }
      const due = { day: day.day, clock: clockOf(day, days, clocks, now) }
      return saysDone && doneAlready(due, now) ? Result.failVoid : Result.succeed(due)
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
