import { longDay } from '../components/format.ts'
import { addDays } from '../days.ts'
import { lighterSession, type StrengthMove } from '../strength/lighter.ts'
import type { Light } from '../today.ts'

import type { StatusKind, StatusPeriod } from './status.ts'

// The morning's decision, without I/O: the night's light, today's plan, the pains and the status
// period → what to do today, in French, and why. The home page's « Ce matin » card and the MCP's
// morning_check say it alike (morning.ts). Conservative by design: when in doubt, hold back.

// What a planned session is (the nutrition plan's day types, strength apart)
export const SESSION_KINDS = ['easy', 'quality', 'long', 'strength'] as const
export type SessionKind = (typeof SESSION_KINDS)[number]

// From the plan as is to no session at all: the day's action is its sessions' heaviest
export const ACTIONS = ['do', 'lighten', 'swap_easy', 'rest'] as const
export type Action = (typeof ACTIONS)[number]

export interface SessionInput {
  readonly name: string
  readonly sport: string | null
  readonly kind: SessionKind
  readonly minutes: number | null
}

export interface PainInput {
  // "tendon rotulien, côté droit", the id without the anatomy catalog
  readonly label: string
  readonly lower_limb: boolean
  // The latest pain logged, and the worst, over the last 7 days (0-10)
  readonly latest: number
  readonly worst: number
}

export interface AheadDay {
  readonly day: string
  readonly kinds: ReadonlyArray<SessionKind>
  // An illness or an injury covers it: no session moves there
  readonly blocked: boolean
}

export interface DecisionInput {
  readonly day: string
  // Null without a verdict: no night synced yet, or too few nights for a normal
  readonly light: Light | null
  readonly status: Pick<StatusPeriod, 'kind' | 'from' | 'to'> | null
  // The pains of 3/10 or more over the last 7 days
  readonly pains: ReadonlyArray<PainInput>
  // Today's sessions still to do (a session done replaces the planned one of its sport)
  readonly sessions: ReadonlyArray<SessionInput>
  // Today's sessions already done
  readonly done: number
  // Today's strength session as the programme prescribes it (empty: none, or not the programme's)
  readonly moves: ReadonlyArray<StrengthMove>
  // The 8 days after today, in order (the 8th only says what follows the 7th)
  readonly ahead: ReadonlyArray<AheadDay>
}

// The thresholds, each with its source
// A pain this high or more on a lower limb, the worst of the last PAIN_DAYS, caps running at easy:
// the strength programme's pain rule (program.ts, stricter than the pain-monitoring model's 5/10,
// Silbernagel et al. 2007, Am J Sports Med 35(6):897-906)
export const PAIN_CAP = 3
// A lower-limb pain this high on its latest report stops running: the pain-monitoring model's
// ceiling (Silbernagel et al. 2007): above 5/10, the load is too much for the tissue
export const PAIN_STOP = 5
// Over these days, ending today: a pain's worst and latest
export const PAIN_DAYS = 7
// The easy run that replaces a quality or long one: a convention (the shortest run that keeps the
// aerobic routine), not a measured threshold; never longer than the session it replaces
export const EASY_SWAP_MIN = 30
// How far a session can move: the week after today
export const MOVE_WITHIN_DAYS = 7

// The anatomy model's regions that are a lower limb (data/anatomy/structures.json)
export const LOWER_LIMB_REGIONS: ReadonlySet<string> = new Set([
  'pelvis',
  'hip',
  'thigh',
  'knee',
  'leg',
  'ankle',
  'foot',
])

type PainLevel = 'none' | 'cap' | 'stop'

// One session in its morning
interface Situation {
  readonly kind: SessionKind
  // A run: the impact the pain rules guard
  readonly run: boolean
  readonly light: Light | null
  readonly status: StatusKind | null
  readonly pain: PainLevel
}

const hard = (kind: SessionKind) => kind === 'quality' || kind === 'long'
const heldBack = (light: Light | null) => light !== 'green'

