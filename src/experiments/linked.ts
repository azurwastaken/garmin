import { Array as Arr, Option, String as Str } from 'effect'

import type { Read } from '../goals/adherence.ts'
import { doseOf, inputOf } from '../goals/goal.ts'
import type { Action, ActionInput } from '../goals/goal.ts'
import { MOMENT_CUES, momentOf } from '../goals/levers.ts'
import { words } from '../words.ts'

import type { Experiment, Measure } from './experiment.ts'

// The goal a trial is judged by, without I/O: which it can be, and what a change kept would put in it

// Those it can be: open, with a method
export const offeredIn = (goals: ReadonlyArray<Read>) =>
  Arr.filter(goals, ({ goal }) => goal.state.kind === 'open' && goal.method !== null)

// The one of a measure among them; none: the measure is the body's, or its goal is not one of them
export const goalIn = (goals: ReadonlyArray<Read>, measure: Measure): Option.Option<Read> =>
  Arr.findFirst(goals, ({ goal }) => 'goal' in measure && goal.id === measure.goal)

// An action at another moment, as the goals' own form of it
export interface Move {
  readonly goal: Experiment['id']
  readonly action: Action
  readonly to: ActionInput & { readonly dose: ReturnType<typeof doseOf> }
}

const only = <A>(all: ReadonlyArray<A>): Option.Option<A> =>
  all.length === 1 ? Arr.head(all) : Option.none()

// A capital, an accent or a hyphen left out changes nothing
const plain = (text: string) => Arr.join(words(text), ' ')

// The one action of its goal, at the one moment the change names among the three the app offers; null: it
// names none or several, the goal has several actions, or its action is there already, or at no moment
export const moveOf = (
  { measure, intervention }: Pick<Experiment, 'intervention' | 'measure'>,
  offered: ReadonlyArray<Read>
): Move | null =>
  Option.getOrNull(
    Option.gen(function* () {
      const { goal } = yield* goalIn(offered, measure)
      const said = plain(intervention)
      const [moment, cue] = yield* only(
        Arr.filter(MOMENT_CUES, ([, offer]) => Str.includes(plain(offer))(said))
      )
      const action = yield* Option.filter(only(goal.method?.actions ?? []), (one) => {
        const now = momentOf(one.cue)
        return now !== null && now !== moment
      })
      return { goal: goal.id, action, to: { ...inputOf(action), dose: doseOf(action), cue } }
    })
  )
