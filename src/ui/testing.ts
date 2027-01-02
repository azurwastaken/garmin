import { Array as Arr, Effect, Layer, Option, pipe, Record as Rec, String as Str } from 'effect'
import type { Locator } from 'effect/ui/testing'

import { WebRpcs } from '../api/rpcs.ts'
import type { Refused } from '../api/rpcs.ts'

import { GetCatalog } from './catalog.ts'
import { PATHS } from './kit/icons.ts'
import { PagesLayer } from './prepare.ts'
import { Api } from './rpc.ts'

type Calls = typeof Api.Service

type Answer = (payload: unknown) => Effect.Effect<unknown, Refused>

// A call's payload schema, read without its call's own type
interface Payload {
  // oxlint-disable-next-line typescript/method-signature-style -- a method's parameter is bivariant, so every call's schema fits
  make(payload: unknown): unknown
}

// What the app's frame asks around every page: its say field, with nothing on unless a test says so
const FRAME = {
  SayBox: () => Effect.succeed({ assistant: false, features: [], about: false }),
}

// The pages' client for a test: the calls it expects, each answered by a function of its payload;
// any other call is a defect. Each payload is built by its call's own schema, as the real client
// builds it: what the call refuses throws there, and no page test goes green past it. Over it, what
// the pages read and change, as the app gives them
export const apiOf = (calls: {
  readonly [Tag in keyof Calls]?: (
    payload: Parameters<Calls[Tag]>[0]
  ) => Effect.Effect<Effect.Success<ReturnType<Calls[Tag]>>, Effect.Error<ReturnType<Calls[Tag]>>>
}) =>
  Layer.provideMerge(
    // Without the anatomy model: what is read over the network answers when it can
    Layer.merge(
      PagesLayer,
      GetCatalog.toLayer(() => Effect.succeed(null))
    ),
    Layer.succeed(
      Api,
      new Proxy(
        { ...FRAME, ...calls },
        {
          get: (target, tag): unknown => {
            const answer: Answer | undefined = Reflect.get(target, tag)
            const payloadOf: Payload | undefined =
              typeof tag === 'string' ? WebRpcs.requests.get(tag)?.payloadSchema : undefined
            if (answer === undefined || payloadOf === undefined) {
              return (
                answer ?? (() => Effect.die(new Error(`The test answers no ${String(tag)} call`)))
              )
            }
            return (payload: unknown) => answer(payloadOf.make(payload))
          },
        }
      ) as Calls
    )
  )

// What stays on the line it is in, as a link does in a sentence
const INLINE = ['b', 'i', 'small', 'span', 'strong', 'svg']

const read = (
  { tag, text = '', attrs, props, children = [] }: Locator.Node,
  within = ''
): string => {
  if (tag === undefined) {
    return text
  }
  if (tag === 'input') {
    return ` ‹${String(props?.['checked'] ?? props?.['value'])}› `
  }
  if (tag === 'path') {
    const icon = Arr.findFirst(Rec.toEntries(PATHS), ([, d]) => d === attrs?.['d'])
    return Option.match(icon, { onNone: () => '', onSome: ([name]) => `‹${name}› ` })
  }
  const inside = Arr.join(
    Arr.map(children, (child) => read(child, tag)),
    ''
  )
  return Arr.contains(INLINE, tag) || (tag === 'a' && within === 'p')
    ? inside
    : `\n${tag === 'video' ? '‹film›' : inside}\n`
}

// What a part of a page shows, as its drawing says it: a line for each thing it holds, in the order they are
// read, an icon by its name, a field by what is in it, every space a plain one
export const drawn = (
  play: {
    readonly root: { readonly all: (at: Locator.Locator) => ReadonlyArray<Locator.Node> }
  },
  part: Locator.Locator
) =>
  pipe(
    Arr.flatMap(play.root.all(part), (node) => Str.split(read(node), '\n')),
    Arr.map((line) => pipe(line, Str.replaceAll('\u00A0', ' '), Str.trim)),
    Arr.filter(Str.isNonEmpty)
  )
