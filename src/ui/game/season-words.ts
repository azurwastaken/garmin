import { Array as Arr, Equal, Option, String as Str, pipe } from 'effect'

import { lengthWords } from '../../day/words.ts'
import { daysBetween } from '../../days.ts'
import {
  dayMonthYear,
  fmt,
  numberWord,
  ofWords,
  plural,
  quoted,
  shortDate,
  spanWords,
} from '../../format.ts'
import { nextBoss } from '../../game/bosses.ts'
import type { BossAhead, BossKnown, BossSeen, Counted, Prep } from '../../game/bosses.ts'
import type { Metric } from '../../game/ranks.ts'
import type { GoalHeld, SeasonRecord, SeasonReport } from '../../game/season-report.ts'
import type { SeasonTime } from '../../game/season.ts'
import type { SeasonsView, SeasonTag } from '../../game/seasons.ts'
import type { Span } from '../../goals/adherence.ts'
import { amountWords } from '../../goals/goal.ts'
import { isSession, outOf, percentOf } from '../../goals/levers.ts'
import { isSameText } from '../../words.ts'
import { dated } from '../goals/coach-words.ts'
import { checkWords, daysWords } from '../goals/words.ts'
import type { Shortened } from '../goals/words.ts'
import type { IconName } from '../kit/icons.ts'
import type { Said } from '../routes.ts'

import { weekFigure } from './words.ts'

// What the pages of a season say: /progression above its domains, the form's dates and the review

type Held = GoalHeld['changes'][number]['before']

// « un boss », « trois boss », « 14 records »: `numberWord` counts feminine things
const countWord = (count: number) => (count === 1 ? 'un' : (numberWord(count) ?? fmt(count)))
const recordsWord = (count: number) =>
  `${countWord(count)} ${count > 1 ? 'records personnels' : 'record personnel'}`

const near = (day: string, today: string) => dated(shortDate, day, today)
const wonAmong = (bosses: ReadonlyArray<BossSeen>) =>
  Arr.countBy(bosses, ({ state }) => state === 'defeated')

// The page's sentence

export const SAID: Record<Said, string> = {
  created: 'La saison a été créée.',
  changed: 'La saison a été modifiée.',
  deleted: 'La saison a été supprimée.',
}

const meetingWords = ({ name, of }: BossAhead, inDays: number) => {
  if (inDays > 0) {
    return `Ton prochain rendez-vous est ${inDays === 1 ? 'demain' : `dans ${inDays} jours`}.`
  }
  return of.kind === 'race'
    ? `Ta course ${quoted(name)} a lieu aujourd’hui.`
    : `Ton jalon ${quoted(name)} est prévu aujourd’hui.`
}

const underWayLead = (bosses: ReadonlyArray<BossSeen>, today: string) =>
  pipe(
    nextBoss(bosses),
    Option.flatMap((boss) =>
      Option.map(Option.fromNullOr(boss.in_days), (inDays) => meetingWords(boss, inDays))
    ),
    Option.orElse(() =>
      Arr.findFirst(bosses, (boss) =>
        boss.state === 'defeated' && boss.of.kind === 'race' && boss.on === today
          ? Option.some(`Tu as terminé la course ${quoted(boss.name)} aujourd’hui.`)
          : Option.none()
      )
    ),
    Option.getOrElse(() => 'Tu avances à ton rythme cette saison.')
  )

// null: without a season, what lot 3's page says
export const seasonLead = ({ head, today }: SeasonsView, said: Said | null) => {
  if (head === null) {
    return said === 'deleted' ? SAID.deleted : null
  }
  const { season, time, bosses } = head
  switch (time.state) {
    case 'ahead': {
      return `Ta prochaine saison commence le ${near(season.from, today)}.`
    }
    case 'active': {
      return underWayLead(bosses, today)
    }
    case 'over': {
      return season.review === null
        ? `Ta saison s’est terminée le ${near(season.to, today)}.`
        : 'Tu peux relire le bilan de ta dernière saison.'
    }
  }
}

// The review's sentence

const UNIT_WORDS: Record<GoalHeld['unit'], (count: number) => string> = {
  sessions: (count) => plural(count, 'séance'),
  days: (count) => plural(count, 'jour'),
  times: (count) => `${fmt(count)} fois`,
}

// « 48 séances sur 60 pour « Lire vingt livres » », « et 30 pour « Courir 10 km » »
const keptWords = (kept: Arr.NonEmptyReadonlyArray<GoalHeld>) => {
  const [first, second] = kept
  const { title, unit, rate } = first
  const words = UNIT_WORDS[unit](rate.done)
  if (second === undefined) {
    return `${words} sur ${fmt(rate.due)} pour ${quoted(title)}`
  }
  const { done } = second.rate
  const others = second.unit === unit ? fmt(done) : UNIT_WORDS[second.unit](done)
  return `${words} pour ${quoted(title)} et ${others} pour ${quoted(second.title)}`
}

