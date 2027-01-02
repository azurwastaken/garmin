import { Array as Arr } from 'effect'
import type { Html } from 'effect/ui/html'

import { fmt } from '../../../format.ts'
import type { WeekSets } from '../../../strength/week-sets.ts'
import { Stat } from '../../game/parts.ts'
import { Icon } from '../../kit/icons.ts'
import { AppRoute } from '../../routes.ts'
import { seriesWord } from '../words.ts'

// The two muscles the week's sets worked most, and the way to the others
export const VolumeSection = <M>(h: Html.H<M>, { groups, unknown }: WeekSets) =>
  h.section.class('card gym-card').children(
    h.h2('Volume de travail'),
    groups.length > 0 &&
      h.div(
        Arr.map(Arr.take(groups, 2), ({ label, sets }) =>
          Stat(h, { label, value: fmt(sets, 1), unit: seriesWord(sets) })
        )
      ),
    groups.length === 0 &&
      unknown === 0 &&
      h.p.class('dose-text').children('Pas encore de série cette semaine.'),
    h.a
      .class('game-link')
      .attr('href', AppRoute.StrengthMuscles.href())
      .children(Icon(h, 'chart-column', 18), 'Tous les muscles')
  )
