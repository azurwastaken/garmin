import { Array as Arr, Option, Order, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { PARTS } from '../../nutrition/measure.ts'
import type { Entry, MeasurementsView } from '../../nutrition/measure.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { changeWords, cm, NONE_YET, NOT_LOADED, PART_NAMES } from '../nutrition/measure-words.ts'
import { dateSaid } from '../nutrition/words.ts'
import { GetMeasurements } from '../queries/get-measurements.ts'
import { AppRoute } from '../routes.ts'
import { Done, PageHead, PlateLink, PlateRow } from '../sub-page.ts'

// The body's measurements: the last sheet, each part against the time before it was taken. Noting one and
// erasing one lead here, which says it. The nutrition part's (see features.ts).

const TITLE = 'Mensurations'

// What was just done of a day's sheet; null: nothing, or its address does not say which
const doneWords = (
  { said, day }: ReturnType<typeof AppRoute.Measurements>['search'],
  today: string
) => {
  if (said === 'saved') {
    return 'Mesures enregistrées.'
  }
  if (said === undefined || day === undefined) {
    return null
  }
  const date = dateSaid(day, today)
  return said === 'erased' ? `Mesures du ${date} effacées.` : `Mesure du ${date} effacée.`
}

// The last sheet: the day it is compared with, the latest of its parts', then a line a part, which names
// its own when it is another
const sheetWords = ({ parts, today }: MeasurementsView, sheet: Entry) => {
  const taken = Arr.filter(parts, ({ latest }) => latest.day === sheet.day)
  const against = Arr.match(
    Arr.flatMap(taken, ({ before }) => (before === null ? [] : [before.day])),
    { onEmpty: () => null, onNonEmpty: Arr.max(Order.String) }
  )
  return {
    lead: `${dateSaid(sheet.day, today)} · ${against === null ? 'En cm' : `Écart avec le ${dateSaid(against, today)} en cm`}`,
    lineOf: (part: (typeof PARTS)[number]) =>
      Option.match(
        Arr.findFirst(taken, (one) => one.part === part),
        {
          onNone: () => 'Aucune mesure',
          onSome: ({ latest, before }) => {
            if (before === null) {
              return cm(latest.cm)
            }
            const since = before.day === against ? '' : ` depuis le ${dateSaid(before.day, today)}`
            return `${cm(latest.cm)} · ${changeWords(before.change_cm)}${since}`
          },
        }
      ),
  }
}

const Title = <M>(h: Html.H<M>, words: string) =>
  h.div.class('plate-title').children(h.h2(words), Icon(h, 'ruler', 22))

const ToForm = <M>(h: Html.H<M>, icon: IconName, words: string) =>
  h.div.class('plate-actions').children(
    h.a
      .class('cta small')
      .attr('href', AppRoute.MeasureForm.href())
      .children(Icon(h, icon, 18), words)
  )

const Marks = <M>(h: Html.H<M>) =>
  h.section
    .key('marks')
    .class('card plate-ways')
    .children(
      h.h2('Repères'),
      h.p
        .class('dose-text')
        .children('En centimètres, une saisie par jour. Chaque côté est suivi séparément.'),
      PlateLink(h, {
        href: AppRoute.Nutrition.href(),
        icon: 'arrow-left',
        words: 'Retour au poids',
      })
    )

export const MeasurementsPage = Html.component({
  name: 'MeasurementsPage',
  props: Schema.Struct({ route: AppRoute.subset(['Measurements']) }),
  // Come back to, what was just done is said no more
  model: Schema.Struct({ isBack: Schema.Boolean }),
  message: Schema.Never,
  queries: { measurements: { query: GetMeasurements, args: () => ({}) } },
  restore: () => ({ isBack: true }),
}).make({
  init: () => ({ isBack: false }),
  update: ($) => $.model,
  head: () => [Head.title(TITLE)],
  view: (h, { isBack }) =>
    h.main.children(
      Option.isNone(AsyncResult.value(h.queries.measurements)) && TitleAlone(h, TITLE),
      lastRead(h, h.queries.measurements, NOT_LOADED, (view) => {
        const done = isBack ? null : doneWords(h.props.route.search, view.today)
        const [last] = view.days
        const words = last === undefined ? null : sheetWords(view, last)
        return [
          PageHead(h, TITLE, words === null ? NONE_YET : words.lead),
          done !== null && Done(h, done),
          h.div
            .key('sheet')
            .class('with-pane plate')
            .children(
              h.section.class('card plate-ways').children(
                words === null
                  ? [
                      Title(h, 'Première saisie'),
                      h.p.class('note').children('Tu peux commencer par une seule mesure.'),
                      ToForm(h, 'plus', 'Noter des mesures'),
                    ]
                  : [
                      Title(h, 'Tes mesures'),
                      h.ul.class('plate-rows').children(
                        Arr.map(PARTS, (part) =>
                          PlateRow(h, {
                            href: AppRoute.Measurement.href({ params: { part } }),
                            name: PART_NAMES[part],
                            words: words.lineOf(part),
                          })
                        )
                      ),
                      ToForm(h, 'pencil', 'Noter ou corriger des mesures'),
                    ]
              ),
              Marks(h)
            ),
        ]
      })
    ),
})
