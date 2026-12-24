import { Array as Arr, Equal, Option, Order, Result, Schema, String as Str, pipe } from 'effect'

import { InstantSchema } from '../caffeine/intake.ts'
import { addDays, parisWall } from '../days.ts'
import { hours, shortDate, withYear } from '../format.ts'
import type { Changed } from '../json-files.ts'
import { StatusDay } from '../morning/status.ts'
import type { StatusPeriod } from '../morning/status.ts'
import { typedNumber } from '../numbers.ts'
import { scheduleOn } from '../nutrition/supplements.ts'
import type { Supplement } from '../nutrition/supplements.ts'
import { fold } from '../words.ts'

import { changeLimit, foldedUnit, inUnit, MARKER_KEYS, MARKERS, withoutNoise } from './markers.ts'
import type { MarkerKey } from './markers.ts'

// A blood test read by rules, without I/O, for the server and the browser alike: each value against
// the range the lab printed and the limits a lab phones a doctor for, its change since the test
// before against the marker's normal variation, and what the app's own data say can distort it.
// It reads; it never names a disease. The tests are one file, data/blood.json.

// A line of the report, as printed. `<` and `>` are intervals: `< 5` is from 0 to 5. As Claude read
// it, before the check: its bounds can be the wrong way round, and the check refuses that line
// alone, by its name
export const ReadLineJson = Schema.Struct({
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)).annotate({
    description: 'The analysis as printed',
  }),
  marker: Schema.NullOr(Schema.Literals(MARKER_KEYS)).annotate({
    description: 'The catalogue key it is, null when none is',
  }),
  value: Schema.Finite,
  qualifier: Schema.NullOr(Schema.Literals(['<', '>'])).annotate({
    description: 'When the value is printed after < or >',
  }),
  unit: Schema.String.check(Schema.isMaxLength(30)).annotate({ description: 'As printed' }),
  low: Schema.NullOr(Schema.Finite).annotate({ description: 'The lower bound printed' }),
  high: Schema.NullOr(Schema.Finite).annotate({ description: 'The upper bound printed' }),
})

// A line as saved
const BloodMarkerJson = ReadLineJson.check(
  Schema.makeFilter(
    (line) => line.low === null || line.high === null || line.low <= line.high || 'low ≤ high'
  )
)
export type BloodMarker = typeof BloodMarkerJson.Type

// Claude's reading of a test, asked for by its button, kept beside it until the next one
export const ReadingJson = Schema.Struct({
  at: InstantSchema,
  summary: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2000)),
  points: Schema.Array(
    Schema.Struct({
      title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(160)),
      text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1500)),
    })
  ).check(Schema.isMaxLength(8)),
  questions: Schema.Array(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(400))
  ).check(Schema.isMaxLength(8)),
})
export type Reading = typeof ReadingJson.Type

// The lines a test holds: the call's limit, and the check's, which says it before sending
export const MAX_MARKERS = 150

export const BloodTestJson = Schema.Struct({
  day: StatusDay,
  markers: Schema.Array(BloodMarkerJson).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(MAX_MARKERS)
  ),
  reading: Schema.NullOr(ReadingJson),
})
export type BloodTest = typeof BloodTestJson.Type
export type BloodInput = Omit<BloodTest, 'reading'>

// The fields of a line as typed in the import's check
export interface TypedMarker {
  readonly name: string
  readonly value: string
  readonly unit: string
  readonly low: string
  readonly high: string
  readonly marker: MarkerKey | null
  readonly qualifier: '<' | '>' | null
}

// An optional field: empty is none, else a number; undefined when it is no number
const optional = (text: string): number | null | undefined =>
  Str.trim(text) === '' ? null : (typedNumber(text) ?? undefined)

// The fields read on « Enregistrer » (« 14,1 » is 14.1); refused, said by the line's name
export const markerTyped = (typed: TypedMarker): Result.Result<BloodMarker, string> => {
  const name = Str.trim(typed.name)
  if (name === '') {
    return Result.fail('Écris le nom de l’analyse.')
  }
  const refused = (why: string) => Result.fail(`${name} : ${why}`)
  const value = typedNumber(typed.value)
  if (value === null) {
    return refused('écris la valeur.')
  }
  const low = optional(typed.low)
  const high = optional(typed.high)
  if (low === undefined || high === undefined) {
    return refused('les bornes s’écrivent en chiffres.')
  }
  if (low !== null && high !== null && low > high) {
    return refused('la borne basse dépasse la borne haute.')
  }
  const unit = Str.trim(typed.unit)
  if (unit.length > 30) {
    return refused('l’unité tient en 30 caractères.')
  }
  return Result.succeed({
    name: Str.slice(name, 0, 120),
    marker: typed.marker,
    value,
    qualifier: typed.qualifier,
    unit,
    low,
    high,
  })
}