export const RULE_IDS = [
  'ill',
  'red',
  'injured-run',
  'pain-stop',
  'injured-strength',
  'held-hard',
  'held-strength',
  'pain-cap',
  'pain-easy',
  'plan',
] as const
export type RuleId = (typeof RULE_IDS)[number]

// The rules, the first that matches a session decides it. Sources:
// - ill: the IOC consensus on load and illness (Schwellnus et al. 2016, Br J Sports Med
//   50(17):1043-1052). Stricter than the "neck check" (light training with symptoms above the
//   neck only): the symptoms are not recorded, so any illness rests.
// - red (HRV and resting HR both off their normal) and held back (one off, or Garmin's recovery
//   over 12 h, or no verdict yet): HRV-guided training trains easy or rests when the morning's HRV
//   falls below its normal (Kiviniemi et al. 2007, Eur J Appl Physiol 101(6):743-751; Vesterinen
//   et al. 2016, Med Sci Sports Exerc 48(7):1347-1354). Two signs rest; one keeps the volume and
//   drops the intensity; no verdict counts as one sign.
// - injured: a declared injury stops running until a physio says otherwise.
// - pain: PAIN_STOP and PAIN_CAP above. An easy run with a pain is done, watched.
// - strength held back: lighter.ts.
interface Rule {
  readonly id: RuleId
  readonly when: (session: Situation) => boolean
  readonly action: Action
}
// The plan as is: what every other rule leaves
const PLAN: Rule = { id: 'plan', when: () => true, action: 'do' }
export const RULES: ReadonlyArray<Rule> = [
  { id: 'ill', when: (s) => s.status === 'ill', action: 'rest' },
  { id: 'red', when: (s) => s.light === 'red', action: 'rest' },
  { id: 'injured-run', when: (s) => s.status === 'injured' && s.run, action: 'rest' },
  { id: 'pain-stop', when: (s) => s.pain === 'stop' && s.run, action: 'rest' },
  {
    id: 'injured-strength',
    when: (s) => s.status === 'injured' && s.kind === 'strength',
    action: 'lighten',
  },
  { id: 'held-hard', when: (s) => heldBack(s.light) && hard(s.kind), action: 'swap_easy' },
  {
    id: 'held-strength',
    when: (s) => heldBack(s.light) && s.kind === 'strength',
    action: 'lighten',
  },
  { id: 'pain-cap', when: (s) => s.pain !== 'none' && s.run && hard(s.kind), action: 'swap_easy' },
  { id: 'pain-easy', when: (s) => s.pain !== 'none' && s.run, action: 'do' },
  PLAN,
]

export interface SessionDecision {
  readonly name: string
  readonly kind: SessionKind
  readonly action: Action
  readonly rule: RuleId
  readonly text: string
  // Where it moves to, for a rest that moves it
  readonly move_to: string | null
}

export interface Decision {
  readonly action: Action
  // The line the home page shows and Claude says
  readonly text: string
  readonly why: ReadonlyArray<string>
  readonly sessions: ReadonlyArray<SessionDecision>
}

const KIND_LABEL: Record<SessionKind, string> = {
  easy: 'séance facile',
  quality: 'séance de qualité',
  long: 'sortie longue',
  strength: 'renfo',
}

const isRun = (sport: string | null) => sport !== null && /running/u.test(sport)

// A name without its trailing note: "Nordic curl excentrique (progression)" → "Nordic curl
// excentrique"
const shortName = (name: string) => name.replace(/\s*\([^)]*\)$/u, '')

