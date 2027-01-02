import { Array as Arr, Number as Num, Result, Schema } from 'effect'

// The files a question to Claude carries, without I/O, for the page and the server alike: their
// bytes are base64 on the wire.

// A photo made small by the page, which leaves out what the phone wrote in it (the place)
export const PhotoJson = Schema.Struct({
  media_type: Schema.Literal('image/jpeg'),
  bytes: Schema.Uint8ArrayFromBase64,
})
export type Photo = typeof PhotoJson.Type

const PdfJson = Schema.Struct({
  media_type: Schema.Literal('application/pdf'),
  bytes: Schema.Uint8ArrayFromBase64,
})
export const AttachmentJson = Schema.Union([PhotoJson, PdfJson])
export type Attachment = typeof AttachmentJson.Type

// Claude Code reads a report of 12 MB right, and drops one of 19.5 MB without a word
const MAX_FILES = 6
export const MAX_BYTES = 10_000_000

const refusalOf = (files: ReadonlyArray<Attachment>) => {
  if (files.length > MAX_FILES) {
    return `${MAX_FILES} fichiers au plus.`
  }
  const bytes = Num.sumAll(Arr.map(files, (file) => file.bytes.length))
  return bytes > MAX_BYTES
    ? `${MAX_BYTES / 1_000_000} Mo au plus, tous les fichiers ensemble.`
    : undefined
}

export const FilesJson = Schema.NonEmptyArray(AttachmentJson).check(Schema.makeFilter(refusalOf))
export type Files = typeof FilesJson.Type

// The files as chosen, refused before anything is sent
export const filesChosen = (files: ReadonlyArray<Attachment>): Result.Result<Files, string> => {
  if (!Arr.isReadonlyArrayNonEmpty(files)) {
    return Result.fail('Choisis un fichier.')
  }
  const refusal = refusalOf(files)
  return refusal === undefined ? Result.succeed(files) : Result.fail(refusal)
}
