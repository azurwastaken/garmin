import { Array as Arr, Option, Result, Schema } from 'effect'
import { UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { InstantSchema } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import type { Feature } from '../../features.ts'
import { quoted } from '../../format.ts'
import { FactCategoryJson, factText, MAX_FACT, CATEGORY_LABELS } from '../../profile/fact.ts'
import type { Fact, FactCategory, FactWords, KeptFact, Proposal } from '../../profile/fact.ts'
import { ErrorLine, held, KnownFold } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'

import { addedOn, SOURCES, titleOf } from './profile-words.ts'
import type { Screen, KeptCategory, Writing } from './profile-words.ts'

// What the tab « À mon sujet » is made of (styles/profile.css). What opens a form is a link: the form has
// its address, and the browser's Back closes it

// Where the focus goes: into a form, onto the way back when a fact is about to go, then back to what
// opened it
export const Field = Html.ref('Field', 'textarea')
export const Stay = Html.ref('Stay', 'button')
export const Add = Html.ref('Add', 'a')
export const Pencil = Html.ref('Pencil', 'a')
export const Bin = Html.ref('Bin', 'a')

// One write at a time, its answer its own. Left: the form it came from was left before the answer. Failed:
// `about`, the fact whose button was pressed, as long as that button may go with it
export const WriteJson = UiSchema.TaggedEnum({
  None: {},
  Pending: {},
  Left: {},
  Failed: { reason: Schema.String, about: Schema.NullOr(InstantSchema) },
  Done: { said: Schema.String },
})
export type Write = typeof WriteJson.Type
// Until it is answered, nothing else is sent
export const isSending = ({ _tag }: Write) => _tag === 'Pending' || _tag === 'Left'
export const RefusalLine = <M>(h: Html.H<M>, write: Write) =>
  ErrorLine(h, write._tag === 'Failed' ? write.reason : null)

const ADD = AppRoute.Profile.href({ search: { form: 'add' } })
const formHref = (form: 'edit' | 'erase', { id }: Fact) =>
  AppRoute.Profile.href({ search: { form, id } })

const ICONS: Record<FactCategory, IconName> = {
  schedule: 'calendar-days',
  equipment: 'dumbbell',
  nutrition: 'utensils',
  training: 'activity',
  goals: 'flag',
  health: 'heart-pulse',
  learned: 'sprout',
}

// The oldest of Claude's proposals on paper, how many wait beside it
export const Sheet = <M>(
  h: Html.H<M>,
  props: {
    readonly waiting: Arr.NonEmptyReadonlyArray<Proposal>
    readonly today: string
    readonly write: Write
    readonly kept: (id: Instant) => M
  }
) => {
  const fact = Arr.headNonEmpty(props.waiting)
  const count = props.waiting.length
  return h.section
    .key('sheet')
    .class('card game-paper profile-card profile-sheet')
    .children(
      h.div
        .class('profile-row')
        .children(
          h.p.class('kicker').children(Icon(h, 'sparkles', 16), 'Proposition de Claude'),
          h.small(count === 1 ? 'Dernière' : `${count} à lire`)
        ),
      h.div
        .class('profile-told')
        .children(
          h.small(`${CATEGORY_LABELS[fact.category]} · ${addedOn(fact, props.today)}`),
          h.h2(fact.text)
        ),
      h.small('Le coach pourra s’en servir seulement si tu la gardes.'),
      h.div.class('coach-actions').children(
        h.button
          .attrs({ type: 'button', 'aria-disabled': held(isSending(props.write)) })
          .class('primary')
          .on('click', props.kept(fact.id))
          .children(Icon(h, 'check', 18), 'Garder'),
        h.a
          .ref(Pencil.at(fact.id))
          .class('game-link')
          .attr('href', formHref('edit', fact))
          .children('Modifier'),
        h.a
          .ref(Bin.at(fact.id))
          .class('game-link')
          .attr('href', formHref('erase', fact))
          .children('Effacer')
      )
    )
}

const FactLine = <M>(h: Html.H<M>, fact: KeptFact, today: string) =>
  h.li.key(fact.id).children(
    h.p(fact.text),
    h.div.class('profile-row').children(
      h.small(`${SOURCES[fact.source]} · ${addedOn(fact, today)}`),
      h.span(
        h.a
          .ref(Pencil.at(fact.id))
          .class('icon-button')
          .attrs({ href: formHref('edit', fact), 'aria-label': `Modifier ${quoted(fact.text)}` })
          .children(Icon(h, 'pencil', 18)),
        h.a
          .ref(Bin.at(fact.id))
          .class('icon-button')
          .attrs({ href: formHref('erase', fact), 'aria-label': `Effacer ${quoted(fact.text)}` })
          .children(Icon(h, 'trash-2', 18))
      )
    )
  )

// What is kept, a fold a category
export const Categories = <M>(
  h: Html.H<M>,
  props: {
    readonly categories: ReadonlyArray<KeptCategory>
    readonly open: ReadonlyArray<FactCategory>
    readonly today: string
    readonly toggled: (category: FactCategory, open: boolean) => M
  }
) =>
  h.section
    .key('categories')
    .class('card profile-topics')
    .children(
      h.div.class('profile-row').children(
        h.h2('Par thème'),
        h.a
          .ref(Add)
          .class('game-link')
          .attr('href', ADD)
          .children(Icon(h, 'plus', 18), 'Ajouter')
      ),
      Arr.map(props.categories, ({ category, facts }) =>
        h.div.key(category).children(
          KnownFold(
            h,
            {
              icon: ICONS[category],
              words: CATEGORY_LABELS[category],
              count: facts.length,
              open: Arr.contains(props.open, category),
              toggled: (open) => props.toggled(category, open),
            },
            [
              h.ul
                .class('profile-facts')
                .children(Arr.map(facts, (fact) => FactLine(h, fact, props.today))),
            ]
          )
        )
      )
    )

const AddFirst = <M>(h: Html.H<M>, look: 'cta' | 'cta quiet') =>
  h.a
    .ref(Add)
    .class(look)
    .attr('href', ADD)
    .children(Icon(h, 'plus', 18), 'Ajouter une information')

// Nothing kept, while a proposal waits, or nothing at all
export const NothingKept = <M>(h: Html.H<M>) =>
  h.section
    .key('categories')
    .class('card profile-card')
    .children(h.h2('Rien en mémoire'), AddFirst(h, 'cta quiet'))
export const Nothing = <M>(h: Html.H<M>) =>
  h.section
    .key('nothing')
    .class('card game-paper profile-card profile-sheet')
    .children(
      h.p.class('kicker').children(Icon(h, 'notebook-tabs', 16), 'À mon sujet'),
      h.h2('Rien en mémoire pour l’instant'),
      h.p
        .class('dose-text')
        .children(
          'Tu peux préciser tes horaires, le matériel que tu as chez toi ou ce qui t’aide à tenir une habitude.'
        ),
      AddFirst(h, 'cta')
    )

// Whose words a form holds, and what saving them allows
const formSaid = <M>(h: Html.H<M>, screen: Writing, today: string) => {
  if (screen._tag === 'Add') {
    return {
      whose: 'À mon sujet',
      note: h.small('Le coach pourra en tenir compte dans ses réponses.'),
      submit: 'Ajouter',
    }
  }
  const { fact } = screen
  return fact.confirmed
    ? {
        whose: 'À mon sujet',
        note: h.small(`Ajout le ${addedOn(fact, today)} · ${SOURCES[fact.source]}`),
        submit: 'Enregistrer',
      }
    : {
        whose: 'Proposée par Claude',
        note: h.p
          .class('dose-text')
          .children('En la gardant, tu autorises le coach à utiliser cette version.'),
        submit: 'Modifier et garder',
      }
}

export const FactForm = <M>(
  h: Html.H<M>,
  props: {
    readonly screen: Writing
    readonly write: Write
    readonly words: FactWords
    readonly today: string
    readonly typed: (words: FactWords) => M
    readonly submitted: M
    readonly cancelled: M
  }
) => {
  const { words, write } = props
  const { whose, note, submit } = formSaid(h, props.screen, props.today)
  // Refused for its words, rather than by the server
  const wrong = write._tag === 'Failed' && Result.isFailure(factText(words.text))
  // Its own fields are held while it is sent, so that the answer never takes what was typed meanwhile
  const sent = write._tag === 'Pending'
  return h.form
    .key('form')
    .class('card profile-card')
    .on('submit', () => props.submitted)
    .children(
      h.h2(titleOf(props.screen)),
      h.label.class('dose-field').children(
        'Thème',
        h.select
          .value(words.category)
          .disabled(sent)
          .on('change', ({ value }) => {
            const found = Arr.findFirst(FactCategoryJson.literals, (category) => category === value)
            return Option.isSome(found)
              ? props.typed({ ...words, category: found.value })
              : undefined
          })
          .children(
            Arr.map(FactCategoryJson.literals, (category) =>
              h.option.key(category).attr('value', category).children(CATEGORY_LABELS[category])
            )
          )
      ),
      h.label.class('dose-field').children(
        'Information',
        h.textarea
          .ref(Field)
          .attrs({
            rows: '4',
            maxlength: String(MAX_FACT),
            placeholder: 'Par exemple, je travaille chez moi le vendredi.',
            autofocus: '',
            readonly: sent ? '' : undefined,
            'aria-invalid': wrong ? 'true' : undefined,
          })
          .value(words.text)
          .on('input', ({ value }) => props.typed({ ...words, text: value }))
      ),
      h.div
        .class('profile-row')
        .children(h.small(whose), h.small(`${words.text.length} / ${MAX_FACT}`)),
      note,
      RefusalLine(h, write),
      h.div.class('coach-actions').children(
        h.button
          .attrs({ type: 'submit', 'aria-disabled': held(isSending(write)) })
          .class('primary')
          .children(Icon(h, 'check', 18), submit),
        h.button
          .attrs({ type: 'button', 'aria-disabled': held(isSending(write)) })
          .class('game-link')
          .on('click', props.cancelled)
          .children('Annuler')
      )
    )
}

// Asked before a fact goes: its words, and what goes with it
export const EraseFact = <M>(
  h: Html.H<M>,
  props: {
    readonly screen: Extract<Screen, { readonly _tag: 'Erase' }>
    readonly write: Write
    readonly erased: M
    readonly cancelled: M
  }
) => {
  const { fact } = props.screen
  const holding = held(isSending(props.write))
  return h.section
    .key('erase')
    .class('card profile-card')
    .children(
      h.p
        .class('kicker')
        .children(Icon(h, ICONS[fact.category], 16), CATEGORY_LABELS[fact.category]),
      h.h2(titleOf(props.screen)),
      h.blockquote(quoted(fact.text)),
      h.small(
        fact.confirmed
          ? 'Le coach ne pourra plus utiliser cette information. Tes rappels resteront en place.'
          : 'La proposition disparaîtra sans être ajoutée à ta mémoire.'
      ),
      RefusalLine(h, props.write),
      h.div.class('coach-actions').children(
        h.button
          .ref(Stay)
          .attrs({ type: 'button', autofocus: '', 'aria-disabled': holding })
          .class('secondary')
          .on('click', props.cancelled)
          .children('Annuler'),
        h.button
          .attrs({ type: 'button', 'aria-disabled': holding })
          .class('game-link coach-remove')
          .on('click', props.erased)
          .children(Icon(h, 'trash-2', 18), 'Effacer')
      )
    )
}

// What the coach does with it all: the answers, and the goals while they are on
export const Help = <M>(h: Html.H<M>, features: ReadonlyArray<Feature>) =>
  h.aside
    .class('profile-help')
    .children(
      h.div.children(
        h.span.class('dose-emblem').children(Icon(h, 'shield-check', 20)),
        h.h3('Ce que le coach utilise')
      ),
      h.p
        .class('dose-text')
        .children(
          `Tes informations enregistrées peuvent servir à adapter les réponses${
            Arr.contains(features, 'goals') ? ' et les objectifs' : ''
          }. Tu peux les modifier ou les effacer à tout moment.`
        ),
      h.small(
        'Les propositions en attente restent à part. Les rappels datés ont leur propre onglet.'
      )
    )
