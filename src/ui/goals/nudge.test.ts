// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect } from 'effect'
import { RpcClientError } from 'effect/rpc'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { instantOf } from '../../caffeine/intake.ts'
import { addDays } from '../../days.ts'
import type { Challenge, Goal, SkipReason } from '../../goals/goal.ts'

import { ActionNudge, nudgeAbout } from './nudge.ts'
import {
  alert,
  button,
  cardOf,
  CardPage,
  fold,
  folded,
  heading,
  later,
  refused,
  text,
} from './testing-card.ts'
import { goalsTrackerOf, PIANO, PLAY, PLAYING, READ, readOnce, TODAY, viewOf } from './testing.ts'

// What the card says to do next about an action, on Thursday 24 December 2026: why it was missed, what
// to try, and how the seven days that try it go

const MONDAY = '2026-12-21'
const YESTERDAY = '2026-12-23'

const played = (...days: ReadonlyArray<string>) =>
  Arr.map(days, (day) => ({ action: PLAY, day, amount: 45 }))
const weekday = (monday: string, days: ReadonlyArray<number>) =>
  Arr.map(days, (n) => addDays(monday, n))

// Nothing done this week, whose five times no longer fit in the four days left
const LOST: Goal = { ...PLAYING, ticks: Arr.filter(PLAYING.ticks, ({ day }) => day < MONDAY) }

// Two Fridays missed for want of time, then the same week
const SLIPPING: Goal = {
  ...PLAYING,
  ticks: played(
    ...weekday('2026-11-23', [0, 1, 2, 3, 4]),
    ...weekday('2026-11-30', [0, 1, 2]),
    ...weekday('2026-12-07', [0, 1]),
    ...weekday('2026-12-14', [0, 1])
  ),
  skips: [
    { action: PLAY, day: '2026-12-11', why: 'no_time' },
    { action: PLAY, day: '2026-12-18', why: 'no_time' },
  ],
}

const trying = (from: string, extra: Partial<Challenge> = {}): ReadonlyArray<Challenge> => [
  {
    id: instantOf(Date.parse(`${from}T07:00:00.000Z`)),
    action: PLAY,
    lever: 'move_slot',
    idea: 'Essaie après le déjeuner.',
    from,
    ...extra,
  },
]

const QUESTION = 'Pourquoi as-tu sauté une séance\u00A0?'
const question = heading(QUESTION, 4)
const answered = Locator.className('coach-answer')
const said = Locator.inside(answered, Locator.attr('tabindex'))
const trial = HtmlLocator.role('group', { name: /^Défi /u })
const PROPOSED = 'Essaie après le déjeuner'
const start = folded('button', 'Lancer le défi 7 jours')

// The day it was asked about, to put right
const yesterday = button('mercredi 23 décembre, pas tenu')
const entry = HtmlLocator.role('group', { name: 'Saisie du 23 décembre' })

const answer = (why: SkipReason | null, day = YESTERDAY): [string, unknown] => [
  'TickAction',
  { id: PIANO, action: PLAY, day, done: false, why },
]

