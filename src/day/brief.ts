import { Array as Arr, Number as Num, Option, String as Str, pipe } from 'effect'

import { plainArea } from '../anatomy/area.ts'
import { SHORT_NIGHT_H } from '../caffeine/kinetics.ts'
import { fmt, hours, numberWord } from '../format.ts'
import type { PainTrend } from '../journal/history.ts'
import { MEAL_KINDS } from '../meals/meal.ts'
import type { MealKind } from '../meals/meal.ts'
import { FULL_REST, KIND_LABEL, PAIN_STOP } from '../morning/decision.ts'
import type { SessionKind } from '../morning/decision.ts'
import type { StatusPeriod } from '../morning/status.ts'
import { proteinLags } from '../nutrition/plan.ts'
import type { Light, Verdict } from '../today.ts'
import { AppRoute } from '../ui/routes.ts'

import type {
  Brief,
  DayGarmin,
  DayRace,
  Energy,
  FigureKey,
  Moment,
  MomentKind,
  Part,
  Span,
} from './day.ts'
import { REST_ADVISED } from './rest.ts'
import type { WeekActivity } from './week.ts'
import { minutesSaid } from './words.ts'

// The coach's words at the top of the home page, without I/O: a hello, one to three short
// sentences, the one thing to do now. Facts first, then what to do; figures that have a page are
// spans with their link. The morning's decision comes in its words (view.ts).

export interface BriefInput {
  readonly part: Part
  // The night's verdict; null while the part `today` is off
  readonly verdict: Verdict | null
  // Last night's sleep
  readonly sleep_s: number | null
  // The morning's, as the home says it; null while the part `today` is off
  readonly decision: Line | null
  readonly status: StatusPeriod | null
  // The morning's pains, the worst now first
  readonly pains: ReadonlyArray<{
    readonly label: string
    readonly latest: number
    readonly trend: PainTrend
  }>
  // Today's
  readonly activities: ReadonlyArray<WeekActivity>
  readonly energy: Energy | null
  // The hour to be asleep by and the wake; past: its hour is gone, and left_s is the sleep still
  // possible before the wake (from the hour to the wake is time in bed, never said as sleep)
  readonly bed: {
    readonly clock: string
    readonly wake: string
    readonly left_s: number
    readonly past: boolean
  } | null
  // The day's, timed and anytime
  readonly moments: ReadonlyArray<Moment>
  readonly garmin: DayGarmin
  // The nearest race to come
  readonly race: DayRace | null
  // Tomorrow as the morning reads it: its main session, or rest (session null); null when nobody
  // plans
  readonly tomorrow: Tomorrow | null
  // The longest run of days an action of an open goal was kept, from five
  readonly streak: { readonly text: string; readonly days: number } | null
  // The home's lantern stands under these words: it says the days in a row
  readonly lit: boolean
}

export interface Tomorrow {
  readonly session: {
    readonly name: string
    readonly kind: SessionKind
    readonly sport: string | null
    readonly minutes: number | null
  } | null
}

type Line = ReadonlyArray<Span>

const HELLO: Record<Part, string> = {
  morning: 'Bonjour.',
  // « Bon après-midi » is said when leaving
  afternoon: 'Bonjour.',
  evening: 'Bonsoir.',
  night: 'Il est tard.',
}

const link = (text: string, href: string, of?: FigureKey): Span =>
  of === undefined ? { text, href } : { text, href, of }
// Last night's length, the home's figure of the night
const nightLink = (seconds: number) => link(hours(seconds), AppRoute.Sleep.href(), 'night')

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

type Judged = Extract<Verdict, { kind: 'judged' }>

const MEASURE_WORDS = { hrv: 'ta HRV', resting_hr: 'ta FC au repos' }

// « ta HRV n’a pas été mesurée cette nuit »: what is missing, said as it is
const missingWords = (missing: Judged['missing_only']) =>
  Arr.join(
    Arr.map(missing, ({ measure, tonight }) =>
      tonight
        ? `${MEASURE_WORDS[measure]} n’a pas été mesurée cette nuit`
        : `pas encore assez de nuits pour la normale de ${MEASURE_WORDS[measure]}`
    ),
    ' et '
  )