const listFr = (items: ReadonlyArray<string>, last: string) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} ${last} ${items.at(-1) ?? ''}`

const lowerFirst = (text: string) => `${text.charAt(0).toLowerCase()}${text.slice(1)}`

// The worst lower-limb pain, and the level it sets
const painOf = (pains: ReadonlyArray<PainInput>) => {
  const lower = pains.filter((pain) => pain.lower_limb && pain.worst >= PAIN_CAP)
  const stop = lower
    .filter((pain) => pain.latest >= PAIN_STOP)
    .toSorted((a, b) => b.latest - a.latest)[0]
  const worst = lower.toSorted((a, b) => b.worst - a.worst || b.latest - a.latest)[0]
  const level: PainLevel = stop === undefined ? (worst === undefined ? 'none' : 'cap') : 'stop'
  return { level, stop, worst }
}

// The first day of the week ahead a session can move to: nothing planned, no illness or injury,
// and never the day before a quality session or a long run (the strength placement's rule,
// schedule.ts: hard days stay apart)
export const nextFreeDay = (ahead: ReadonlyArray<AheadDay>): string | null =>
  ahead
    .slice(0, MOVE_WITHIN_DAYS)
    .find(
      (candidate, index) =>
        !candidate.blocked &&
        candidate.kinds.length === 0 &&
        !(ahead[index + 1]?.kinds ?? []).some((kind) => hard(kind))
    )?.day ?? null

const dayWord = (today: string, day: string) =>
  day === addDays(today, 1) ? 'demain' : longDay(day)

const lightenText = (moves: ReadonlyArray<StrengthMove>) => {
  if (moves.length === 0) return 'Version allégée : moitié des séries, sans excentrique ni sauts'
  const lighter = lighterSession(moves)
  const counts = [...new Set(lighter.sets.map((kept) => kept.sets))]
  const sets =
    counts.length === 1 && counts[0] !== undefined
      ? `${counts[0]} série${counts[0] > 1 ? 's' : ''}`
      : 'moitié des séries'
  const swapped = lighter.swapped.map((swap) => shortName(swap.name))
  const instead =
    swapped.length === 0
      ? ''
      : `, sans ${listFr(swapped, 'ni')} (${swapped.length > 1 ? 'leurs régressions' : 'sa régression'} à la place)`
  return `Version allégée : ${sets}${instead}`
}

const sessionText = (
  input: DecisionInput,
  session: SessionInput,
  rule: RuleId,
  action: Action
): { readonly text: string; readonly move_to: string | null } => {
  switch (action) {
    case 'rest': {
      // No run while a pain or an injury stops it: nothing to move it to yet
      if (rule === 'pain-stop' || rule === 'injured-run') {
        return { text: "Pas de course aujourd'hui : repos", move_to: null }
      }
      if (session.kind === 'easy') {
        return { text: 'Repos : saute cette séance facile', move_to: null }
      }
      if (rule === 'ill' && input.status?.to === undefined) {
        return { text: 'Repos, décale-la une fois guéri', move_to: null }
      }
      const to = nextFreeDay(input.ahead)
      return to === null
        ? { text: 'Repos : pas de jour libre sûr cette semaine, saute-la', move_to: null }
        : { text: `Repos, décale à ${dayWord(input.day, to)}`, move_to: to }
    }
    case 'swap_easy':
      return {
        text: `Remplace par ${Math.round(Math.min(session.minutes ?? EASY_SWAP_MIN, EASY_SWAP_MIN))}' facile`,
        move_to: null,
      }
    case 'lighten':
      return { text: lightenText(input.moves), move_to: null }
    case 'do':
      return {
        text:
          rule === 'pain-easy'
            ? `Fais la séance prévue en facile, arrête si la douleur dépasse ${PAIN_CAP}/10`
            : 'Fais la séance prévue',
        move_to: null,
      }
  }
}

const statusWhy = (status: NonNullable<DecisionInput['status']>) => {
  const until = status.to === undefined ? '' : ` jusqu'au ${longDay(status.to)}`
  // A one-day period says its day once
  const span =
    status.to === status.from
      ? `le ${longDay(status.from)}`
      : `depuis le ${longDay(status.from)}${until}`
  switch (status.kind) {
    case 'ill':
      return `malade ${span} : pas d'entraînement`
    case 'injured':
      return `blessure déclarée ${span} : pas de course`
    case 'travel':
      return `en voyage${until} : la séance se fait où tu es`
    case 'holiday':
      return `en vacances${until} : la séance se fait où tu es`
  }
}

