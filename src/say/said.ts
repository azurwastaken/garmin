import { Array as Arr, Option, Order, Result, Schema, String as Str, pipe } from 'effect'

import { bodyMismatch, labelFrom } from '../anatomy/catalog.ts'
import type { Catalog } from '../anatomy/catalog.ts'
import type { Photo } from '../assistant/attachment.ts'
import type { Question } from '../assistant/claude-code.ts'
import { ClockSchema, DRINK_KINDS, DRINKS, Mg, resolveIntake } from '../caffeine/intake.ts'
import { addDays, daysBetween, isDay, parisInstant, parisWall } from '../days.ts'
import { FEATURE_LABELS } from '../features.ts'
import type { Feature } from '../features.ts'
import { helpingOf, HelpingJson, mealAt, Per100gJson, ReadFoodJson } from '../food/food.ts'
import { FOOD_RULES } from '../food/reading.ts'
import { PAIN_KINDS, PAIN_WHEN, SIDES } from '../journal/body-terms.ts'
import { NoteBodyJson } from '../journal/note.ts'
import { MEAL_KINDS } from '../meals/meal.ts'
import { clocksIn, pad } from '../memory/clocks.ts'
import type { Clock } from '../memory/clocks.ts'
import { foldedOf, writtenOf } from '../memory/done.ts'
import { dueIn } from '../memory/due.ts'
import { lastDayN, MONTH, monthNumber, weekdayOf, WEEKDAYS } from '../memory/named.ts'
import { MAX_TEXT } from '../memory/thing.ts'
import {
  sameKey,
  StatusDay,
  StatusJson,
  StatusKindSchema,
  STATUS_WORDS,
} from '../morning/status.ts'
import type { StatusKind, StatusPeriod } from '../morning/status.ts'
import { words } from '../words.ts'

// « Dis-moi »: one field for anything, without I/O. What the owner wrote or photographed goes to
// Claude with fixed instructions; its answer comes back sorted in drafts, each a thing the app
// already keeps (a meal's foods, a coffee, a thing to remember, a note, a status period), checked
// here by the app's own schemas. Nothing is saved: the page keeps a draft at the owner's tap. Claude
// quotes the words that say when; the day and the clock are read from them here, never taken from
// the model.

// --- What Claude answers

// The food reading's food, its macros' sum checked here rather than in the answer: one food past
// it drops alone, not the whole answer
const SaidFoodJson = Schema.Struct({
  ...ReadFoodJson.fields,
  per_100g: Schema.Struct(Per100gJson.fields),
})
type SaidFood = typeof SaidFoodJson.Type

// The words of the message that say when, as written
const When = Schema.NullOr(Schema.String.check(Schema.isMaxLength(200)))

const SayAnswerJson = Schema.Struct({
  meals: Schema.Array(
    Schema.Struct({
      meal: Schema.NullOr(Schema.Literals(MEAL_KINDS)),
      when: When,
      foods: Schema.Array(SaidFoodJson).check(Schema.isMaxLength(20)),
    })
  ).check(Schema.isMaxLength(10)),
  coffees: Schema.Array(
    Schema.Struct({
      drink: Schema.Literals(DRINK_KINDS),
      mg: Schema.NullOr(Schema.Finite),
      when: When,
    })
  ).check(Schema.isMaxLength(20)),
  notes: Schema.Array(
    Schema.Struct({
      text: Schema.String,
      pain: Schema.NullOr(
        Schema.Struct({
          structure: Schema.String,
          side: Schema.Literals(SIDES),
          level: Schema.NullOr(Schema.Int),
          kind: Schema.NullOr(Schema.Literals(PAIN_KINDS)),
          when: Schema.Array(Schema.Literals(PAIN_WHEN)),
          since: When,
        })
      ),
    })
  ).check(Schema.isMaxLength(20)),
  statuses: Schema.Array(
    Schema.Struct({ status: StatusKindSchema, from: When, to: When, note: Schema.String })
  ).check(Schema.isMaxLength(10)),
  things: Schema.Array(Schema.String).check(Schema.isMaxLength(100)),
  answer: Schema.NullOr(Schema.String.check(Schema.isMaxLength(1000))),
})
export type SayAnswer = typeof SayAnswerJson.Type

