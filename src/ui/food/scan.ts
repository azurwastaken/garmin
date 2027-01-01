import { Result } from 'effect'

import { codeTyped } from '../../food/code.ts'
import type { Code } from '../../food/code.ts'
import type { Product } from '../../food/product.ts'

// The steps of a bar code's page, without I/O (pages/food-code-page.ts): its digits filmed or typed, the
// product searched for, then found to be checked, or not found. The digits go from step to step.

// Why there is nothing to check. refused: in the server's own words
export type Lost =
  | { readonly kind: 'offline' | 'unknown' }
  | { readonly kind: 'refused'; readonly words: string }

export type Scan =
  // The last code read
  | { readonly at: 'filming'; readonly code: Code | null }
  // blind: the camera was asked for and could not be had
  | {
      readonly at: 'typing'
      readonly typed: string
      readonly blind: boolean
      readonly error: string | null
    }
  | { readonly at: 'asking'; readonly code: Code }
  | { readonly at: 'found'; readonly product: Product }
  | { readonly at: 'lost'; readonly code: Code; readonly why: Lost }

export type ScanEvent =
  | { readonly kind: 'blind' | 'chose-typing' | 'submitted' }
  | { readonly kind: 'found'; readonly product: Product }
  | { readonly kind: 'lost'; readonly why: Lost }
  | { readonly kind: 'read'; readonly code: Code }
  | { readonly kind: 'typed'; readonly text: string }

const typing = (typed: string, blind = false): Scan => ({ at: 'typing', typed, blind, error: null })

// The search starts from a code alone: one read, or one typed whose digits are right
const submitted = (scan: Scan): Scan => {
  if (scan.at === 'filming') {
    return scan.code === null ? scan : { at: 'asking', code: scan.code }
  }
  return scan.at === 'typing'
    ? Result.match(codeTyped(scan.typed), {
        onSuccess: (code): Scan => ({ at: 'asking', code }),
        onFailure: (error): Scan => ({ ...scan, error }),
      })
    : scan
}

// An event that is not of the step changes nothing: an answer that comes late, a press too many
export const scanned = (scan: Scan, event: ScanEvent): Scan => {
  switch (event.kind) {
    case 'read': {
      return scan.at === 'filming' ? { at: 'filming', code: event.code } : scan
    }
    case 'blind': {
      return scan.at === 'filming' ? typing(scan.code ?? '', true) : scan
    }
    case 'chose-typing': {
      return scan.at === 'filming' || scan.at === 'lost' ? typing(scan.code ?? '') : scan
    }
    case 'typed': {
      return scan.at === 'typing' ? { ...scan, typed: event.text, error: null } : scan
    }
    case 'submitted': {
      return submitted(scan)
    }
    case 'found': {
      return scan.at === 'asking' ? { at: 'found', product: event.product } : scan
    }
    case 'lost': {
      return scan.at === 'asking' ? { at: 'lost', code: scan.code, why: event.why } : scan
    }
  }
}

// Come back to: the camera waits for a press, and the search was let go with the page
export const resumed = (scan: Scan): Scan =>
  scan.at === 'filming' || scan.at === 'asking' ? typing(scan.code ?? '') : scan
