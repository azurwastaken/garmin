import { Array as Arr, Option, Record as Rec, Result, Schema, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import type { Instant } from '../caffeine/intake.ts'

import { openOf, withMethod, withState } from './goal.ts'
import type { Goal } from './goal.ts'
import {
  answered,
  answerOn,
  arranged,
  BlocksJson,
  ideasOf,
  lineDone,
  offered,
  screenOf,
  screenQuestion,
  ScreensJson,
  standing,
  takenUp,
} from './screen.ts'
import type { Block, Blocks, Idea, Screens } from './screen.ts'
import { DOSE, methodOf, pianoGoal, PLAY, playing, SING } from './testing.ts'

// A made-up screen: the piano's

const at = (n: number): Instant => instantOf(Date.parse('2026-12-01T09:00:00.000Z') + n)
const [SESSION, LIST, FIRST, SECOND, ASKED, NOTE, FIGURES] = [
  at(0),
  at(1),
  at(2),
  at(3),
  at(4),
  at(5),
  at(6),
] as const

const session: Block = {
  id: SESSION,
  kind: 'session',
  title: 'Jouer',
  action: PLAY,
  prompt: 'Le début, lentement.',
}
const list: Block = {
  id: LIST,
  kind: 'list',
  title: 'Avant de jouer',
  lines: [
    { id: FIRST, text: 'Accorder' },
    { id: SECOND, text: 'Sortir la partition' },
  ],
}
const asked: Block = {
  id: ASKED,
  kind: 'question',
  title: 'Qu’est-ce qui coince ?',
  cadence: 'weekly',
}
const note: Block = { id: NOTE, kind: 'note', title: 'À retenir', text: 'La main gauche.' }
const figures: Block = {
  id: FIGURES,
  kind: 'figures',
  title: 'Mes repères',
  figures: ['regularity_7d', 'volume_7d'],
}
const BLOCKS: Blocks = [session, figures, list, asked, note]
const GOAL = pianoGoal()

const first = (blocks: Blocks = BLOCKS): Screens =>
  arranged(null, GOAL, { was: null, to: blocks }).next
const only = (screens: Screens) => Option.getOrThrow(screenOf(screens, GOAL.id))
const ok = <A>(result: Result.Result<{ readonly next: A }, string>) =>
  Result.getOrThrow(result).next

describe('arranged', () => {
  test('a tick and an answer noted elsewhere outlive an older draft', () => {
    const opened = first()
    // The computer began ten minutes ago; the phone ticks and answers meanwhile
    const ticked = ok(lineDone(opened, GOAL.id, { line: FIRST, done: true }))
    const noted = ok(
      answered(
        ticked,
        GOAL.id,
        { question: ASKED, day: '2026-12-10', text: 'Le pouce', was: null },
        '2026-12-10'
      )
    )
    const to = [asked, list, session, figures]
    const { next, answer } = arranged(noted, GOAL, { was: BLOCKS, to })
    expect(answer).toBe(null)
    expect(only(next)).toStrictEqual({
      goal: GOAL.id,
      shown: true,
      blocks: to,
      done: [FIRST],
      answers: [{ question: ASKED, day: '2026-12-10', text: 'Le pouce' }],
    })
  })

  test('over blocks that came elsewhere, nothing is written until they are named, the card no more', () => {
    const elsewhere = [...BLOCKS, { ...note, id: at(9), title: 'Du téléphone' }]
    const phone = arranged(first(), GOAL, { was: BLOCKS, to: elsewhere }).next
    for (const to of [[note, session], null]) {
      const refused = arranged(phone, GOAL, { was: BLOCKS, to })
      expect(refused.answer).toStrictEqual(elsewhere)
      expect(refused.next).toStrictEqual(phone)
      // The same again, as often as it is pressed
      expect(arranged(refused.next, GOAL, { was: BLOCKS, to })).toStrictEqual(refused)
      const again = arranged(phone, GOAL, { was: refused.answer, to })
      expect(again.answer).toBe(null)
      expect(only(again.next)).toStrictEqual({
        ...only(phone),
        shown: to !== null,
        blocks: to ?? elsewhere,
      })
    }
  })

  test('sent twice, or sent again after an answer that never came, it is done once', () => {
    const to = [note, session]
    const once = arranged(first(), GOAL, { was: BLOCKS, to })
    const twice = arranged(once.next, GOAL, { was: BLOCKS, to })
    expect(twice.answer).toBe(null)
    expect(twice.next).toStrictEqual(once.next)
  })

  test('put aside, the blocks and what was noted stay for the next time', () => {
    const ticked = ok(lineDone(first(), GOAL.id, { line: FIRST, done: true }))
    const aside = arranged(ticked, GOAL, { was: BLOCKS, to: null }).next
    expect(only(aside)).toStrictEqual({ ...only(ticked), shown: false })
    // Sent twice, whatever it began from, it is done once
    expect(arranged(aside, GOAL, { was: [note], to: null })).toStrictEqual({
      next: aside,
      answer: null,
    })
    const back = arranged(aside, GOAL, { was: BLOCKS, to: BLOCKS }).next
    expect(only(back)).toStrictEqual(only(ticked))
    expect(arranged(null, GOAL, { was: null, to: null }).next).toStrictEqual([])
  })
})

describe('answered', () => {
  const say = (current: Screens, day: string, text: string, was: string | null, today = day) =>
    answered(current, GOAL.id, { question: ASKED, day, text, was }, today)
  const texts = (screens: Screens) => Arr.map(only(screens).answers, ({ day, text }) => [day, text])

  test('one a period, changed in it, and the next period asks again', () => {
    // Thursday, then the Sunday of the same week, then Monday
    const weekday = ok(say(first(), '2026-12-10', 'Le pouce', null))
    const sunday = ok(say(weekday, '2026-12-13', 'Le pouce gauche', 'Le pouce'))
    expect(texts(sunday)).toStrictEqual([['2026-12-13', 'Le pouce gauche']])
    expect(
      Option.isNone(answerOn(only(sunday).answers, { id: ASKED, cadence: 'weekly' }, '2026-12-14'))
    ).toBe(true)
    const monday = ok(say(sunday, '2026-12-14', 'Rien', null))
    expect(texts(monday)).toStrictEqual([
      ['2026-12-13', 'Le pouce gauche'],
      ['2026-12-14', 'Rien'],
    ])
  })

  test('one given meanwhile on the phone stays beside it', () => {
    const phone = ok(say(first(), '2026-12-10', 'Le pouce', null))
    const computer = ok(say(phone, '2026-12-10', 'Le rythme', null))
    expect(texts(computer)).toStrictEqual([
      ['2026-12-10', 'Le pouce'],
      ['2026-12-10', 'Le rythme'],
    ])
    // Sent again, nothing changes
    expect(ok(say(computer, '2026-12-10', 'Le rythme', null))).toStrictEqual(computer)
  })

  test('typed before midnight, saved after it, it is the day before’s', () => {
    const late = ok(say(first(), '2026-12-13', 'Le pouce', null, '2026-12-14'))
    expect(texts(late)).toStrictEqual([['2026-12-13', 'Le pouce']])
    expect(say(first(), '2026-12-15', 'Le pouce', null, '2026-12-14')).toStrictEqual(
      Result.fail('Un jour à venir ne se note pas.')
    )
  })

  test('a question or a line taken away elsewhere says so', () => {
    const without = arranged(first(), GOAL, { was: BLOCKS, to: [note] }).next
    expect(say(without, '2026-12-10', 'Le pouce', null)).toStrictEqual(
      Result.fail('Cette question n’est plus sur ton écran.')
    )
    expect(lineDone(without, GOAL.id, { line: FIRST, done: true })).toStrictEqual(
      Result.fail('Cette ligne n’est plus sur ton écran.')
    )
  })
})

describe('standing', () => {
  const AT = Date.parse('2026-12-20T09:00:00.000Z')
  const open = (goal: Goal) => Result.getOrThrow(openOf(goal))
  const actionsOf = (blocks: Blocks): ReadonlyArray<Instant | undefined> =>
    Arr.flatMap(blocks, (block) => (block.kind === 'session' ? [block.action] : []))
  const two = pianoGoal({
    method: methodOf([playing(), playing({ id: SING, text: 'Jouer', cue: 'le soir' })]),
  })

  test('closed then opened again another day, each session follows its action', () => {
    const closed = Result.getOrThrow(withState(two, 'reached', AT))
    const again = Result.getOrThrow(withState(closed, 'open', AT + 3 * 86_400_000))
    const now = Arr.map(again.method?.actions ?? [], (action) => action.id)
    expect(now).not.toContain(PLAY)
    const stands = standing(again, [session, { ...session, id: at(8), action: SING }])
    expect(actionsOf(stands)).toStrictEqual(now)
  })

  test('its method replaced by one that has it, however it is written; by another, it left', () => {
    const plan = (text: string) => ({
      name: 'Autre',
      why: null,
      actions: [
        { text: 'Écouter', cue: 'au lit', per_week: 3, check: null },
        { text, cue: 'le midi', per_week: 3, check: null },
      ],
    })
    const kept = withMethod(open(GOAL), plan('jouer !'), AT)
    expect(actionsOf(standing(kept, [session]))).toStrictEqual([kept.method?.actions[1]?.id])
    const gone = withMethod(open(GOAL), plan('Chanter'), AT)
    expect(standing(gone, [session])).toStrictEqual([session])
  })

  // Replaced the very day it began, a method leaves no trace: the words of its actions go with it
  test('its method replaced the day it began, the session goes to the action it is named after', () => {
    const play = { text: 'Jouer', cue: 'le soir', per_week: 3, check: null, dose: DOSE }
    const began = Date.parse('2026-10-05T18:00:00.000Z')
    const again = withMethod(open(GOAL), { name: 'Autre', why: null, actions: [play] }, began)
    expect(again.past).toStrictEqual([])
    expect(actionsOf(standing(again, [session]))).toStrictEqual([again.method?.actions[0]?.id])
  })
})

describe('a proposal', () => {
  test('names an action by its number, and nothing the goal does not have', () => {
    const goal = pianoGoal({
      method: methodOf([
        playing(),
        playing({
          id: SING,
          text: 'Marcher',
          check: { metric: 'steps', at_least: 8000 },
          dose: null,
        }),
      ]),
    })
    const ideas = ideasOf(goal, {
      blocks: [
        { kind: 'session', title: 'Au piano', action: 1 },
        { kind: 'session', title: 'Marcher', action: 2 },
        { kind: 'session', title: 'Rien', action: 7 },
        { kind: 'figures', title: null, figures: ['measure', 'volume_7d'] },
        { kind: 'figures', title: 'Vide', figures: ['pace', 'measure'] },
        { kind: 'chart', title: 'La mesure', series: 'measure', weeks: 8 },
      ],
    })
    expect(ideas).toStrictEqual([
      { kind: 'session', title: 'Au piano', action: PLAY },
      { kind: 'figures', title: null, figures: ['volume_7d'] },
    ])
  })

  test('takes up what one wrote whole, keeps the rest after it, and eight at most', () => {
    const ideas: ReadonlyArray<Idea> = [
      { kind: 'note', title: 'Penser à' },
      { kind: 'session', title: 'Au piano', action: PLAY },
      { kind: 'milestones', title: 'Jalons', completed: true },
    ]
    const AT = Date.parse('2026-12-20T09:00:00.000Z')
    expect(takenUp(BLOCKS, ideas, AT)).toStrictEqual([
      note,
      session,
      { id: instantOf(AT + 2), kind: 'milestones', title: 'Jalons', completed: true },
      list,
      asked,
    ])
    const many = Arr.makeBy(8, (index): Idea => ({
      kind: 'chart',
      title: `n${index}`,
      series: 'regularity',
      weeks: 8,
    }))
    const full = takenUp(BLOCKS, many, AT)
    expect(full.length).toBe(8)
    expect(Arr.takeRight(full, 4)).toStrictEqual([session, list, asked, note])
  })

  test('is asked with the name, the date, the actions and the milestones, and nothing else', () => {
    const goal = pianoGoal({
      why: 'pour ma sœur',
      obstacle: 'le bruit',
      by: '2027-06-30',
      measure: { label: 'Morceaux', unit: '', start: 0, target: 10, values: [] },
      next_step: 'appeler l’école',
      milestones: [{ id: at(20), text: 'Un morceau entier', by: null, done: '2026-11-01' }],
    })
    const { text, instructions } = screenQuestion(goal)
    for (const kept of ['sœur', 'bruit', 'Morceaux', 'école', 'après le café', at(20), PLAY]) {
      expect(Str.includes(kept)(text), kept).toBe(false)
      expect(Str.includes(kept)(instructions), kept).toBe(false)
    }
  })
})

describe('the file', () => {
  const read = Schema.decodeUnknownResult(ScreensJson)
  const write = (screens: Screens) => Result.getOrThrow(Schema.encodeResult(ScreensJson)(screens))

  test('a kind it does not know is kept as it came, and moved like any other', () => {
    const known = { id: NOTE, kind: 'note', title: 'À retenir', text: null }
    const later = { id: at(30), kind: 'timer', title: 'Un compte à rebours', every: { days: 3 } }
    const fileOf = (blocks: ReadonlyArray<Readonly<Record<string, Schema.Json>>>) => [
      { goal: GOAL.id, shown: true, blocks, done: [], answers: [] },
    ]
    const screens = Result.getOrThrow(read(fileOf([known, later])))
    expect(write(screens)).toStrictEqual(fileOf([known, later]))
    const { blocks } = only(screens)
    const moved = arranged(screens, GOAL, { was: blocks, to: Arr.reverse(blocks) }).next
    expect(write(moved)).toStrictEqual(fileOf([later, known]))
  })

  // As they come: from the file, from a page
  test('a block past its bounds is refused, never taken for a later version’s', () => {
    const reads = (blocks: unknown) =>
      Result.isSuccess(Schema.decodeUnknownResult(BlocksJson)(blocks))
    const line = (n: number) => ({ id: at(60 + n), text: 'x' })
    const chart = { id: SESSION, kind: 'chart', title: 'Évolution', series: 'regularity' }
    const many = (count: number) => Arr.makeBy(count, (n) => ({ ...note, id: at(40 + n) }))
    const five = ['regularity_7d', 'regularity_28d', 'volume_7d', 'volume_28d', 'pace']
    const sound: Readonly<Record<string, ReadonlyArray<unknown>>> = {
      blocks: many(8),
      figures: [{ ...figures, figures: Arr.take(five, 4) }],
      lines: [{ ...list, lines: Arr.makeBy(20, line) }],
      weeks: [{ ...chart, weeks: 16 }],
      text: [{ ...note, title: Str.repeat(80)('x'), text: Str.repeat(1000)('x') }],
    }
    const broken: Readonly<Record<string, ReadonlyArray<unknown>>> = {
      none: [],
      blocks: many(9),
      figures: [{ ...figures, figures: five }],
      twice: [{ ...figures, figures: ['pace', 'pace'] }],
      lines: [{ ...list, lines: Arr.makeBy(21, line) }],
      weeks: [{ ...chart, weeks: 17 }],
      title: [{ ...note, title: Str.repeat(81)('x') }],
      text: [{ ...note, text: Str.repeat(1001)('x') }],
      ids: [note, { ...list, id: NOTE }],
      untitled: [{ id: NOTE, kind: 'note' }],
    }
    expect(Rec.map(sound, reads)).toStrictEqual(Rec.map(sound, () => true))
    expect(Rec.map(broken, reads)).toStrictEqual(Rec.map(broken, () => false))
    expect(
      Rec.map(broken, (blocks) =>
        Result.isSuccess(read([{ goal: GOAL.id, shown: true, blocks, done: [], answers: [] }]))
      )
    ).toStrictEqual(Rec.map(broken, () => false))
  })
})

test('a figure the goal can never have is not offered', () => {
  expect(offered({ by: null, measure: null, actions: [playing({ dose: null })] })).toStrictEqual({
    figures: ['regularity_7d', 'regularity_28d', 'weeks_held'],
    series: ['regularity'],
  })
})
