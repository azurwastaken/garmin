import { Array as Arr, Effect, Stream } from 'effect'
import { Mount } from 'effect/ui'
import { VirtualKeyboard } from 'effect/ui/kit'

// A phone's keyboard, under « Dis-moi » (say.css)

// iOS scrolls the whole page to bring a field above its keyboard, unless the focus was asked for
// without. It is asked for again so, at once: on `focus` for iOS 26, which keeps the first demand it
// is told of and hears this one before the field's own, on `focusin` for iOS 27, which keeps the last
const holdPage = (node: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const listening = new AbortController()
      Arr.forEach(['focus', 'focusin'] as const, (event) =>
        node.addEventListener(
          event,
          ({ target }) => VirtualKeyboard.textFieldOf(target)?.focus({ preventScroll: true }),
          { capture: true, signal: listening.signal }
        )
      )
      return listening
    }),
    (listening) => Effect.sync(() => listening.abort())
  )

// The sheet stands on what the keyboard covers, and follows a page that has moved all the same, under
// a thumb or an older iOS. It is shorter then: its field is brought back in sight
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
