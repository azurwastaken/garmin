import { Array as Arr, DateTime, Option, Order, String as Str, pipe } from 'effect'

import { plainArea } from '../anatomy/area.ts'
import { parisInstant } from '../days.ts'
import type { NoteBody } from '../journal/note.ts'
import type { Morning } from '../morning/morning.ts'

import type { WeekActivity } from './week.ts'

// After a session run with a pain, the coach asks how it is, without I/O: a session done today on
// foot or in strength, a pain the morning counts on what it loads, and no note of that pain since the
// session ended. The answer is a note like its last one (the same place, side and kind), one tap.

export interface PainAsk {
  // Stable for the day: the session and the pain
  readonly key: string
  // « Ton mollet droit, après cette sortie ? »
  readonly question: string
  // The note's text but its figure: « après cette sortie »
  readonly after: string
  // The note written, but its pain
  readonly body: Omit<NoteBody, 'pain' | 'point' | 'since'>
}

export interface PainAskInput {
  // The body map is on
  readonly body: boolean
  readonly pains: Morning['pains']
  // Today's
  readonly activities: ReadonlyArray<WeekActivity>
  // The journal's recent notes, their pain when pinned
  readonly notes: ReadonlyArray<{ readonly time: string; readonly body: NoteBody | null }>
}

type Load = 'foot' | 'strength'

const FOOT = ['running', 'walking', 'hiking']

const loadOf = (sport: string): Load | null => {
  if (Str.includes('strength')(sport)) {
    return 'strength'
  }
  return Arr.some(FOOT, (part) => Str.includes(part)(sport)) ? 'foot' : null
}

// What the session is called in the question
const sessionWords = (sport: string, load: Load) => {
  if (load === 'strength') {
    return 'cette séance de renfo'
  }
  if (Str.includes('walking')(sport)) {
    return 'cette marche'
  }
  return Str.includes('hiking')(sport) ? 'cette rando' : 'cette sortie'
}

// When the session ended, epoch ms
const endOf = (activity: WeekActivity) =>
  Option.map(
    parisInstant(activity.day, activity.clock),
    (start) => start + activity.elapsed_minutes * 60_000
  )

const epochOf = (time: string) =>
  Option.map(DateTime.make(time), (instant) => DateTime.toEpochMillis(instant))

const latestFirst = Order.flip(Order.mapInput(Order.String, (note: { time: string }) => note.time))
const byStart = Order.mapInput(
  Order.String,
  (session: { readonly activity: WeekActivity }) => session.activity.clock
)

export const painAskOf = (input: PainAskInput): PainAsk | null => {
  if (!input.body) {
    return null
  }
  const sessions = Arr.flatMap(input.activities, (activity) => {
    const load = loadOf(activity.sport)
    return load === null ? [] : [{ activity, load }]
  })
  // The latest session on foot or in strength
  const session = Arr.last(Arr.sort(sessions, byStart))
  if (Option.isNone(session)) {
    return null
  }
  const { activity, load } = session.value
  const ended = Option.getOrElse(endOf(activity), () => Infinity)
  const notes = Arr.sort(input.notes, latestFirst)
  return pipe(
    input.pains,
    // On foot the legs and the trunk carry the session, in strength all but what is never loaded
    Arr.filter((pain) => pain.latest > 0 && pain.zone !== 'unloaded'),
    Arr.findFirst((pain) => {
      const same = Arr.filter(
        notes,
        (note) => note.body?.structure === pain.structure && note.body.side === pain.side
      )
      const since = Arr.some(same, (note) =>
        Option.exists(epochOf(note.time), (time) => time >= ended)
      )
      return since ? Option.none() : Option.map(Arr.head(same), (last) => ({ pain, last }))
    }),
    Option.flatMap(({ pain, last }) =>
      last.body === null
        ? Option.none()
        : Option.some({
            pain,
            body: {
              structure: pain.structure,
              side: pain.side,
              kind: last.body.kind,
              when: last.body.when,
            },
          })
    ),
    Option.map(({ pain, body }): PainAsk => {
      const area = plainArea(pain.label)
      const after = `après ${sessionWords(activity.sport, load)}`
      return {
        key: `${activity.id} ${pain.structure} ${pain.side}`,
        question: `${area === null ? 'Ta douleur notée' : Str.capitalize(area.said)}, ${after}\u00A0?`,
        after,
        body,
      }
    }),
    Option.getOrNull
  )
}
