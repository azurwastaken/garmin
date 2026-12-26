import { Array as Arr, pipe } from 'effect'
import type { Html } from 'effect/ui/html'

import { INSIGHT_MIN_DAYS } from '../../api/periods.ts'
import { clock, fmt, fullDate, hours, shortDate, unbroken } from '../../format.ts'
import type {
  Measured,
  Plan,
  Regularity,
  SleepInsights,
  TaggedNight,
  Tags,
} from '../../sleep-insights.ts'
import type { SleepView } from '../../stats.ts'

import { MealCard } from './meal-card.ts'
import { regularityWords } from './words.ts'

// What the nights say, the sleep part's (see features.ts): on the sleep page, tonight (when to be
// asleep, the week's debt, why that hour) and the meal card; on /analyses, how regular the nights
// are and the nights a note tags

// Signed: a deficit, or a surplus after a minus sign
const signedHours = (seconds: number) => (seconds < 0 ? `−${hours(-seconds)}` : hours(seconds))

// Tonight's bedtime and the wake time it aims for, the week's debt, and why that hour folded
const TonightBody = <M>(h: Html.H<M>, plan: Plan, why: string) => {
  if (plan.kind === 'too-few') {
    return h.p.class('note muted').children(unbroken(plan.reason))
  }
  const { tonight, debt, window } = plan
  return [
    h.div
      .class('tonight-figure')
      .children(
        h.span(clock(tonight.bed_min), h.small('endormi')),
        h.span.class('tonight-arrow').attr('aria-hidden', 'true').children('→'),
        h.span(clock(tonight.wake_min), h.small('levé'))
      ),
    h.div
      .class('facts')
      .children(
        h.div(
          h.div.class('label').children('Dette, 7 dernières nuits'),
          h.div
            .class('value')
            .children(signedHours(debt.debt_s), h.small(`sur ${debt.nights} nuits`))
        ),
        h.div(
          h.div.class('label').children('Sommeil visé'),
          h.div.class('value').children(hours(debt.target_s))
        )
      ),
    h.details
      .class('tonight-why')
      .children(
        h.summary('Pourquoi cette heure'),
        h.p.class('note').children(unbroken(tonight.sentence)),
        h.p
          .class('note')
          .children(
            unbroken(
              `Ta fenêtre habituelle va de ${clock(window.bed_min)} à ${clock(window.wake_min)}. ${window.sentence}`
            )
          ),
        h.p.class('note muted').children(unbroken(why))
      ),
  ]
}

// Tonight, then the meal card; each keyed, as they come and go between the page's own
export const Insights = <M>(
  h: Html.H<M>,
  options: {
    readonly insights: SleepInsights
    // The period asked is shorter than what the analysis reads
    readonly floored: boolean
    readonly today: string
    readonly meals: SleepView['meals']
    // The food diary is on: what was eaten is noted in Repas, which has no hour; the card keeps the hours
    readonly diary: boolean
  }
) => {
  const { insights, floored, today, meals, diary } = options
  const why = `Lu sur les ${insights.nights} nuits mesurées depuis le ${shortDate(insights.from)}${floored ? `, ${INSIGHT_MIN_DAYS} jours au moins quelle que soit la période` : ''}. Des associations, pas des causes.`
  return [
    h.section
      .key('tonight')
      .class('card tonight')
      .children(h.h2('Ce soir'), TonightBody(h, insights.plan, why)),
    MealCard(h, { props: { plan: insights.plan, today, meals, diary } }),
  ]
}

const scoreWords = (score: Measured) =>
  score.kind === 'few' ? 'score –' : `score ${fmt(score.mean, 1)} ± ${fmt(score.ci95, 1)}`

// How regular the nights are, in two sentences, the weekend's shift, then each evening folded
export const RegularitySection = <M>(h: Html.H<M>, regularity: Regularity) => {
  return h.section
    .key('regularity')
    .class('card')
    .children(
      h.h2('Régularité'),
      h.p.children(unbroken(regularityWords(regularity))),
      h.details.children(
        h.summary('Soir par soir'),
        h.ul
          .class('lines')
          .attr('aria-label', 'Nuits par soir de la semaine')
          .children(
            Arr.map(regularity.weekdays, (row) =>
              h.li
                .key(String(row.evening))
                .children(
                  h.div
                    .class('line-main')
                    .children(
                      h.b(`Le ${row.label}`),
                      h.small(`${row.nights} nuits, ${scoreWords(row.score)}`)
                    ),
                  h.span
                    .class('line-side')
                    .children(row.bed_min === null ? '–' : clock(row.bed_min))
                )
            )
          )
      )
    )
}

const TAG_LABEL = { supplements: 'Compléments', alcohol: 'Alcool' } as const

// A tagged night's words: the supplements begun that day, then the note
const taggedText = (tagged: TaggedNight) =>
  pipe(
    [
      tagged.started.length > 0 ? `début de ${Arr.join(tagged.started, ', ')}` : null,
      tagged.source === 'journal' ? tagged.text : null,
    ],
    Arr.filter((part) => part !== null),
    Arr.join(', ')
  )

// The nights a note or a supplement's first day tags, each beside its night's figures
export const TaggedSection = <M>(h: Html.H<M>, tags: Tags) =>
  h.section
    .key('tagged')
    .class('card')
    .children(
      h.h2('Nuits notées'),
      tags.nights.length === 0
        ? h.p
            .class('note muted')
            .children(
              'Aucune note de compléments ou d’alcool, aucun complément commencé. Dis-le à Claude (« deux verres de vin hier soir »), et chaque note vient ici à côté de la nuit qui la suit.'
            )
        : h.ul
            .class('lines')
            .attr('aria-label', 'Nuits notées : journal et compléments')
            .children(
              Arr.map(tags.nights, (tagged) =>
                h.li.key(tagged.source === 'journal' ? tagged.time : tagged.day).children(
                  h.div.class('line-main').children(
                    h.b(
                      pipe(
                        tagged.tags,
                        Arr.map((tag) => TAG_LABEL[tag]),
                        Arr.join(', ')
                      )
                    ),
                    ` ${taggedText(tagged)}`,
                    h.small(`Nuit du ${fullDate(tagged.night)}`)
                  ),
                  h.span
                    .class('line-side')
                    .children(
                      `score ${fmt(tagged.sleep_score)}, HRV ${fmt(tagged.hrv)}, cœur ${fmt(tagged.resting_hr)}`
                    )
                )
              )
            ),
      h.p
        .class('note muted')
        .children('Une note compte pour la nuit qui la suit, celle qui finit le lendemain matin.')
    )