// range: against the lab's printed bounds (none: no bounds, or a `<` or `>` that settles nothing).
// urgent: against G158's limits; unchecked says why they could not be compared
export interface Level {
  readonly range: 'low' | 'high' | 'normal' | 'none'
  readonly urgent:
    | { readonly kind: 'low' | 'high' | 'no' }
    | { readonly kind: 'unchecked'; readonly why: 'unit' | 'upper' | 'qualifier' }
}

// The values a line can be: one, or what its `<` or `>` leaves open
interface Interval {
  readonly from: number
  readonly to: number
  readonly fromOpen: boolean
  readonly toOpen: boolean
}

const intervalOf = (value: number, qualifier: BloodMarker['qualifier']): Interval => {
  if (qualifier === '<') {
    return { from: 0, to: value, fromOpen: false, toOpen: true }
  }
  if (qualifier === '>') {
    return { from: value, to: Number.POSITIVE_INFINITY, fromOpen: true, toOpen: false }
  }
  return { from: value, to: value, fromOpen: false, toOpen: false }
}

// The values a line can be in its marker's own unit; null in a unit its table does not know
const convertedOf = (line: BloodMarker): Interval | null => {
  if (line.marker === null) {
    return null
  }
  const value = inUnit(line.marker, line.value, line.unit)
  return value === null ? null : intervalOf(value, line.qualifier)
}

// Whether every value of the interval is under, over, at most or at least `x`
const under = (values: Interval, x: number) => values.to < x || (values.to === x && values.toOpen)
const over = (values: Interval, x: number) =>
  values.from > x || (values.from === x && values.fromOpen)
const atMost = (values: Interval, x: number) => values.to <= x
const atLeast = (values: Interval, x: number) => values.from >= x

const rangeOf = (values: Interval, low: number | null, high: number | null): Level['range'] => {
  if (low === null && high === null) {
    return 'none'
  }
  if (low !== null && under(values, low)) {
    return 'low'
  }
  if (high !== null && over(values, high)) {
    return 'high'
  }
  const inside = (low === null || atLeast(values, low)) && (high === null || atMost(values, high))
  return inside ? 'normal' : 'none'
}

// Reached is over: a value on a limit is urgent
const urgentAgainst = (values: Interval, low?: number, high?: number): Level['urgent'] => {
  if (low !== undefined && atMost(values, low)) {
    return { kind: 'low' }
  }
  if (high !== undefined && atLeast(values, high)) {
    return { kind: 'high' }
  }
  const settled =
    (low === undefined || over(values, low)) && (high === undefined || under(values, high))
  return settled ? { kind: 'no' } : { kind: 'unchecked', why: 'qualifier' }
}

// In the marker's own unit; AST and ALT against 15 times the upper bound printed, in the line's own
// units, whatever they are
const urgentOf = (line: BloodMarker): Level['urgent'] => {
  const alert = line.marker === null ? null : MARKERS[line.marker].alert
  if (alert === null) {
    return { kind: 'no' }
  }
  if (alert.timesUpper !== undefined) {
    return line.high === null
      ? { kind: 'unchecked', why: 'upper' }
      : urgentAgainst(
          intervalOf(line.value, line.qualifier),
          undefined,
          withoutNoise(alert.timesUpper * line.high)
        )
  }
  const values = convertedOf(line)
  return values === null
    ? { kind: 'unchecked', why: 'unit' }
    : urgentAgainst(values, alert.low, alert.high)
}

export const levelOf = (line: BloodMarker): Level => ({
  range: rangeOf(intervalOf(line.value, line.qualifier), line.low, line.high),
  urgent: urgentOf(line),
})

// A name as two reports are compared by it: no accent, no case, one space
export const foldedName = (name: string) => pipe(name, fold, Str.trim, Str.replaceAll(/\s+/gu, ' '))

// The same marker; outside the catalogue, the same name
const sameMarker = (a: BloodMarker, b: BloodMarker) =>
  a.marker === b.marker && (a.marker !== null || foldedName(a.name) === foldedName(b.name))