// A light held orange by a missing measure alone says the fact, not a body that recovers
const missingLine = (missing: Judged['missing_only'], sleep_s: number | null): Line => {
  const said = missingWords(missing)
  if (sleep_s === null) {
    return [`${Str.capitalize(said)}.`]
  }
  return [isShort(sleep_s) ? 'Nuit courte, ' : 'Tu as dormi ', nightLink(sleep_s), `, ${said}.`]
}

const judgedLine = ({ light, missing_only }: Judged, sleep_s: number | null): Line => {
  if (Arr.isReadonlyArrayNonEmpty(missing_only)) {
    return missingLine(missing_only, sleep_s)
  }
  if (sleep_s === null) {
    const body = {
      green: 'Ton cœur est calme ce matin.',
      orange: 'Ton corps récupère encore ce matin.',
      red: 'Ton corps demande du repos ce matin.',
    }
    return [body[light]]
  }
  const slept = nightLink(sleep_s)
  return isShort(sleep_s)
    ? ['Nuit courte, ', slept, AFTER_SHORT[light]]
    : [light === 'green' ? 'Tu as bien dormi, ' : 'Tu as dormi ', slept, AFTER[light]]
}

// Not connected and nothing judged yet: the watch has given nothing to speak of (connected again
// later, its nights stay)
export const nothingFromTheWatch = ({
  garmin,
  verdict,
  sleep_s,
}: Pick<BriefInput, 'garmin' | 'verdict' | 'sleep_s'>) =>
  !garmin.connected && verdict?.kind !== 'judged' && sleep_s === null

const CONNECT: Line = [
  link('Connecte ta montre Garmin', AppRoute.Garmin.href()),
  ' pour que ta journée se remplisse.',
]

const nightLine = (input: BriefInput): Line | null => {
  const { verdict, sleep_s, garmin } = input
  if (nothingFromTheWatch(input)) {
    return CONNECT
  }
  if (verdict === null) {
    return sleep_s === null ? null : ['Tu as dormi ', nightLink(sleep_s), '.']
  }
  switch (verdict.kind) {
    case 'no-night': {
      // Slept and not measured yet: a sync before the night is processed (today.ts)
      if (sleep_s !== null) {
        return ['Tu as dormi ', nightLink(sleep_s), ', ta récupération n’est pas encore lue.']
      }
      return garmin.trouble === null
        ? ['La montre n’a pas encore envoyé ta nuit.']
        : [
            link('La synchro Garmin', AppRoute.Garmin.href()),
            ' a besoin de toi, ta nuit n’est pas arrivée.',
          ]
    }
    case 'too-few': {
      return ['Encore quelques nuits avant de lire ta récupération.']
    }
    case 'judged': {
      return judgedLine(verdict, sleep_s)
    }
  }
}

const ILL = 'Tu es malade, le repos passe avant tout.'

const isFullRest = (line: Line | null) => line?.[0] === `${FULL_REST}.`

// Rest is said once: an illness leaves out a complete rest, and a decision goes to what can be done
const restOnce = (lines: ReadonlyArray<Line>) =>
  Arr.some(lines, ([first]) => first === ILL)
    ? pipe(
        lines,
        Arr.filter((line) => !isFullRest(line)),
        Arr.map((line) => Arr.filter(line, (span) => span !== REST_ADVISED))
      )
    : lines

const statusLine = (status: StatusPeriod | null): Line | null => {
  if (status === null) {
    return null
  }
  const said: Record<StatusPeriod['kind'], string> = {
    ill: ILL,
    injured: 'Tu te remets d’une blessure.',
    travel: 'Tu es en voyage.',
    holiday: 'Tu es en vacances.',
  }
  return [said[status.kind]]
}

const TREND: Record<BriefInput['pains'][number]['trend'], string> = {
  worse: ', et ça monte',
  steady: '',
  better: ', et ça baisse',
}

