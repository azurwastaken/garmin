import { Number as Num, Option, Schema } from 'effect'
import { UiSchema } from 'effect/ui'

import type { Instant } from '../../caffeine/intake.ts'
import { daysBetween, nightBefore, parisWall } from '../../days.ts'
import { SHOWN_DAYS } from '../../goals/adherence.ts'

// A guided session, without I/O. Its clock is the time of day: a session holds what was last done by
// hand, and where it stands is worked out from there, so that a phone locked, a tab asleep or a page
// loaded again find what a count of every second would have.

export const MINUTE = 60_000
export const REST = 5 * MINUTE

const PartJson = Schema.Literals(['work', 'rest'])

// started: when it began (epoch ms), the day its minutes are for; done: what was done of its part, in ms
const heldFields = { started: Schema.Finite, part: PartJson, done: Schema.Finite }

export const StageJson = UiSchema.TaggedEnum({
  Ready: {},
  // since: when it last went on, its part done so far then
  Running: { ...heldFields, since: Schema.Finite },
  Paused: heldFields,
  // Held while « Arrêter ici ? » is asked
  Asked: heldFields,
  // The work done, whole or cut short; sent: the day's total as it was last sent to be written, the same
  // when it is sent again
  Ended: { started: Schema.Finite, done: Schema.Finite, sent: Schema.NullOr(Schema.Finite) },
})
export type Stage = typeof StageJson.Type
export type Ended = Extract<Stage, { readonly _tag: 'Ended' }>
type Running = Extract<Stage, { readonly _tag: 'Running' }>
type UnderWay = Extract<Stage, { readonly _tag: 'Asked' | 'Paused' | 'Running' }>

// A breath's phases, each of so many seconds
const CycleJson = Schema.Literals([4, 5])
export type Cycle = typeof CycleJson.Type

export const SettingsJson = Schema.Struct({
  // The work, and the pause half way through it (0: none), in ms
  work: Schema.Finite,
  rest: Schema.Finite,
  // Of a session of breathing
  cycle: Schema.NullOr(CycleJson),
  chime: Schema.Boolean,
  // Whether the circle moves; null: as the device asks
  moves: Schema.NullOr(Schema.Boolean),
})
export const SessionJson = Schema.Struct({ ...SettingsJson.fields, stage: StageJson })
export type Session = typeof SessionJson.Type
type Length = Pick<Session, 'rest' | 'work'>

// Where a part ends: the work stops half way for its pause, once; none is one of no length
const endOf = ({ work, rest }: Length, { part, done }: UnderWay) => {
  if (part === 'rest') {
    return rest
  }
  return done < work / 2 ? work / 2 : work
}

export const isUnderWay = (stage: Stage): stage is UnderWay =>
  stage._tag !== 'Ready' && stage._tag !== 'Ended'

const doneAt = (stage: UnderWay, now: number) =>
  stage._tag === 'Running' ? stage.done + Math.max(0, now - stage.since) : stage.done

const workedAt = (length: Length, stage: Stage, now: number) => {
  if (stage._tag === 'Ready') {
    return 0
  }
  if (stage._tag === 'Ended') {
    return stage.done
  }
  return stage.part === 'rest' ? length.work / 2 : doneAt(stage, now)
}

export const dayOf = ({ started }: { readonly started: number }) => parisWall(started).day

// The pause comes and goes by itself, the work ends at its last second
const ranOn = (length: Length, stage: Running, now: number): Stage => {
  const { started, part, done, since } = stage
  const end = endOf(length, stage)
  const at = since + end - done
  if (now < at) {
    return stage
  }
  if (part === 'work' && end === length.work) {
    return StageJson.Ended({ started, done: end, sent: null })
  }
  const next: Running =
    part === 'work'
      ? StageJson.Running({ started, part: 'rest', since: at, done: 0 })
      : StageJson.Running({ started, part: 'work', since: at, done: length.work / 2 })
  return ranOn(length, next, now)
}

// Where the time of day alone leads: as its clock runs on; then, past the night after its day, over with
// what it worked
const reached = (length: Length, stage: Stage, now: number): Stage => {
  const at = stage._tag === 'Running' ? ranOn(length, stage, now) : stage
  return isUnderWay(at) && dayOf(at) < nightBefore(parisWall(now))
    ? StageJson.Ended({ started: at.started, done: workedAt(length, at, now), sent: null })
    : at
}

// look: the clock alone; ask: « Arrêter », which holds it; end: « Arrêter ici »; leave: its minutes not noted
export const MoveJson = Schema.Literals([
  'look',
  'start',
  'pause',
  'resume',
  'skip',
  'ask',
  'end',
  'leave',
])
export type Move = typeof MoveJson.Type

// Every change of a session's stage; one that has no meaning where it stands leaves it there
export const moved = (length: Length, stage: Stage, move: Move, now: number): Stage => {
  const at = reached(length, stage, now)
  if (move === 'leave') {
    return StageJson.Ready()
  }
  if (move === 'start' && at._tag === 'Ready') {
    return StageJson.Running({ started: now, part: 'work', since: now, done: 0 })
  }
  if (!isUnderWay(at)) {
    return at
  }
  const { started, part } = at
  const held = { started, part, done: doneAt(at, now) }
  switch (move) {
    case 'look':
    case 'start': {
      return at
    }
    case 'pause': {
      return StageJson.Paused(held)
    }
    case 'resume': {
      return at._tag === 'Running' ? at : StageJson.Running({ ...held, since: now })
    }
    case 'skip': {
      return part === 'rest'
        ? StageJson.Running({ started, part: 'work', since: now, done: length.work / 2 })
        : at
    }
    case 'ask': {
      return StageJson.Asked(held)
    }
    case 'end': {
      return StageJson.Ended({ started, done: workedAt(length, at, now), sent: null })
    }
  }
}

