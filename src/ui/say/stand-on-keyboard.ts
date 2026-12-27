import { Effect, Stream } from 'effect'
import { Mount } from 'effect/ui'
import { VirtualKeyboard } from 'effect/ui/kit'

// A phone's keyboard, under « Dis-moi » (say.css)

// iOS scrolls the whole page to bring a field above its keyboard, unless the focus was asked for
// without. A field that has it asks again so, at once. iOS 26 keeps the first demand it is told of,
// and hears the one made on `focus` before the field's own. iOS 27 keeps the last: the one made on
// `focusin`, or on `click` for a field one touches, where setting the caret is a demand too. A label
// one touches gives its field the focus after its `click`: `focusin` speaks last
const holdPage = (node: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const listening = new AbortController()
      for (const event of ['focus', 'focusin', 'click'] as const) {
        node.addEventListener(
          event,
          ({ target }) => {
            const field = VirtualKeyboard.textFieldOf(target)
            if (field === document.activeElement) {
              field?.focus({ preventScroll: true })
            }
          },
          { capture: true, signal: listening.signal }
        )
      }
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
