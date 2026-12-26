import { Array as Arr, Number as Num, pipe } from 'effect'
import type { Html } from 'effect/ui/html'

import type { BloodMarker, BloodRow } from '../../blood/analysis.ts'
import { G158 } from '../../blood/markers.ts'
import { fmt, percentSaid, shortDate, withYear } from '../../format.ts'
import { Icon } from '../kit/icons.ts'

import { PLAIN, rangeOf, standing } from './words.ts'

// A test's rows on /bilans, as the rules read them: each value in plain words before the lab's term,
// on a bar of the lab's range with its mark, said in words; its change since the last test against
// the marker's normal variation; what can distort it, with its source, said when it is why the
// value is to look at and folded otherwise; why its urgency could not be checked. The words say
// what the rules found, never a disease.

// A value as the lab printed it: « < 4 mg/L »
const printed = ({ qualifier, value, unit }: BloodMarker) =>
  `${qualifier === null ? '' : `${qualifier}\u00A0`}${fmt(value, 3)}${unit === '' ? '' : `\u00A0${unit}`}`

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

// The range and the value on the row's bar, in %: two bounds take the middle three fifths, one
// bound alone the side it guards from 0; the value stays on the bar. None for a value without a
// level: « < 5 » against 3 to 20 has no place on it. `low` and `high`: where each bound printed
// sits, for its figure under the bar
const scaleOf = ({ marker: { low, high, value }, level }: BloodRow) => {
  if (level.range === 'none') {
    return null
  }
  const at = (from: number, to: number) =>
    Num.clamp((100 * (value - from)) / (to - from), { minimum: 2, maximum: 98 })
  if (low !== null && high !== null && high > low) {
    const margin = (high - low) / 3
    return { left: 20, width: 60, mark: at(low - margin, high + margin), low: 20, high: 80 }
  }
  if (high !== null && high > 0) {
    return { left: 0, width: 60, mark: at(0, high / 0.6), low: null, high: 60 }
  }
  return low !== null && low > 0
    ? { left: 40, width: 60, mark: at(0, low / 0.4), low: 40, high: null }
    : null
}

const Source = <M>(h: Html.H<M>, href: string) =>
  h.a.attrs({ href, target: '_blank', rel: 'noreferrer' }).children('source')

const Note = <M>(h: Html.H<M>, note: BloodRow['notes'][number], index: number) =>
  h.p.key(String(index)).class('note').children(`${note.text} `, Source(h, note.source))

// The bar: the lab's range on a track, the value's mark on it, the bounds' figures under it
const Scale = <M>(h: Html.H<M>, row: BloodRow, out: boolean) => {
  const scale = scaleOf(row)
  if (scale === null) {
    return false
  }
  const Bound = (at: number | null, value: number | null) =>
    at !== null &&
    value !== null &&
    h.span
      .class('blood-bound')
      .style({ left: `${at}%` })
      .children(fmt(value, 3))
  return h.div
    .class('blood-scale')
    .attr('aria-hidden', 'true')
    .children(
      h.span.class('blood-track'),
      h.span.class('blood-range').style({ left: `${scale.left}%`, width: `${scale.width}%` }),
      h.span.class('blood-mark', out && 'out').style({ left: `${scale.mark}%` }),
      Bound(scale.low, row.marker.low),
      Bound(scale.high, row.marker.high)
    )
}

const Row = <M>(h: Html.H<M>, row: BloodRow, today: string, index: number) => {
  const { range } = row.level
  const out = range === 'low' || range === 'high'
  const where = standing(row)
  const norm = rangeOf(row.marker)
  const change = changeSaid(row.change, today)
  const unchecked = uncheckedSaid(row)
  const plain = row.marker.marker === null ? null : PLAIN[row.marker.marker]
  // What puts a value in « À regarder » is said; the rest is folded under it
  const said = Arr.filter(row.notes, (note) => note.look)
  const folded = Arr.filter(row.notes, (note) => !note.look)
  return h.li
    .key(String(index))
    .class('blood-row')
    .children(
      h.div
        .class('blood-row-head')
        .children(
          h.div
            .class('line-main')
            .children(
              h.span.class('blood-name').children(plain ?? row.label),
              plain !== null && h.small(row.label)
            ),
          h.strong.class('blood-value').children(printed(row.marker))
        ),
      Scale(h, row, out),
      h.p
        .class('blood-said')
        .children(
          h.span.class('status', where.kind).children(where.words),
          norm !== null && h.span(`norme ${norm}`)
        ),
      change !== null &&
        h.p
          .class('blood-change')
          .children(
            row.change !== null &&
              row.change !== 'unit' &&
              Icon(h, row.change.percent < 0 ? 'trending-down' : 'trending-up', 16),
            change
          ),
      unchecked !== null && h.p.class('note').children(unchecked),
      Arr.map(said, (note, at) => Note(h, note, at)),
      folded.length > 0 &&
        h.details.class('blood-why').children(
          h.summary(`À savoir (${folded.length})`),
          Arr.map(folded, (note, at) => Note(h, note, at))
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

// The rows within the range, a family a fold, in the catalogue's order the rows already have
export const ByGroup = <M>(h: Html.H<M>, rows: ReadonlyArray<BloodRow>, today: string) =>
  Arr.map(Arr.dedupe(Arr.map(rows, (row) => row.group)), (group) => {
    const members = Arr.filter(rows, (row) => row.group === group)
    return h.details
      .key(group)
      .class('blood-family')
      .children(
        h.summary(
          h.span.class('blood-family-name').children(group),
          h.span
            .class('blood-family-count')
            .children(members.length === 1 ? '1 valeur' : `${members.length} valeurs`)
        ),
        RowList(h, group, members, today)
      )
  })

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