const known = (line: BloodMarker) =>
  line.marker !== null && inUnit(line.marker, 1, line.unit) !== null

// The same marker in units that compare: both in its table, or the same once folded. HbA1c in %
// and in mmol/mol are two lines
export const sameLine = (a: BloodMarker, b: BloodMarker) =>
  sameMarker(a, b) && ((known(a) && known(b)) || foldedUnit(a.unit) === foldedUnit(b.unit))

// The report holds that line more than once: a fasting glucose and one after the meal
const twice = (line: BloodMarker, report: ReadonlyArray<BloodMarker>) =>
  Arr.filter(report, (other) => sameLine(line, other)).length > 1

// The line of another report that a line of `report` answers to: its same line, and when either
// report holds that line more than once, the one of its name alone (none without one). Once on
// each side needs no name: two labs name a marker differently
const counterpart = (
  line: BloodMarker,
  report: ReadonlyArray<BloodMarker>,
  other: ReadonlyArray<BloodMarker>
): Option.Option<BloodMarker> => {
  const same = Arr.filter(other, (candidate) => sameLine(line, candidate))
  const named = same.length > 1 || twice(line, report)
  return Arr.findFirst(
    same,
    (candidate) => !named || foldedName(candidate.name) === foldedName(line.name)
  )
}

// A verdict only when the marker's table converts both values and its variation is published
export type Change =
  | { readonly percent: number; readonly verdict: 'unknown' }
  | { readonly percent: number; readonly verdict: 'real' | 'noise'; readonly limit: number }

// Both values in the marker's own unit; null when its table does not convert both
const convertedPair = (now: BloodMarker, before: BloodMarker): readonly [number, number] | null => {
  if (now.marker === null) {
    return null
  }
  const a = inUnit(now.marker, now.value, now.unit)
  const b = inUnit(now.marker, before.value, before.unit)
  return a === null || b === null ? null : [a, b]
}

// Of a same line: null with a `<` or `>`, or nothing before to divide by. Outside the table, the
// same unit on both: the percent alone
export const changeOf = (now: BloodMarker, before: BloodMarker): Change | null => {
  if (now.qualifier !== null || before.qualifier !== null) {
    return null
  }
  const converted = convertedPair(now, before)
  const [a, b] = converted ?? [now.value, before.value]
  if (b <= 0) {
    return null
  }
  const percent = (100 * (a - b)) / b
  const variation = now.marker === null ? null : MARKERS[now.marker].variation
  if (converted === null || variation === null) {
    return { percent, verdict: 'unknown' }
  }
  const limits = changeLimit(variation)
  // Log-normal: a fall is seen sooner than a rise
  const limit = percent < 0 ? limits.down : limits.up
  return { percent, verdict: Math.abs(percent) > limit ? 'real' : 'noise', limit }
}

// A session of the days before a draw, from the watch or the app's own strength logbook
export interface Session {
  readonly day: string
  readonly sport: string
  readonly minutes: number
}

// What the app knows around a draw that can distort a value: the illness by its days alone, never
// what was noted of it; a supplement by its name
export interface BloodContext {
  readonly weights: Session | null
  readonly long: Session | null
  readonly endurance: boolean
  readonly ill: Pick<StatusPeriod, 'from' | 'to'> | null
  readonly takes: { readonly biotin: string | null; readonly creatine: string | null }
}

const STRENGTH = 'strength_training'
const isRun = (sport: string) => /running/u.test(sport)
const isRide = (sport: string) => /cycling|biking/u.test(sport)
const isSwim = (sport: string) => /swimming/u.test(sport)

// The windows, in days before the draw (its own day out: one draws blood in the morning, then
// trains): weights raise AST, ALT, LDH and CK for 7 days (PMC2291230); a long run or ride raises
// LDH for 8 (PubMed 31045685), ferritin for 7 at least; 28 days of three outings a week dilute the
// blood; an illness counts on the draw's day too
const WEIGHTS_DAYS = 7
const LONG_DAYS = 8
const LONG_MINUTES = 90
const ENDURANCE_DAYS = 28
const ENDURANCE_SESSIONS = 12
const ILL_DAYS = 7

const latestFirst = Order.mapInput(Order.flip(Order.String), (item: { day: string }) => item.day)

const latestStart = Order.mapInput(Order.flip(Order.String), (status: StatusPeriod) => status.from)

