import { Array as Arr, pipe } from 'effect'

import { addDays, parisWall } from '../../days.ts'
import { boardOf } from '../../memory/thing.ts'
import type { Thing, Things } from '../../memory/thing.ts'

// The memory's things by when they matter, as the page shows them: late, today, tomorrow, within
// the week, later, without a date, and what is done. A thing ticked a moment ago keeps its place,
// shown done, so that a second tap takes it back; it joins the done ones at the next read.

export type ShelfKey = 'late' | 'today' | 'tomorrow' | 'week' | 'later' | 'undated'

export interface Shelf {
  readonly key: ShelfKey
  readonly title: string
  readonly things: Things
}

const SHELVES: ReadonlyArray<ShelfKey> = ['late', 'today', 'tomorrow', 'week', 'later', 'undated']

const TITLES: Record<ShelfKey, string> = {
  late: 'En retard',
  today: 'Aujourd’hui',
  tomorrow: 'Demain',
  week: 'Dans la semaine',
  later: 'Plus tard',
  undated: 'Sans date',
}

// How long a thing ticked done stays where it was, at least: the page reads again every minute
export const SETTLE_MS = 20_000

const settling = (thing: Thing, at: number) =>
  thing.done !== null && at - Date.parse(thing.done) < SETTLE_MS

// Which shelf of the days to come: tomorrow, the six days after today, or later
const aheadOf = (thing: Thing, today: string): ShelfKey => {
  const day = thing.due?.day ?? today
  if (day <= addDays(today, 1)) {
    return 'tomorrow'
  }
  return day <= addDays(today, 6) ? 'week' : 'later'
}

// The shelves, each thing on one, those without any thing left out; the done ones apart, the
// latest first. `at` is the server's clock (epoch ms)
export const shelvesOf = (
  things: Things,
  at: number
): { readonly shelves: ReadonlyArray<Shelf>; readonly done: Things } => {
  const today = parisWall(at).day
  // A thing just ticked is placed as if it were not done yet
  const placed = Arr.map(things, (thing) =>
    settling(thing, at) ? { ...thing, done: null } : thing
  )
  const board = boardOf(placed, at)
  // The things themselves, done or not, where the board put them
  const real = new Map(Arr.map(things, (thing) => [thing.id, thing]))
  const own = (list: Things) => Arr.map(list, (thing) => real.get(thing.id) ?? thing)
  const ahead = (key: ShelfKey) => Arr.filter(board.later, (thing) => aheadOf(thing, today) === key)
  const lists: Record<ShelfKey, Things> = {
    late: board.late,
    today: board.today,
    tomorrow: ahead('tomorrow'),
    week: ahead('week'),
    later: ahead('later'),
    undated: board.undated,
  }
  return {
    shelves: pipe(
      SHELVES,
      Arr.filter((key) => lists[key].length > 0),
      Arr.map((key) => ({ key, title: TITLES[key], things: own(lists[key]) }))
    ),
    done: board.done,
  }
}