// A verb, agreed with one area or with several
const IS = { one: 'est', many: 'sont' }
const GONE = { one: 'ne fait plus mal', many: 'ne font plus mal' }

// « gastrocnémien médial (mollet), côté droit » said plainly, its verb agreed: « Ton mollet droit
// est »
export const painSubject = (label: string, verb = IS): string => {
  const area = plainArea(label)
  return area === null
    ? `Ta douleur notée ${verb.one}`
    : `${Str.capitalize(area.said)} ${area.plural ? verb.many : verb.one}`
}

// The worst pain as a fact: what to do with it is the morning's decision
const painLine = (input: BriefInput): Line | null =>
  pipe(
    Arr.head(input.pains),
    Option.filter(() => input.status?.kind !== 'injured'),
    Option.map(({ label, latest, trend }): Line =>
      latest === 0
        ? [`${painSubject(label, GONE)}.`]
        : [
            `${painSubject(label)} à `,
            link(`${latest} sur 10`, AppRoute.Body.href()),
            `${TREND[trend]}.`,
          ]
    ),
    Option.getOrNull
  )

// --- The day

// The moment that is now, as the dial shows it
const nowOf = (moments: ReadonlyArray<Moment>) =>
  Arr.findFirst(moments, (moment) => moment.state === 'now')

const isNow = (moments: ReadonlyArray<Moment>, kind: MomentKind) =>
  Option.exists(nowOf(moments), (moment) => moment.kind === kind)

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

const doneLine = (activities: ReadonlyArray<WeekActivity>): Line | null => {
  const [first, ...more] = activities
  if (first === undefined) {
    return null
  }
  const href = AppRoute.Activity.href({ params: { id: String(first.id) } })
  if (more.length === 0) {
    return [
      'Séance faite, ',
      link(minutesSaid(first.minutes), href),
      ` ${sportWords(first.sport)}.`,
    ]
  }
  const total = Num.sumAll(Arr.map(activities, (activity) => activity.minutes))
  return [
    `${fmt(activities.length)} séances faites, `,
    link(minutesSaid(total), AppRoute.Week.href()),
    ' en tout.',
  ]
}

// The session still to do now, its length and its sport
const leftLine = (moments: ReadonlyArray<Moment>): Line | null =>
  pipe(
    nowOf(moments),
    Option.filter((moment) => moment.kind === 'session'),
    Option.map(({ minutes, sport }): Line =>
      minutes === null || sport === null
        ? ['Ta séance du jour reste à faire.']
        : [
            'Il te reste ',
            link(minutesSaid(minutes), AppRoute.Week.href()),
            ` ${sportWords(sport)}.`,
          ]
    ),
    Option.getOrNull
  )

// The evening's sessions not done, with their way out, after what was done. The programme's proposal
// is in no calendar: nothing moves it, and it is said only when it is alone
const missedLine = ({ moments, activities }: BriefInput): Line | null => {
  const missed = Arr.filter(
    moments,
    (moment) => moment.kind === 'session' && moment.state === 'missed'
  )
  if (Arr.isReadonlyArrayEmpty(missed)) {
    return null
  }
  const planned = Arr.filter(missed, (moment) => moment.id !== 'session:proposal').length
  if (planned === 0) {
    return ['Ta séance de renfo n’est pas faite, ce n’est pas grave.']
  }
  const { fact, them } =
    planned === 1
      ? { fact: 'Ta séance n’est pas faite', them: 'la' }
      : { fact: 'Tes séances ne sont pas faites', them: 'les' }
  const left = `Il en reste ${numberWord(planned) ?? fmt(planned)}`
  return [
    `${Arr.isReadonlyArrayEmpty(activities) ? fact : left}, `,
    link(`déplace-${them}`, AppRoute.Week.href()),
    ` ou laisse-${them} passer.`,
  ]
}