const wonWords = (won: number, all: number) => {
  if (won < all) {
    return `${countWord(won)} des ${countWord(all)} boss de ta saison`
  }
  return all === 1 ? 'le boss de ta saison' : `les ${countWord(all)} boss de ta saison`
}

export const reviewLead = (report: SeasonReport, today: string) => {
  const { season, bosses, held, records } = report
  const won = wonAmong(bosses)
  const kept = Arr.filter(held, ({ rate }) => rate.done > 0)
  if (won > 0) {
    const all = bosses.length
    if (!Arr.isReadonlyArrayNonEmpty(kept)) {
      return `Tu as vaincu ${wonWords(won, all)}.`
    }
    if (records.length > 0) {
      const beaten = `${countWord(won)} boss ${won > 1 ? 'vaincus' : 'vaincu'}`
      return `Tu as terminé ta saison avec ${beaten} et ${recordsWord(records.length)}.`
    }
    const [{ title, unit, rate }] = kept
    const some = won < all ? `${countWord(won)} boss sur ${countWord(all)}` : wonWords(won, all)
    return `Tu as vaincu ${some} et tenu ${UNIT_WORDS[unit](rate.done)} pour ${quoted(title)}.`
  }
  if (Arr.isReadonlyArrayNonEmpty(kept)) {
    return `Tu as tenu ${keptWords(kept)}.`
  }
  return records.length > 0
    ? `Tu as battu ${recordsWord(records.length)} cette saison.`
    : `Ta saison s’est terminée le ${near(season.to, today)}. Que veux-tu en retenir ?`
}

// Its dates, and where it stands

export const KICKERS: Record<SeasonTime['state'], string> = {
  ahead: 'Prochaine saison',
  active: 'Saison en cours',
  over: 'Saison terminée',
}

// « Du 19 avr. 2027 au 11 juil. 2027 »
export const fullRange = ({ from, to }: Span) => `Du ${dayMonthYear(from)} au ${dayMonthYear(to)}`

// « Du 5 janvier au 28 mars » within one year
export const rangeWords = (span: Span, today: string) =>
  Str.slice(span.from, 0, 4) === Str.slice(span.to, 0, 4)
    ? Str.capitalize(spanWords(shortDate, span.from, span.to, today))
    : fullRange(span)

// « 12 semaines · 84 jours »; what it may be, as long as the two dates typed say nothing
export const lengthSaid = ({ from, to }: Span) => {
  if (from === '' || to <= from) {
    return 'De 4 à 16 semaines'
  }
  const days = daysBetween(from, to) + 1
  const weeks = Math.floor(days / 7)
  const left = days % 7
  if (weeks === 0) {
    return plural(days, 'jour')
  }
  const more = left > 0 ? ` et ${plural(left, 'jour')}` : ''
  return `${plural(weeks, 'semaine')}${more} · ${plural(days, 'jour')}`
}

const leftWords = (left: number) =>
  left === 0 ? 'Dernier jour' : `${plural(left, 'jour')} restant${left > 1 ? 's' : ''}`

// « Semaine 8 sur 12 », its figure apart, and the days left
export const timeWords = (time: SeasonTime) => {
  switch (time.state) {
    case 'ahead': {
      const after = time.in_days > 1 ? ' jours' : ' jour'
      return { before: 'Début dans ', figure: fmt(time.in_days), after, left: null }
    }
    case 'active': {
      const { week, weeks, left } = time
      return {
        before: 'Semaine ',
        figure: fmt(week),
        after: ` sur ${weeks}`,
        left: leftWords(left),
      }
    }
    case 'over': {
      return { before: '', figure: fmt(time.weeks), after: ' semaines', left: null }
    }
  }
}

export const focusWords = (count: number) => `${plural(count, 'objectif')} en avant`

// On the card of a goal in front
export const tagWords = ({ name, week, weeks }: SeasonTag): Shortened => ({
  shown: `${name} · Sem. ${week} sur ${weeks}`,
  said: `${name}, semaine ${week} sur ${weeks}`,
})

// Its tests

export const bossName = (boss: BossSeen) => {
  if (boss.state !== 'missing') {
    return boss.name
  }
  return boss.ref.kind === 'race' ? 'Course indisponible' : 'Jalon indisponible'
}

// « Course · 3 janvier »
export const bossLine = (boss: BossSeen, today: string) => {
  if (boss.state === 'missing') {
    return null
  }
  const kind = boss.of.kind === 'race' ? 'Course' : 'Jalon'
  return boss.day === null ? kind : `${kind} · ${near(boss.day, today)}`
}

