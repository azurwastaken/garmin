import { DateTime, Option } from 'effect'
import type { View } from 'effect/ui'
import type { Html } from 'effect/ui/html'

import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'

// An account of the accounts page (Garmin, Withings, Strava, Yazio) as one row: its name, what it is
// for or as whom, its state in a word, and its detail opened on demand. Shared by the page and the
// accounts that are components of their own (ui/strava, ui/yazio).

// The date and the time are written apart and joined by each caller, for the accounts page and its
// rows: what an ICU puts between them varies, and the server's HTML and the browser's render must agree
export const PARIS = { locale: 'fr-FR', timeZone: 'Europe/Paris' } as const
export const dayOf = DateTime.format({ ...PARIS, day: 'numeric', month: 'short' })
export const timeOf = DateTime.format({ ...PARIS, hour: '2-digit', minute: '2-digit' })

// An instant of the server's as « 12 déc., 09:05 »: a dash without one, as it came when it is no date
export const when = (iso: string | null) =>
  iso === null
    ? '–'
    : Option.match(DateTime.make(iso), {
        onNone: () => iso,
        onSome: (at) => `${dayOf(at)}, ${timeOf(at)}`,
      })

const MINUTE = 60_000

// When something happened, as said: « il y a 12 min », « il y a 3 h », else its date. Without the
// clock yet (the server's render), or a clock behind it, its date.
export const since = (iso: string, now: number | null) =>
  Option.match(DateTime.make(iso), {
    onNone: () => iso,
    onSome: (at) => {
      const minutes = now === null ? -1 : Math.floor((now - DateTime.toEpochMillis(at)) / MINUTE)
      if (minutes < 0 || minutes >= 24 * 60) {
        return `le ${dayOf(at)} à ${timeOf(at)}`
      }
      if (minutes < 1) {
        return 'à l’instant'
      }
      return minutes < 60 ? `il y a ${minutes} min` : `il y a ${Math.floor(minutes / 60)} h`
    },
  })

type Tone = 'good' | 'bad' | 'wait' | 'off'

export interface AccountState {
  readonly tone: Tone
  // The word on the row: « À jour », « Session refusée », « Non connecté »
  readonly word: string
  // Under the name: as whom, or what it brings
  readonly sub: string
}

// Open, it shows its detail, held while closed; one that needs a hand opens by itself (see its caller)
export const AccountRow = <M, const C extends ReadonlyArray<View.Input<M, unknown>>>(
  h: Html.H<M>,
  account: {
    readonly key: string
    readonly name: string
    readonly icon: IconName
    readonly state: AccountState
    readonly open: boolean
    readonly toggle: M
  },
  ...body: C
) =>
  h.li
    .key(account.key)
    .class('account')
    .attr('data-tone', account.state.tone)
    .children(
      h.h2(
        h.button
          .class('account-head')
          .attrs({
            type: 'button',
            'aria-expanded': account.open ? 'true' : 'false',
            'aria-controls': `account-${account.key}`,
          })
          .on('click', account.toggle)
          .children(
            h.span.class('account-mark').children(Icon(h, account.icon)),
            h.span
              .class('account-name')
              .children(h.strong(account.name), h.small(account.state.sub)),
            h.span.class('account-state').children(account.state.word),
            Icon(h, 'chevron-down', 18)
          )
      ),
      // Closed, it stays drawn and hidden: a login under way and what was typed survive a close
      h.div
        .class('account-body')
        .attrs({ id: `account-${account.key}`, hidden: account.open ? undefined : '' })
        .children(...body)
    )
