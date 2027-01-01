import { Array as Arr, Result, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import type { Goal } from '../../goals/goal.ts'
import type { Block, Blocks } from '../../goals/screen.ts'
import {
  goalView,
  knownOn,
  methodOf,
  PIANO,
  pianoGoal,
  PLAY,
  playing,
  SING,
} from '../../goals/testing.ts'

import {
  aroundOf,
  blankOf,
  blockOf,
  draftOf,
  firstBlocks,
  formOf,
  kindsOf,
  moved,
} from './draft.ts'
import type { Form, KnownBlock } from './draft.ts'

const at = (n: number): Instant => instantOf(Date.parse('2026-12-01T09:00:00.000Z') + n)
const IDS = Arr.makeBy(20, (n) => at(100 + n))
const around = (extra: Partial<Goal> = {}) =>
  aroundOf(goalView(pianoGoal(extra), knownOn('2026-12-26')))
// Nothing of it is counted in minutes
const WALKING = playing({ text: 'Marcher', check: { metric: 'steps', at_least: 8000 }, dose: null })
const made = (form: Form, was: Block | null = null) => blockOf(form, { id: at(0), was, ids: IDS })

const list: KnownBlock = {
  id: at(0),
  kind: 'list',
  title: 'Avant de jouer',
  lines: [
    { id: at(1), text: 'Accorder' },
    { id: at(2), text: 'Sortir la partition' },
  ],
}

describe('a block and its form', () => {
  test.for<KnownBlock>([
    { id: at(0), kind: 'session', title: 'Jouer', action: PLAY, prompt: 'Lentement.' },
    { id: at(0), kind: 'session', title: 'Jouer', action: PLAY, prompt: null },
    { id: at(0), kind: 'figures', title: null, figures: ['pace', 'volume_7d'] },
    { id: at(0), kind: 'chart', title: 'Évolution', series: 'volume', weeks: 16 },
    { id: at(0), kind: 'milestones', title: 'Jalons', completed: false },
    list,
    { id: at(0), kind: 'question', title: 'Et ensuite ?', cadence: 'daily' },
    { id: at(0), kind: 'note', title: 'À retenir', text: 'La main gauche.\nLe pouce.' },
    { id: at(0), kind: 'note', title: 'À retenir', text: null },
  ])('opened and kept as it is, $kind comes back the same', (block) => {
    expect(made(formOf(block, around()), block)).toStrictEqual(Result.succeed(block))
  })

  test('a line keeps its tick by its words, moved or corrected; the others are new', () => {
    const lines = ' sortir la partition !\n\nAccorder\nAccorder\nRespirer'
    expect(made({ kind: 'list', title: list.title, lines }, list)).toStrictEqual(
      Result.succeed({
        ...list,
        lines: [
          { id: at(2), text: 'sortir la partition !' },
          { id: at(1), text: 'Accorder' },
          { id: at(102), text: 'Accorder' },
          { id: at(103), text: 'Respirer' },
        ],
      })
    )
  })

  test('a new line takes no tick of one still there, though but a sign tells them apart', () => {
    const was: KnownBlock = { ...list, lines: [{ id: at(1), text: 'Gamme de fa' }] }
    const lines = 'Gamme de fa ♯\nGamme de fa'
    expect(made({ kind: 'list', title: list.title, lines }, was)).toStrictEqual(
      Result.succeed({
        ...list,
        lines: [
          { id: at(100), text: 'Gamme de fa ♯' },
          { id: at(1), text: 'Gamme de fa' },
        ],
      })
    )
  })

  test('a session whose action left opens on the first there is', () => {
    const gone: KnownBlock = {
      id: at(0),
      kind: 'session',
      title: 'Chanter',
      action: SING,
      prompt: null,
    }
    expect(formOf(gone, around())).toMatchObject({ action: PLAY })
  })

  test.for<[string, Form, string]>([
    ['Donne un titre au bloc.', { kind: 'note', title: ' ', text: '' }, 'title'],
    [
      'Aucune action de ta méthode ne se compte en minutes.',
      { kind: 'session', title: 'Jouer', action: '', prompt: '' },
      'action',
    ],
    ...Arr.map(['', '3', '17', '8,5'], (weeks): [string, Form, string] => [
      'Choisis entre 4 et 16 semaines.',
      { kind: 'chart', title: 'Évolution', series: 'volume', weeks },
      'weeks',
    ]),
    ...Arr.map(
      [Arr.join(Arr.replicate('x', 21), '\n'), Str.repeat(161)('x')],
      (lines): [string, Form, string] => [
        '20 lignes de 160 caractères maximum.',
        { kind: 'list', title: 'Avant', lines },
        'lines',
      ]
    ),
  ])('« %s »', ([words, form, field]) => {
    expect(made(form)).toStrictEqual(Result.fail({ field, words }))
  })
})

describe('what a goal can have', () => {
  const kindsAndFigures = (blocks: Blocks) =>
    Arr.map(blocks, (block) => (block.kind === 'figures' ? block.figures : block.kind))

  test('begins with all it has, each time under the same ids', () => {
    const whole = around({
      milestones: [{ id: at(9), text: 'Un morceau entier', by: null, done: null }],
    })
    const blocks = firstBlocks(whole)
    expect(kindsAndFigures(blocks)).toStrictEqual([
      'session',
      ['regularity_7d', 'volume_7d', 'weeks_held'],
      'chart',
      'milestones',
    ])
    expect(blocks[0]).toMatchObject({ title: 'Jouer', action: PLAY })
    expect(Arr.map(blocks, ({ id }) => id)).toStrictEqual(
      Arr.makeBy(4, (n) => instantOf(Date.parse(PIANO) + 1 + n))
    )
  })

  // An action takes 200 characters, a title 80: a longer one is a block no call takes
  test('an action longer than a title gives one that fits, cut after a word', () => {
    const text =
      'Travailler la main gauche seule, lentement, au métronome, puis les deux mains ensemble'
    const [first] = firstBlocks(around({ method: methodOf([playing({ text })]) }))
    expect(first).toMatchObject({
      title: 'Travailler la main gauche seule, lentement, au métronome, puis les deux mains',
    })
    const unbroken = around({ method: methodOf([playing({ text: Str.repeat('a', 90) })]) })
    expect(blankOf('session', unbroken).title).toHaveLength(80)
  })

  test('without an action in minutes, no session, and no volume to choose', () => {
    const walking = around({ method: methodOf([WALKING]) })
    expect(kindsOf(walking)).not.toContain('session')
    expect(kindsAndFigures(firstBlocks(walking))).toStrictEqual([
      ['regularity_7d', 'weeks_held'],
      'chart',
    ])
    expect(blankOf('chart', walking)).toMatchObject({ series: 'regularity' })
  })
})

test('a block goes up or down a rank, and no further than an end', () => {
  const note = (n: number): Block => ({ id: at(n), kind: 'note', title: `${n}`, text: null })
  const [one, two, three] = [note(1), note(2), note(3)]
  expect(moved([one, two, three], two.id, -1)).toStrictEqual([two, one, three])
  expect(moved([one, two, three], two.id, 1)).toStrictEqual([one, three, two])
  expect(moved([one, two, three], one.id, -1)).toStrictEqual([one, two, three])
  expect(moved([one, two, three], three.id, 1)).toStrictEqual([one, two, three])
})

test('a draft that says what is on file follows it again', () => {
  const draft = { was: null, since: [list], blocks: [list] }
  expect(draftOf(draft, [list], around())).toStrictEqual({
    was: [list],
    since: null,
    blocks: [list],
  })
  expect(draftOf(draft, [], around())).toBe(draft)
})