// What it is about: a race's distance, a milestone's goal
export const aboutWords = (of: BossKnown['of']) =>
  of.kind === 'race' ? `${fmt(of.km, 1)} km` : of.goal

interface Badge {
  readonly icon: IconName
  readonly words: string | Shortened
}

const countdownWords = (inDays: number) =>
  inDays === 0
    ? 'Aujourd’hui'
    : { shown: `J-${inDays}`, said: inDays === 1 ? 'Demain' : `Dans ${inDays} jours` }

// null: a milestone still to reach, without a date to count to
export const badgeOf = (boss: BossSeen): Badge | null => {
  switch (boss.state) {
    case 'missing': {
      return { icon: 'circle-help', words: 'Introuvable' }
    }
    case 'defeated': {
      return { icon: 'circle-check', words: 'Vaincu' }
    }
    case 'missed': {
      return { icon: 'minus', words: 'Manqué' }
    }
    case 'ahead': {
      return boss.in_days === null
        ? null
        : { icon: 'calendar-days', words: countdownWords(boss.in_days) }
    }
  }
}

const wonLine = (
  { of, day }: BossKnown,
  { on, today }: { readonly on: string; readonly today: string }
) => {
  if (of.kind === 'race') {
    return `Ta montre a enregistré la sortie le ${near(on, today)}.`
  }
  const early = day !== null && on < day ? `, ${daysWords(daysBetween(on, day))} en avance` : ''
  return `Tu as validé ce jalon le ${near(on, today)}${early}.`
}

// What came of it, on the card of a season not over yet; null: it is still to come
export const outcomeWords = (boss: BossSeen, today: string) => {
  switch (boss.state) {
    case 'missing': {
      return boss.ref.kind === 'race'
        ? 'La course liée est introuvable. Tu peux modifier la saison pour choisir une autre course.'
        : 'Le jalon lié est introuvable. Tu peux modifier la saison pour choisir un autre jalon.'
    }
    case 'defeated': {
      return wonLine(boss, { on: boss.on, today })
    }
    case 'missed': {
      return boss.of.kind === 'race'
        ? 'La date est passée sans résultat enregistré.'
        : 'La date est passée sans validation du jalon.'
    }
    case 'ahead': {
      return null
    }
  }
}

// « 49 min 38 », « 1 h 52 min 10 »
const raceTime = (seconds: number) => {
  const two = (value: number) => Str.padStart(String(value), 2, '0')
  const whole = Math.round(seconds)
  const minutes = Math.floor(whole / 60)
  const rest = two(whole % 60)
  return minutes < 60
    ? `${minutes} min ${rest}`
    : `${Math.floor(minutes / 60)} h ${two(minutes % 60)} min ${rest}`
}

// Its day in the review, with the time of a race; null without one
export const resultLine = (boss: BossSeen, today: string) => {
  if (boss.state === 'missing' || boss.day === null) {
    return null
  }
  const day = near(boss.day, today)
  return boss.state === 'defeated' && boss.time_s !== null
    ? `${day} · ${raceTime(boss.time_s)}`
    : day
}

// What prepares it

export const prepWords = ({ unit, done, asked }: Counted) => {
  switch (unit) {
    case 'runs': {
      return asked === null ? plural(done, 'sortie') : `${fmt(done)} sur ${plural(asked, 'sortie')}`
    }
    case 'minutes': {
      return asked === null ? lengthWords(done) : `${lengthWords(done)} sur ${lengthWords(asked)}`
    }
    case 'times': {
      return `${fmt(done)} fois${asked === null ? '' : ` sur ${fmt(asked)}`}`
    }
  }
}

// How it is counted: up to the race, or to the season's last day (to) for a test past it or without a day
export const howWords = (
  prep: Prep,
  { day, to }: { readonly day: string | null; readonly to: string }
) => {
  if (prep.state === 'later') {
    return 'Le décompte commencera au début de la saison.'
  }
  const { unit, asked } = prep
  const isWithin = day !== null && day <= to
  const byTheEnd = 'd’ici la fin de la saison'
  if (unit === 'runs') {
    const left = `au calendrier ${isWithin ? 'avant la course' : byTheEnd}`
    return asked === null
      ? `Il ne reste aucune sortie ${left}. Voici le nombre de sorties déjà faites.`
      : `Le total réunit les sorties déjà faites depuis le début de la saison et celles qui restent ${left}.`
  }
  if (asked === null) {
    return 'Voici ce que tu as noté depuis le début de la saison.'
  }
  const what = isWithin ? 'pour ce jalon' : byTheEnd
  return unit === 'minutes'
    ? `Les heures notées depuis le début de la saison sont comparées à la durée prévue ${what}.`
    : `Les fois notées depuis le début de la saison sont comparées au nombre prévu ${what}.`
}

