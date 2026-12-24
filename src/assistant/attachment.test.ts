import { Array as Arr, Exit, Result, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import { AttachmentJson, filesChosen, FilesJson, PhotoJson } from './attachment.ts'
import type { Attachment } from './attachment.ts'

// The files a question carries: refused before anything leaves, as the page and the server read them

// The bytes 1, 2, 3 as the wire carries them
const WIRED = btoa('\u0001\u0002\u0003')

const photo = (bytes: number): Attachment => ({
  media_type: 'image/jpeg',
  bytes: new Uint8Array(bytes),
})

const decoded = (input: unknown) => Exit.isSuccess(Schema.decodeUnknownExit(FilesJson)(input))

describe('the files a question carries', () => {
  test.for([
    { case: 'no file', files: [], refusal: 'Choisis un fichier.' },
    {
      case: '7 files',
      files: Arr.replicate(photo(1), 7),
      refusal: '6 fichiers au plus.',
    },
    {
      case: '10 MB and one byte more',
      files: [photo(6_000_000), photo(4_000_001)],
      refusal: '10 Mo au plus, tous les fichiers ensemble.',
    },
  ])('refuses $case', ({ files, refusal }) => {
    expect(filesChosen(files)).toStrictEqual(Result.fail(refusal))
  })

  test('takes 6 files of 10 MB together', () => {
    const files = [photo(5_000_000), photo(4_999_996), photo(1), photo(1), photo(1), photo(1)]
    expect(filesChosen(files)).toStrictEqual(Result.succeed(files))
  })

  test('reads a photo and a PDF from base64, as the wire carries them', () => {
    const pdf = { media_type: 'application/pdf', bytes: btoa('%PDF-') }
    expect(
      Schema.decodeUnknownExit(FilesJson)([{ media_type: 'image/jpeg', bytes: WIRED }, pdf])
    ).toStrictEqual(
      Exit.succeed([
        { media_type: 'image/jpeg', bytes: new Uint8Array([1, 2, 3]) },
        { media_type: 'application/pdf', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]) },
      ])
    )
  })

  test.for([
    { case: 'a type that is not taken', file: { media_type: 'image/png', bytes: WIRED } },
    { case: 'bytes that are not base64', file: { media_type: 'image/jpeg', bytes: 'not base64!' } },
  ])('refuses $case', ({ file }) => {
    expect(Exit.isSuccess(Schema.decodeUnknownExit(AttachmentJson)(file))).toBe(false)
    expect(decoded([file])).toBe(false)
  })

  // A photo alone (a meal, a label) is a JPEG the page made: never a PDF
  test('takes a JPEG as a photo, not a PDF', () => {
    const photoOf = (media_type: string) =>
      Exit.isSuccess(Schema.decodeUnknownExit(PhotoJson)({ media_type, bytes: WIRED }))
    expect(photoOf('image/jpeg')).toBe(true)
    expect(photoOf('application/pdf')).toBe(false)
  })

  test('refuses on the wire what the page refuses', () => {
    expect(decoded([])).toBe(false)
    expect(decoded(Arr.replicate({ media_type: 'image/jpeg', bytes: WIRED }, 7))).toBe(false)
    expect(decoded([{ media_type: 'image/jpeg', bytes: WIRED }])).toBe(true)
  })
})
