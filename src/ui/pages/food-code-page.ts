import { Layer, Schema } from 'effect'
import { Command, Component, Head, Mount, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import type { Code } from '../../food/code.ts'
import { ProductForm } from '../food/product-form.ts'
import { ReadCodes } from '../food/read-codes.ts'
import { resumed, scanned } from '../food/scan.ts'
import type { Lost, Scan, ScanEvent } from '../food/scan.ts'
import { FindProduct } from '../food/writes.ts'
import { held } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import { GoTo, Leave } from '../leave.ts'
import { AppRoute } from '../routes.ts'
import { FormEnd, FormField } from '../sub-page.ts'

// A food added by the code under its pack's bars, step by step at one address (food/scan.ts): the code
// filmed or typed, its product searched for, then checked and added (food/product-form.ts). The film
// starts after a press on a link to here alone: come back to, loaded again or opened by its address, the
// page asks for the digits. Added, it gives its place in the history to the day, which says so. The
// nutrition part's (see features.ts).

const CodeMessage = UiSchema.TaggedEnum({
  Happened: { event: Json<ScanEvent>() },
  Left: {},
  Added: {},
})
type H = Html.H<typeof CodeMessage.Type>
const happened = (event: ScanEvent) => CodeMessage.Happened({ event })
const ChoseTyping = happened({ kind: 'chose-typing' })
const Submitted = happened({ kind: 'submitted' })

const FILMING: Scan = { at: 'filming', code: null }

// The focus goes to each step's own title, read with what is under it, and to the code refused
const Title = Html.ref('Title', 'h1')
const Digits = Html.ref('Digits', 'input')
const LEAD = 'code-lead'
const focusTitle = HtmlCommand.focus(Title, () => Component.noop)
const focusDigits = HtmlCommand.focus(Digits, () => Component.noop)

const search = (code: Code) =>
  FindProduct.make({ code }).pipe(
    Command.match({
      onSuccess: (product) =>
        happened(
          product === null ? { kind: 'lost', why: { kind: 'unknown' } } : { kind: 'found', product }
        ),
      onFailure: (error) =>
        happened({
          kind: 'lost',
          why:
            error._tag === 'Refused'
              ? { kind: 'refused', words: error.message }
              : { kind: 'offline' },
        }),
    })
  )

const headOf = (scan: Scan): { readonly title: string; readonly lead: string } => {
  switch (scan.at) {
    case 'filming': {
      return { title: 'Code-barres', lead: 'Lecture avec la caméra' }
    }
    case 'typing': {
      return { title: 'Saisir le code', lead: 'Code-barres' }
    }
    case 'asking': {
      return { title: 'Code-barres', lead: 'Recherche en cours…' }
    }
    case 'found': {
      return { title: 'Vérifie le produit', lead: `Open Food Facts · ${scan.product.code}` }
    }
    case 'lost': {
      return { title: 'Code-barres', lead: 'Aucun aliment ajouté' }
    }
  }
}

const lostOf = (
  why: Lost
): { readonly icon: IconName; readonly name: string; readonly words: string } => {
  switch (why.kind) {
    case 'unknown': {
      return {
        icon: 'search',
        name: 'Produit introuvable',
        words: 'Aucune fiche pour ce code dans Open Food Facts.',
      }
    }
    case 'offline': {
      return {
        icon: 'wifi-off',
        name: 'Recherche hors ligne',
        words: 'Le produit n’a pas pu être vérifié. Réessaie avec une connexion.',
      }
    }
    case 'refused': {
      return { icon: 'circle-alert', name: 'Recherche impossible', words: why.words }
    }
  }
}

const Leaves = (h: H) =>
  h.p
    .class('note plate-note')
    .children(
      Icon(h, 'shield', 18),
      'La recherche envoie uniquement le code à Open Food Facts. L’image reste sur cet appareil.'
    )

const Back = (h: H, words: string) =>
  h.button
    .attr('type', 'button')
    .class('link')
    .on('click', CodeMessage.Left())
    .children(Icon(h, 'arrow-left', 18), words)

const Filming = (h: H, { code }: Extract<Scan, { readonly at: 'filming' }>) =>
  h.section
    .key('filming')
    .class('card plate-form plate-slim')
    .children(
      h.h2('Cadre le code du produit'),
      h.div.class('plate-film').children(
        h.video
          .attrs({ playsinline: '', 'aria-hidden': 'true' })
          .prop('muted', true)
          .onMount(ReadCodes().pipe(Mount.map((event) => happened(event))))
      ),
      h.div.children(
        h.p
          .class('dose-text plate-read')
          .attr('role', 'status')
          .children(code !== null && `Code lu : ${code}`),
        Leaves(h)
      ),
      h.div.class('plate-actions').children(
        h.button
          .attrs({ type: 'button', 'aria-disabled': held(code === null) })
          .class('primary small')
          .on('click', Submitted)
          .children(Icon(h, 'scan-barcode', 18), 'Vérifier le produit'),
        h.button
          .attr('type', 'button')
          .class('link')
          .on('click', ChoseTyping)
          .children('Saisir le code')
      ),
      Back(h, 'Annuler')
    )

const Typing = (h: H, { typed, blind, error }: Extract<Scan, { readonly at: 'typing' }>) =>
  h.form
    .key('typing')
    .class('card plate-form plate-slim')
    .attr('novalidate', '')
    .on('submit', Submitted)
    .children(
      blind &&
        h.p
          .class('note plate-note')
          .children(Icon(h, 'circle-alert', 18), 'La caméra n’est pas disponible. Saisis le code.'),
      FormField(h, {
        label: 'Chiffres sous les barres',
        value: typed,
        ref: Digits,
        attrs: { inputmode: 'numeric', autocomplete: 'off', maxlength: '24' },
        isHeld: false,
        isWrong: error !== null,
        typed: (text) => happened({ kind: 'typed', text }),
      }),
      Leaves(h),
      FormEnd(h, {
        words: 'Rechercher',
        icon: 'check',
        isHeld: false,
        error,
        left: CodeMessage.Left(),
      })
    )

const Asking = (h: H, { code }: Extract<Scan, { readonly at: 'asking' }>) =>
  h.section
    .key('asking')
    .class('card plate-form plate-slim')
    .children(h.p.class('dose-text').children(code), Back(h, 'Annuler'))

const Missed = (h: H, { code, why }: Extract<Scan, { readonly at: 'lost' }>) => {
  const { icon, name, words } = lostOf(why)
  return h.section
    .key('lost')
    .class('card plate-form plate-slim')
    .children(
      h.div
        .class('plate-stamp')
        .children(
          h.span.class('dose-emblem').children(Icon(h, icon, 20)),
          h.div(h.h2(name), h.p.class('note').children(words))
        ),
      h.p.class('dose-text').children(code),
      h.div
        .class('plate-actions')
        .children(
          h.button
            .attr('type', 'button')
            .class('primary small')
            .on('click', ChoseTyping)
            .children('Vérifier le code'),
          Back(h, 'Retour aux repas')
        )
    )
}

const FoodCodePageNoDeps = Html.component({
  name: 'FoodCodePage',
  props: Schema.Struct({
    route: AppRoute.subset(['FoodCode']),
    // Whether a press on a link led here
    pressed: Schema.Boolean,
  }),
  model: Schema.Struct({ scan: Json<Scan>() }),
  message: CodeMessage,
  restore: ({ scan }) => ({ scan: resumed(scan) }),
}).make({
  init: ($) => ({ scan: $.props.pressed ? FILMING : resumed(FILMING) }),
  update: ($, message) => {
    const { route } = $.props
    const { day } = route.search
    const { scan } = $.model
    return CodeMessage.match(message, {
      Happened: ({ event }) => {
        const next = scanned(scan, event)
        const step = $.evolve({ scan: next })
        if (next.at === scan.at) {
          return next.at === 'typing' ? step.run(focusDigits) : step
        }
        return next.at === 'asking' ? step.run(focusTitle, search(next.code)) : step.run(focusTitle)
      },
      Left: () =>
        $.run(
          Leave.make({ from: route, to: AppRoute.Food.href({ search: { day } }) }).pipe(
            Command.asNoop
          )
        ),
      Added: () =>
        $.run(
          GoTo.make({
            from: route,
            to: AppRoute.Food.href({ search: { day, said: 'added' } }),
            replace: true,
          }).pipe(Command.asNoop)
        ),
    })
  },
  head: ({ model }) => [Head.title(headOf(model.scan).title)],
  view: (h, { scan }) => {
    const { day, meal } = h.props.route.search
    const { title, lead } = headOf(scan)
    return h.main.children(
      // Another one at each step, so that the focus it takes is read
      h.header
        .key(`head ${scan.at}`)
        .class('page-head')
        .children(
          h.div(
            h.h1.ref(Title).attrs({ tabindex: '-1', 'aria-describedby': LEAD }).children(title),
            h.p.class('lead').attr('id', LEAD).children(lead)
          )
        ),
      scan.at === 'filming' && Filming(h, scan),
      scan.at === 'typing' && Typing(h, scan),
      scan.at === 'asking' && Asking(h, scan),
      scan.at === 'found' &&
        ProductForm(h, {
          key: 'found',
          props: { product: scan.product, day: day ?? null, meal: meal ?? null },
          onEmit: { Added: () => CodeMessage.Added(), Left: () => CodeMessage.Left() },
        }),
      scan.at === 'lost' && Missed(h, scan)
    )
  },
})

export const FoodCodePage = FoodCodePageNoDeps.pipe(
  Component.provide(Layer.mergeAll(Leave.layer, GoTo.layer, FindProduct.layer))
)
