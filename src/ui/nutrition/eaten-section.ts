import { Array as Arr } from 'effect'
import type { Html } from 'effect/ui/html'

import { dayLabel, fmt, longDay, unbroken, withYear } from '../../format.ts'
import { EATEN_DAYS } from '../../nutrition/eaten.ts'
import type { EatenDay } from '../../nutrition/eaten.ts'

// What was eaten: the week of the food diary (/repas). Nothing logged is a dash, never a zero: it
// is not nothing eaten; a total one of the foods does not give is at least what it shows.

// A cell of the week: ≥ 62 g when a food of the day does not give it, on one line
const cellOf = (day: EatenDay, nutrient: EatenDay['partial'][number], unit: string) => {
  if (!day.logged) {
    return '–'
  }
  return `${day.partial.includes(nutrient) ? '≥\u00A0' : ''}${fmt(day[nutrient])}${unit}`
}

// The EATEN_DAYS days up to `day`, the latest first: each day's kcal as a bar against the week's
// most, then the macros day by day, folded
export const WeekCard = <M>(
  h: Html.H<M>,
  {
    days,
    day,
    today,
  }: { readonly days: ReadonlyArray<EatenDay>; readonly day: string; readonly today: string }
) => {
  const latest = Arr.reverse(days)
  const most = Math.max(1, ...Arr.map(days, (eaten) => eaten.kcal))
  return h.section.class('card').children(
    h.h2(
      day === today
        ? `Les ${EATEN_DAYS} derniers jours`
        : unbroken(`Les ${EATEN_DAYS} jours jusqu’au ${withYear(longDay, day, today)}`)
    ),
    h.ul.class('food-week-days').children(
      Arr.map(latest, (eaten) =>
        h.li
          .key(eaten.day)
          .class(!eaten.logged && 'muted')
          .children(
            h.span(withYear(dayLabel, eaten.day, today)),
            h.span
              .class('bar')
              .attr('aria-hidden', 'true')
              .children(h.i.style({ '--share': `${(100 * eaten.kcal) / most}%` })),
            h.span
              .class('num')
              .children(`${cellOf(eaten, 'kcal', '')}${eaten.logged ? ' kcal' : ''}`)
          )
      )
    ),
    h.details.class('table-view').children(
      h.summary('Les macros, jour par jour'),
      h.div.class('table-wrap').children(
        h.table(
          h.thead(
            h.tr(
              h.th('Jour'),
              Arr.map(['Protéines', 'Glucides', 'Lipides'], (title) =>
                h.th.class('num').children(title)
              )
            )
          ),
          h.tbody(
            Arr.map(latest, (eaten) =>
              h.tr.key(eaten.day).children(
                h.td(withYear(dayLabel, eaten.day, today)),
                Arr.map(['protein_g', 'carb_g', 'fat_g'] as const, (nutrient) =>
                  h.td.class('num').children(cellOf(eaten, nutrient, '\u00A0g'))
                )
              )
            )
          )
        )
      )
    )
  )
}