const DRINK_LIST = Arr.join(
  Arr.map(DRINK_KINDS, (kind) => {
    const { mg } = DRINKS[kind]
    return mg === null ? kind : `${kind} ${mg} mg`
  }),
  ', '
)

const INSTRUCTIONS = `You sort what one person says to their health app, in one field: a sentence they wrote, a photo, or both. Each part becomes one entry the app can keep; nothing is saved before they check it.

- meals: what they ate, one entry a meal: the foods eaten together are one meal, two meals are two entries. meal: breakfast, lunch, snack or dinner when they say it, else null. when: the words of the message that say when it was eaten, copied exactly (« hier soir », « ce matin à 8h »), else null. foods: each food eaten, one entry each, at most 20, with:
${FOOD_RULES}
- coffees: each drink with caffeine (coffee, tea, cola, energy drink), one entry a drink and never in meals: « deux cafés » are two entries. drink: the nearest kind of this list: ${DRINK_LIST}; mg: only when they say it or a label prints it, else null (custom needs it); when: as for a meal.
- notes: how their body feels: a pain, a symptom, how a session or a night felt. One entry a sentence about it, never split (« mal dormi, jambes lourdes » is one note); only a pain to pin on the body gets its own. text: their words, copied exactly. pain: for a pain only, else null, with structure (the anatomy model's id: the English or Latin anatomical name in snake_case, with _l or _r for a side, none on the midline: vastus_lateralis_r, patellar_ligament_l, achilles_tendon_r), side (left, right or midline), level (0 to 10 when they give it, else null), kind (${Arr.join(PAIN_KINDS, ', ')}, when they say it, else null), when (the moments it hurts, among ${Arr.join(PAIN_WHEN, ', ')}), since (the words that say when it started, copied exactly, else null).
- statuses: a period they are ill, injured, travelling or on holiday: status (ill, injured, travel or holiday), from and to (the words that say its first and its last day, copied exactly, null when not said; when the month is said once, give it with each day: « du 3 au 10 janvier » gives « 3 janvier » and « 10 janvier »), note (their words). Its words are not also a note.
- things: everything else they want to keep or not forget (a task, an appointment, an idea, something to buy), one entry a thing, copied exactly from their message, never reworded, its words of day and hour kept in it (« rappeler le garage lundi matin »).
- answer: null, unless they ask a question. Then the app's facts of their day follow the message: answer from them only, in French, with « tu », in three short sentences at most: what to do first, then the figure it rests on. Never a diagnosis. When the facts do not hold the answer, say « Je ne le vois pas dans tes données. ».
A question is answered, never kept as an entry. A blood test report, a prescription or another medical document: no entry at all, the app reads those on its own page. Nothing of a kind: an empty list.`

const PHOTO_ONLY = 'La photo de ce que je veux noter.'
const FACTS = 'Les faits de l’app, pour répondre (JSON) :'