const latestOf = <A extends { readonly day: string }>(items: ReadonlyArray<A>): A | null =>
  pipe(Arr.sort(items, latestFirst), Arr.head, Option.getOrNull)

// « biotine », « vitamine B8 », biotin, vitamin_b8, vitamin_b7; « créatine », creatine
const BIOTIN = /biotin|vitamin(?:e|_)? ?b[78]\b/u
const CREATINE = /creatine/u

// A supplement whose name or contents say it
const says = (supplement: Supplement, word: RegExp) =>
  word.test(fold(supplement.name)) ||
  Arr.some(supplement.contents, (content) => word.test(content.nutrient))

export const contextOf = (
  day: string,
  around: {
    readonly sessions: ReadonlyArray<Session>
    readonly supplements: ReadonlyArray<Supplement>
    readonly statuses: ReadonlyArray<StatusPeriod>
  }
): BloodContext => {
  const before = (days: number) =>
    Arr.filter(
      around.sessions,
      (session) => session.day < day && session.day >= addDays(day, -days)
    )
  const ill = Arr.filter(
    around.statuses,
    (status) =>
      status.kind === 'ill' &&
      status.from <= day &&
      (status.to === undefined || status.to >= addDays(day, -ILL_DAYS))
  )
  const illness = Option.getOrNull(Arr.head(Arr.sort(ill, latestStart)))
  const running = Arr.filter(around.supplements, (supplement) => {
    const { kind } = scheduleOn(supplement, day)
    return kind === 'dose' || kind === 'off'
  })
  const named = (word: RegExp) =>
    pipe(
      Arr.findFirst(running, (supplement) => says(supplement, word)),
      Option.map((supplement) => supplement.name),
      Option.getOrNull
    )
  return {
    weights: latestOf(Arr.filter(before(WEIGHTS_DAYS), (session) => session.sport === STRENGTH)),
    long: latestOf(
      Arr.filter(
        before(LONG_DAYS),
        (session) =>
          (isRun(session.sport) || isRide(session.sport)) && session.minutes >= LONG_MINUTES
      )
    ),
    endurance:
      Arr.filter(
        before(ENDURANCE_DAYS),
        (session) => isRun(session.sport) || isRide(session.sport) || isSwim(session.sport)
      ).length >= ENDURANCE_SESSIONS,
    ill:
      illness === null
        ? null
        : { from: illness.from, ...(illness.to === undefined ? {} : { to: illness.to }) },
    takes: { biotin: named(BIOTIN), creatine: named(CREATINE) },
  }
}

// look: worth a look even inside the lab's bounds
export interface BloodNote {
  readonly text: string
  readonly source: string
  readonly look: boolean
}

const SOURCES = {
  weights: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2291230',
  long: 'https://pubmed.ncbi.nlm.nih.gov/31045685/',
  longFerritin:
    'https://experts.umn.edu/en/publications/elevated-serum-ferritin-concentrations-in-master-runners-after-a-/',
  endurance: 'https://www.unboundmedicine.com/medline/citation/10688281/full_citation',
  crp: 'https://medlineplus.gov/lab-tests/c-reactive-protein-crp-test/',
  whiteCells: 'https://medlineplus.gov/lab-tests/white-blood-count-wbc/',
  inflammation: 'https://www.who.int/publications-detail/9789240000124',
  biotin:
    'https://ansm.sante.fr/informations-de-securite/interference-de-la-biotine-avec-les-analyses-de-laboratoire-de-la-fonction-thyroidienne',
  creatine: 'https://pubmed.ncbi.nlm.nih.gov/41199218/',
  athleteIron: 'https://link.springer.com/10.1007/s00421-019-04157-y',
}

// Ferritin under 35 µg/L is the first stage of a lack of iron in an athlete; CRP above 5 mg/L is
// inflammation, which raises ferritin: at 70 or less it can still hide one, the lower the truer
const ATHLETE_FERRITIN = 35
const INFLAMED_FERRITIN = 70
const INFLAMED_CRP = 5

interface NoteInput {
  readonly line: BloodMarker
  readonly test: ReadonlyArray<BloodMarker>
  readonly context: BloodContext
  // A day as the page writes it, with its year when it is not today's
  readonly day: (day: string) => string
}

const sessionSaid = (session: Session, day: NoteInput['day']) =>
  `${hours(session.minutes * 60)} le ${day(session.day)}`

