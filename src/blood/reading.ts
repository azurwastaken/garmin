import { Array as Arr, Number as Num, Schema, String as Str } from 'effect'

import type { Files } from '../assistant/attachment.ts'
import type { Question } from '../assistant/claude-code.ts'
import { StatusDay } from '../morning/status.ts'

import { BloodMarkerJson, ReadingJson } from './analysis.ts'
import type { BloodRow, BloodTestView } from './analysis.ts'
import { MARKER_KEYS, MARKERS } from './markers.ts'

// The two blood questions to Claude, without I/O: a lab's report copied line by line for the user
// to check, and a test explained from what the app's rules worked out. Claude reads and explains;
// the levels, the changes and the notes are the app's.

const ReportAnswerJson = Schema.Struct({
  day: Schema.NullOr(StatusDay).annotate({ description: 'The day the blood was drawn' }),
  markers: Schema.Array(BloodMarkerJson).check(Schema.isMaxLength(150)),
  // The lines whose result is not a number
  unread: Schema.Array(Schema.String.check(Schema.isMaxLength(120))).check(Schema.isMaxLength(50)),
})
export type ReportAnswer = typeof ReportAnswerJson.Type

// Each marker the app knows: its key, its French name and its unit
export const CATALOGUE = Arr.join(
  Arr.map(MARKER_KEYS, (key) => `${key} = ${MARKERS[key].label} (${MARKERS[key].unit})`),
  ', '
)

const REPORT = `You copy the results of one blood test report (a lab's PDF, or photos of it), line by line, for the person to check before anything is kept.
- day: the day the blood was drawn (« prélevé le », « date de prélèvement »), YYYY-MM-DD; null when it is not printed.
- markers: each analysis whose result is a number, as printed: name; value (a number); qualifier "<" or ">" when the result is printed after one, else null; unit as printed, empty when there is none; low and high, the reference range printed for it, null for a bound that is not printed (« < 5 » as a range is high 5 and low null).
- marker: the catalogue key of the analysis, null when it is none of them or when you are not sure. A white cell count in % (neutrophils 55 %) is null; its count in G/L or /mm³ takes the key.
- Only the current result: when the report also prints earlier results (« antériorités »), copy today's column alone.
- unread: the names of the lines whose result is not a number (« négatif », a comment), each once.
Catalogue: ${CATALOGUE}.`

export const reportQuestion = (files: Files): Question<ReportAnswer> => ({
  instructions: REPORT,
  text: 'Le compte rendu de ma prise de sang.',
  files,
  answer: ReportAnswerJson,
})

const ReadingAnswerJson = Schema.Struct({
  summary: ReadingJson.fields.summary,
  points: ReadingJson.fields.points,
  questions: ReadingJson.fields.questions,
})
export type ReadingAnswer = typeof ReadingAnswerJson.Type

const EXPLAIN = `You explain one person's blood test to them, in French, with « tu », in short plain sentences. Each line gives a value with the bounds its lab printed, its level, its change since the test before (and whether it is more than the marker's normal variation) and what can distort it: the app worked them out by its own rules, rely on them and never recompute them.
- summary: two to four sentences, what stands out first; a value marked urgent comes first of all, with the advice to call the doctor.
- points: one for each thing worth understanding (what a value means, what a note changes to it), a short title and a paragraph.
- questions: what to ask the doctor, at most eight.
Never a diagnosis: name no disease and no condition. Never say a value is fine when its line does not say it is in the bounds; a value without a level, or whose urgency could not be checked, is not known to be fine: say so.`

const LEVELS: Record<BloodRow['level']['range'], string> = {
  low: 'sous les bornes',
  high: 'au-dessus des bornes',
  normal: 'dans les bornes',
  none: 'sans niveau',
}

const UNCHECKED = {
  unit: 'unité inconnue',
  upper: 'borne haute non imprimée',
  qualifier: 'valeur donnée avec < ou >',
}

const number = (value: number) => String(Num.round(value, 1))

const boundsOf = ({ low, high }: BloodRow['marker']) => {
  if (low !== null && high !== null) {
    return `bornes ${low} à ${high}`
  }
  if (low !== null) {
    return `borne basse ${low}`
  }
  return high === null ? 'pas de bornes imprimées' : `borne haute ${high}`
}

const urgentOf = ({ urgent }: BloodRow['level']) => {
  if (urgent.kind === 'low' || urgent.kind === 'high') {
    return 'URGENT : à ce niveau un labo appelle le médecin'
  }
  return urgent.kind === 'unchecked' ? `urgence non vérifiée (${UNCHECKED[urgent.why]})` : null
}

const changeSaid = (change: BloodRow['change']) => {
  if (change === null) {
    return null
  }
  if (change === 'unit') {
    return 'unité différente du bilan d’avant, pas de comparaison'
  }
  const moved = `${change.percent > 0 ? '+' : ''}${number(change.percent)} % depuis le ${change.since}`
  if (change.verdict === 'unknown') {
    return `${moved}, variation normale inconnue`
  }
  const than = change.verdict === 'real' ? 'plus que' : 'dans'
  return `${moved}, ${than} la variation normale (${number(change.limit)} %)`
}

// A line as it leaves: its value and what the rules said of it, nothing else
const rowSaid = (row: BloodRow) => {
  const { marker } = row
  const value = `${marker.qualifier ?? ''}${marker.value} ${marker.unit}`
  const parts = [
    `${row.label} : ${Str.trim(value)}`,
    boundsOf(marker),
    LEVELS[row.level.range],
    urgentOf(row.level),
    changeSaid(row.change),
    ...Arr.map(row.notes, (found) => `à savoir : ${found.text}`),
  ]
  return `- ${Arr.join(
    Arr.filter(parts, (part) => part !== null),
    ' ; '
  )}`
}

// The values, their bounds and days, their levels, the changes and the notes: what the page says
// leaves. No name, no file
export const explainQuestion = (
  asked: Pick<BloodTestView, 'day' | 'rows'>
): Question<ReadingAnswer> => ({
  instructions: EXPLAIN,
  text: Arr.join([`Prise de sang du ${asked.day}.`, ...Arr.map(asked.rows, rowSaid)], '\n'),
  files: [],
  answer: ReadingAnswerJson,
})
