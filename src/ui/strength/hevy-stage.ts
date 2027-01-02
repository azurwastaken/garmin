import { Array as Arr, Option, Record as Rec, Result, Schema, pipe } from 'effect'
import { UiSchema } from 'effect/ui'

import { Json } from '../../api/rpcs.ts'
import { plural } from '../../format.ts'
import type { HevyPreview } from '../../strength/import-hevy.ts'
import { ChosenJson } from '../../strength/log.ts'
import type { Chosen } from '../../strength/log.ts'

// An import of Hevy's sessions, from its file to what was added, without I/O: what the page shows of it,
// and what is said of the names nobody can tell. The file's text stays in the page's memory: a page left
// starts again.

export const FileJson = Schema.Struct({ name: Schema.String, text: Schema.String })
const PreviewJson = Json<HevyPreview>()

export const HevyStage = UiSchema.TaggedEnum({
  Choosing: {
    file: Schema.NullOr(FileJson),
    // at: the field, for what is seen here; the file, for what the server read of it; the server, when no
    // answer came: the file is kept then
    refused: Schema.NullOr(
      Schema.Struct({ at: Schema.Literals(['field', 'file', 'server']), words: Schema.String })
    ),
  },
  Reading: { file: FileJson },
  Read: {
    file: FileJson,
    preview: PreviewJson,
    chosen: ChosenJson,
    // The names whose exercise went meanwhile, to be said again
    lost: Schema.Array(Schema.String),
    // Why the import did not go through, as far as anyone knows
    refused: Schema.NullOr(Schema.String),
  },
  Adding: { file: FileJson, preview: PreviewJson, chosen: ChosenJson },
  Added: { added: Schema.Int, noted: Schema.Int },
})
type Stage = typeof HevyStage.Type
export type Read = Extract<Stage, { readonly _tag: 'Read' }>
export type Previewed = Read | Extract<Stage, { readonly _tag: 'Adding' }>

// --- The names, each to an exercise or kept

// The most done, shown one by one and never kept unseen
export const ASKED = 10
// « Garder ce nom » in a list: no exercise has this id
export const KEEP = 'keep-name'

export const isAnswered = ({ preview, chosen }: Previewed) =>
  Arr.every(preview.unsure, ({ name }) => Rec.has(chosen, name))

export interface Link {
  readonly name: string
  readonly among: HevyPreview['unsure'][number]['among']
  // What its list is on: an exercise's id, KEEP, '' for nothing said
  readonly value: string
  // Whether nothing said is among its choices
  readonly open: boolean
}

// Each name's list on what was just picked, else on what was chosen before. Else nothing is said of one whose
// exercise went; the most done are on the exercise proposed, the others keep their name
export const linksOf = (
  { preview, chosen, lost }: Pick<Read, 'preview' | 'chosen' | 'lost'>,
  picked: Readonly<Record<string, string>>
): ReadonlyArray<Link> =>
  Arr.map(preview.unsure, ({ name, guess, among }, index) => {
    const isLost = Arr.contains(lost, name)
    const isAsked = index < ASKED
    const atFirst = isAsked ? (guess ?? '') : KEEP
    return {
      name,
      among,
      open: isAsked || isLost,
      value: pipe(
        Rec.get(picked, name),
        Option.orElse(() => Option.map(Rec.get(chosen, name), (id) => id ?? KEEP)),
        Option.getOrElse(() => (isLost ? '' : atFirst))
      ),
    }
  })

// What the lists say, whole; the first name left without an answer otherwise
export const chosenIn = (links: ReadonlyArray<Link>): Result.Result<Chosen, Link> =>
  Option.match(
    Arr.findFirst(links, ({ value }) => value === ''),
    {
      onNone: () =>
        Result.succeed(
          Rec.fromEntries(
            Arr.map(links, ({ name, value }) => [name, value === KEEP ? null : value] as const)
          )
        ),
      onSome: (link) => Result.fail(link),
    }
  )

// « 10 noms reliés · 86 noms conservés »
export const chosenWords = (chosen: Chosen) => {
  const said = (count: number, one: string) =>
    count === 0 ? [] : [`${plural(count, 'nom')} ${one}${count > 1 ? 's' : ''}`]
  const answers = Rec.values(chosen)
  const kept = Arr.countBy(answers, (id) => id === null)
  return Arr.join([...said(answers.length - kept, 'relié'), ...said(kept, 'conservé')], ' · ')
}

// --- The sessions left out

const without = (count: number, which: string) =>
  `${which} ne ${count > 1 ? 'contiennent' : 'contient'} aucune série à importer.`

// How many, by which name, and why where that name does not say it; null when none is
export const leftOut = ({ read, add, left: { unset, ahead } }: HevyPreview) => {
  const count = unset + ahead
  if (count === 0) {
    return null
  }
  if (add > 0 && ahead === 0) {
    return { label: 'Sans série à noter', count, why: [] }
  }
  return {
    label: 'Séances écartées',
    count,
    why:
      unset === read
        ? [without(unset, unset > 1 ? 'Ces séances' : 'Cette séance')]
        : [
            ...(unset > 0 ? [without(unset, plural(unset, 'séance'))] : []),
            ...(ahead > 0
              ? [`${plural(ahead, 'séance')} ${ahead > 1 ? 'ont' : 'a'} une date à venir.`]
              : []),
          ],
  }
}
