import { Array as Arr, Number as Num } from 'effect'
import type { View } from 'effect/ui'
import type { Html } from 'effect/ui/html'

import type { DayGoal, DayView, Energy, WeekView } from '../../day/day.ts'
import { minuteOf } from '../../days.ts'
import type { Feature } from '../../features.ts'
import { dayLabel, dayLetter, fmt, hours, plural } from '../../format.ts'
import { shortDay } from '../charts/shared.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import type { PlaceKey } from '../nav.ts'
import { AppRoute } from '../routes.ts'

// Under the day, the four things it stands on: what was eaten, the night, the week, what lies
// ahead. One figure each and the drawing that explains it; the card opens its page.

const Card = <M, Children extends View.Children<M>>(
  h: Html.H<M>,
  options: {
    readonly place: PlaceKey
    readonly icon: IconName
    readonly title: string
    readonly href: string
  },
  children: Children
) =>
  h.article
    .class('card day-card')
    .attr('data-place', options.place)
    .children(
      h.h2(
        h.a
          .attr('href', options.href)
          .children(Icon(h, options.icon, 18), options.title, Icon(h, 'chevron-right', 18))
      ),
      children
    )

const share = (value: number, whole: number) =>
  whole <= 0 ? 0 : Num.clamp(Math.round((value / whole) * 100), { minimum: 0, maximum: 100 })

const Bar = <M>(h: Html.H<M>, percent: number) =>
  h.div.class('bar').children(h.i.style({ width: `${percent}%` }))

// What is left to eat, or eaten when there is no plan
export const EnergyCard = <M>(h: Html.H<M>, energy: Energy, href: string) => {
  const { eaten_kcal: eaten, target_kcal: target, protein_g, protein_target_g } = energy
  const left = eaten === null || target === null ? null : target - eaten
  return Card(h, { place: 'meals', icon: 'utensils', title: 'Énergie', href }, [
    left === null
      ? h.p
          .class('hero')
          .children(fmt(eaten ?? target), h.small(eaten === null ? 'kcal à viser' : 'kcal'))
      : h.p
          .class('hero')
          .children(
            fmt(Math.abs(left)),
            h.small(
              left >= 0 ? 'kcal à manger' : `kcal de plus${energy.at_least ? ', c’est bien' : ''}`
            )
          ),
    eaten !== null && target !== null && Bar(h, share(eaten, target)),
    protein_target_g !== null &&
      h.p
        .class('note')
        .children(
          protein_g === null
            ? `${fmt(protein_target_g)} g de protéines à viser`
            : `Protéines ${fmt(protein_g)} g sur ${fmt(protein_target_g)}`
        ),
    protein_g !== null && protein_target_g !== null && Bar(h, share(protein_g, protein_target_g)),
  ])
}

const against = (value: number | null, normal: number | null) =>
  value === null || normal === null ? '' : `, d’habitude ${fmt(normal)}`

// The night on the clock it is slept on, from 20:00 to noon: where it began, where it ended
const EVENING = 20 * 60
const BED_SPAN = 16 * 60
const alongNight = (clock: string) => ((minuteOf(clock) - EVENING + 1440) % 1440) / BED_SPAN
const NightBar = <M>(h: Html.H<M>, from: string, to: string) => {
  const [start, end] = [alongNight(from), alongNight(to)]
  return (
    end > start &&
    end <= 1 &&
    h.div.class('night-bar').children(
      h.div
        .class('bar')
        .children(h.i.style({ width: `${(end - start) * 100}%`, marginLeft: `${start * 100}%` })),
      h.p
        .class('night-ends')
        .style({ paddingLeft: `${start * 100}%`, paddingRight: `${(1 - end) * 100}%` })
        .children(h.span(from), h.span(to))
    )
  )
}

export const NightCard = <M>(h: Html.H<M>, night: NonNullable<DayView['night']>) =>
  Card(
    h,
    {
      place: 'health',
      icon: 'moon',
      title: 'Ta nuit',
      href: AppRoute.Sleep.href(),
    },
    [
      h.p
        .class('hero')
        .children(
          hours(night.sleep_s),
          night.sleep_score !== null && h.small(`score ${fmt(night.sleep_score)}`)
        ),
      night.from !== null && night.to !== null && NightBar(h, night.from, night.to),
      h.p.class('note').children(`HRV ${fmt(night.hrv)} ms${against(night.hrv, night.hrv_normal)}`),
      h.p
        .class('note')
        .children(
          `Cœur au repos ${fmt(night.resting_hr)} bpm${against(night.resting_hr, night.resting_hr_normal)}`
        ),
    ]
  )