const illnessSaid = (ill: NonNullable<BloodContext['ill']>, day: NoteInput['day']) => {
  if (ill.to === undefined) {
    return `Maladie depuis le ${day(ill.from)}`
  }
  return ill.to === ill.from
    ? `Maladie le ${day(ill.from)}`
    : `Maladie du ${day(ill.from)} au ${day(ill.to)}`
}

const note = (text: string, source: string, look = false): BloodNote => ({ text, source, look })

// The table of what distorts a value, by marker; each rule a note or none
const NOTE_RULES: ReadonlyArray<{
  readonly markers: ReadonlyArray<MarkerKey>
  readonly note: (input: NoteInput) => BloodNote | null
}> = [
  {
    markers: ['ast', 'alt', 'ldh', 'ck'],
    note: ({ context: { weights }, day }) =>
      weights === null
        ? null
        : note(
            `Séance de renfo de ${sessionSaid(weights, day)} : la musculation fait monter cette valeur jusqu’à 7 jours après.`,
            SOURCES.weights
          ),
  },
  {
    markers: ['ck', 'ldh', 'ast'],
    note: ({ context: { long }, day }) =>
      long === null
        ? null
        : note(
            `Sortie longue de ${sessionSaid(long, day)} : elle fait monter cette valeur plusieurs jours, jusqu’à 8 jours après.`,
            SOURCES.long
          ),
  },
  {
    markers: ['ferritin'],
    note: ({ context: { long }, day }) =>
      long === null
        ? null
        : note(
            `Sortie longue de ${sessionSaid(long, day)} : elle fait monter la ferritine, encore 7 jours après.`,
            SOURCES.longFerritin
          ),
  },
  {
    markers: ['hemoglobin', 'hematocrit'],
    note: ({ line, context }) =>
      context.endurance && levelOf(line).range === 'low'
        ? note(
            'Au moins 12 sorties d’endurance dans les 28 jours avant : l’endurance dilue le sang, ce qui fait baisser cette valeur.',
            SOURCES.endurance
          )
        : null,
  },
  {
    markers: ['crp'],
    note: ({ context: { ill }, day }) =>
      ill === null
        ? null
        : note(`${illnessSaid(ill, day)} : une infection fait monter la CRP.`, SOURCES.crp),
  },
  {
    markers: ['leukocytes', 'neutrophils'],
    note: ({ context: { ill }, day }) =>
      ill === null
        ? null
        : note(
            `${illnessSaid(ill, day)} : une infection fait monter les globules blancs.`,
            SOURCES.whiteCells
          ),
  },
  {
    markers: ['ferritin'],
    note: ({ context: { ill }, day }) =>
      ill === null
        ? null
        : note(
            `${illnessSaid(ill, day)} : l’inflammation fait monter la ferritine.`,
            SOURCES.inflammation
          ),
  },
  {
    markers: ['tsh', 'ft3', 'ft4'],
    note: ({ context: { takes } }) =>
      takes.biotin === null
        ? null
        : note(
            `Tu prends ${takes.biotin}, avec de la biotine : elle fausse ce dosage. Dis-le au labo avant la prochaine prise de sang.`,
            SOURCES.biotin
          ),
  },
  {
    markers: ['creatinine'],
    note: ({ context: { takes } }) =>
      takes.creatine === null
        ? null
        : note(
            `Tu prends ${takes.creatine} : la créatine fait monter un peu la créatinine sans que les reins filtrent moins.`,
            SOURCES.creatine
          ),
  },
  {
    markers: ['ferritin'],
    note: ({ line, context }) => {
      const values = convertedOf(line)
      return context.endurance && values !== null && under(values, ATHLETE_FERRITIN)
        ? note(
            'Sous 35 µg/L chez quelqu’un qui s’entraîne, les réserves de fer sont déjà basses, même dans les bornes du labo.',
            SOURCES.athleteIron,
            true
          )
        : null
    },
  },
  {
    markers: ['ferritin'],
    note: ({ line, test }) => {
      const values = convertedOf(line)
      const crp = pipe(
        Arr.findFirst(test, (other) => other.marker === 'crp'),
        Option.map(convertedOf),
        Option.getOrNull
      )
      return values !== null &&
        atMost(values, INFLAMED_FERRITIN) &&
        crp !== null &&
        over(crp, INFLAMED_CRP)
        ? note(
            'La CRP dépasse 5 mg/L : l’inflammation fait monter la ferritine, et à 70 µg/L ou moins elle peut cacher des réserves de fer basses.',
            SOURCES.inflammation,
            true
          )
        : null
    },
  },
]

