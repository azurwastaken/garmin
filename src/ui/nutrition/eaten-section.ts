import { Array as Arr } from 'effect'
import type { Html } from 'effect/ui/html'

import { dayLabel, fmt, longDay, withYear } from '../../format.ts'
import { EATEN_DAYS } from '../../nutrition/eaten.ts'
import type { EatenDay } from '../../nutrition/eaten.ts'
import { AppRoute } from '../routes.ts'

// What was eaten: the week of the food diary (/repas), and on /nutrition the way there. Nothing
// logged is a dash, never a zero: it is not nothing eaten; a total one of the foods does not give is
// at least what it shows.

// A cell of the week: ≥ 62 g when a food of the day does not give it, on one line
const cellOf = (day: EatenDay, nutrient: EatenDay['partial'][number], unit: string) => {
  if (!day.logged) {
    return '–'
  }
  return `${day.partial.includes(nutrient) ? '≥\u00A0' : ''}${fmt(day[nutrient])}${unit}`
}

// The EATEN_DAYS days up to `day`, the latest first
export const WeekCard = <M>(
  h: Html.H<M>,
  {
    days,
    day,
    today,
  }: { readonly days: ReadonlyArray<EatenDay>; readonly day: string; readonly today: string }
) =>
  h.section.class('card').children(
    h.h2(
      day === today
        ? `Les ${EATEN_DAYS} derniers jours`
        : `Les ${EATEN_DAYS} jours jusqu’au ${withYear(longDay, day, today)}`
    ),
    h.div.class('table-wrap').children(
      h.table(
        h.thead(
          h.tr(
            h.th('Jour'),
            Arr.map(['kcal', 'Protéines', 'Glucides', 'Lipides'], (title) =>
              h.th.class('num').children(title)
            )
          )
        ),
        h.tbody(
          Arr.map(Arr.reverse(days), (eaten) =>
            h.tr.key(eaten.day).children(
              h.td(withYear(dayLabel, eaten.day, today)),
              h.td.class('num').children(cellOf(eaten, 'kcal', '')),
              Arr.map(['protein_g', 'carb_g', 'fat_g'] as const, (nutrient) =>
                h.td.class('num').children(cellOf(eaten, nutrient, '\u00A0g'))
              )
            )
          )
        )
      )
    ),
    h.p.class('note muted').children('Un jour sans rien de noté (–) n’est pas un jour sans manger.')
  )

// The food diary is on its own page
export const EatenSection = <M>(h: Html.H<M>) =>
  h.section(
    h.h2('Mangé'),
    h.p
      .class('note')
      .children(
        'Ce que tu manges, par photo, par phrase ou depuis Yazio, est dans ',
        h.a.attr('href', AppRoute.Food.href()).children('Repas'),
        ' : la journée face à la cible, et la semaine.'
      )
  )
