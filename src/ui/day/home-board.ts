import type { Html } from 'effect/ui/html'

import type { DayView } from '../../day/day.ts'
import type { Feature } from '../../features.ts'

import { HomeDial } from './home-dial.ts'

// The home page as a board: the figures and their trends at a glance.

export const HomeBoard = <M>(h: Html.H<M>, view: DayView, features: ReadonlyArray<Feature>) =>
  HomeDial(h, view, features)
