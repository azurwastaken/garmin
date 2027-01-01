import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../../caffeine/intake.ts'
import type { ExperimentView } from '../../experiments/experiments.ts'
import type { Idea } from '../../experiments/ideas.ts'
import { COFFEE } from '../../experiments/testing.ts'
import { PIANO, PLAY, SING } from '../../goals/testing.ts'

import { screenOf, titleOf } from './screens.ts'
import type { Search } from './screens.ts'
import { decidedOn, TOO_FEW, trialView, underWay } from './testing.ts'

// Which view an address shows, saved in no order: one to come, one decided, one under way, one over

const NEXT = trialView({ kind: 'planned' }, { id: PIANO, from: '2026-11-30' })
const FORMER = trialView(decidedOn('kept', '2026-10-16'), { id: PLAY, from: '2026-10-02' })
const LATE = trialView({ kind: 'over', result: TOO_FEW }, { id: SING, from: '2026-11-02' })
const NOW = trialView(underWay(6, 5, 5))
const OLDEST = trialView(decidedOn('dropped', '2026-09-20'), {
  id: instantOf(Date.parse('2026-09-15T07:00:00.000Z')),
  from: '2026-09-15',
})
const ALL = [NEXT, FORMER, NOW, LATE, OLDEST]

const IDEAS: ReadonlyArray<Idea> = Arr.map(['un', 'deux', 'trois'], (title) => ({
  title,
  intervention: `Je change ${title}.`,
  hypothesis: 'Plus ?',
  measure: { metric: 'steps' },
  days: 14,
}))

// The ideas came once the first two were decided
const shown = (search: Search, trials = ALL, ideas = IDEAS) =>
  screenOf(search, trials, { ideas, among: [FORMER.id, OLDEST.id] })
const trial = (one: ExperimentView, ...others: ReadonlyArray<ExperimentView>) => ({
  kind: 'trial',
  trial: one,
  others,
  hasDecided: true,
})
const start = (hasDecided: boolean) => ({ kind: 'start', hasDecided })

describe('/essais', () => {
  test('shows the oldest trial not decided, the others after it from the oldest', () => {
    expect(shown({})).toStrictEqual(trial(LATE, NOW, NEXT))
    expect(shown({}, [NEXT, NOW, FORMER])).toStrictEqual(trial(NOW, NEXT))
    expect(shown({}, [NEXT])).toStrictEqual({ ...trial(NEXT), hasDecided: false })
  })

  test('shows the start once every trial is decided, or before the first', () => {
    expect(shown({}, [FORMER])).toStrictEqual(start(true))
    expect(shown({}, [])).toStrictEqual(start(false))
  })
})

describe('an address of its own', () => {
  test('shows the trial it names, decided or not', () => {
    expect(shown({ trial: COFFEE })).toStrictEqual(trial(NOW, LATE, NEXT))
    expect(shown({ trial: PLAY })).toStrictEqual(trial(FORMER, LATE, NOW, NEXT))
  })

  test('shows the form, empty or with the idea of its number', () => {
    expect(shown({ view: 'new' })).toStrictEqual({ kind: 'new', idea: null })
    expect(shown({ view: 'new', idea: 2 })).toStrictEqual({ kind: 'new', idea: IDEAS[1] })
    expect(shown({ view: 'new', idea: 4 })).toStrictEqual({ kind: 'new', idea: null })
    expect(shown({ view: 'new', idea: 2 }, ALL, [])).toStrictEqual({ kind: 'new', idea: null })
  })

  test('shows the ideas, or the trials decided, the last begun first', () => {
    expect(shown({ view: 'ideas' }, [FORMER])).toStrictEqual({ kind: 'ideas', ideas: IDEAS })
    expect(shown({ view: 'decided' })).toStrictEqual({ kind: 'decided', trials: [FORMER, OLDEST] })
  })

  test('shows what /essais does when it has nothing to show', () => {
    expect(shown({ view: 'ideas' }, [FORMER], [])).toStrictEqual(shown({}, [FORMER]))
    // One saved since they came, decided or not: nothing more is asked of them
    expect(shown({ view: 'ideas' }, [FORMER, NEXT])).toStrictEqual(shown({}, [FORMER, NEXT]))
    const since = { ...NEXT, state: decidedOn('dropped', '2026-12-01') }
    expect(shown({ view: 'ideas' }, [FORMER, since])).toStrictEqual(shown({}, [FORMER, since]))
    expect(shown({ view: 'decided' }, [NOW])).toStrictEqual(shown({}, [NOW]))
    expect(shown({ trial: PLAY }, [NOW])).toStrictEqual(shown({}, [NOW]))
    expect(shown({ trial: PLAY }, [])).toStrictEqual(start(false))
  })

  test('has a title for each view', () => {
    const titles = Arr.map(
      [{}, { trial: PLAY }, { view: 'new' }, { view: 'ideas' }, { view: 'decided' }] as const,
      (search) => titleOf(shown(search, [FORMER]))
    )
    expect(titles).toStrictEqual([
      'Essais',
      'Essais',
      'Créer un essai',
      'Les idées de Claude',
      'Essais décidés',
    ])
  })
})
