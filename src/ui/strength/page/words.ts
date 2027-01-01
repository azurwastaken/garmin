import { Array as Arr, Option, String as Str, pipe } from 'effect'

import { plainArea } from '../../../anatomy/area.ts'
import { addDays, daysBetween } from '../../../days.ts'
import { fmt, longDay, nearDay, plural } from '../../../format.ts'
import type { Progression } from '../../../strength/history.ts'
import type { PlannedStrength, WeekProposal } from '../../../strength/strength.ts'

// What the Renfo page says, from its data: the day as one says it, the coach's sentence, the week's
// seven days, each movement's progress. Pure, so that each case has its test.

// A day as said: aujourd'hui, demain, hier, its weekday within the coming week, else in full
export const spokenDay = (day: string, today: string) => {
  const near = nearDay(day, today)
  if (near !== null) {
    return near
  }
  const ahead = daysBetween(today, day)
  const full = longDay(day)
  return ahead > 1 && ahead < 7 ? Str.split(full, ' ')[0] : full
}

// The next session in a sentence: « Séance A jeudi, lourd et lent. »
export const nextWords = (
  next: { readonly day: string; readonly title: string; readonly session: string | null } | null,
  name: string | null,
  today: string
) => {
  if (next === null) {
    return 'Rien de prévu ces deux semaines.'
  }
  const when = spokenDay(next.day, today)
  return next.session === null || name === null
    ? `${next.title}, ${when}.`
    : `Séance ${next.session} ${when}, ${Str.uncapitalize(name)}.`
}

// What a week is held to: « 3 prévues »
export const plannedWords = (target: number) => `${fmt(target)} prévue${target > 1 ? 's' : ''}`

// The week against its target
export const weekWords = (done: number, target: number) => {
  if (target <= 0) {
    return null
  }
  if (done >= target) {
    return `Ta semaine est faite, ${plural(done, 'séance')} sur ${fmt(target)}.`
  }
  if (done === 0) {
    return `Pas encore de séance cette semaine, l’objectif est de ${fmt(target)}.`
  }
  return `${plural(done, 'séance')} faite${done > 1 ? 's' : ''} sur ${fmt(target)} cette semaine.`
}

// The exercises the pain rule lightens
export const flagWords = (count: number) => {
  if (count === 0) {
    return null
  }
  return count === 1
    ? 'Un exercice passe à sa version douce, à cause d’une douleur.'
    : `${fmt(count)} exercices passent à leur version douce, à cause d’une douleur.`
}

// The page's sentence: the next session, the week, what the pains change; out of a phase, the rest
export const leadOf = (options: {
  readonly inPhase: boolean
  readonly next: Parameters<typeof nextWords>[0]
  readonly name: string | null
  readonly today: string
  readonly done: number
  readonly target: number
  readonly flags: number
}) =>
  options.inPhase
    ? pipe(
        [
          nextWords(options.next, options.name, options.today),
          weekWords(options.done, options.target),
          flagWords(options.flags),
        ],
        Arr.filter((sentence) => sentence !== null),
        Arr.join(' ')
      )
    : 'Semaine de récupération, pas de renfo prévu. Une séance à la maison reste possible.'

// --- The week's seven days

type DayState = 'done' | 'watch' | 'proposed' | 'none'

export interface StripDay {
  readonly day: string
  readonly state: DayState
  // The programme's session (A, B…) when known
  readonly session: string | null
  readonly today: boolean
}

// Each day of a week: done (a strength session before today, or today without one to come),
// on the watch's calendar, proposed, or nothing
export const stripOf = (
  proposal: WeekProposal,
  calendar: ReadonlyArray<PlannedStrength>,
  today: string
): ReadonlyArray<StripDay> =>
  Arr.map(Arr.range(0, 6), (offset) => {
    const day = addDays(proposal.week, offset)
    const planned = Arr.findFirst(calendar, (entry) => entry.day === day)
    const proposed = Arr.findFirst(proposal.sessions, (session) => session.day === day)
    const held = proposal.placement.already.includes(day)
    const state = dayState({
      watch: Option.isSome(planned),
      done: held && day <= today,
      proposed: Option.isSome(proposed),
    })
    const session = Option.isSome(planned)
      ? planned.value.session
      : Option.match(proposed, { onNone: () => null, onSome: (each) => each.session })
    return { day, state, session: state === 'done' ? null : session, today: day === today }
  })