// What the food says: over the target, protein left, or energy left. In the afternoon the protein is
// said apart as the food page says it, only when it lags behind the kcal
const energyLine = (energy: Energy | null, part: Part): Line | null => {
  if (energy === null || energy.eaten_kcal === null || energy.eaten_kcal === 0) {
    return part === 'evening' && energy !== null
      ? ['Rien de noté à manger aujourd’hui, ', link('note tes repas', AppRoute.Food.href()), '.']
      : null
  }
  const food = AppRoute.Food.href()
  const { eaten_kcal } = energy
  const target = { kcal: energy.target_kcal, protein_g: energy.protein_target_g }
  const left = {
    kcal: target.kcal - eaten_kcal,
    protein_g: target.protein_g - (energy.protein_g ?? 0),
  }
  // A food without its kcal: what is eaten is at least the total, what is left about it
  const unsure = (nutrient: 'kcal' | 'protein_g') => energy.partial.includes(nutrient)
  if (left.kcal < -100) {
    return [
      `Tu as dépassé ta cible ${unsure('kcal') ? 'd’au moins ' : 'de '}`,
      link(`${fmt(-left.kcal)} kcal`, food, 'energy'),
      ', rien de grave.',
    ]
  }
  if (left.protein_g >= 10 && (part !== 'afternoon' || proteinLags(left, target))) {
    return [
      `Il te manque ${unsure('protein_g') ? 'environ ' : ''}`,
      link(`${fmt(left.protein_g)} g`, food),
      ' de protéines.',
    ]
  }
  if (left.kcal >= 300) {
    return [
      `Il te reste ${unsure('kcal') ? 'environ ' : ''}`,
      link(`${fmt(left.kcal)} kcal`, food, 'energy'),
      ' à manger.',
    ]
  }
  return null
}

// « Tu peux encore dormir 8 h 30. »: the sleep left before the wake
const sleepLeft = (bed: NonNullable<BriefInput['bed']>): ReadonlyArray<Span> => [
  'Tu peux encore dormir ',
  link(hours(bed.left_s), AppRoute.Sleep.href()),
  '.',
]

const bedLine = (bed: BriefInput['bed']): Line | null => {
  if (bed === null) {
    return null
  }
  return bed.past
    ? ['Il est l’heure de dormir. ', ...sleepLeft(bed)]
    : ['Endormi vers ', link(bed.clock, AppRoute.Sleep.href()), `, lever à ${bed.wake}.`]
}

const raceHref = (race: DayRace) => AppRoute.Race.href({ params: { slug: race.slug } })

// The race of today or of tomorrow, its name the way to its page (without an article: a race is
// « le Marathon » or « la Ronde »)
const raceLine = (race: DayRace | null): Line | null =>
  race === null || race.days > 1
    ? null
    : [
        race.days === 0 ? 'C’est jour de course, ' : 'Demain, ',
        link(race.name, raceHref(race), 'race'),
        `, ${fmt(race.km, 1)} km.`,
      ]

// The race's own plan is its day's decision: the morning does not know of the race, and says of a
// free day « Rien de prévu ». An injury or a pain that stops a run keeps the start away, an illness
// the morning's rest.
const racePlanLine = ({ race, status, pains }: BriefInput): Line | null => {
  if (race === null || race.days > 0 || status?.kind === 'ill') {
    return null
  }
  return status?.kind === 'injured' || Arr.some(pains, (pain) => pain.latest >= PAIN_STOP)
    ? ['Pas de départ aujourd’hui, repos.']
    : ['Suis ', link('ton plan', raceHref(race)), ', sans partir trop vite.']
}

const LEFT: ReadonlySet<Moment['state']> = new Set(['now', 'ahead', 'late'])

// What a day asks: a wake or a coffee is only noted
const ASKED: ReadonlySet<MomentKind> = new Set(['action', 'meal', 'thing'])

// Once nothing is left: what the day asked is done. A complete rest that asked nothing stands alone; a
// session done is said in its place
const allDoneLine = (moments: ReadonlyArray<Moment>, said: Line | null): Line | null => {
  const isLeft = Arr.some(moments, ({ kind, state }) => kind !== 'bed' && LEFT.has(state))
  const isAsked = Arr.some(moments, ({ kind }) => ASKED.has(kind))
  return isLeft || (isFullRest(said) && !isAsked) ? null : ['Tout est fait pour aujourd’hui.']
}