// What can distort the line, from the test's other lines and the days around it
export const notesOn = (
  line: BloodMarker,
  test: ReadonlyArray<BloodMarker>,
  context: BloodContext,
  today: string
): ReadonlyArray<BloodNote> => {
  const key = line.marker
  if (key === null) {
    return []
  }
  const input: NoteInput = { line, test, context, day: (day) => withYear(shortDate, day, today) }
  return Arr.flatMap(NOTE_RULES, (rule) => {
    const found = Arr.contains(rule.markers, key) ? rule.note(input) : null
    return found === null ? [] : [found]
  })
}

// What Claude read of the days after `day` no longer holds once that day changed: the change since
// the test before is another
const withoutLaterReadings = (tests: ReadonlyArray<BloodTest>, day: string) =>
  Arr.map(tests, (test) => (test.day > day ? { ...test, reading: null } : test))

// The report added to its day: a second report of the same day replaces the lines it answers to
// and keeps the others; Claude's readings of the day and of the days after go. A day to come is
// refused
export const withTest = (
  current: ReadonlyArray<BloodTest> | null,
  input: BloodInput,
  at: number
): Result.Result<Changed<ReadonlyArray<BloodTest>, BloodTest>, string> => {
  if (input.day > parisWall(at).day) {
    return Result.fail('Un jour à venir ne se note pas.')
  }
  const tests = current ?? []
  const kept = pipe(
    Arr.findFirst(tests, (test) => test.day === input.day),
    Option.match({
      onNone: () => [],
      onSome: (old) => {
        const replaced = Arr.getSomes(
          Arr.map(input.markers, (added) => counterpart(added, input.markers, old.markers))
        )
        return Arr.filter(old.markers, (line) => !Arr.some(replaced, (gone) => gone === line))
      },
    })
  )
  const markers = [...kept, ...input.markers]
  if (markers.length > MAX_MARKERS) {
    return Result.fail(`${MAX_MARKERS} analyses au plus pour un jour.`)
  }
  const test: BloodTest = { day: input.day, markers, reading: null }
  return Result.succeed({
    next: Arr.sort(
      [
        ...withoutLaterReadings(
          Arr.filter(tests, (other) => other.day !== input.day),
          input.day
        ),
        test,
      ],
      latestFirst
    ),
    answer: test,
  })
}

// The reading kept beside its test, refused when the test changed while it was written
export const withReading = (
  current: ReadonlyArray<BloodTest> | null,
  explained: BloodInput,
  reading: Reading
): Result.Result<Changed<ReadonlyArray<BloodTest>, BloodTest>, string> => {
  const tests = current ?? []
  const found = Arr.findFirst(tests, (test) => test.day === explained.day)
  if (Option.isNone(found)) {
    return Result.fail('Ce bilan n’est plus là.')
  }
  if (!Equal.equals(found.value.markers, explained.markers)) {
    return Result.fail('Le bilan a changé pendant la lecture. Redemande une lecture.')
  }
  const test: BloodTest = { ...found.value, reading }
  return Result.succeed({
    next: Arr.map(tests, (other) => (other.day === explained.day ? test : other)),
    answer: test,
  })
}

// The test of a day removed, and Claude's readings of the days after it
export const withoutTest = (
  current: ReadonlyArray<BloodTest> | null,
  day: string
): Result.Result<Changed<ReadonlyArray<BloodTest>, BloodTest>, string> => {
  const tests = current ?? []
  return pipe(
    Arr.findFirst(tests, (test) => test.day === day),
    Option.match({
      onNone: () => Result.fail('Pas de bilan ce jour-là.'),
      onSome: (test) =>
        Result.succeed({
          next: withoutLaterReadings(
            Arr.filter(tests, (other) => other.day !== day),
            day
          ),
          answer: test,
        }),
    })
  )
}

// The day asked, else the latest
export const shownTest = (
  tests: ReadonlyArray<BloodTest>,
  asked: string | null
): BloodTest | null =>
  pipe(
    Arr.findFirst(tests, (test) => test.day === asked),
    Option.orElse(() => Arr.head(Arr.sort(tests, latestFirst))),
    Option.getOrNull
  )

