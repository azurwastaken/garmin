import { Array as Arr, Result, Schema, String as Str } from 'effect'

import { plainArea } from '../anatomy/area.ts'
import { bodyMismatch, labelFrom } from '../anatomy/catalog.ts'
import type { Catalog } from '../anatomy/catalog.ts'
import type { Photo } from '../assistant/attachment.ts'
import type { Question } from '../assistant/claude-code.ts'
import { ClockSchema, DRINK_KINDS, DRINKS, Mg, resolveAt } from '../caffeine/intake.ts'
import { addDays, isDay, mondayOf, parisWall } from '../days.ts'
import { FEATURE_LABELS } from '../features.ts'
import type { Feature } from '../features.ts'
import { helpingOf, HelpingJson, mealAt, Per100gJson, ReadFoodJson } from '../food/food.ts'
import { FOOD_RULES } from '../food/reading.ts'
import { weekdayName } from '../format.ts'
import { SkipReasonJson } from '../goals/goal.ts'
import { PAIN_KINDS, PAIN_WHEN, SIDES } from '../journal/body-terms.ts'
import { NoteBodyJson } from '../journal/note.ts'
import { MEAL_KINDS } from '../meals/meal.ts'
import { foldedOf, writtenOf } from '../memory/done.ts'
import { MAX_TEXT } from '../memory/thing.ts'
import {
  sameKey,
  StatusDay,
  StatusJson,
  StatusKindSchema,
  STATUS_WORDS,
} from '../morning/status.ts'
import type { StatusPeriod } from '../morning/status.ts'
import { words } from '../words.ts'

import { goalDrafts, GoalLogJson, GoalValueJson, numberedLines } from './goals.ts'
import type { Tracked } from './goals.ts'

// « Dis-moi »: one field for anything, without I/O. What the owner wrote or photographed goes to
// Claude with fixed instructions; its answer comes back sorted in drafts, each a thing the app
// already keeps (a meal's foods, a coffee, a thing to remember, a note, a status period, a day or a
// value of a goal), checked here by the app's own schemas. Nothing is saved: the page keeps a draft
// at the owner's tap. Claude reads the days on a calendar sent with the words; here each is held to
// be a real one, and behind when it has to be. A thing to remember is dated by the memory itself.

// --- What Claude answers

// The food reading's food, its macros' sum checked here rather than in the answer: one food past
// it drops alone, not the whole answer
const SaidFoodJson = Schema.Struct({
  ...ReadFoodJson.fields,
  per_100g: Schema.Struct(Per100gJson.fields),
})

// A day read on the calendar. Its shape alone is asked for: one that does not exist drops its own
// entry, not the whole answer
const SaidDay = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u))

