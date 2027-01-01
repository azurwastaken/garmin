import { Array as Arr } from 'effect'
import type { Html } from 'effect/ui/html'

import type { DayView, Moment } from '../../day/day.ts'
import { minutesSaid } from '../../day/words.ts'
import type { Feature, Theme } from '../../features.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import { checkInHref } from '../routes.ts'

import { EveningNote } from './evening-note.ts'
import { sportIcon } from './moment-look.ts'
import { MomentRows } from './moments-list.ts'
import { WeekQuestion } from './week-question.ts'

// The evening's check-in, the same in the three arrangements of the home page: what is left to
// tick, why the week was lost when it is to be asked, the night and the session to come, a sentence
// for the journal. What is not known is left out.

// Nothing to put in it; a link by day; open by itself in the evening and at night; asked for by the
// address, which gives it the focus
export type CheckInStage = 'absent' | 'closed' | 'open' | 'asked'
export const isShown = (stage: CheckInStage) => stage === 'open' || stage === 'asked'

export const checkInStage = (
  { check_in, part, tonight }: Pick<DayView, 'check_in' | 'part' | 'tonight'>,
  features: ReadonlyArray<Feature>,
  asked: string | undefined
): CheckInStage => {
  const { day, actions, ask, next } = check_in
  if (
    actions.length === 0 &&
    ask === null &&
    next === null &&
    tonight === null &&
    !features.includes('journal')
  ) {
    return 'absent'
  }
  if (asked === day) {
    return 'asked'
  }
  return part === 'evening' || part === 'night' ? 'open' : 'closed'
}

// What an arrangement draws
export interface Arranged {
  readonly view: DayView
  readonly features: ReadonlyArray<Feature>
  readonly theme: Theme
  readonly stage: CheckInStage
  // Something is left to tick that its lists do not show: the day is neither done nor empty
  readonly asking: boolean
}

const isByHand = ({ tick }: Moment) => tick?.of === 'action'
const isLeft = ({ state }: Moment) => state !== 'done'

// What the rest of the page has while it is shown: an action ticked by hand is in it alone. Past
// midnight, those of the new day wait for the morning
export const besideCheckIn = (day: DayView, shown: boolean): Pick<Arranged, 'asking' | 'view'> =>
  shown
    ? {
        view: { ...day, anytime: Arr.filter(day.anytime, (moment) => !isByHand(moment)) },
        asking: Arr.some([...day.check_in.actions, ...Arr.filter(day.anytime, isByHand)], isLeft),
      }
    : { view: day, asking: false }

// By day, the way to open it. An address: Back closes it
export const CheckInLink = <M>(h: Html.H<M>, { view, stage }: Pick<Arranged, 'view' | 'stage'>) =>
  stage === 'closed' &&
  h.a
    .class('cta quiet')
    .attr('href', checkInHref(view.check_in.day))
    .children(Icon(h, 'moon-star', 18), 'Bilan du soir')

// Something is noted of it, under its short version
const isBegun = ({ tick }: Moment) => tick?.of === 'action' && (tick.dose?.amount ?? null) !== null

const leftSaid = (actions: ReadonlyArray<Moment>) => {
  const left = Arr.filter(actions, isLeft)
  if (left.length === 0) {
    return 'Tout est coché'
  }
  return Arr.every(left, isBegun) ? 'À compléter' : `${left.length} à cocher`
}

// Neither an action to tick nor the journal: the times are all it has, on its sheet
export const isTimesAlone = ({ view, features }: Pick<Arranged, 'features' | 'view'>) =>
  view.check_in.actions.length === 0 && !features.includes('journal')

// Where its address leads, and the focus: its title, else the whole of it. « Dis-moi » holds a
// hidden `autofocus`, which would win over the address's own
const landing = (stage: CheckInStage) => ({
  id: 'bilan',
  tabindex: '-1',
  autofocus: stage === 'asked' ? '' : undefined,
})

const Title = <M>(h: Html.H<M>, stage: CheckInStage) =>
  h.h2.attrs(landing(stage)).children('Bilan du soir')

const Sheet = <M>(h: Html.H<M>, { view, stage }: Pick<Arranged, 'stage' | 'view'>) => {
  const { part, check_in } = view
  const { day, actions } = check_in
  return h.div
    .class('card check-in-sheet')
    .children(
      h.div
        .class('check-in-head')
        .children(
          h.p
            .class('kicker')
            .children(Icon(h, 'moon-star', 16), part === 'night' ? 'Cette nuit' : 'Ce soir'),
          h.p.class('sub').children(leftSaid(actions))
        ),
      Title(h, stage),
      MomentRows(h, actions, day)
    )
}

// The planned bed, in the evening or past midnight; once the day is over, it may be behind
const bedWhen = (bed: string, isOver: boolean) => {
  if (bed < '12:00') {
    return 'Cette nuit'
  }
  return isOver ? 'Hier soir' : 'Ce soir'
}

const Time = <M>(
  h: Html.H<M>,
  time: {
    readonly icon: IconName
    readonly name: string
    readonly when: string | null
    readonly figure: string | null
  }
) =>
  h.div
    .class('check-in-time')
    .children(
      h.span.class('dose-emblem').children(Icon(h, time.icon, 20)),
      h.div.children(h.strong(time.name), time.when !== null && h.small(time.when)),
      time.figure !== null && h.b(time.figure)
    )

// The night's bed and tomorrow's session, each when it is known; without one, no rest is said. What the
// title over them says already is not said again
export const ComingTimes = <M>(
  h: Html.H<M>,
  page: Pick<Arranged, 'features' | 'stage' | 'view'>,
  title?: string
) => {
  const { today, tonight, check_in } = page.view
  const { day, next } = check_in
  const isAlone = isTimesAlone(page)
  const unsaid = (when: string) => (when === title ? null : when)
  return (
    (tonight !== null || next !== null) &&
    h.div.class(isAlone ? 'card check-in-sheet' : 'card').children(
      isAlone && Title(h, page.stage),
      tonight !== null &&
        Time(h, {
          icon: 'bed-double',
          name: 'Coucher prévu',
          when: unsaid(bedWhen(tonight.from, day !== today)),
          figure: tonight.from,
        }),
      next !== null &&
        Time(h, {
          icon: sportIcon(next.sport ?? ''),
          name: next.name,
          when: 'Demain',
          figure: next.minutes === null ? null : minutesSaid(next.minutes),
        })
    )
  )
}

// The whole of it; in the letter, the times are beside it unless they are alone (home-thread.ts)
export const CheckInSection = <M>(
  h: Html.H<M>,
  page: Arranged,
  { times }: { readonly times: boolean }
) => {
  const { view, features, stage } = page
  const { day, actions, ask } = view.check_in
  const hasNote = features.includes('journal')
  return (
    isShown(stage) &&
    h.section
      .class('check-in')
      .attrs({
        'aria-label': 'Bilan du soir',
        ...(actions.length === 0 && !isTimesAlone(page) && landing(stage)),
      })
      .children(
        h.div
          .class('check-in-todo')
          .children(
            actions.length > 0 && Sheet(h, { view, stage }),
            WeekQuestion(h, { key: `ask ${day}`, props: { ask, day } })
          ),
        h.div
          .class('check-in-coming')
          .children(
            times && ComingTimes(h, page),
            hasNote && EveningNote(h, { key: `note ${day}`, props: { day } })
          )
      )
  )
}