// Before the bedtime, the bedtime; past it, what is left of the night
const nightLines = (bed: BriefInput['bed']): ReadonlyArray<Line | null> => {
  if (bed === null) {
    return [['Couche-toi maintenant, chaque heure de sommeil compte.']]
  }
  return bed.past ? [['Couche-toi maintenant. ', ...sleepLeft(bed)]] : [bedLine(bed)]
}

// --- What the dial shows, tomorrow, a streak

// Past it, a thing to remember is said without its words: the sentence stays short
const THING_SAID_MAX = 60

// « N’oublie pas « Sortir le poulet ». », its words as they were written
const thingLine = (title: string): Line =>
  title.length > THING_SAID_MAX
    ? ['Une ', link('chose à ne pas oublier', AppRoute.Memory.href()), ' maintenant.']
    : ['N’oublie pas ', link(`«\u00A0${title}\u00A0»`, AppRoute.Memory.href()), '.']

// The moment that is now in words: a thing, the session (the decision as it is said), a meal (what is
// left to eat), the bed; none for the rest
const nowLine = (input: BriefInput, decision: Line | null): Line | null => {
  const now = nowOf(input.moments)
  if (Option.isNone(now)) {
    return null
  }
  switch (now.value.kind) {
    case 'thing': {
      return thingLine(now.value.title)
    }
    case 'session': {
      return decision
    }
    case 'meal': {
      return energyLine(input.energy, input.part)
    }
    case 'bed': {
      return bedLine(input.bed)
    }
    case 'wake':
    case 'activity':
    case 'coffee':
    case 'last-coffee':
    case 'action':
    case 'weigh-in': {
      return null
    }
  }
}

// « Demain, repos. », « Demain, sortie longue, 1 h 40. », « Demain, renfo. »
const tomorrowLine = (tomorrow: Tomorrow | null): Line | null => {
  if (tomorrow === null) {
    return null
  }
  const { session } = tomorrow
  if (session === null) {
    return ['Demain, repos.']
  }
  const easyRun = session.kind === 'easy' && Str.includes('running')(session.sport ?? '')
  const what = easyRun ? 'footing' : KIND_LABEL[session.kind]
  return session.minutes === null || session.kind === 'strength'
    ? [`Demain, ${what}.`]
    : [`Demain, ${what}, ${minutesSaid(session.minutes)}.`]
}

// « Lire dix pages, cinq jours de suite. »
const streakLine = (streak: BriefInput['streak']): Line | null =>
  streak === null
    ? null
    : [
        `${Str.capitalize(streak.text)}, `,
        link(`${numberWord(streak.days) ?? fmt(streak.days)} jours`, AppRoute.Goals.href()),
        ' de suite.',
      ]

const linesOf = (input: BriefInput): ReadonlyArray<Line | null> => {
  const lines = partLines(input)
  // Nothing from the watch: the afternoon and the evening ask for it first, as the morning does
  const asked =
    nothingFromTheWatch(input) && (input.part === 'afternoon' || input.part === 'evening')
      ? [CONNECT, ...lines]
      : lines
  // A streak only where there is room for it, never beside an illness, the lantern or the night (at
  // night, or once the bed is now)
  const night = input.part === 'night' || isNow(input.moments, 'bed')
  return night || input.status?.kind === 'ill'
    ? asked
    : [
        ...Arr.take(
          Arr.filter(asked, (line) => line !== null),
          3
        ),
        input.lit ? null : streakLine(input.streak),
      ]
}

// The afternoon without a race: what the dial shows first, then the day as it went
const afternoonLines = (input: BriefInput, decision: Line | null): ReadonlyArray<Line | null> => {
  const { moments } = input
  if (isNow(moments, 'session')) {
    return [decision, painLine(input)]
  }
  const said = doneLine(input.activities) ?? decision
  return [
    nowLine(input, decision),
    statusLine(input.status),
    said,
    // A meal now has said the energy first
    isNow(moments, 'meal') ? null : energyLine(input.energy, input.part),
    // Nothing from the watch is not a day done
    nothingFromTheWatch(input) ? null : allDoneLine(moments, said),
  ]
}

