import { Array as Arr, Number as Num, Option, String as Str, pipe } from 'effect'

import { SHORT_NIGHT_H } from '../caffeine/kinetics.ts'
import { fmt } from '../format.ts'
import { MEAL_KINDS } from '../meals/meal.ts'
import type { MealKind } from '../meals/meal.ts'
import type { StatusPeriod } from '../morning/status.ts'
import type { Light, Verdict } from '../today.ts'
import { AppRoute } from '../ui/routes.ts'

import type { Brief, DayGarmin, Energy, Moment, Part, Span } from './day.ts'
import { sleepSaid } from './moments.ts'
import type { WeekActivity } from './week.ts'

// The coach's words at the top of the home page, without I/O: a hello, one to three short
// sentences, the one thing to do now. Facts first, then what to do; figures that have a page are
// spans with their link. The morning's decision is said as it is, never reworded.

export interface BriefInput {
  readonly part: Part
  // The night's verdict; null while the part `today` is off
  readonly verdict: Verdict | null
  // Last night's sleep
  readonly sleep_s: number | null
  // The morning's decision.text; null while the part `today` is off
  readonly decision: string | null
  readonly status: StatusPeriod | null
  // The morning's pains, the worst now first
  readonly pains: ReadonlyArray<{
    readonly label: string
    readonly latest: number
    readonly trend: 'worse' | 'steady' | 'better'
  }>
  // Today's
  readonly activities: ReadonlyArray<WeekActivity>
  readonly energy: Energy | null
  readonly bed: { readonly clock: string; readonly sleep_s: number } | null
  // The day's, timed and anytime
  readonly moments: ReadonlyArray<Moment>
  readonly garmin: DayGarmin
}

type Line = ReadonlyArray<Span>

const HELLO: Record<Part, string> = {
  morning: 'Bonjour.',
  afternoon: 'Bon après-midi.',
  evening: 'Bonsoir.',
  night: 'Il est tard.',
}

const link = (text: string, href: string): Span => ({ text, href })
const sleepLink = (seconds: number) => link(sleepSaid(seconds), AppRoute.Sleep.href())

// --- The night

const isShort = (sleep_s: number | null) => sleep_s !== null && sleep_s < SHORT_NIGHT_H * 3600

// What the body says after the night's length, a short night or not
const AFTER: Record<Light, string> = {
  green: ', et ton cœur est calme.',
  orange: ', mais ton corps récupère encore.',
  red: ', mais ton corps demande du repos.',
}
const AFTER_SHORT: Record<Light, string> = {
  green: ', mais ton corps est prêt.',
  orange: ', et ton corps récupère encore.',
  red: ', et ton corps demande du repos.',
}

const judgedLine = (light: Light, sleep_s: number | null): Line => {
  if (sleep_s === null) {
    const body = {
      green: 'Ton cœur est calme ce matin.',
      orange: 'Ton corps récupère encore ce matin.',
      red: 'Ton corps demande du repos ce matin.',
    }
    return [body[light]]
  }
  const slept = sleepLink(sleep_s)
  return isShort(sleep_s)
    ? ['Nuit courte, ', slept, AFTER_SHORT[light]]
    : [light === 'green' ? 'Tu as bien dormi, ' : 'Tu as dormi ', slept, AFTER[light]]
}

const nightLine = (input: BriefInput): Line | null => {
  const { verdict, sleep_s, garmin } = input
  if (!garmin.connected) {
    return ['Connecte ta montre Garmin pour que ta journée se remplisse.']
  }
  if (verdict === null) {
    return sleep_s === null ? null : ['Tu as dormi ', sleepLink(sleep_s), '.']
  }
  switch (verdict.kind) {
    case 'no-night': {
      return garmin.trouble === null
        ? ['La montre n’a pas encore envoyé ta nuit.']
        : ['La synchro Garmin a besoin de toi, ta nuit n’est pas arrivée.']
    }
    case 'too-few': {
      return ['Encore quelques nuits avant de lire ta récupération.']
    }
    case 'judged': {
      return judgedLine(verdict.light, sleep_s)
    }
  }
}