// A question: a « ? », or words that open one (« je dois … » and « je peux … » open a plan as
// often: only their « ? » makes them one)
const ASKS =
  /^(?:est-ce|qu'est-ce|combien|pourquoi|comment|quels?|quelles?|puis-je|dois-je|peux-tu|ai-je|suis-je|faut-il|vais-je|est-il|y a-t-il)(?![a-z])/u
export const isQuestion = (text: string) =>
  Str.includes('?')(text) || ASKS.test(foldedOf(writtenOf(Str.trim(text))))

// The question: what was said, and the facts of the day after it when it asks something
export const sayQuestion = (input: {
  readonly text: string
  readonly photo: Photo | null
  readonly facts: string | null
}): Question<SayAnswer> => ({
  instructions: INSTRUCTIONS,
  text: Arr.join(
    [
      Str.isNonEmpty(Str.trim(input.text)) ? input.text : PHOTO_ONLY,
      ...(input.facts === null ? [] : [`${FACTS}\n${input.facts}`]),
    ],
    '\n\n'
  ),
  files: input.photo === null ? [] : [input.photo],
  answer: SayAnswerJson,
})

// --- The drafts

const ReadJson = Schema.Struct({ helping: HelpingJson, guessed: Schema.Boolean })

export const DraftJson = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal('food'),
    meal: Schema.Literals(MEAL_KINDS),
    day: StatusDay,
    foods: Schema.NonEmptyArray(ReadJson),
  }),
  Schema.Struct({
    kind: Schema.Literal('coffee'),
    drink: Schema.Literals(DRINK_KINDS),
    mg: Mg,
    day: StatusDay,
    // None: now, today only
    clock: Schema.NullOr(ClockSchema),
  }),
  Schema.Struct({
    kind: Schema.Literal('thing'),
    text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(MAX_TEXT)),
  }),
  Schema.Struct({
    kind: Schema.Literal('note'),
    text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2000)),
    body: Schema.NullOr(NoteBodyJson),
    // The structure of the body in French, for the draft's line: the page has no catalog
    where: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal('status'),
    status: StatusKindSchema,
    from: StatusDay,
    to: Schema.NullOr(StatusDay),
    note: StatusJson.fields.note,
    // The period on file it would rewrite (its first day and its kind), as it was sorted
    replaces: Schema.NullOr(StatusJson),
  }),
])
export type Draft = typeof DraftJson.Type

export interface Said {
  readonly drafts: ReadonlyArray<Draft>
  readonly answer: string | null
  // Why each part was not kept, in French
  readonly dropped: ReadonlyArray<string>
  // When it was said (epoch ms): a thing's words changed on the page are dated as of it
  readonly at: number
}

// What a page keeps at once; the rest is said to be left
export const MAX_DRAFTS = 50

export const NOT_IN_DATA = 'Je ne le vois pas dans tes données.'

export interface SaidContext {
  // What was typed: the things and the notes are its own words
  readonly text: string
  readonly photo: boolean
  readonly at: number
  readonly features: ReadonlyArray<Feature>
  // Only while the body map is on: a pain is pinned on a structure it holds
  readonly catalog: Catalog | null
  readonly asking: boolean
  // The status periods on file, while the day is on: a period kept rewrites the one of its key
  readonly statuses: ReadonlyArray<StatusPeriod>
}

type Outcome = Result.Result<Draft, string>

// --- When: the day and the clock out of the words Claude quoted

interface Now {
  readonly day: string
  readonly clock: string
}

const foldedWords = (text: string) => foldedOf(writtenOf(text))

// A date said without its year, its month in words or in figures: « 3 février », « 3/02 »
const DATE = new RegExp(
  `(?<![0-9])([0-9]{1,2})(?:er)?(?:\\s+${MONTH}|\\/([0-9]{1,2}))(?![a-z0-9])`,
  'u'
)
// A day of the month alone, after « le » or « du » (« depuis le 20 »), or all that was quoted
const NTH = /^\s*([0-9]{1,2})(?:er)?\s*$|(?<![a-z])(?:le|du)\s+([0-9]{1,2})(?:er)?(?![a-z0-9/])/u

// A date said without its year: this year's, else last year's when it is still to come; a day of
// the month alone, its latest on or before today
const pastDate = (text: string, today: string): string | null => {
  const found = DATE.exec(text)
  if (found === null) {
    const nth = NTH.exec(text)
    if (nth === null) {
      return null
    }
    const n = Number(nth[1] ?? nth[2])
    return `${Str.slice(today, 0, 8)}${pad(n)}` === today
      ? today
      : Option.getOrNull(lastDayN(today, n))
  }
  const month = found[3] === undefined ? monthNumber(found[2]) : Number(found[3])
  const of = (year: number) => `${year}-${pad(month)}-${pad(Number(found[1]))}`
  const year = Number(Str.slice(today, 0, 4))
  const day = of(year) <= today ? of(year) : of(year - 1)
  return isDay(day) ? day : null
}

