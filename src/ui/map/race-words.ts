import { Array as Arr, Number as Num, Option, Order, String as Str, pipe } from 'effect'

import { daysBetween } from '../../days.ts'
import { duration, fmt, hours, longDay, pace, plural } from '../../format.ts'
import type { Passing } from '../../races/race.ts'

// What the race pages say, built from their data without I/O: when a race is, the sentence under
// each title, the figure that leads, and the climbs worth a name.

export interface Listed {
  readonly name: string
  readonly date: string
  readonly planned: boolean
  readonly predicted_s: number | null
}

interface Segment {
  readonly index: number
  readonly kind: 'climb' | 'descent' | 'flat'
  readonly from_km: number
  readonly to_km: number
  readonly km: number
  readonly d_plus: number
  readonly grade_pct: number
  readonly plan: { readonly pace_s?: number } | null
}

export interface Course {
  readonly name: string
  readonly date: string
  readonly planned: boolean
  readonly facts: {
    readonly start_time?: string
    readonly aid_stations?: ReadonlyArray<{ readonly km: number; readonly name: string }>
    readonly cutoffs?: ReadonlyArray<{ readonly km: number; readonly name?: string }>
  }
  readonly segments: ReadonlyArray<Segment>
  readonly prediction: {
    readonly total_s: number
    readonly segments: ReadonlyArray<{
      readonly time_s: number
      readonly clock: { readonly end: string } | null
    }>
  } | null
}

const lower = (text: string) => `${Str.toLowerCase(Str.slice(text, 0, 1))}${Str.slice(text, 1)}`

// A day as said, its year only when it is not this one's: « dimanche 13 juin 2027 »
export const dateSaid = (day: string, today: string) =>
  Str.slice(day, 0, 4) === Str.slice(today, 0, 4)
    ? longDay(day)
    : `${longDay(day)} ${Str.slice(day, 0, 4)}`

// A span of days as one counts it: days for two weeks, then weeks for two months, then months
const amountOf = (days: number) => {
  if (days < 14) {
    return plural(days, 'jour')
  }
  return days < 60 ? plural(Math.round(days / 7), 'semaine') : `${Math.round(days / 30.4)} mois`
}

// How far a race is, in the words one uses: « demain », « dans 12 jours », « dans 6 mois »
export const whenSaid = (days: number) => {
  const far = Math.abs(days)
  if (days === 0) {
    return 'aujourd’hui'
  }
  if (far === 1) {
    return days > 0 ? 'demain' : 'hier'
  }
  return days > 0 ? `dans ${amountOf(far)}` : `il y a ${amountOf(far)}`
}

// The figure a countdown leads with: the days left; the start's clock on the day and the day
// before; the days since, once run
export const countdownOf = (days: number, start?: string) => {
  if (days === 0 || days === 1) {
    const day = days === 0 ? 'Jour J' : 'Demain'
    return start === undefined ? { figure: day, unit: '' } : { figure: start, unit: 'départ' }
  }
  // A race run counts the days since it, said so, never as if they were still to come
  const unit = Math.abs(days) === 1 ? 'jour' : 'jours'
  return {
    figure: fmt(Math.abs(days)),
    unit: days < 0 ? `${unit} ${days === -1 ? 'écoulé' : 'écoulés'}` : unit,
  }
}

const upcoming = <R extends Listed>(today: string, races: ReadonlyArray<R>) =>
  pipe(
    races,
    Arr.filter((race) => race.date >= today),
    Arr.sortWith((race) => race.date, Order.String)
  )

// The race one trains for: the nearest to come, none when all are run
export const nextRace = <R extends Listed>(today: string, races: ReadonlyArray<R>) =>
  Arr.head(upcoming(today, races))

const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
]
const monthOf = (day: string) => MONTHS[Number(Str.slice(day, 5, 7)) - 1] ?? ''

// What to say of the next race after its name: the day, the night before, or its plan (asked for
// once the race is within two months)
const nextSaid = (days: number, planned: boolean) => {
  if (days === 0) {
    return 'Bonne course.'
  }
  if (days === 1) {
    return 'Relis ton plan et couche-toi tôt.'
  }
  if (planned) {
    return 'Ton plan est écrit.'
  }
  return days <= 60 ? 'Ton plan n’est pas encore écrit, demande-le à Claude.' : null
}