// --- A movement's progress

export interface Progress {
  readonly unit: 'kg' | 's' | 'reps'
  // Its readings, oldest first, those without a value left out
  readonly values: ReadonlyArray<number>
  readonly last: number | null
  // The last against the first
  readonly change: number | null
}

// A day's state, the watch's word first
const dayState = (is: {
  readonly watch: boolean
  readonly done: boolean
  readonly proposed: boolean
}): DayState => {
  if (is.watch) {
    return 'watch'
  }
  if (is.done) {
    return 'done'
  }
  return is.proposed ? 'proposed' : 'none'
}

const unitOf = (kg: boolean, held: boolean): Progress['unit'] => {
  if (kg) {
    return 'kg'
  }
  return held ? 's' : 'reps'
}

// A session's reading in a unit: its estimated 1RM, its seconds held or its reps
export const readingOf = (unit: Progress['unit'], point: Progression['points'][number]) => {
  if (unit === 'kg') {
    return point.e1rm_kg
  }
  return unit === 's' ? point.seconds : point.reps
}

// The measure that best shows a movement's progress: the estimated 1RM, else the seconds held,
// else the reps
export const progressOf = ({ points }: Progression): Progress => {
  const kg = Arr.some(points, (point) => point.e1rm_kg !== null)
  const held = !kg && Arr.some(points, (point) => point.seconds > 0)
  const unit = unitOf(kg, held)
  const values = Arr.flatMap(points, (point) => {
    const value = readingOf(unit, point)
    return value === null ? [] : [value]
  })
  const first = values[0]
  const last = values.at(-1)
  return {
    unit,
    values,
    last: last ?? null,
    change: first === undefined || last === undefined || values.length < 2 ? null : last - first,
  }
}

const UNIT_WORD = { kg: 'kg', s: 's', reps: 'reps' } as const

// « +3,5 kg », « −2 reps », « stable »
export const changeWords = ({ change, unit }: Progress) => {
  if (change === null) {
    return null
  }
  const size = Math.abs(change)
  if (size < 0.05) {
    return 'stable'
  }
  return `${change > 0 ? '+' : '−'}${fmt(size, unit === 'kg' ? 1 : 0)}\u00A0${UNIT_WORD[unit]}`
}

// A pain's area as the home says it, capitalised, then its anatomical name when that says more:
// « gastrocnémien médial (mollet), côté droit » is « Mollet droit », « gastrocnémien médial »
export const painName = (label: string) => {
  const area = plainArea(label)
  if (area === null) {
    return { name: Str.capitalize(label), anatomy: null }
  }
  // « ton mollet droit » without its possessive
  const name = Str.capitalize(Str.replace(/^\S+ /u, '')(area.said))
  const anatomy = pipe(
    label,
    Str.replace(/, côté (?:gauche|droit)$/u, ''),
    Str.replace(/ \([^)]+\)/u, '')
  )
  return {
    name,
    anatomy: Str.startsWith(Str.toLowerCase(anatomy))(Str.toLowerCase(name)) ? null : anatomy,
  }
}

// A text's first sentence, cut before a list (« : ») too, ended by its full stop: what a card says
// in one line, the whole text in a fold. What stands between « and » is a name, never cut
export const firstSentence = (text: string) =>
  pipe(
    Str.match(/^((?:«[^»]*»|[^«])+?)(?: :|\. )/u)(text),
    Option.match({ onNone: () => text, onSome: (found) => `${found[1]}.` })
  )