// The day said, on or before today: avant-hier, hier, a weekday (its latest), a date; else today
const pastDayIn = (text: string, today: string): string => {
  if (/(?<![a-z])avant[- ]hier(?![a-z])/u.test(text)) {
    return addDays(today, -2)
  }
  if (/(?<![a-z])hier(?![a-z])/u.test(text)) {
    return addDays(today, -1)
  }
  const weekday = Arr.findFirstIndex(WEEKDAYS, (name) =>
    new RegExp(`(?<![a-z])${name}(?![a-z])`, 'u').test(text)
  )
  if (Option.isSome(weekday)) {
    return addDays(today, -((weekdayOf(today) - weekday.value + 7) % 7))
  }
  return pastDate(text, today) ?? today
}

// The clock said: a figure over a word of the day (« ce matin à 8h » is 08:00), the first of each
const figuresFirst = Order.combine(
  Order.mapInput(Order.Boolean, (clock: Clock) => clock.word),
  Order.mapInput(Order.Number, (clock: Clock) => clock.start)
)
const clockIn = (text: string): Clock | null =>
  Option.getOrNull(Arr.head(Arr.sort(clocksIn(text, []), figuresFirst)))

// When something was had: none said is now
const hadAt = (when: string | null, now: Now) => {
  if (when === null) {
    return { day: now.day, clock: null }
  }
  const text = foldedWords(when)
  return { day: pastDayIn(text, now.day), clock: clockIn(text) }
}

// When a drink was had: a word of the day said of today whose clock is still ahead is now too
// (« un café ce matin » at 08:30); a meal keeps it, to tell which meal it was
const drankAt = (when: string | null, now: Now) => {
  const { day, clock } = hadAt(when, now)
  const ahead = clock !== null && clock.word && day === now.day && clock.clock > now.clock
  return { day, clock: clock === null || ahead ? null : clock.clock }
}

