import { Array as Arr, Number as Num, Option, String as Str, pipe } from 'effect'

import { SHORT_NIGHT_H } from '../caffeine/kinetics.ts'
import { fmt, hours } from '../format.ts'
import { MEAL_KINDS } from '../meals/meal.ts'
import type { MealKind } from '../meals/meal.ts'
import { PAIN_STOP } from '../morning/decision.ts'
import type { StatusPeriod } from '../morning/status.ts'
import type { Light, Verdict } from '../today.ts'
import { AppRoute } from '../ui/routes.ts'

import type { Brief, DayGarmin, DayRace, Energy, FigureKey, Moment, Part, Span } from './day.ts'
import type { WeekActivity } from './week.ts'
import { minutesSaid } from './words.ts'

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
  // past: its hour is gone, and sleep_s is what is left before the wake
  readonly bed: { readonly clock: string; readonly sleep_s: number; readonly past: boolean } | null
  // The day's, timed and anytime
  readonly moments: ReadonlyArray<Moment>
  readonly garmin: DayGarmin
  // The nearest race to come
  readonly race: DayRace | null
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

const judgedLine = (light: Light, sleep_s: number | null): Line => {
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
const nothingFromTheWatch = ({ garmin, verdict, sleep_s }: BriefInput) =>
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

const TREND: Record<BriefInput['pains'][number]['trend'], string> = {
  worse: ', et ça monte',
  steady: '',
  better: ', et ça baisse',
}

type Gender = 'm' | 'f' | 'pl'

// The everyday names the catalog gives between parentheses (« gastrocnémien médial (mollet) »), the
// coach's word for the structure; any other note between parentheses is no everyday name
const EVERYDAY: Record<string, Gender> = {
  mollet: 'm',
  quadriceps: 'm',
  'ischio-jambier': 'm',
  'coiffe des rotateurs': 'f',
  'plancher pelvien': 'm',
  'dos du pied': 'm',
  pommette: 'f',
  'psoas-iliaque': 'm',
  'canal carpien': 'm',
}

// The catalog's names by their first word: masculine unless listed
const FEMININE = new Set([
  'aponévrose',
  'arcade',
  'bandelette',
  'bourse',
  'clavicule',
  'fibula',
  'gaine',
  'graisse',
  'ligne',
  'membrane',
  'phalange',
  'rotule',
  'scapula',
  'vertèbre',
  '1re',
])
const PLURAL = new Set([
  'bourses',
  'intercostaux',
  'intertransversaires',
  'ligaments',
  'lombricaux',
  'plaques',
])

const genderOf = (name: string): Gender => {
  const first = Str.toLowerCase(Arr.headNonEmpty(Str.split(name, ' ')))
  if (PLURAL.has(first)) {
    return 'pl'
  }
  return FEMININE.has(first) ? 'f' : 'm'
}

// Accents taken off first (NFD); an h is left out, « ta hanche »
// cspell:disable-next-line
const STARTS_WITH_A_VOWEL = /^[aeiou]/u

const POSSESSIVE: Record<Gender, string> = { m: 'Ton', f: 'Ta', pl: 'Tes' }
const SIDE: Record<'droit' | 'gauche', Record<Gender, string>> = {
  droit: { m: 'droit', f: 'droite', pl: 'droits' },
  gauche: { m: 'gauche', f: 'gauche', pl: 'gauches' },
}

// « gastrocnémien médial (mollet), côté droit » said plainly: « Ton mollet droit est »
export const painSubject = (label: string): string => {
  // An id without the anatomy catalog to name it
  if (/^[a-z0-9_]+$/u.test(label)) {
    return 'Ta douleur notée est'
  }
  const parts = Option.getOrNull(
    Str.match(/^(.*?)(?: \(([^)]+)\))?(?:, côté (droit|gauche))?$/u)(label)
  )
  const main = parts?.[1] ?? label
  const between = parts?.[2]
  const everyday = between === undefined ? undefined : EVERYDAY[between]
  const name = everyday === undefined || between === undefined ? main : between
  const gender = everyday ?? genderOf(name)
  const side = parts?.[3] === 'droit' || parts?.[3] === 'gauche' ? parts[3] : null
  // « Ton épaule »: a feminine word that starts with a vowel takes ton
  const possessive =
    gender === 'f' && STARTS_WITH_A_VOWEL.test(Str.normalize('NFD')(name))
      ? 'Ton'
      : POSSESSIVE[gender]
  const verb = gender === 'pl' ? 'sont' : 'est'
  return `${possessive} ${name}${side === null ? '' : ` ${SIDE[side][gender]}`} ${verb}`
}