const statusLine = (status: StatusPeriod | null): Line | null => {
  if (status === null) {
    return null
  }
  const said: Record<StatusPeriod['kind'], string> = {
    ill: 'Tu es malade, le repos passe avant tout.',
    injured: 'Tu te remets d’une blessure.',
    travel: 'Tu es en voyage.',
    holiday: 'Tu es en vacances.',
  }
  return [said[status.kind]]
}

// The morning's decision as it is, with a full stop
const decisionLine = (decision: string | null): Line | null =>
  decision === null ? null : [Str.endsWith('.')(decision) ? decision : `${decision}.`]

const capitalized = (text: string) =>
  `${Str.toUpperCase(Str.slice(text, 0, 1))}${Str.slice(text, 1)}`

const TREND: Record<BriefInput['pains'][number]['trend'], string> = {
  worse: ', en hausse',
  steady: '',
  better: ', en baisse',
}

// The worst pain as a fact: what to do with it is the morning's decision
const painLine = (input: BriefInput): Line | null =>
  pipe(
    Arr.head(input.pains),
    Option.filter(() => input.status?.kind !== 'injured'),
    Option.map((pain): Line => [
      `${capitalized(pain.label)}, à `,
      link(`${pain.latest} sur 10`, AppRoute.Body.href()),
      `${TREND[pain.trend]}.`,
    ]),
    Option.getOrNull
  )

// --- The day

// What a sport makes of a duration: « 2 h 04 de vélo »
const sportWords = (sport: string) => {
  if (Str.includes('running')(sport)) {
    return 'de course'
  }
  if (Str.includes('cycling')(sport) || Str.includes('biking')(sport)) {
    return 'de vélo'
  }
  if (Str.includes('swimming')(sport)) {
    return 'de natation'
  }
  const words: Record<string, string> = {
    strength_training: 'de renfo',
    walking: 'de marche',
    hiking: 'de rando',
    yoga: 'de yoga',
  }
  return words[sport] ?? 'd’activité'
}

const lasted = (minutes: number) =>
  minutes < 60 ? `${Math.round(minutes)} min` : sleepSaid(minutes * 60)

const doneLine = (activities: ReadonlyArray<WeekActivity>): Line | null => {
  const [first, ...more] = activities
  if (first === undefined) {
    return null
  }
  const href = AppRoute.Activity.href({ params: { id: String(first.id) } })
  if (more.length === 0) {
    return ['Séance faite, ', link(lasted(first.minutes), href), ` ${sportWords(first.sport)}.`]
  }
  const total = Num.sumAll(Arr.map(activities, (activity) => activity.minutes))
  return [
    `${fmt(activities.length)} séances faites, `,
    link(lasted(total), AppRoute.Activities.href()),
    ' en tout.',
  ]
}

const pendingSession = (moments: ReadonlyArray<Moment>) =>
  Arr.findFirst(moments, (moment) => moment.kind === 'session' && moment.state === 'now')

const missedLine = (moments: ReadonlyArray<Moment>): Line | null =>
  Arr.some(moments, (moment) => moment.kind === 'session' && moment.state === 'missed')
    ? ['La séance n’est pas faite, ce n’est pas grave.']
    : null

// What the food says in the evening: over the target, protein left, or energy left
const energyLine = (energy: Energy | null, part: Part): Line | null => {
  if (energy === null || energy.eaten_kcal === null || energy.eaten_kcal === 0) {
    return part === 'evening' && energy !== null
      ? ['Rien de noté à manger aujourd’hui, ', link('note tes repas', AppRoute.Food.href()), '.']
      : null
  }
  const food = AppRoute.Food.href()
  const { eaten_kcal, target_kcal, protein_g, protein_target_g } = energy
  if (target_kcal !== null && !energy.at_least && eaten_kcal - target_kcal > 100) {
    return [
      'Tu as dépassé ta cible de ',
      link(`${fmt(eaten_kcal - target_kcal)} kcal`, food),
      ', rien de grave.',
    ]
  }
  if (protein_g !== null && protein_target_g !== null && protein_target_g - protein_g >= 10) {
    return ['Il te manque ', link(`${fmt(protein_target_g - protein_g)} g`, food), ' de protéines.']
  }
  if (target_kcal !== null && target_kcal - eaten_kcal >= 300) {
    return ['Il te reste ', link(`${fmt(target_kcal - eaten_kcal)} kcal`, food), ' à manger.']
  }
  return null
}