const SINCE = /(?<![a-z])(?:depuis|hier|avant[- ]hier|ce matin|aujourd'hui|ajd)(?![a-z])/u

// A period's first day: gone by when the words say it (« depuis lundi »), the nearest of a date's
// two years (« 20 décembre »), else the last « lundi » of an illness, which no one tells ahead, and
// the next one of a trip, as the memory reads it
const startOf = (when: string, kind: StatusKind, at: number, today: string): string => {
  const text = foldedWords(when)
  const past = pastDayIn(text, today)
  const due = dueIn(when, at)?.day ?? past
  const gone = DATE.test(text)
    ? daysBetween(past, today) <= daysBetween(today, due)
    : kind === 'ill' || kind === 'injured'
  return gone || SINCE.test(text) ? past : due
}

// Its last day: one gone by since it began (« du 20 au 24 », said on the 26th), else the first to
// come, from its beginning when that is still ahead (« de mardi à lundi »)
const endOf = (when: string, from: string, at: number, today: string): string => {
  const past = pastDayIn(foldedWords(when), today)
  if (past < today && past >= from) {
    return past
  }
  const due = dueIn(when, at)?.day ?? past
  if (due >= from) {
    return due
  }
  return (
    Option.getOrUndefined(
      Option.map(parisInstant(from, '12:00'), (noon) => dueIn(when, noon)?.day)
    ) ?? due
  )
}

// --- Each kind

// Claude's words are the owner's: a thing or a note in other words than theirs is not kept
const quoted = (text: string, context: SaidContext) =>
  context.photo || Str.includes(Arr.join(words(text), ' '))(Arr.join(words(context.text), ' '))

// The words that say when, kept only when each is the owner's, else as if none were said; one by
// one, since Claude gives a month said once with each day (« du 3 au 10 janvier »)
const heard = (when: string | null, context: SaidContext): string | null => {
  if (when === null || context.photo) {
    return when
  }
  const said = words(context.text)
  return Arr.every(words(when), (word) => Arr.contains(said, word)) ? when : null
}

const offIn = (feature: Feature, what: string, context: SaidContext): string | null =>
  Arr.contains(context.features, feature)
    ? null
    : `La partie ${FEATURE_LABELS[feature].name} est éteinte : « ${what} » n’est pas gardé.`

const isFood = Schema.is(ReadFoodJson)
const isHelping = Schema.is(HelpingJson)

const mealDrafts = (
  meal: SayAnswer['meals'][number],
  context: SaidContext,
  now: Now
): ReadonlyArray<Outcome> => {
  const foods = Arr.map(meal.foods, (food) => ({ ...food, name: Str.trim(food.name) }))
  const off = offIn(
    'nutrition',
    Arr.join(
      Arr.map(foods, (food) => food.name),
      ', '
    ),
    context
  )
  if (off !== null) {
    return [Result.fail(off)]
  }
  const read = Arr.map(foods, (food): Result.Result<SaidFood, string> => {
    if (food.name === '') {
      return Result.fail('Un aliment sans nom n’est pas repris.')
    }
    return isFood(food) && isHelping(helpingOf(food))
      ? Result.succeed(food)
      : Result.fail(`${food.name} : ses valeurs pour 100 g ne sont pas possibles.`)
  })
  const kept = Arr.getSuccesses(read)
  const { day, clock } = hadAt(heard(meal.when, context), now)
  const drafts: ReadonlyArray<Outcome> = Arr.isReadonlyArrayNonEmpty(kept)
    ? [
        Result.succeed({
          kind: 'food',
          meal: meal.meal ?? mealAt(clock?.clock ?? now.clock),
          day,
          foods: Arr.map(kept, (food) => ({
            helping: helpingOf(food),
            guessed: food.quantity === 'guessed',
          })),
        }),
      ]
    : []
  return [...drafts, ...Arr.map(Arr.getFailures(read), (reason) => Result.fail(reason))]
}

// When a drink was had, as LogCaffeine takes it: none is now; another day without its clock is
// refused there, never another day's now
const whenInput = (day: string, clock: string | null, today: string) => {
  if (clock !== null) {
    return { day, time: clock }
  }
  return day === today ? {} : { day }
}

const coffeeDraft = (
  coffee: SayAnswer['coffees'][number],
  context: SaidContext,
  now: Now
): Outcome => {
  const label = DRINKS[coffee.drink].label
  const off = offIn('caffeine', label, context)
  if (off !== null) {
    return Result.fail(off)
  }
  const { day, clock } = drankAt(heard(coffee.when, context), now)
  const mg = coffee.mg ?? DRINKS[coffee.drink].mg
  if (mg !== null && !Schema.is(Mg)(mg)) {
    return Result.fail(`${label} : la caféine se compte entre 1 et 1000 mg.`)
  }
  return pipe(
    resolveIntake(
      {
        kind: coffee.drink,
        ...(mg === null ? {} : { mg }),
        ...whenInput(day, clock, now.day),
      },
      { now: context.at, today: now.day }
    ),
    Result.mapError((reason) => `${label} : ${reason}`),
    Result.map(({ mg: kept }) => ({ kind: 'coffee', drink: coffee.drink, mg: kept, day, clock }))
  )
}

const isBody = Schema.is(NoteBodyJson)

// A pain pinned only on a structure the catalog holds, with its level; else words. A kind not said
// is the body page's own first choice, shown on the draft and changed there
const bodyOf = (
  pain: NonNullable<SayAnswer['notes'][number]['pain']>,
  context: SaidContext,
  now: Now
) => {
  const { catalog } = context
  if (catalog === null || pain.level === null) {
    return null
  }
  const since = heard(pain.since, context)
  const body = {
    structure: pain.structure,
    side: pain.side,
    pain: pain.level,
    kind: pain.kind ?? 'sourde',
    when: Arr.dedupe(pain.when),
    ...(since === null ? {} : { since: pastDayIn(foldedWords(since), now.day) }),
  }
  return isBody(body) && bodyMismatch(body, catalog) === null ? body : null
}

// A pain pinned on the body is kept while the journal is off, as the body page keeps one
const noteDraft = (note: SayAnswer['notes'][number], context: SaidContext, now: Now): Outcome => {
  const text = Str.trim(note.text)
  const body = note.pain === null ? null : bodyOf(note.pain, context, now)
  const refusal =
    (body === null ? offIn('journal', text, context) : null) ??
    (text === '' || text.length > 2000
      ? 'Une note vide ou trop longue n’est pas reprise.'
      : null) ??
    (quoted(text, context) ? null : `« ${text} » ne reprend pas tes mots : rien n’est gardé.`)
  if (refusal !== null) {
    return Result.fail(refusal)
  }
  const where = body === null ? null : labelFrom(context.catalog)(body.structure)
  return Result.succeed({ kind: 'note', text, body, where })
}

const isStatus = Schema.is(StatusJson)

const statusDraft = (
  status: SayAnswer['statuses'][number],
  context: SaidContext,
  now: Now
): Outcome => {
  const said = Str.trim(status.note)
  const note = said !== '' && quoted(said, context) ? said : STATUS_WORDS[status.status]
  const off = offIn('today', note, context)
  if (off !== null) {
    return Result.fail(off)
  }
  const first = heard(status.from, context)
  const last = heard(status.to, context)
  const from = first === null ? now.day : startOf(first, status.status, context.at, now.day)
  const to = last === null ? null : endOf(last, from, context.at, now.day)
  const period = { from, kind: status.status, note, ...(to === null ? {} : { to }) }
  return isStatus(period)
    ? Result.succeed({
        kind: 'status',
        status: status.status,
        from,
        to,
        note,
        replaces: sameKey(context.statuses, { from, kind: status.status }),
      })
    : Result.fail(`« ${note} » : sa fin tombe avant son début, ou la note est trop longue.`)
}

const thingDraft = (said: string, context: SaidContext): Outcome => {
  const text = Str.trim(said)
  const refusal =
    offIn('memory', text, context) ??
    (text === '' || text.length > MAX_TEXT
      ? 'Une chose vide ou trop longue n’est pas reprise.'
      : null) ??
    (quoted(text, context) ? null : `« ${text} » ne reprend pas tes mots : rien n’est gardé.`)
  return refusal === null ? Result.succeed({ kind: 'thing', text }) : Result.fail(refusal)
}

// The answer to a question; none said is « not in the data » only when nothing else came of it
const answerOf = (said: string | null, drafts: ReadonlyArray<Draft>) => {
  const replied = Str.trim(said ?? '')
  if (Str.isNonEmpty(replied)) {
    return replied
  }
  return Arr.isReadonlyArrayEmpty(drafts) ? NOT_IN_DATA : null
}

// Claude's answer as drafts the app's schemas accept, the others dropped with their reason; an
// answer only to a question
export const saidOf = (answer: SayAnswer, context: SaidContext): Said => {
  const now = parisWall(context.at)
  const outcomes: ReadonlyArray<Outcome> = [
    ...Arr.flatMap(answer.meals, (meal) => mealDrafts(meal, context, now)),
    ...Arr.map(answer.coffees, (coffee) => coffeeDraft(coffee, context, now)),
    ...Arr.map(answer.notes, (note) => noteDraft(note, context, now)),
    ...Arr.map(answer.statuses, (status) => statusDraft(status, context, now)),
    ...Arr.map(answer.things, (thing) => thingDraft(thing, context)),
  ]
  const drafts = Arr.getSuccesses(outcomes)
  const left = drafts.length - MAX_DRAFTS
  return {
    drafts: Arr.take(drafts, MAX_DRAFTS),
    answer: context.asking ? answerOf(answer.answer, drafts) : null,
    dropped: [
      ...Arr.getFailures(outcomes),
      ...(left > 0
        ? [`${left} de plus ne sont pas repris : ${MAX_DRAFTS} à la fois au plus.`]
        : []),
    ],
    at: context.at,
  }
}
