import { Array as Arr, Option, Order } from 'effect'

import type { Instant } from '../../caffeine/intake.ts'
import type { ExperimentView } from '../../experiments/experiments.ts'
import type { Idea } from '../../experiments/ideas.ts'
import type { AppRoute } from '../routes.ts'

// Which of the page's five views an address shows, without I/O

export type Search = Extract<AppRoute, { readonly _tag: 'Experiments' }>['search']

// Claude's ideas, and the trials there were as they came
export type Proposal = {
  readonly ideas: ReadonlyArray<Idea>
  readonly among: ReadonlyArray<Instant>
}

export type Screen =
  | { readonly kind: 'start'; readonly hasDecided: boolean }
  // Others: those still to decide, under way or to come
  | {
      readonly kind: 'trial'
      readonly trial: ExperimentView
      readonly others: ReadonlyArray<ExperimentView>
      readonly hasDecided: boolean
    }
  | { readonly kind: 'new'; readonly idea: Idea | null }
  | { readonly kind: 'ideas'; readonly ideas: ReadonlyArray<Idea> }
  | { readonly kind: 'decided'; readonly trials: ReadonlyArray<ExperimentView> }

const byFirstDay = Order.mapInput(Order.String, (one: ExperimentView) => one.from)

// No address leads to nothing: a view with nothing to show gives the trial to look at first, the oldest
// not decided (trials never overlap: the one to decide, then the one under way, then the next), or the start
export const screenOf = (
  { view, idea, trial }: Search,
  all: ReadonlyArray<ExperimentView>,
  { ideas, among }: Proposal
): Screen => {
  const trials = Arr.sort(all, byFirstDay)
  const open = Arr.filter(trials, ({ state }) => state.kind !== 'decided')
  const decided = Arr.reverse(Arr.filter(trials, ({ state }) => state.kind === 'decided'))
  const hasDecided = decided.length > 0
  if (view === 'new') {
    return { kind: 'new', idea: Option.getOrNull(Arr.get(ideas, (idea ?? 0) - 1)) }
  }
  // They come while no trial is open, and hold until one is saved: on any device, decided since or not
  if (view === 'ideas' && ideas.length > 0 && Arr.every(all, ({ id }) => Arr.contains(among, id))) {
    return { kind: 'ideas', ideas }
  }
  if (view === 'decided' && hasDecided) {
    return { kind: 'decided', trials: decided }
  }
  return Option.match(
    Option.orElse(
      Arr.findFirst(trials, ({ id }) => id === trial),
      () => Arr.head(open)
    ),
    {
      onNone: () => ({ kind: 'start', hasDecided }),
      onSome: (shown) => ({
        kind: 'trial',
        trial: shown,
        others: Arr.filter(open, ({ id }) => id !== shown.id),
        hasDecided,
      }),
    }
  )
}

const TITLES: Record<Screen['kind'], string> = {
  start: 'Essais',
  trial: 'Essais',
  new: 'Créer un essai',
  ideas: 'Les idées de Claude',
  decided: 'Essais décidés',
}
export const titleOf = ({ kind }: Screen) => TITLES[kind]