// The races page's sentence: the next race, its plan, what follows it (its countdown and its
// prediction are the figures under it)
export const racesLead = (today: string, races: ReadonlyArray<Listed>) => {
  const coming = upcoming(today, races)
  const [next, ...after] = coming
  if (next === undefined) {
    const last = Arr.last(Arr.sortWith(races, (race) => race.date, Order.String))
    return Option.match(last, {
      onNone: () =>
        'Pas encore de course. Ajoute son parcours en GPX, je calcule la prévision et le plan.',
      onSome: (race) =>
        `Aucune course à venir. La dernière, ${race.name}, c’était ${dateSaid(race.date, today)}. Ajoute la prochaine.`,
    })
  }
  const days = daysBetween(today, next.date)
  const when =
    days <= 1 ? `${next.name}, c’est ${whenSaid(days)}.` : `${next.name} est ta prochaine course.`
  const then = Option.match(Arr.last(after), {
    onNone: () => null,
    onSome: (last) =>
      after.length === 1
        ? `Puis ${last.name} en ${monthOf(last.date)}.`
        : `${after.length} autres suivent d’ici ${monthOf(last.date)}.`,
  })
  return pipe(
    [when, nextSaid(days, next.planned), then],
    Arr.filter((part) => part !== null),
    Arr.join(' ')
  )
}

export interface Climb {
  readonly from_km: number
  readonly to_km: number
  readonly km: number
  readonly d_plus: number
  readonly grade_pct: number
  readonly name: string
}

// The climbs worth a name: the four biggest at most, each of 80 m or more and a tenth of the
// course's climbing; in their order on the course. Each is named by a place of the race inside it
// or just past its top (« Montée vers le col »), else by where it starts (« Côte du km 10,2 »).
export const climbsOf = (course: Pick<Course, 'facts' | 'segments'>): ReadonlyArray<Climb> => {
  const climbs = Arr.filter(course.segments, (segment) => segment.kind === 'climb')
  const total = Num.sumAll(Arr.map(climbs, (segment) => segment.d_plus))
  const places = pipe(
    [...(course.facts.aid_stations ?? []), ...(course.facts.cutoffs ?? [])],
    Arr.flatMap((place) => (place.name === undefined ? [] : [{ km: place.km, name: place.name }]))
  )
  const nameOf = (climb: Segment) =>
    pipe(
      places,
      Arr.filter((place) =>
        Num.between(place.km, { minimum: climb.from_km, maximum: climb.to_km + 0.5 })
      ),
      Arr.sortWith((place) => Math.abs(place.km - climb.to_km), Order.Number),
      Arr.head,
      Option.match({
        onNone: () => `Côte du km ${fmt(climb.from_km, 1)}`,
        onSome: (place) =>
          place.km >= (climb.from_km + climb.to_km) / 2
            ? `Montée vers ${place.name}`
            : `Montée après ${place.name}`,
      })
    )
  return pipe(
    climbs,
    Arr.filter((segment) => segment.d_plus >= Math.max(80, total / 10)),
    Arr.sortWith((segment) => -segment.d_plus, Order.Number),
    Arr.take(4),
    Arr.sortWith((segment) => segment.from_km, Order.Number),
    Arr.map((segment) => ({
      from_km: segment.from_km,
      to_km: segment.to_km,
      km: segment.km,
      d_plus: segment.d_plus,
      grade_pct: segment.grade_pct,
      name: nameOf(segment),
    }))
  )
}

// A segment's pace: the plan's, else the one predicted for it; none without either
export const paceOf = (
  segment: Pick<Segment, 'km' | 'plan'>,
  predicted: { readonly time_s: number } | undefined
) => {
  if (segment.plan?.pace_s !== undefined) {
    return segment.plan.pace_s
  }
  return predicted === undefined || segment.km <= 0 ? null : predicted.time_s / segment.km
}

// The finish's clock, with a start time and a prediction only
export const finishClock = (course: Pick<Course, 'prediction'>) =>
  course.prediction?.segments.at(-1)?.clock?.end ?? null

// What to say of the start, on the day and the day before: its clock, the first pace
const startSaid = (course: Course) => {
  const start = course.facts.start_time
  const first = course.segments[0]
  const firstPace =
    first === undefined ? null : paceOf(first, course.prediction?.segments[0] ?? undefined)
  return pipe(
    [
      start === undefined ? null : `Départ à ${start}.`,
      firstPace === null ? null : `Pars à ${pace(firstPace)} le kilomètre, pas plus vite.`,
    ],
    Arr.filter((part) => part !== null),
    Arr.join(' ')
  )
}

