import { Effect, Stream } from 'effect'
import { Mount } from 'effect/ui'
import { VirtualKeyboard } from 'effect/ui/kit'

// A phone's keyboard, under « Dis-moi » (say.css)

// iOS scrolls the whole page to bring a field above its keyboard. The focus asked for again within
// the same tap, without that scroll, and the page stays where it is
const holdPage = (node: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const listening = new AbortController()
      node.addEventListener(
        'focusin',
        ({ target }) => VirtualKeyboard.textFieldOf(target)?.focus({ preventScroll: true }),
        { signal: listening.signal }
      )
      return listening
    }),
    (listening) => Effect.sync(() => listening.abort())
  )

// The sheet stands on what the keyboard covers, and follows a page that iOS has pushed all the same,
// from a field to the next. It is shorter then: its field is brought back in sight
const standOn = (node: HTMLElement, band: VirtualKeyboard.Band | null) =>
  Effect.sync(() => {
    node.style.setProperty('--keyboard-inset', `${band?.inset ?? 0}px`)
    node.style.setProperty('--keyboard-top', `${band?.top ?? 0}px`)
    node.querySelector(':focus')?.scrollIntoView({ block: 'nearest' })
  })

export const StandOnKeyboard = Mount.makeStream('StandOnKeyboard', {}, (node: HTMLElement) =>
  Stream.unwrap(
    holdPage(node).pipe(
      Effect.as(VirtualKeyboard.watch(node).pipe(Stream.tap((band) => standOn(node, band))))
    )
  )
)
