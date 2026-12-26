import type { Html } from 'effect/ui/html'

import type { DayView } from '../../day/day.ts'
import type { Feature } from '../../features.ts'

import { HomeDial } from './home-dial.ts'

// The home page as a letter: the coach’s words, then the day read from top to bottom.

export const HomeThread = <M>(h: Html.H<M>, view: DayView, features: ReadonlyArray<Feature>) =>
  HomeDial(h, view, features)