// What a page shows of a session, in whole seconds: the part it is in, how long that is and what is
// left of it, and the work done
export interface Reading {
  readonly part: typeof PartJson.Type
  readonly total: number
  readonly left: number
  readonly worked: number
}

const secondsOf = (ms: number) => Math.floor(ms / 1000)

export const readingOf = (session: Session, now: number): Reading => {
  const { stage } = session
  const worked = secondsOf(workedAt(session, stage, now))
  if (isUnderWay(stage) && stage.part === 'rest') {
    const total = secondsOf(session.rest)
    return { part: 'rest', total, left: total - secondsOf(doneAt(stage, now)), worked }
  }
  const total = secondsOf(session.work)
  return { part: 'work', total, left: total - worked, worked }
}

// The minutes to propose for its day, which holds `noted` already: a tick is a day's total. Those chosen
// once the work is whole, as they were written (to the ten-thousandth, six whole ms), else the whole
// ones; none under one
export const minutesOf = ({ work }: Length, done: number, noted: number): number | null => {
  const minutes = done >= work ? work / MINUTE : Math.floor(done / MINUTE)
  return minutes < 1 ? null : Num.round(noted + minutes, 4)
}

// --- What the browser keeps

// One an action; one for the sessions of none
export const sessionKey = (action: Instant | null) => `garmin.goals.session.${action ?? 'free'}`

const KeptJson = Schema.fromJsonString(SessionJson)
const readKept = Schema.decodeUnknownOption(KeptJson)
const writeKept = Schema.encodeOption(KeptJson)

// What is kept, as the time of day has it now; null too when it does not read
export const sessionIn = (kept: string | null, now: number): Session | null =>
  Option.match(readKept(kept), {
    onNone: () => null,
    onSome: (session) => ({ ...session, stage: moved(session, session.stage, 'look', now) }),
  })

// Kept from its start on
export const keptOf = (session: Session): string | null =>
  session.stage._tag === 'Ready' ? null : Option.getOrNull(writeKept(session))

// An end leaves nothing to note when it is of no action, when the goals no longer tell what its day holds
// (before `since`, the first day of its action as it is now, or too far back), or when it is under a
// minute and nothing was sent of it
const hasNothing = (
  session: Session,
  { started, done, sent }: Ended,
  since: string | null,
  now: number
) => {
  const day = dayOf({ started })
  return (
    since === null ||
    day < since ||
    daysBetween(day, parisWall(now).day) >= SHOWN_DAYS ||
    (sent ?? minutesOf(session, done, 0)) === null
  )
}

// A session as a page loaded finds it: held where the clock had led it, or over, its minutes to note;
// null when nothing is left to do of it
export const foundOf = (kept: string | null, since: string | null, now: number): Session | null => {
  const session = sessionIn(kept, now)
  if (session === null) {
    return null
  }
  const stage = moved(session, session.stage, 'pause', now)
  return stage._tag === 'Ended' && hasNothing(session, stage, since, now)
    ? null
    : { ...session, stage }
}

// What a session left still asks for: to be taken up, or its minutes noted; null when nothing is left of it
export const LeftJson = Schema.Literals(['held', 'over'])
export const leftOf = (
  kept: string | null,
  since: string,
  now: number
): typeof LeftJson.Type | null => {
  const session = foundOf(kept, since, now)
  if (session === null) {
    return null
  }
  return session.stage._tag === 'Ended' ? 'over' : 'held'
}

// --- The breath

const PHASES = {
  4: ['Inspire', 'Bloque', 'Expire', 'Bloque'],
  5: ['Inspire', 'Expire'],
} as const satisfies Record<Cycle, ReadonlyArray<string>>

// size: the circle's at the end of the second under way, from 0, the lungs empty, to 1
interface Breath {
  readonly word: 'Inspire' | 'Bloque' | 'Expire'
  readonly left: number
  readonly size: number
}

export const breathOf = (cycle: Cycle, worked: number): Breath => {
  const phases = PHASES[cycle]
  const at = Math.floor(worked / cycle) % phases.length
  const into = worked % cycle
  const word = phases[at] ?? phases[0]
  const share = (into + 1) / cycle
  const sizes = { Inspire: share, Bloque: at === 1 ? 1 : 0, Expire: 1 - share }
  return { word, left: cycle - into, size: sizes[word] }
}

// --- A look

export const PassedJson = Schema.Literals(['part', 'phase', 'end'])
type Passed = typeof PassedJson.Type

// The session as the clock alone leads it, and what it came to since `was`: another part, another phase
// of the breath, its end; null: nothing new
export const lookedAt = (session: Session, was: number, now: number) => {
  const next = { ...session, stage: moved(session, session.stage, 'look', now) }
  const from = readingOf(session, was)
  const to = readingOf(next, now)
  const passed = (): Passed | null => {
    if (next.stage._tag !== session.stage._tag) {
      return 'end'
    }
    if (from.part !== to.part) {
      return 'part'
    }
    const { cycle } = session
    return cycle !== null && breathOf(cycle, from.worked).word !== breathOf(cycle, to.worked).word
      ? 'phase'
      : null
  }
  return { session: next, passed: passed() }
}
