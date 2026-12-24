import { Effect, Schema, String as Str } from 'effect'
import { HtmlFiles } from 'effect/ui/html'

import type { Attachment, Photo } from '../../assistant/attachment.ts'

// A file made ready in the browser for a question to Claude: a photo drawn again, small, on a
// canvas, which leaves out what the phone wrote in it (the place); a PDF as it is.

export class PhotoError extends Schema.TaggedError<PhotoError>()('PhotoError', {
  message: Schema.String,
}) {}

const unreadable = () =>
  new PhotoError({ message: 'Ce fichier ne se lit pas. Essaie une autre photo, en JPEG.' })

// The photo at its long edge at most, never enlarged
const drawn = (bitmap: ImageBitmap, longEdge: number) =>
  Effect.suspend(() => {
    const scale = Math.min(1, longEdge / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const context = canvas.getContext('2d')
    if (context === null) {
      return Effect.fail(unreadable())
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return Effect.succeed(canvas)
  })

const jpegOf = (canvas: HTMLCanvasElement) =>
  Effect.callback<Blob, PhotoError>((resume) => {
    canvas.toBlob(
      (blob) => resume(blob === null ? Effect.fail(unreadable()) : Effect.succeed(blob)),
      'image/jpeg',
      0.85
    )
  })

const bytesOf = (blob: Blob) => HtmlFiles.readAsBytes(blob).pipe(Effect.mapError(unreadable))

export const shrunk = (file: Blob, longEdge: number): Effect.Effect<Photo, PhotoError> =>
  Effect.acquireUseRelease(
    Effect.tryPromise({ try: () => createImageBitmap(file), catch: unreadable }),
    (bitmap) => drawn(bitmap, longEdge),
    (bitmap) => Effect.sync(() => bitmap.close())
  ).pipe(
    Effect.flatMap(jpegOf),
    Effect.flatMap(bytesOf),
    Effect.map((bytes) => ({ media_type: 'image/jpeg', bytes }))
  )

export const attachmentOf = (
  file: File,
  longEdge: number
): Effect.Effect<Attachment, PhotoError> => {
  if (file.type === 'application/pdf') {
    return Effect.map(bytesOf(file), (bytes) => ({ media_type: 'application/pdf', bytes }))
  }
  return Str.startsWith('image/')(file.type)
    ? shrunk(file, longEdge)
    : Effect.fail(new PhotoError({ message: 'Choisis une photo ou un PDF.' }))
}