// The worst pain as a fact: what to do with it is the morning's decision
const painLine = (input: BriefInput): Line | null =>
  pipe(
    Arr.head(input.pains),
    Option.filter(() => input.status?.kind !== 'injured'),
    Option.map((pain): Line => [
      `${painSubject(pain.label)} à `,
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

const pendingSession = (moments: ReadonlyArray<Moment>) =>
  Arr.findFirst(moments, (moment) => moment.kind === 'session' && moment.state === 'now')

// The session still to do, its length and its sport
const leftLine = (moments: ReadonlyArray<Moment>): Line =>
  Option.match(pendingSession(moments), {
    onNone: () => ['Ta séance du jour reste à faire.'],
    onSome: ({ minutes, sport }) =>
      minutes === null || sport === null
        ? ['Ta séance du jour reste à faire.']
        : [
            'Il te reste ',
            link(minutesSaid(minutes), AppRoute.Week.href()),
            ` ${sportWords(sport)}.`,
          ],
  })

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
  // A food without its kcal: what is eaten is at least the total, what is left about it
  const unsure = (nutrient: 'kcal' | 'protein_g') => energy.partial.includes(nutrient)
  if (target_kcal !== null && eaten_kcal - target_kcal > 100) {
    return [
      `Tu as dépassé ta cible ${unsure('kcal') ? 'd’au moins ' : 'de '}`,
      link(`${fmt(eaten_kcal - target_kcal)} kcal`, food, 'energy'),
      ', rien de grave.',
    ]
  }
  if (protein_g !== null && protein_target_g !== null && protein_target_g - protein_g >= 10) {
    return [
      `Il te manque ${unsure('protein_g') ? 'environ ' : ''}`,
      link(`${fmt(protein_target_g - protein_g)} g`, food),
      ' de protéines.',
    ]
  }
  if (target_kcal !== null && target_kcal - eaten_kcal >= 300) {
    return [
      `Il te reste ${unsure('kcal') ? 'environ ' : ''}`,
      link(`${fmt(target_kcal - eaten_kcal)} kcal`, food, 'energy'),
      ' à manger.',
    ]
  }
  return null
}

const bedLine = (bed: BriefInput['bed']): Line | null => {
  if (bed === null) {
    return null
  }
  const sleep = link(hours(bed.sleep_s), AppRoute.Sleep.href())
  return bed.past
    ? ['Il est l’heure d’aller au lit. Il te reste ', sleep, ' de sommeil.']
    : [
        'Au lit vers ',
        link(bed.clock, AppRoute.Sleep.href()),
        ` pour ${hours(bed.sleep_s)} de sommeil.`,
      ]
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

const allDoneLine = (moments: ReadonlyArray<Moment>): Line | null =>
  Arr.some(moments, (moment) => moment.kind !== 'bed' && LEFT.has(moment.state))
    ? null
    : ['Tout est fait pour aujourd’hui.']

// Before the bedtime, the bedtime; past it, what is left of the night
const nightLines = (bed: BriefInput['bed']): ReadonlyArray<Line | null> => {
  if (bed === null) {
    return [['Couche-toi maintenant, chaque heure de sommeil compte.']]
  }
  return bed.past
    ? [
        [
          'Couche-toi maintenant. Il te reste ',
          link(hours(bed.sleep_s), AppRoute.Sleep.href()),
          ' de sommeil.',
        ],
      ]
    : [bedLine(bed)]
}

const linesOf = (input: BriefInput): ReadonlyArray<Line | null> => {
  const lines = partLines(input)
  // Nothing from the watch: the afternoon and the evening ask for it first, as the morning does
  return nothingFromTheWatch(input) && (input.part === 'afternoon' || input.part === 'evening')
    ? [CONNECT, ...lines]
    : lines
}

const partLines = (input: BriefInput): ReadonlyArray<Line | null> => {
  const { part, moments } = input
  // Without anything from the watch, the morning decides on nothing
  const decision = nothingFromTheWatch(input)
    ? null
    : (racePlanLine(input) ?? decisionLine(input.decision))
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
        return [race, Option.isSome(pendingSession(moments)) ? leftLine(moments) : null, decision]
      }
      return Option.isSome(pendingSession(moments))
        ? [leftLine(moments), painLine(input), decision]
        : [
            statusLine(input.status),
            doneLine(input.activities) ?? decision,
            energyLine(input.energy, part),
            // Nothing from the watch is not a day done
            nothingFromTheWatch(input) ? null : allDoneLine(moments),
          ]
    }
    case 'evening': {
      const bedNear = Arr.some(moments, (moment) => moment.kind === 'bed' && moment.state === 'now')
      const pending = Arr.some(
        moments,
        (moment) =>
          moment.kind === 'session' && (moment.state === 'now' || moment.state === 'ahead')
      )
      const race = raceLine(input.race)
      if (race !== null) {
        return [race, pending && !bedNear ? decision : null, bedLine(input.bed)]
      }
      return bedNear
        ? // Too late to eat: what is missing waits for tomorrow
          [bedLine(input.bed), doneLine(input.activities)]
        : [
            // The session not done yet, even while something else is now
            pending ? decision : null,
            doneLine(input.activities) ?? missedLine(moments),
            energyLine(input.energy, part),
            bedLine(input.bed),
          ]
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

const actionOf = (input: BriefInput): Brief['action'] => {
  const now = Arr.findFirst(input.moments, (moment) => moment.state === 'now')
  // Bedtime asks for nothing but sleep
  if (input.part === 'night' || Option.exists(now, (moment) => moment.kind === 'bed')) {
    return null
  }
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
  // The connection only where the day has nothing of its own: a button about something else is
  // worse than none
  return nothingFromTheWatch(input)
    ? { label: 'Connecter Garmin', href: AppRoute.Garmin.href() }
    : null
}

// A race of today with an activity done is run: the day goes on as any other
const raceRun = ({ race, activities }: BriefInput) => race?.days === 0 && activities.length > 0

export const briefOf = (given: BriefInput): Brief => {
  const input = raceRun(given) ? { ...given, race: null } : given
  return {
    hello: HELLO[input.part],
    lines: Arr.take(
      Arr.filter(linesOf(input), (line): line is Line => line !== null),
      3
    ),
    action: actionOf(input),
  }
}