// The review's figures

const HELD_LABELS: Record<GoalHeld['unit'], readonly [one: string, many: string]> = {
  sessions: ['séance tenue', 'séances tenues'],
  days: ['jour tenu', 'jours tenus'],
  times: ['fois tenue', 'fois tenues'],
}
export const heldLabel = ({ unit, rate }: Pick<GoalHeld, 'rate' | 'unit'>) => {
  const [one, many] = HELD_LABELS[unit]
  return rate.due > 1 ? many : one
}

const doseSaid = (one: Held, other: Held) => {
  if (one.dose !== null) {
    return `avec ${amountWords(one.dose.target, one.dose.unit)}`
  }
  return isSession(other) ? 'sans durée' : 'sans quantité'
}
const amountOf = ({ dose }: Held) => dose && { unit: dose.unit, target: dose.target }

// The short version when it is another, once both sides have one: ten minutes are not ten pages
const shortSaid = ({ dose }: Held, { dose: other }: Held) =>
  dose === null || other === null || (dose.short === other.short && dose.unit === other.unit)
    ? null
    : `version courte ${amountWords(dose.short, dose.unit)}`

const checkSaid = ({ check }: Held) => (check === null ? 'à cocher' : checkWords(check))

// All that differs from the other side, in one order, so that asking for less is not read as doing better:
// the action, its moment, its length, its short version, its times, how it is checked
const sideWords = (one: Held, other: Held) =>
  pipe(
    [
      isSameText(one.text, other.text) ? null : `avec ${quoted(one.text)}`,
      isSameText(one.cue, other.cue) ? null : Str.uncapitalize(one.cue),
      Equal.equals(amountOf(one), amountOf(other)) ? null : doseSaid(one, other),
      shortSaid(one, other),
      one.per_week === other.per_week
        ? null
        : `à raison ${ofWords(one.per_week === 1 ? 'une fois' : `${one.per_week} fois`)} par semaine`,
      Equal.equals(one.check, other.check) ? null : checkSaid(one),
    ],
    Arr.filter((words) => words !== null),
    Arr.join(', ')
  )

// An action before and after it was changed, and the points between the two; the goal names it when its
// own words are what changed
export const changesWords = ({ title, changes }: GoalHeld) =>
  Arr.map(changes, ({ before, after }) => {
    const { done, due } = after.rate
    const name = isSameText(before.text, after.text) ? after.text : title
    const then =
      isSession(before) === isSession(after)
        ? `${fmt(done)} sur ${fmt(due)}`
        : outOf(after, after.rate)
    return {
      line: `Pour ${quoted(name)}, tu as tenu ${outOf(before, before.rate)} ${sideWords(before, after)}, puis ${then} ${sideWords(after, before)}.`,
      points: percentOf(after.rate) - percentOf(before.rate),
    }
  })

// « +20 points », « −1 point »
export const pointsWords = (points: number) => ({
  value: `${points > 0 ? '+' : ''}${fmt(points)}`,
  unit: Math.abs(points) > 1 ? 'points' : 'point',
})

export const bossesTitle = (bosses: ReadonlyArray<BossSeen>) => {
  const won = wonAmong(bosses)
  return won === 0
    ? 'Boss de la saison'
    : `${won} boss ${won > 1 ? 'vaincus' : 'vaincu'} sur ${bosses.length}`
}

interface RecordLine {
  readonly icon: IconName
  readonly metric: Metric
}

// Each with its figure, and with its goal's name once two goals have some
export const recordLines = (records: ReadonlyArray<SeasonRecord>): ReadonlyArray<RecordLine> => {
  const titles = Arr.dedupe(
    Arr.flatMap(records, ({ kind, title }) => (kind === 'lift' ? [] : [title]))
  )
  const named = (label: string, title: string) =>
    titles.length > 1 ? `${label} · ${title}` : label
  return Arr.map(records, (record): RecordLine => {
    switch (record.kind) {
      case 'week': {
        const label = named('Meilleure semaine', record.title)
        return { icon: 'calendar-days', metric: { label, ...weekFigure(record) } }
      }
      case 'longest': {
        const label = named('Séance la plus longue', record.title)
        return { icon: 'timer', metric: { label, value: lengthWords(record.minutes), unit: null } }
      }
      case 'lift': {
        const value = `${fmt(record.kg, 1)} kg`
        return { icon: 'dumbbell', metric: { label: record.title, value, unit: null } }
      }
    }
  })
}

// The lines that open a list on what is left of it

export const moreRecords = (count: number) =>
  count === 1 ? 'Voir le dernier record' : `Voir les ${count} autres records`
export const moreSeasons = (count: number) =>
  count === 1 ? 'Voir l’autre saison à venir' : `Voir les ${count} autres saisons à venir`