const SayAnswerJson = Schema.Struct({
  meals: Schema.Array(
    Schema.Struct({
      meal: Schema.NullOr(Schema.Literals(MEAL_KINDS)),
      day: SaidDay,
      foods: Schema.Array(SaidFoodJson).check(Schema.isMaxLength(20)),
    })
  ).check(Schema.isMaxLength(10)),
  coffees: Schema.Array(
    Schema.Struct({
      drink: Schema.Literals(DRINK_KINDS),
      mg: Schema.NullOr(Schema.Finite),
      day: SaidDay,
      clock: Schema.NullOr(ClockSchema),
    })
  ).check(Schema.isMaxLength(20)),
  notes: Schema.Array(
    Schema.Struct({
      text: Schema.String,
      day: SaidDay,
      pain: Schema.NullOr(
        Schema.Struct({
          structure: Schema.String,
          side: Schema.Literals(SIDES),
          level: Schema.NullOr(Schema.Int),
          kind: Schema.NullOr(Schema.Literals(PAIN_KINDS)),
          when: Schema.Array(Schema.Literals(PAIN_WHEN)),
          since: Schema.NullOr(SaidDay),
        })
      ),
    })
  ).check(Schema.isMaxLength(20)),
  statuses: Schema.Array(
    Schema.Struct({
      status: StatusKindSchema,
      from: SaidDay,
      to: Schema.NullOr(SaidDay),
      note: Schema.String,
    })
  ).check(Schema.isMaxLength(10)),
  // n: a number of the list sent with the words
  goals: Schema.Array(
    Schema.Struct({
      n: Schema.Int,
      day: SaidDay,
      done: Schema.Boolean,
      amount: Schema.NullOr(Schema.Finite),
      why: Schema.NullOr(SkipReasonJson),
    })
  ).check(Schema.isMaxLength(20)),
  values: Schema.Array(Schema.Struct({ n: Schema.Int, day: SaidDay, value: Schema.Finite })).check(
    Schema.isMaxLength(10)
  ),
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

// The everyday places a pain is told by, each the structure of the anatomy model it is pinned on
// (its region is what the morning's decision reads); a finer word names its own structure
const PLACES = Arr.join(
  [
    'genou or rotule patella',
    'sous la rotule patellar_ligament',
    'cheville talus',
    'tendon d’Achille calcaneal_tendon',
    'mollet medial_head_of_gastrocnemius',
    'tibia tibia',
    'pied or voûte plantaire plantar_aponeurosis',
    'talon calcaneus',
    'gros orteil proximal_phalanx_of_great_toe',
    'cuisse or quadriceps rectus_femoris',
    'ischio long_head_of_biceps_femoris',
    'aine or adducteur adductor_longus',
    'hanche gluteus_medius',
    'fesse gluteus_maximus',
    'bande ilio-tibiale iliotibial_tract',
    'bas du dos multifidus_lumborum (vertebra_l4 without a side)',
    'haut du dos rhomboid_major (vertebra_t7 without a side)',
    'nuque or cou trapezius_descending_part (vertebra_c5 without a side)',
    'épaule supraspinatus',
    'coude common_extensor_tendon',
    'poignet lunate_bone',
    'côtes sixth_rib',
    'ventre rectus_abdominis',
  ],
  ', '
)

const INSTRUCTIONS = `You sort what one person says to their health app, in one field: a sentence they wrote, a photo, or both. Each part becomes one entry the app can keep; nothing is saved before they check it.

The message opens with the moment it is said, in Paris, and a calendar of the weeks around it, one week a line. Write every day as YYYY-MM-DD, read on that calendar and never counted without it; a date outside it keeps the day and the month they say, in the year that fits. A day of the week and a date said together are that date. Today when nothing says another day; until 04:00 « ce soir » is still the evening before.

- meals: what they ate, one entry a meal: the foods eaten together are one meal, two meals are two entries. meal: breakfast, lunch, snack or dinner when they say it or give its hour (« ce matin à 8h », « hier soir »), else null. day: the day it was eaten, the last « lundi » or « 20 » there was, never one to come (a meal to come is a thing). foods: each food eaten, one entry each, at most 20, with:
${FOOD_RULES}
- coffees: each drink with caffeine (coffee, tea, cola, energy drink), one entry a drink and never in meals: « deux cafés » are two entries. drink: the nearest kind of this list: ${DRINK_LIST}; mg: only when they say it or a label prints it, else null (custom needs it); day: as for a meal; clock: HH:MM, the hour they say, « il y a 2 h » counted back from now; a word of the day alone gives its usual hour (matin 09:00, midi 12:30, après-midi 15:00, soir 20:00), but null when that hour is still ahead of now; null when nothing says the hour.
- notes: how their body feels: a pain, a symptom, how a session or a night felt. One entry a sentence about it, never split (« mal dormi, jambes lourdes » is one note); only a pain to pin on the body gets its own. text: their words, copied exactly. day: the day they felt it, as for a meal (« hier soir mal au genou » is yesterday); today for what still lasts (« depuis hier »). pain: for a pain only, else null, with structure (the anatomy model's id: the anatomical name in snake_case, with _l or _r for a side, none on the midline; a place named without more is ${PLACES}), side (left, right or midline; pain is null when they name no side of a place that has two), level (0 to 10 when they give it, else null), kind (${Arr.join(PAIN_KINDS, ', ')}, when they say it, else null), when (the moments it hurts, among ${Arr.join(PAIN_WHEN, ', ')}), since (the day it started, null when their words name none: « depuis longtemps »).
- statuses: a period they are ill, injured, travelling or on holiday. status: ill, injured (an operation is one, from its day on), travel or holiday. from: its first day. to: its last day, included, or null when they say no end. An illness or an injury began on the last day they name (« depuis lundi », « malade lundi »), unless they say it is to come (« à partir de lundi », « lundi prochain », a date ahead). A trip or a holiday starts on the next one (« de mardi à lundi »), unless they say it began (« depuis »), or the dates they give run already (« du 28 au 3 » said on the 30th) or have just ended (« du 18 au 21 décembre » said on the 23rd). « Depuis 3 jours » began 3 days before today; « pendant 3 jours » counts its first day (from Monday, it ends on Wednesday). « La semaine dernière » runs from its Monday to its Sunday; what is told as over in one day ends on it (« j'étais malade hier »); « retour lundi » ends on Monday, « reprise lundi » on the day before. A last day comes after its first: « du 28 au 3 » ends the month after. note: their words. Its words are not also a note.
- goals: what they did or skipped of an action of their goals, listed after the calendar with a number each (« Mes objectifs »); without that list, none. One entry an action and a day; its words are not also a note or a thing. n: the action's number. day: the day it was done or skipped, as for a meal. done: true, or false when they say they did not do it. amount: all they did of it that day, in the unit the list gives (« 1 h » is 60 min, two times the same day are added); null when they say none, when the list says « sans quantité », and when it was skipped. why: why it was skipped, only when they say it: forgot, no_time, tired, too_long (one time of it was too long) or unclear (they did not know where to start); else null.
- values: where a measure of that list stands, one entry a measure and a day. n: the measure's number. day: the day it stood there, as for a meal. value: what it is at in all (« j'en suis à 7 livres » is 7), never what was added to it: « un livre de plus » alone is no entry.
- things: everything else they want to keep or not forget (a task, an appointment, an idea, something to buy), one entry a thing, copied exactly from their message, never reworded, its words of day and hour kept in it (« rappeler le garage lundi matin »).
- answer: null, unless they ask a question. Then the app's facts of their day follow the message: answer from them only, in French, with « tu », in three short sentences at most: what to do first, then the figure it rests on. Never a diagnosis. When the facts do not hold the answer, say « Je ne le vois pas dans tes données. ».
A question is answered, never kept as an entry. A blood test report, a prescription or another medical document: no entry at all, the app reads those on its own page. Nothing of a kind: an empty list.`

const PHOTO_ONLY = 'La photo de ce que je veux noter.'
const FACTS = 'Les faits de l’app, pour répondre (JSON) :'
const GOALS = 'Mes objectifs, un numéro par ligne :'

const foldedWords = (text: string) => foldedOf(writtenOf(text))

// A question: a « ? », or words that open one (« je dois … » and « je peux … » open a plan as
// often: only their « ? » makes them one)
const ASKS =
  /^(?:est-ce|qu'est-ce|combien|pourquoi|comment|quels?|quelles?|puis-je|dois-je|peux-tu|ai-je|suis-je|faut-il|vais-je|est-il|y a-t-il)(?![a-z])/u
export const isQuestion = (text: string) =>
  Str.includes('?')(text) || ASKS.test(foldedWords(Str.trim(text)))

// The weeks the words can name a day of, Monday first: two behind, this one, three ahead
const calendarOf = (today: string) =>
  Arr.makeBy(6, (week) =>
    Arr.join(
      Arr.makeBy(7, (nth) => {
        const day = addDays(mondayOf(today), (week - 2) * 7 + nth)
        return `${weekdayName(day)} ${day}`
      }),
      ', '
    )
  )

// The question: when it is said, the goals it may be about, what was said, and the facts of the day
// after it when it asks something
export const sayQuestion = (input: {
  readonly text: string
  readonly photo: Photo | null
  readonly tracked: ReadonlyArray<Tracked>
  readonly facts: string | null
  readonly at: number
}): Question<SayAnswer> => {
  const { day, clock } = parisWall(input.at)
  const said = Str.isNonEmpty(Str.trim(input.text)) ? input.text : PHOTO_ONLY
  const goals = numberedLines(input.tracked)
  return {
    instructions: INSTRUCTIONS,
    text: Arr.join(
      [
        Arr.join([`Maintenant : ${weekdayName(day)} ${day}, ${clock}.`, ...calendarOf(day)], '\n'),
        ...(goals.length === 0 ? [] : [Arr.join([GOALS, ...goals], '\n')]),
        `Ce que je dis :\n${said}`,
        ...(input.facts === null ? [] : [`${FACTS}\n${input.facts}`]),
      ],
      '\n\n'
    ),
    files: input.photo === null ? [] : [input.photo],
    answer: SayAnswerJson,
  }
}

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
    // The day it was felt
    day: StatusDay,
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
  GoalLogJson,
  GoalValueJson,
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
  // The goals as they were listed to Claude, none while they are off
  readonly tracked: ReadonlyArray<Tracked>
}

type Outcome = Result.Result<Draft, string>
type Now = ReturnType<typeof parisWall>

// --- Each kind

// Claude's words are the owner's: a thing or a note in other words than theirs is not kept
const quoted = (text: string, context: SaidContext) =>
  context.photo || Str.includes(Arr.join(words(text), ' '))(Arr.join(words(context.text), ' '))

const offIn = (feature: Feature, what: string, context: SaidContext): string | null =>
  Arr.contains(context.features, feature)
    ? null
    : `La partie ${FEATURE_LABELS[feature].name} est éteinte, «\u00A0${what}\u00A0» n’est pas gardé.`

const isFood = Schema.is(ReadFoodJson)
const isHelping = Schema.is(HelpingJson)

const mealDrafts = (
  meal: SayAnswer['meals'][number],
  context: SaidContext,
  now: Now
): ReadonlyArray<Outcome> => {
  const foods = Arr.map(meal.foods, (food) => ({ ...food, name: Str.trim(food.name) }))
  const names = Arr.join(
    Arr.map(foods, (food) => food.name),
    ', '
  )
  const off = offIn('nutrition', names, context)
  if (off !== null) {
    return [Result.fail(off)]
  }
  if (!isDay(meal.day) || meal.day > now.day) {
    return [Result.fail(`${names} : un repas se note le jour même ou après.`)]
  }
  const read = Arr.map(foods, (food): Result.Result<typeof ReadJson.Type, string> => {
    if (food.name === '') {
      return Result.fail('Un aliment sans nom n’est pas repris.')
    }
    const helping = helpingOf(food)
    return isFood(food) && isHelping(helping)
      ? Result.succeed({ helping, guessed: food.quantity === 'guessed' })
      : Result.fail(`${food.name} : ses valeurs pour 100 g ne sont pas possibles.`)
  })
  const kept = Arr.getSuccesses(read)
  const drafts: ReadonlyArray<Outcome> = Arr.isReadonlyArrayNonEmpty(kept)
    ? [
        Result.succeed({
          kind: 'food',
          meal: meal.meal ?? mealAt(now.clock),
          day: meal.day,
          foods: kept,
        }),
      ]
    : []
  return [...drafts, ...Arr.map(Arr.getFailures(read), (reason) => Result.fail(reason))]
}

const isMg = Schema.is(Mg)

// A drink with no hour said is one of now, today only
const coffeeDraft = (
  { drink, mg: said, day, clock }: SayAnswer['coffees'][number],
  context: SaidContext,
  now: Now
): Outcome => {
  const { label, mg: usual } = DRINKS[drink]
  const off = offIn('caffeine', label, context)
  if (off !== null) {
    return Result.fail(off)
  }
  const refused = (reason: string) => Result.fail(`${label} : ${reason}`)
  const mg = said ?? usual
  if (mg === null) {
    return refused('dis aussi ses mg de caféine.')
  }
  if (!isMg(mg)) {
    return refused('la caféine se compte entre 1 et 1000 mg.')
  }
  if (clock === null && day !== now.day) {
    return refused('pour un autre jour qu’aujourd’hui, dis aussi l’heure.')
  }
  const when = clock === null ? {} : { day, time: clock }
  const at = resolveAt(when, { now: context.at, today: now.day })
  return isDay(day) && Result.isSuccess(at)
    ? Result.succeed({ kind: 'coffee', drink, mg, day, clock })
    : refused('une boisson se note une fois bue.')
}

const isBody = Schema.is(NoteBodyJson)

// A pain pinned only on a structure the catalog holds, with its level; else words. A kind not said
// is the body page's own first choice, shown on the draft and changed there
const bodyOf = (
  pain: NonNullable<SayAnswer['notes'][number]['pain']>,
  context: SaidContext,
  day: string
) => {
  const { catalog } = context
  if (catalog === null || pain.level === null) {
    return null
  }
  // Its beginning only when it is a day behind the note's: « depuis longtemps » stays in its words
  const { since } = pain
  const began = since !== null && isDay(since) && since <= day ? { since } : {}
  const body = {
    structure: pain.structure,
    side: pain.side,
    pain: pain.level,
    kind: pain.kind ?? 'sourde',
    when: Arr.dedupe(pain.when),
    ...began,
  }
  return isBody(body) && bodyMismatch(body, catalog) === null ? body : null
}

// A pain pinned on the body is kept while the journal is off, as the body page keeps one. A day
// still to come is no day it was felt: the note is today's, which its draft says
const noteDraft = (note: SayAnswer['notes'][number], context: SaidContext, now: Now): Outcome => {
  const text = Str.trim(note.text)
  const day = isDay(note.day) && note.day <= now.day ? note.day : now.day
  const body = note.pain === null ? null : bodyOf(note.pain, context, day)
  const refusal =
    (body === null ? offIn('journal', text, context) : null) ??
    (text === '' || text.length > 2000
      ? 'Une note vide ou trop longue n’est pas reprise.'
      : null) ??
    (quoted(text, context)
      ? null
      : `«\u00A0${text}\u00A0» ne reprend pas tes mots, rien n’est gardé.`)
  if (refusal !== null) {
    return Result.fail(refusal)
  }
  const where = body === null ? null : labelFrom(context.catalog)(body.structure)
  return Result.succeed({
    kind: 'note',
    text,
    day,
    body,
    where: where === null ? null : (plainArea(where)?.name ?? where),
  })
}

const isStatus = Schema.is(StatusJson)

const statusDraft = (status: SayAnswer['statuses'][number], context: SaidContext): Outcome => {
  const said = Str.trim(status.note)
  const note = said !== '' && quoted(said, context) ? said : STATUS_WORDS[status.status]
  const off = offIn('today', note, context)
  if (off !== null) {
    return Result.fail(off)
  }
  const { from, to } = status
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
    : Result.fail(
        `«\u00A0${note}\u00A0» : ses jours ne se suivent pas, ou la note est trop longue.`
      )
}

const goalOutcomes = (
  answer: SayAnswer,
  context: SaidContext,
  now: Now
): ReadonlyArray<Outcome> => {
  const off = offIn('goals', 'ton objectif', context)
  return off === null
    ? goalDrafts(answer, context.tracked, now.day)
    : Arr.map([...answer.goals, ...answer.values], () => Result.fail(off))
}

const thingDraft = (said: string, context: SaidContext): Outcome => {
  const text = Str.trim(said)
  const refusal =
    offIn('memory', text, context) ??
    (text === '' || text.length > MAX_TEXT
      ? 'Une chose vide ou trop longue n’est pas reprise.'
      : null) ??
    (quoted(text, context)
      ? null
      : `«\u00A0${text}\u00A0» ne reprend pas tes mots, rien n’est gardé.`)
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
    ...Arr.map(answer.statuses, (status) => statusDraft(status, context)),
    ...goalOutcomes(answer, context, now),
    ...Arr.map(answer.things, (thing) => thingDraft(thing, context)),
  ]
  const drafts = Arr.getSuccesses(outcomes)
  const left = drafts.length - MAX_DRAFTS
  return {
    drafts: Arr.take(drafts, MAX_DRAFTS),
    answer: context.asking ? answerOf(answer.answer, drafts) : null,
    dropped: [
      ...Arr.getFailures(outcomes),
      ...(left > 0 ? [`${left} de plus ne sont pas repris, ${MAX_DRAFTS} à la fois au plus.`] : []),
    ],
    at: context.at,
  }
}