const minutesSaid = (minutes: number) => hours(minutes * 60)

// Seven days, a column each: what is done, full; what is planned, pale
export const WeekCard = <M>(h: Html.H<M>, week: WeekView, href: string) => {
  const columns = Arr.map(week.days, ({ day, today, sessions }) => {
    const sum = (state: 'done' | 'planned') =>
      Arr.reduce(
        Arr.filter(sessions, (session) => session.state === state),
        0,
        (total, session) => total + (session.minutes ?? 0)
      )
    return { day, today, done: sum('done'), planned: sum('planned') }
  })
  const top = Math.max(60, ...Arr.map(columns, ({ done, planned }) => done + planned))
  const total = week.done_min + week.planned_min
  return Card(h, { place: 'sport', icon: 'activity', title: 'Ta semaine', href }, [
    h.p
      .class('hero')
      .children(
        minutesSaid(week.done_min),
        h.small(week.planned_min > 0 ? `sur ${minutesSaid(total)}` : 'de sport')
      ),
    h.ol.class('week-bars').children(
      Arr.map(columns, ({ day, today, done, planned }) =>
        h.li
          .key(day)
          .class(today && 'today')
          .children(
            h.span
              .class('week-bar')
              .children(
                planned > 0 && h.i.class('planned').style({ height: `${(planned / top) * 100}%` }),
                done > 0 && h.i.style({ height: `${(done / top) * 100}%` })
              ),
            h.span.attr('aria-hidden', 'true').children(dayLetter(day)),
            h.span
              .class('sr-only')
              .children(
                `${dayLabel(day)} : ${minutesSaid(done)} faites${planned > 0 ? `, ${minutesSaid(planned)} prévues` : ''}`
              )
          )
      )
    ),
  ])
}

const VERDICT: Record<NonNullable<DayGoal['verdict']>, string> = {
  keep: 'tient',
  adapt: 'à adapter',
  change: 'à changer',
}

// Too early for a verdict: what was done of what was due
const sofarOf = (goal: DayGoal) => (goal.due === 0 ? 'nouveau' : `${goal.done} sur ${goal.due}`)

// The race in so many days, the goals and how their method holds
export const AheadCard = <M>(
  h: Html.H<M>,
  view: Pick<DayView, 'race' | 'goals'>,
  features: ReadonlyArray<Feature>
) => {
  const { race, goals } = view
  return Card(
    h,
    {
      place: 'ahead',
      icon: 'compass',
      title: 'Le cap',
      href: features.includes('goals') ? AppRoute.Goals.href() : AppRoute.Races.href(),
    },
    [
      race !== null &&
        h.a
          .class('ahead-race')
          .attr('href', AppRoute.Race.href({ params: { slug: race.slug } }))
          .children(
            h.span
              .class('hero')
              .children(fmt(race.days), h.small(race.days === 1 ? 'jour' : 'jours')),
            h.span
              .class('note')
              .children(
                `${race.name}, ${fmt(race.km, 1)} km le ${shortDay(race.date)}${race.predicted_s === null ? '' : `, prédit en ${hours(race.predicted_s)}`}`
              )
          ),
      goals.length > 0 &&
        h.ul
          .class('ahead-goals')
          .children(
            Arr.map(Arr.take(goals, 3), (goal) =>
              h.li
                .key(goal.id)
                .children(
                  h.span(goal.title),
                  h.span
                    .class('tag', goal.verdict !== null && goal.verdict !== 'keep' && 'wait')
                    .children(goal.verdict === null ? sofarOf(goal) : VERDICT[goal.verdict])
                )
            )
          ),
      goals.length > 3 && h.p.class('note').children(`et ${plural(goals.length - 3, 'autre')}`),
    ]
  )
}

// The four, for those the day has
export const DayCards = <M>(h: Html.H<M>, view: DayView, features: ReadonlyArray<Feature>) =>
  h.section
    .class('day-cards')
    .attr('aria-label', 'Où tu en es')
    .children(
      view.energy !== null && EnergyCard(h, view.energy, AppRoute.Food.href()),
      view.night !== null && NightCard(h, view.night),
      WeekCard(h, view.week, AppRoute.Week.href()),
      (view.race !== null || view.goals.length > 0) && AheadCard(h, view, features)
    )