const bedLine = (bed: BriefInput['bed']): Line | null =>
  bed === null
    ? null
    : [
        'Au lit vers ',
        link(bed.clock, AppRoute.Sleep.href()),
        ` pour ${sleepSaid(bed.sleep_s)} de sommeil.`,
      ]

const LEFT: ReadonlySet<Moment['state']> = new Set(['now', 'ahead', 'late'])

const allDoneLine = (moments: ReadonlyArray<Moment>): Line | null =>
  Arr.some(moments, (moment) => moment.kind !== 'bed' && LEFT.has(moment.state))
    ? null
    : ['Tout est fait pour aujourd’hui.']

const linesOf = (input: BriefInput): ReadonlyArray<Line | null> => {
  const { part, moments } = input
  // Without the watch, the morning decides on nothing
  const decision = input.garmin.connected ? decisionLine(input.decision) : null
  switch (part) {
    case 'morning': {
      return [
        statusLine(input.status),
        input.status?.kind === 'ill' ? null : nightLine(input),
        decision,
        painLine(input),
      ]
    }
    case 'afternoon': {
      return Option.isSome(pendingSession(moments))
        ? [['Ta séance n’est pas encore faite.'], decision, painLine(input)]
        : [
            statusLine(input.status),
            doneLine(input.activities) ?? decision,
            energyLine(input.energy, part),
            allDoneLine(moments),
          ]
    }
    case 'evening': {
      const bedNear = Arr.some(moments, (moment) => moment.kind === 'bed' && moment.state === 'now')
      return bedNear
        ? [bedLine(input.bed), doneLine(input.activities), energyLine(input.energy, part)]
        : [
            Option.isSome(pendingSession(moments)) ? decision : null,
            doneLine(input.activities) ?? missedLine(moments),
            energyLine(input.energy, part),
            bedLine(input.bed),
          ]
    }
    case 'night': {
      return [['Couche-toi maintenant, chaque heure de sommeil compte.']]
    }
  }
}

// --- The one thing to do now

const ACTION_MEAL: Record<MealKind, string> = {
  breakfast: 'Noter le petit-déjeuner',
  lunch: 'Noter le déjeuner',
  snack: 'Noter la collation',
  dinner: 'Noter le dîner',
}

// The meal a moment notes, by its id
const mealKindOf = (moment: Moment) =>
  Arr.findFirst(MEAL_KINDS, (kind) => moment.id === `meal:${kind}`)

const PLAYER = AppRoute.StrengthSession.href()

const actionOf = (input: BriefInput): Brief['action'] => {
  const now = Arr.findFirst(input.moments, (moment) => moment.state === 'now')
  const session = Option.filter(now, (moment) => moment.kind === 'session' && moment.href !== null)
  if (Option.isSome(session) && session.value.href !== null) {
    const { href } = session.value
    return {
      label: Str.startsWith(PLAYER)(href) ? 'Lancer la séance' : 'Voir la séance',
      href,
    }
  }
  const meal = Option.flatMap(
    Option.filter(now, (moment) => moment.kind === 'meal'),
    mealKindOf
  )
  if (Option.isSome(meal)) {
    return { label: ACTION_MEAL[meal.value], href: AppRoute.Food.href() }
  }
  const { garmin } = input
  return garmin.trouble === null
    ? null
    : {
        label: garmin.connected ? 'Reconnecter Garmin' : 'Connecter Garmin',
        href: AppRoute.Garmin.href(),
      }
}

export const briefOf = (input: BriefInput): Brief => ({
  hello: HELLO[input.part],
  lines: Arr.take(
    Arr.filter(linesOf(input), (line): line is Line => line !== null),
    3
  ),
  action: actionOf(input),
})
