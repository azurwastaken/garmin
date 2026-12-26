import { Array as Arr } from 'effect'
import type { Html } from 'effect/ui/html'

import { fmt, unbroken } from '../../../format.ts'
import type { HomeSessionView } from '../../../strength/strength.ts'
import { Icon } from '../../kit/icons.ts'
import { keptWhole, listed } from '../words.ts'

import { startHref } from './parts.ts'

// The home sessions, with a chair: what each one works, its exercises folded, its start in the
// player beside it
export const HomeSection = <M>(h: Html.H<M>, sessions: ReadonlyArray<HomeSessionView>) =>
  h.section.class('card renfo-home').children(
    h.h2('À la maison'),
    h.p.class('note').children('Sans matériel, une chaise suffit. Les répétitions vont au carnet.'),
    h.ul.class('lines').children(
      Arr.map(sessions, (session) =>
        h.li.key(session.id).children(
          h.div
            .class('line-main')
            .children(
              h.strong(session.name),
              h.small(
                unbroken(
                  `${fmt(session.minutes)} min${session.format === 'circuit' ? `, circuit en ${session.rounds} tours` : ''}. ${session.focus}`
                )
              ),
              session.exercises.length === 0
                ? h.small(`${session.drills} postures guidées, chronométrées.`)
                : h.details
                    .class('renfo-home-moves')
                    .children(
                      h.summary(`${session.exercises.length} exercices`),
                      h.ul.children(
                        Arr.map(session.exercises, (exercise) =>
                          h.li
                            .key(exercise.id)
                            .children(
                              `${exercise.name} `,
                              h.span.class('muted').children(keptWhole(exercise.dose))
                            )
                        )
                      )
                    ),
              session.flags.length > 0 &&
                h.p
                  .class('renfo-soft')
                  .children(
                    Icon(h, 'bandage', 16),
                    `Version douce pour ${listed(Arr.map(session.flags, (flag) => flag.exercise))}.`
                  )
            ),
          h.a
            .class('icon-button renfo-play')
            .attrs({
              href: startHref('home', session.id, 'maison'),
              'aria-label': `Commencer ${session.name}`,
            })
            .children(Icon(h, 'play', 20))
        )
      )
    )
  )