// The evening without a race: what the dial shows, what was done, the sessions left with their way
// out, then the energy while dinner is not noted, else tomorrow
const eveningLines = (input: BriefInput, decision: Line | null): ReadonlyArray<Line | null> => {
  const { moments } = input
  const now = nowLine(input, decision)
  const tomorrow = tomorrowLine(input.tomorrow)
  if (isNow(moments, 'bed')) {
    // Too late to eat: what is missing waits for tomorrow
    return [now, doneLine(input.activities), tomorrow]
  }
  const dinnerLeft = Arr.some(
    moments,
    (moment) => moment.id === 'meal:dinner' && moment.state !== 'done'
  )
  const energy = dinnerLeft && !isNow(moments, 'meal') ? energyLine(input.energy, input.part) : null
  return [now, doneLine(input.activities), missedLine(input), energy ?? tomorrow]
}

const partLines = (input: BriefInput): ReadonlyArray<Line | null> => {
  const { part, moments } = input
  // Without anything from the watch, the morning decides on nothing
  const decision = nothingFromTheWatch(input) ? null : (racePlanLine(input) ?? input.decision)
  switch (part) {
    case 'morning': {
      const pain = painLine(input)
      // Three sentences at most: the night gives way to a status beside a pain, and to an illness
      const night =
        input.status?.kind === 'ill' || (input.status !== null && pain !== null)
          ? null
          : nightLine(input)
      // A race near takes the night's place, and the pain gives way to it rather than the decision
      const race = raceLine(input.race)
      if (race !== null) {
        const said = Arr.filter([statusLine(input.status), race, pain], (line) => line !== null)
        return [...Arr.take(said, decision === null ? 3 : 2), decision]
      }
      return [statusLine(input.status), night, pain, decision]
    }
    case 'afternoon': {
      const race = raceLine(input.race)
      if (race !== null) {
        return [race, leftLine(moments), decision]
      }
      return afternoonLines(input, decision)
    }
    case 'evening': {
      const race = raceLine(input.race)
      // A race tomorrow is already said: no line for tomorrow
      return race === null
        ? eveningLines(input, decision)
        : [race, isNow(moments, 'session') ? decision : null, bedLine(input.bed)]
    }
    case 'night': {
      return nightLines(input.bed)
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

// The connection, while nothing came from the watch: the day's one action, first on every
// arrangement of the home (the dial's centre is it)
const CONNECT_ACTION = { label: 'Connecter Garmin', href: AppRoute.Garmin.href() }

const actionOf = (input: BriefInput): Brief['action'] => {
  // Bedtime asks for nothing but sleep
  if (input.part === 'night' || isNow(input.moments, 'bed')) {
    return null
  }
  if (nothingFromTheWatch(input)) {
    return CONNECT_ACTION
  }
  const now = nowOf(input.moments)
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
  return Option.isSome(meal) ? { label: ACTION_MEAL[meal.value], href: AppRoute.Food.href() } : null
}

// A run of 0,8 of a race's distance, the race is run; without a distance on either side, a run of
// an hour. A warm-up or the ride to the start is not it
const isTheRace = (race: DayRace) => (activity: WeekActivity) =>
  Str.includes('running')(activity.sport) &&
  (race.km > 0 && activity.km !== null && activity.km > 0
    ? activity.km >= race.km * 0.8
    : activity.minutes >= 60)

// A race of today that is run: the day goes on as any other
const raceRun = ({ race, activities }: BriefInput) =>
  race?.days === 0 && Arr.some(activities, isTheRace(race))

export const briefOf = (given: BriefInput): Brief => {
  const input = raceRun(given) ? { ...given, race: null } : given
  return {
    hello: HELLO[input.part],
    lines: restOnce(
      Arr.take(
        Arr.filter(linesOf(input), (line): line is Line => line !== null),
        3
      )
    ),
    action: actionOf(input),
  }
}
