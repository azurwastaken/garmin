import { Effect } from 'effect'
import { Component, Mount } from 'effect/ui'

// Under 1024 px the body map's pane comes under the model, the import's check under its step:
// brought into view when they appear, smoothly unless motion is to be reduced
const ONE_COLUMN = '(max-width: 1023px)'

const reveal = (node: Element | null | undefined) =>
  Effect.sync(() => {
    if (node === null || node === undefined || !matchMedia(ONE_COLUMN).matches) {
      return
    }
    node.scrollIntoView({
      block: 'start',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }).pipe(Effect.as(Component.noop))

// The panel itself: a form to fill
export const RevealPanel = Mount.make('RevealPanel', {}, (node: HTMLElement) => reveal(node))

// The model above an area opened from the list: the body turning to it is what answers the tap
export const RevealStage = Mount.make('RevealStage', {}, (node: HTMLElement) =>
  reveal(node.closest('.body-atlas')?.querySelector('.body-stage'))
)