// A race page's sentence: the climb that matters, what is missing; on the day and the day before,
// the start and its pace (the countdown and the prediction are the figures under it)
export const raceLead = (today: string, course: Course) => {
  const days = daysBetween(today, course.date)
  const { prediction } = course
  if (days < 0) {
    return 'Course passée. Son plan reste là, pour t’en servir la prochaine fois.'
  }
  if (days <= 1) {
    return Str.trim(`C’est ${whenSaid(days)}. ${startSaid(course)}`)
  }
  const biggest = Arr.head(Arr.sortWith(climbsOf(course), (climb) => -climb.d_plus, Order.Number))
  const climb = Option.match(biggest, {
    onNone: () => 'Le parcours est roulant, sans vraie montée.',
    onSome: (top) =>
      `Le gros morceau est la ${lower(top.name)}, ${fmt(top.d_plus)} m en ${fmt(top.km, 1)} km.`,
  })
  return pipe(
    [
      climb,
      prediction === null
        ? 'Pas encore de prévision, il faut une sortie de 3 km ou plus dans l’année.'
        : null,
      course.planned ? null : 'Ton plan n’est pas encore écrit, demande-le à Claude.',
    ],
    Arr.filter((part) => part !== null),
    Arr.join(' ')
  )
}

// A cutoff's margin in words, and whether it is tight (under half an hour, or past it)
export const marginSaid = (marginS: number) => {
  const minutes = Math.round(Math.abs(marginS) / 60)
  const amount = minutes < 60 ? `${minutes} min` : hours(Math.abs(marginS))
  if (marginS < 0) {
    return { text: `${amount} de retard`, tight: true }
  }
  return { text: `${amount} de marge`, tight: marginS < 1800 }
}

// A place one passes: an aid station, a cutoff
export interface Place {
  readonly km: number
  readonly title: string
  // Where it is, what it offers, when it closes
  readonly said: string
  readonly passed: string
  readonly margin: ReturnType<typeof marginSaid> | null
}

// The passings a place a row, in their order on the course: a cutoff at an aid station is on its row
export const placesOf = (passings: ReadonlyArray<Passing>): ReadonlyArray<Place> => {
  const aids = Arr.filter(passings, (passing) => passing.kind === 'aid')
  const cutoffs = Arr.filter(passings, (passing) => passing.kind === 'cutoff')
  const beside = (km: number) => (other: Passing) => Math.abs(other.km - km) < 0.05
  const row = (
    title: string,
    { km, at_s }: Passing,
    more: {
      readonly offers: string | null
      readonly clock: string | null
      readonly cutoff: (typeof cutoffs)[number] | undefined
    }
  ): Place => ({
    km,
    title,
    said: pipe(
      [
        `km ${fmt(km, 1)}`,
        more.offers,
        more.cutoff === undefined ? null : `ferme à ${more.cutoff.cutoff}`,
      ],
      Arr.filter((part) => part !== null),
      Arr.join(', ')
    ),
    passed: more.clock ?? duration(at_s),
    margin: Option.getOrNull(
      Option.map(Option.fromNullishOr(more.cutoff?.timing), ({ margin_s }) => marginSaid(margin_s))
    ),
  })
  return Arr.flatMap(passings, (passing) => {
    if (passing.kind === 'aid') {
      const cutoff = Option.getOrUndefined(Arr.findFirst(cutoffs, beside(passing.km)))
      return [row(passing.name, passing, { offers: passing.offers, clock: passing.clock, cutoff })]
    }
    return Arr.some(aids, beside(passing.km))
      ? []
      : [
          row(passing.name === null ? 'Barrière' : `Barrière, ${passing.name}`, passing, {
            offers: null,
            clock: passing.timing?.clock ?? null,
            cutoff: passing,
          }),
        ]
  })
}

// The clock `seconds` after a start (HH:MM), none without a start
export const clockAfter = (start: string | undefined, seconds: number) => {
  if (start === undefined) {
    return null
  }
  const minutes =
    Number(Str.slice(start, 0, 2)) * 60 + Number(Str.slice(start, 3, 5)) + Math.round(seconds / 60)
  const within = ((minutes % 1440) + 1440) % 1440
  return `${Str.padStart(String(Math.floor(within / 60)), 2, '0')}:${Str.padStart(String(within % 60), 2, '0')}`
}