const ruleWhy = (
  input: DecisionInput,
  session: SessionInput,
  rule: RuleId,
  pain: ReturnType<typeof painOf>
): string | null => {
  const night = input.light === null ? 'pas de verdict ce matin, prudence' : 'jour orange'
  switch (rule) {
    case 'red':
      return 'jour rouge (HRV et FC au repos hors de leur normale) : repos'
    case 'pain-stop':
      return pain.stop === undefined
        ? null
        : `${pain.stop.label} à ${pain.stop.latest}/10 : pas de course au-delà de ${PAIN_STOP}/10`
    case 'held-hard':
      return `${night} : pas d'intensité (« ${session.name} », ${KIND_LABEL[session.kind]})`
    case 'held-strength':
      return `${night} : renfo allégé, sans excentrique ni pliométrie`
    case 'pain-cap':
      return pain.worst === undefined
        ? null
        : `${pain.worst.label} à ${pain.worst.worst}/10 sur 7 jours : course plafonnée en facile`
    case 'pain-easy':
      return pain.worst === undefined
        ? null
        : `${pain.worst.label} à ${pain.worst.worst}/10 sur 7 jours : arrête si elle dépasse ${PAIN_CAP}/10`
    case 'ill':
    case 'injured-run':
    case 'injured-strength':
    case 'plan':
      // The status says it once, above
      return null
  }
}

// Nothing (left) to do today: what the day is
const freeDayText = (input: DecisionInput, pain: PainLevel): string => {
  if (input.done > 0) return 'Séance du jour faite : place à la récupération'
  if (input.status?.kind === 'ill' || input.light === 'red') return "Repos complet aujourd'hui"
  if (input.status?.kind === 'injured' || pain === 'stop')
    return 'Rien de prévu : repos, pas de course'
  if (heldBack(input.light) || pain === 'cap') {
    return `Rien de prévu : repos, ou ${EASY_SWAP_MIN}' facile au plus`
  }
  return 'Rien de prévu : repos, ou une sortie libre facile'
}

export const decide = (input: DecisionInput): Decision => {
  const pain = painOf(input.pains)
  const decided = input.sessions.map((session) => {
    const situation: Situation = {
      kind: session.kind,
      run: isRun(session.sport),
      light: input.light,
      status: input.status?.kind ?? null,
      pain: pain.level,
    }
    const rule = RULES.find((candidate) => candidate.when(situation)) ?? PLAN
    return {
      session: {
        name: session.name,
        kind: session.kind,
        action: rule.action,
        rule: rule.id,
        ...sessionText(input, session, rule.id, rule.action),
      } satisfies SessionDecision,
      why: ruleWhy(input, session, rule.id, pain),
    }
  })
  const sessions = decided.map(({ session }) => session)
  const why = [
    ...new Set(
      [input.status === null ? null : statusWhy(input.status), ...decided.map((d) => d.why)].filter(
        (line) => line !== null
      )
    ),
  ]
  if (sessions.length === 0) {
    return {
      action: input.done > 0 ? 'do' : 'rest',
      text: freeDayText(input, pain.level),
      why,
      sessions,
    }
  }
  const action = sessions.reduce<Action>(
    (heaviest, { action: next }) =>
      ACTIONS.indexOf(next) > ACTIONS.indexOf(heaviest) ? next : heaviest,
    'do'
  )
  const texts = [...new Set(sessions.map((session) => session.text))]
  const [only] = texts
  const text =
    texts.length > 1 || only === undefined
      ? sessions.map((session) => `${session.name} : ${lowerFirst(session.text)}`).join(' · ')
      : only === 'Fais la séance prévue' && sessions.length > 1
        ? 'Fais les séances prévues'
        : only
  return { action, text, why, sessions }
}