describe('a week that can no longer be held', () => {
  test.effect('asks why once, says what was answered and lets it be changed', () => {
    const { layer, tracker } = cardOf(LOST)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.expect(question).toExist()
      const asked = HtmlLocator.role('group', { name: QUESTION })
      yield* play
        .expect(Locator.inside(asked, Locator.className('coach-chips')))
        .toHaveText('OubliéPas le tempsFatiguéTrop longFlou')
      yield* play
        .expect(Locator.inside(asked, text('maximum')))
        .toHaveText('Une fois par semaine au maximum.')
      yield* play.click(button('Fatigué'))
      yield* play.expect(question).toBeAbsent()
      yield* play.expect(said).toHaveText('Tu as répondu « Fatigué ».')
      yield* play.expect(said).toBeFocused()
      yield* play.click(button('Modifier la réponse'))
      yield* play.expect(question).toBeFocused()
      yield* play.expect(answered).toBeAbsent()
      yield* play.click(button('Oublié'))
      yield* play.expect(said).toHaveText('Tu as répondu « Oublié ».')
      assert.deepStrictEqual(tracker.called, [answer('tired'), answer('forgot')])
    }).pipe(over(layer))
  })

  test.effect('says what was answered though the goals cannot be read again', () => {
    const { calls } = goalsTrackerOf([LOST])
    const { layer } = cardOf(LOST, { calls: { ...calls, Goals: readOnce(calls.Goals) } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.click(button('Fatigué'))
      yield* play.expect(said).toHaveText('Tu as répondu « Fatigué ».')
      yield* play.expect(question).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('starts over with « Back »', () =>
    Effect.sync(() => {
      assert.isFalse(ActionNudge.definition.restore)
    })
  )

  test.effect('lets the question go by, and holds nothing against it', () => {
    const { layer, tracker } = cardOf(LOST)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.click(button('Passer'))
      yield* play.expect(question).toBeAbsent()
      yield* play.expect(said).toHaveText('Tu peux reprendre dès la prochaine fois.')
      yield* play.expect(said).toBeFocused()
      yield* play.expect(button('Modifier la réponse')).toBeAbsent()
      assert.deepStrictEqual(tracker.called, [answer(null)])
    }).pipe(over(layer))
  })

  test.effect('sends an answer once, and says there that it was refused', () => {
    let sent = 0
    const { layer } = cardOf(LOST, {
      calls: {
        TickAction: () => {
          sent += 1
          return later(refused('Ce jour ne se note plus.')())
        },
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.click(button('Flou'))
      yield* play.expect(button('Oublié')).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(button('Oublié'))
      yield* play.click(button('Passer'))
      yield* TestClock.adjust('1 second')
      assert.strictEqual(sent, 1)
      yield* play
        .expect(Locator.inside(Locator.className('coach-ask'), alert))
        .toHaveText('Ce jour ne se note plus.')
      yield* play.expect(alert).toHaveCount(1)
      yield* play.expect(button('Oublié')).toHaveAttribute('aria-disabled', false)
    }).pipe(over(layer))
  })

  test.effect('says that it was refused though its question went meanwhile', () => {
    // A challenge that ended on Tuesday, said once nothing is asked
    const tried: Goal = { ...LOST, challenges: trying('2026-12-16') }
    const { calls } = goalsTrackerOf([tried])
    const { layer } = cardOf(tried, {
      calls: {
        ...calls,
        // The action was moved from another device meanwhile
        TickAction: (asked) =>
          Effect.andThen(
            calls.AdaptAction({
              id: PIANO,
              action: PLAY,
              to: {
                text: 'Jouer',
                cue: 'après le déjeuner',
                per_week: 5,
                check: null,
                dose: null,
              },
            }),
            calls.TickAction(asked)
          ),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.click(button('Fatigué'))
      yield* play.expect(question).toBeAbsent()
      yield* play.expect(trial).toExist()
      yield* play.expect(alert).toHaveText('Ce jour est avant le début de cette action.')
    }).pipe(over(layer))
  })

  test.effect('drops the answer once its day is put right, so that nothing takes it away', () => {
    let reads = 0
    const tracker = goalsTrackerOf([LOST])
    const { layer } = cardOf(LOST, {
      calls: {
        ...tracker.calls,
        // It is put right while the goals are still read again after the answer
        Goals: () => {
          reads += 1
          return reads === 2 ? later(tracker.calls.Goals()) : tracker.calls.Goals()
        },
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.click(button('Trop long'))
      yield* play.click(yesterday)
      yield* play.click(Locator.inside(entry, button('Court (10 min)')))
      yield* TestClock.adjust('1 second')
      yield* play.expect(button('mercredi 23 décembre, sauvé')).toExist()
      yield* play.expect(answered).toBeAbsent()
      yield* play.expect(question).toBeAbsent()
      assert.lengthOf(tracker.called, 2)
    }).pipe(over(layer))
  })

  test.effect('drops it for a few minutes that save nothing too', () => {
    const { layer } = cardOf(LOST)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.click(button('Trop long'))
      yield* play.click(yesterday)
      yield* play.type(Locator.inside(entry, HtmlLocator.role('textbox')), '5')
      yield* play.click(Locator.inside(entry, button('Noter')))
      yield* play.expect(answered).toBeAbsent()
      yield* play.expect(question).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('drops it once the action has another form, that day one of before', () => {
    const { layer } = cardOf(LOST)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.click(button('Fatigué'))
      yield* play.click(folded('button', 'Demander trois variantes'))
      yield* play.click(Locator.attr('value', '0'))
      yield* play.click(folded('button', 'Appliquer'))
      yield* play.expect(text('5 fois par semaine · Après le déjeuner')).toExist()
      yield* play.expect(answered).toBeAbsent()
      yield* play.expect(question).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('asks again once that day is taken back', () => {
    const { layer } = cardOf(LOST)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.click(button('Fatigué'))
      yield* play.click(yesterday)
      yield* play.click(Locator.inside(entry, button('Fait (45 min)')))
      yield* play.click(button('mercredi 23 décembre, tenu'))
      yield* play.click(button('Retirer cette saisie'))
      yield* play.expect(question).toExist()
      yield* play.expect(answered).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('asks of an action without a dose what stopped it', () => {
    const { layer, tracker } = cardOf({
      ...LOST,
      method: LOST.method && {
        ...LOST.method,
        actions: Arr.map(LOST.method.actions, ({ dose: _dose, ...action }) => action),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play
        .expect(
          Locator.inside(Locator.className('dose-other'), heading('Qu’est-ce qui a bloqué ?', 4))
        )
        .toExist()
      yield* play.click(button('Pas le temps'))
      assert.deepStrictEqual(tracker.called, [answer('no_time')])
    }).pipe(over(layer))
  })

  test.effect('says nothing while the week can be held', () => {
    const { layer } = cardOf(PLAYING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.expect(heading('Jouer, 45 min', 3)).toExist()
      yield* play.expect(Locator.className('coach-nudge')).toHaveText('')
    }).pipe(over(layer))
  })
})

describe('something to try', () => {
  test.effect('waits on its own line, put away for later without a word to the server', () => {
    const { layer, tracker } = cardOf(SLIPPING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.expect(fold(PROPOSED)).toBeAbsent()
      yield* play.click(button('Pas le temps'))
      // The third time in four weeks: the answer stays over what it leads to
      yield* play.expect(said).toHaveText('Tu as répondu « Pas le temps ».')
      const proposal = fold(PROPOSED)
      yield* play
        .expect(Locator.inside(proposal, Locator.className('dose-text')))
        .toHaveText(
          'Trois fois en 28 jours, tu as manqué de temps. Garde 45 minutes, cinq fois cette semaine.'
        )
      yield* play.expect(button('Plus tard')).toBeAbsent()
      yield* play.fire(proposal, 'toggle', { open: true })
      yield* play.click(button('Plus tard'))
      yield* play.expect(Locator.inside(proposal, Locator.tag('summary'))).toBeFocused()
      yield* play.expect(button('Plus tard')).toBeAbsent()
      assert.deepStrictEqual(tracker.called, [answer('no_time')])
      // One thing at a time: it waits while the question is open again
      yield* play.click(button('Modifier la réponse'))
      yield* play.expect(proposal).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('takes seven days to say, what changes with them written at once', () => {
    const { layer, tracker } = cardOf(SLIPPING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.click(button('Pas le temps'))
      yield* play.click(start)
      assert.deepStrictEqual(tracker.called, [
        answer('no_time'),
        [
          'StartChallenge',
          { id: PIANO, action: PLAY, lever: 'move_slot', idea: 'Essaie après le déjeuner.' },
        ],
      ])
      yield* play
        .expect(text('5 fois par semaine'))
        .toHaveText('5 fois par semaine · Après le déjeuner')
      yield* play
        .expect(trial)
        .toHaveAccessibleName('Défi en cours, 0 sur 5 séances, encore 6 jours')
      yield* play.expect(trial).toBeFocused()
      yield* play
        .expect(Locator.inside(trial, text('Essaie')))
        .toHaveText('Essaie après le déjeuner.')
      // One thing at a time
      yield* play.expect(fold(PROPOSED)).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('holds the ways out of it while it is taken, then stands alone', () => {
    // It changes nothing of the action: its answer could still be changed
    const goal: Goal = {
      ...SLIPPING,
      skips: Arr.map(SLIPPING.skips ?? [], (skip) => ({ ...skip, why: 'forgot' })),
    }
    const tracker = goalsTrackerOf([goal])
    const { layer } = cardOf(goal, {
      calls: {
        ...tracker.calls,
        StartChallenge: (asked) => later(tracker.calls.StartChallenge(asked)),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.click(button('Oublié'))
      yield* play.fire(fold('Prépare tout la veille, bien en vue'), 'toggle', { open: true })
      yield* play.click(start)
      const [put, change] = [button('Plus tard'), button('Modifier la réponse')]
      yield* play.expect(put).toHaveAttribute('aria-disabled', 'true')
      yield* play.expect(change).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(put)
      yield* play.click(change)
      yield* play.expect(put).toExist()
      yield* play.expect(question).toBeAbsent()
      yield* TestClock.adjust('1 second')
      yield* play.expect(trial).toBeFocused()
      yield* play.expect(answered).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('says under it that it is no longer the one proposed, and sends it once', () => {
    let sent = 0
    const tracker = goalsTrackerOf([SLIPPING])
    const { layer } = cardOf(SLIPPING, {
      calls: {
        ...tracker.calls,
        StartChallenge: () => {
          sent += 1
          return later(refused('Cette proposition a changé.')())
        },
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.click(button('Pas le temps'))
      yield* play.click(start)
      yield* play.expect(start).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(start)
      yield* TestClock.adjust('1 second')
      assert.strictEqual(sent, 1)
      yield* play
        .expect(Locator.inside(fold(PROPOSED), folded('alert')))
        .toHaveText('Cette proposition a changé.')
      yield* play.expect(folded('alert')).toHaveCount(1)
      yield* play.expect(trial).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('says so in its place when nothing is proposed any more', () => {
    const { calls } = goalsTrackerOf([SLIPPING])
    const { layer } = cardOf(SLIPPING, {
      calls: {
        ...calls,
        // Yesterday was noted from another device meanwhile
        StartChallenge: (asked) =>
          Effect.andThen(
            calls.TickAction({ id: PIANO, action: PLAY, day: YESTERDAY, done: true, amount: 45 }),
            calls.StartChallenge(asked)
          ),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.click(button('Pas le temps'))
      yield* play.click(start)
      yield* play.expect(fold(PROPOSED)).toBeAbsent()
      yield* play
        .expect(Locator.inside(Locator.className('coach-nudge'), alert))
        .toHaveText('Cette proposition a changé. Relis-la avant de lancer le défi.')
    }).pipe(over(layer))
  })

  test.effect('says so under the question that took its place', () => {
    const third = { action: PLAY, day: YESTERDAY, why: 'no_time' as const }
    const goal: Goal = { ...SLIPPING, skips: [...(SLIPPING.skips ?? []), third] }
    const { calls } = goalsTrackerOf([goal])
    const { layer } = cardOf(goal, {
      calls: {
        ...calls,
        // That cause was taken back from another device meanwhile
        StartChallenge: (asked) =>
          Effect.andThen(
            calls.TickAction({ id: PIANO, action: PLAY, day: YESTERDAY, done: false }),
            calls.StartChallenge(asked)
          ),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.click(start)
      yield* play.expect(question).toExist()
      yield* play
        .expect(alert)
        .toHaveText('Cette proposition a changé. Relis-la avant de lancer le défi.')
    }).pipe(over(layer))
  })
})

describe('an answer refused though it was saved', () => {
  test.effect('says nothing under what is proposed next', () => {
    let isSaved = false
    const skips = [
      ...(SLIPPING.skips ?? []),
      { action: PLAY, day: YESTERDAY, why: 'no_time' as const },
    ]
    const [before, after] = [goalsTrackerOf([SLIPPING]), goalsTrackerOf([{ ...SLIPPING, skips }])]
    const { layer } = cardOf(SLIPPING, {
      calls: {
        Goals: () => Effect.suspend(() => (isSaved ? after : before).calls.Goals()),
        TickAction: () => {
          isSaved = true
          return refused('Le serveur ne répond pas.')()
        },
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.click(button('Pas le temps'))
      yield* play.expect(question).toBeAbsent()
      yield* play.expect(Locator.inside(fold(PROPOSED), folded('alert'))).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('says nothing once on file, when only the server’s word was lost', () => {
    const cut = new RpcClientError.RpcClientError({
      reason: new RpcClientError.RpcClientDefect({ message: 'Failed to fetch', cause: null }),
    })
    const { calls } = goalsTrackerOf([LOST])
    const { layer } = cardOf(LOST, {
      calls: {
        ...calls,
        TickAction: (asked) => Effect.andThen(calls.TickAction(asked), Effect.fail(cut)),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.click(button('Fatigué'))
      yield* play.expect(question).toBeAbsent()
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })
})

describe('seven days of trying', () => {
  // Three of the last four weeks held, so that the seven days before the challenge tell something
  const tried = (from: string, ...days: ReadonlyArray<string>): Goal => ({
    ...LOST,
    ticks: [...Arr.filter(LOST.ticks, ({ day }) => day < from), ...played(...days)],
    challenges: trying(from),
  })

  test.effect('wait, once over, while the question that comes first is open again', () => {
    const { layer } = cardOf({ ...LOST, challenges: trying('2026-12-16') })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.click(button('Fatigué'))
      yield* play.expect(trial).toExist()
      yield* play.click(button('Modifier la réponse'))
      yield* play.expect(question).toExist()
      yield* play.expect(trial).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('say how many are done and what is left, the count going along', () => {
    const { layer } = cardOf(tried(MONDAY, MONDAY, '2026-12-22'))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play
        .expect(trial)
        .toHaveAccessibleName('Défi en cours, 2 sur 5 séances, encore 3 jours')
      yield* play
        .expect(Locator.inside(trial, Locator.className('kicker')))
        .toHaveText('Défi en cours')
      yield* play
        .expect(Locator.inside(trial, Locator.className('coach-score')))
        .toHaveText('2 sur 5 séances')
      yield* play
        .expect(Locator.inside(trial, Locator.className('coach-foot')))
        .toHaveText('Du 21 au 27 décembre Encore 3 jours')
      yield* play.expect(Locator.inside(trial, Locator.className('hit'))).toHaveCount(2)
      yield* play.expect(button('Comparer les semaines')).toBeAbsent()
      yield* play.click(button('Fait (45 min)'))
      yield* play
        .expect(trial)
        .toHaveAccessibleName('Défi en cours, 3 sur 5 séances, encore 3 jours')
      yield* play
        .expect(Locator.inside(trial, text('pour tenir ton défi')))
        .toHaveText('Essaie après le déjeuner. Encore deux séances pour tenir ton défi.')
    }).pipe(over(layer))
  })

  test.effect('end on their count, opened on the week before when it tells something', () => {
    const over5 = tried(
      '2026-12-14',
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      MONDAY,
      '2026-12-22'
    )
    const { layer } = cardOf(over5)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play
        .expect(trial)
        .toHaveAccessibleName('Défi terminé, 4 sur 5 séances, il manquait 1 séance')
      const compare = button('Comparer les semaines')
      const weeks = Locator.className('coach-period')
      yield* play.expect(compare).toHaveAttribute('aria-expanded', 'false')
      yield* play.expect(weeks).toBeAbsent()
      yield* play.click(compare)
      yield* play.expect(compare).toHaveAttribute('aria-expanded', 'true')
      yield* play.expect(weeks).toHaveCount(2)
      yield* play
        .expect(Locator.inside(trial, text('La semaine d’avant')))
        .toHaveText('La semaine d’avant')
      yield* play.click(compare)
      yield* play.expect(weeks).toBeAbsent()
    }).pipe(over(layer))
  })
})

describe('what is said of an action', () => {
  test.effect('is about it alone: a question, seven days of trying or something to try', () =>
    Effect.sync(() => {
      const third = { action: PLAY, day: YESTERDAY, why: 'no_time' as const }
      const goals: ReadonlyArray<Goal> = [
        LOST,
        { ...LOST, challenges: trying(MONDAY) },
        { ...SLIPPING, skips: [...(SLIPPING.skips ?? []), third] },
      ]
      const nudges = Arr.map(goals, (goal) => viewOf(goal).followed?.nudge ?? null)
      assert.deepStrictEqual(
        Arr.map(nudges, (nudge) => nudge?.kind),
        ['ask', 'challenge', 'lever']
      )
      assert.deepStrictEqual(
        Arr.map(nudges, (nudge) => nudgeAbout(nudge, PLAY)),
        nudges
      )
      assert.deepStrictEqual(
        Arr.map(nudges, (nudge) => nudgeAbout(nudge, READ)),
        [null, null, null]
      )
    })
  )

  test.effect('stays under it when the method has others', () => {
    const SING = instantOf(Date.parse('2026-11-16T07:00:00.002Z'))
    const { layer } = cardOf({
      ...LOST,
      method: LOST.method && {
        ...LOST.method,
        actions: Arr.flatMap(LOST.method.actions, (action) => [
          { ...action, id: SING, text: 'Chanter' },
          action,
        ]),
      },
      // The singing goes on, the piano does not
      ticks: [
        ...LOST.ticks,
        ...Arr.map(PLAYING.ticks, (tick) => ({ ...tick, action: SING })),
        { action: SING, day: YESTERDAY, amount: 45 },
        { action: SING, day: TODAY, amount: 45 },
      ],
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.expect(question).toHaveCount(1)
      yield* play
        .expect(
          Locator.inside(
            Locator.make('the piano’s block', (root) =>
              Arr.filter(
                Locator.all(root, Locator.className('dose-one')),
                (node) => heading('Jouer, 45 min', 3).all(node).length > 0
              )
            ),
            question
          )
        )
        .toExist()
    }).pipe(over(layer))
  })
})
