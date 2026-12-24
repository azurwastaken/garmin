import { Array as Arr, Number as Num, pipe } from 'effect'
import type { Html } from 'effect/ui/html'

import type { BloodMarker, BloodRow } from '../../blood/analysis.ts'
import { G158 } from '../../blood/markers.ts'
import { fmt, shortDate, withYear } from '../../format.ts'

// A test's rows on /bilans, as the rules read them: each value on the lab's range, its change since
// the last test against the marker's normal variation, what can distort it with its source, and
// why its urgency could not be checked. The words say what the rules found, never a disease.

// A value as the lab printed it: « < 4 mg/L »
export const printed = ({ qualifier, value, unit }: BloodMarker) =>
  `${qualifier === null ? '' : `${qualifier}\u00A0`}${fmt(value, 3)}${unit === '' ? '' : `\u00A0${unit}`}`

const boundsSaid = ({ low, high }: BloodMarker) => {
  if (low !== null && high !== null) {
    return `Bornes ${fmt(low, 3)} à ${fmt(high, 3)}.`
  }
  if (low !== null) {
    return `Borne basse ${fmt(low, 3)}.`
  }
  return high === null ? 'Pas de bornes imprimées.' : `Borne haute ${fmt(high, 3)}.`
}

// −48 %, +3,5 %: a small change keeps its tenth
const percentSaid = (percent: number, signed: boolean) => {
  const size = Math.abs(percent)
  const sign = percent < 0 ? '−' : '+'
  return `${signed ? sign : ''}${fmt(size, size < 10 ? 1 : 0)}\u00A0%`
}

const changeSaid = (change: BloodRow['change'], today: string) => {
  if (change === null) {
    return null
  }
  if (change === 'unit') {
    return 'Unité différente de la dernière fois, pas de comparaison.'
  }
  const moved = `${percentSaid(change.percent, true)} depuis le ${withYear(shortDate, change.since, today)}`
  if (change.verdict === 'unknown') {
    return `${moved}.`
  }
  const than = change.verdict === 'real' ? 'plus que' : 'dans'
  return `${moved}, ${than} la variation normale (${percentSaid(change.limit, false)}).`
}

const uncheckedSaid = ({ level, marker }: BloodRow) => {
  if (level.urgent.kind !== 'unchecked') {
    return null
  }
  if (level.urgent.why === 'unit') {
    return 'Urgence non vérifiée : unité non reconnue.'
  }
  return level.urgent.why === 'upper'
    ? 'Urgence non vérifiée : le labo n’a pas imprimé sa borne haute.'
    : `Urgence non vérifiée : le labo donne « ${printed(marker)} », pas le chiffre exact.`
}

const RANGE_SAID = { low: 'Trop bas', high: 'Trop haut' }

// The range and the value on the row's hairline, in %: two bounds take the middle three fifths,
// one bound alone the side it guards from 0; the value stays on the line
const scaleOf = ({ low, high, value }: BloodMarker) => {
  const at = (from: number, to: number) =>
    Num.clamp((100 * (value - from)) / (to - from), { minimum: 2, maximum: 98 })
  if (low !== null && high !== null && high > low) {
    const margin = (high - low) / 3
    return { left: 20, width: 60, mark: at(low - margin, high + margin) }
  }
  if (high !== null && high > 0) {
    return { left: 0, width: 60, mark: at(0, high / 0.6) }
  }
  return low !== null && low > 0 ? { left: 40, width: 60, mark: at(0, low / 0.4) } : null
}

const Source = <M>(h: Html.H<M>, href: string) =>
  h.a.attrs({ href, target: '_blank', rel: 'noreferrer' }).children('source →')

const Row = <M>(h: Html.H<M>, row: BloodRow, today: string, index: number) => {
  const scale = scaleOf(row.marker)
  const { range } = row.level
  const out = range === 'low' || range === 'high'
  const unchecked = uncheckedSaid(row)
  const said = Arr.join(
    Arr.filter([boundsSaid(row.marker), changeSaid(row.change, today)], (part) => part !== null),
    ' '
  )
  return h.li.key(String(index)).children(
    h.span.class('line-main').children(row.label),
    h.strong(printed(row.marker)),
    scale !== null &&
      h.div
        .class('blood-scale')
        .attr('aria-hidden', 'true')
        .children(
          h.span.class('blood-range').style({ left: `${scale.left}%`, width: `${scale.width}%` }),
          h.span.class('blood-mark', out && 'out').style({ left: `${scale.mark}%` })
        ),
    h.p
      .class('blood-said')
      .children(out && h.span.class('status bad').children(RANGE_SAID[range]), h.span(said)),
    unchecked !== null && h.p.class('note').children(unchecked),
    Arr.map(row.notes, (note) =>
      h.p.class('note').children(`${note.text} `, Source(h, note.source))
    )
  )
}

export const RowList = <M>(
  h: Html.H<M>,
  label: string,
  rows: ReadonlyArray<BloodRow>,
  today: string
) =>
  h.ul
    .class('lines blood-list')
    .attr('aria-label', label)
    .children(Arr.map(rows, (row, index) => Row(h, row, today, index)))

// The rows within the bounds, by group, in the catalogue's order the rows already have
export const ByGroup = <M>(h: Html.H<M>, rows: ReadonlyArray<BloodRow>, today: string) =>
  Arr.flatMap(Arr.dedupe(Arr.map(rows, (row) => row.group)), (group) => [
    h.h3.key(group).children(group),
    RowList(
      h,
      group,
      Arr.filter(rows, (row) => row.group === group),
      today
    ),
  ])

const isUrgent = (row: BloodRow) =>
  row.level.urgent.kind === 'low' || row.level.urgent.kind === 'high'

// One alert per value a lab would telephone a doctor for, before anything else
export const Alerts = <M>(
  h: Html.H<M>,
  test: { readonly day: string; readonly rows: ReadonlyArray<BloodRow> },
  today: string
) =>
  Arr.map(Arr.filter(test.rows, isUrgent), (row, index) =>
    h.p
      .key(String(index))
      .class('blood-alert')
      .attr('role', 'alert')
      .children(
        h.strong(`${row.label} ${printed(row.marker)} le ${withYear(shortDate, test.day, today)}.`),
        ' À ce niveau, un labo britannique téléphone au médecin. Si le tien ne t’en a pas parlé, appelle-le, le 15 si tu te sens mal. ',
        Source(h, G158)
      )
  )

// The rows of each place, in the order the view gives them
export const placed = (rows: ReadonlyArray<BloodRow>) =>
  pipe(
    rows,
    Arr.groupBy((row) => row.place),
    ({ look = [], fine = [], unranked = [] }) => ({ look, fine, unranked })
  )