// change 'unit': measured before, never in a unit that compares
export interface BloodRow {
  readonly marker: BloodMarker
  readonly label: string
  readonly group: string
  readonly level: Level
  readonly change: (Change & { readonly since: string }) | 'unit' | null
  readonly notes: ReadonlyArray<BloodNote>
  readonly place: 'look' | 'fine' | 'unranked'
}

// The rows in the page's order: what to look at (urgent ones first), then the rest by group
export interface BloodTestView {
  readonly day: string
  readonly days: ReadonlyArray<string>
  readonly rows: ReadonlyArray<BloodRow>
  readonly reading: Reading | null
}

const GROUPS = Arr.dedupe(Arr.map(MARKER_KEYS, (key) => MARKERS[key].group))
const OTHERS = 'Autres analyses'

// The line it answers to in the latest earlier test that has one; else 'unit' when the marker was
// measured before, never in a unit that compares
const changeSince = (
  line: BloodMarker,
  report: ReadonlyArray<BloodMarker>,
  earlier: ReadonlyArray<BloodTest>
): BloodRow['change'] => {
  const measured = (same: (a: BloodMarker, b: BloodMarker) => boolean) =>
    Arr.some(earlier, (test) => Arr.some(test.markers, (other) => same(line, other)))
  return pipe(
    Arr.findFirst(earlier, (test) =>
      Option.map(counterpart(line, report, test.markers), (before) => ({
        before,
        since: test.day,
      }))
    ),
    Option.match({
      onSome: ({ before, since }) => {
        const change = changeOf(line, before)
        return change === null ? null : { ...change, since }
      },
      // A same line under another name, when one of the reports holds it twice: no change said
      onNone: () => (!measured(sameLine) && measured(sameMarker) ? 'unit' : null),
    })
  )
}

// What puts a row in « À regarder », the most pressing first; null: nothing does. Beside what is
// out of range, a line without a level whose urgency could not be checked: nothing says it is fine
const lookRank = (level: Level, change: BloodRow['change'], notes: ReadonlyArray<BloodNote>) => {
  if (level.urgent.kind === 'low' || level.urgent.kind === 'high') {
    return 0
  }
  if (
    level.range === 'low' ||
    level.range === 'high' ||
    (level.range === 'none' && level.urgent.kind === 'unchecked')
  ) {
    return 1
  }
  if (change !== null && change !== 'unit' && change.verdict === 'real') {
    return 2
  }
  return Arr.some(notes, (found) => found.look) ? 3 : null
}

const BY_KEY: Order.Order<readonly [number, number, number]> = Order.Tuple([
  Order.Number,
  Order.Number,
  Order.Number,
])

const PLACE_ORDER: Record<BloodRow['place'], number> = { look: 0, fine: 1, unranked: 2 }

const placeOf = (rank: number | null, level: Level): BloodRow['place'] => {
  if (rank !== null) {
    return 'look'
  }
  return level.range === 'normal' ? 'fine' : 'unranked'
}

export const testView = (
  test: BloodTest,
  tests: ReadonlyArray<BloodTest>,
  context: BloodContext,
  today: string
): BloodTestView => {
  const earlier = Arr.sort(
    Arr.filter(tests, (other) => other.day < test.day),
    latestFirst
  )
  const ranked = Arr.map(test.markers, (line, index) => {
    const spec = line.marker === null ? null : MARKERS[line.marker]
    const level = levelOf(line)
    const change = changeSince(line, test.markers, earlier)
    const notes = notesOn(line, test.markers, context, today)
    const rank = lookRank(level, change, notes)
    const group = spec?.group ?? OTHERS
    const place = placeOf(rank, level)
    const row: BloodRow = {
      marker: line,
      // A marker the report holds twice is named as the lab printed each line
      label: spec === null || twice(line, test.markers) ? line.name : spec.label,
      group,
      level,
      change,
      notes,
      place,
    }
    const groupIndex = Arr.findFirstIndex(GROUPS, (name) => name === group)
    return {
      row,
      key: [
        PLACE_ORDER[place],
        rank ?? Option.getOrElse(groupIndex, () => GROUPS.length),
        index,
      ] as const,
    }
  })
  return {
    day: test.day,
    days: Arr.map(Arr.sort(tests, latestFirst), (other) => other.day),
    rows: pipe(
      ranked,
      Arr.sortWith(({ key }) => key, BY_KEY),
      Arr.map(({ row }) => row)
    ),
    reading: test.reading,
  }
}
