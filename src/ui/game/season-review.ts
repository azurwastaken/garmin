import { Layer, Schema, String as Str } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { fmt, shortDate } from '../../format.ts'
import type { Season } from '../../game/season.ts'
import { AskNote } from '../assistant/ask-note.ts'
import { dated } from '../goals/coach-words.ts'
import { ErrorLine, held, KnownFold } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import { AppRoute, seasonHref } from '../routes.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { DraftSeasonReview, SaveSeason } from './commands.ts'
import { further } from './parts.ts'

// What one keeps of a season, beside its figures (styles/season.css): written by hand, or from a draft of
// Claude's that one reads and changes. Nothing is on file before « Enregistrer le bilan »

const LEAVES =
  'Le bilan chiffré de ta saison, tes objectifs, tes boss, tes records et les changements de méthode partent chez Anthropic.'
const MAX = 2000

const writtenFields = { text: Schema.String, isDraft: Schema.Boolean }
const StageJson = UiSchema.TaggedEnum({
  Reading: {},
  // left: one went on to something else, where the focus stays once Claude has answered
  Asking: { left: Schema.Boolean },
  Writing: writtenFields,
  Saving: writtenFields,
})
type Written = Extract<typeof StageJson.Type, { readonly _tag: 'Saving' | 'Writing' }>

const ReviewMessage = UiSchema.TaggedEnum({
  Toggled: { open: Schema.Boolean },
  ClickedWrite: {},
  ClickedAsk: {},
  MovedAsk: { left: Schema.Boolean },
  Drafted: { text: Schema.String },
  FailedDraft: { reason: Schema.String },
  Typed: { text: Schema.String },
  Submitted: {},
  Saved: {},
  FailedSave: { reason: Schema.String },
  ClickedCancel: {},
})
type H = Html.H<typeof ReviewMessage.Type>

// Where the focus goes: the field, and back to what opened it
const Field = Html.ref('Field', 'textarea')
const Write = Html.ref('Write', 'button')
const Edit = Html.ref('Edit', 'button')
const Ask = Html.ref('Ask', 'button')
const silent = () => Component.noop
const focusField = HtmlCommand.focus(Field, silent)
const focusWrite = HtmlCommand.focus(Write, silent)
const focusEdit = HtmlCommand.focus(Edit, silent)
const focusAsk = HtmlCommand.focus(Ask, silent)

interface Asked {
  // Whether the server has Claude's sign-in: without it, the review is written by hand
  readonly assistant: boolean
  readonly open: boolean
  readonly asking: boolean
  readonly error: string | null
}

const WithClaude = (h: H, props: Asked) =>
  KnownFold(
    h,
    {
      icon: 'sparkles',
      words: 'Avec Claude',
      open: props.open,
      toggled: (open) => ReviewMessage.Toggled({ open }),
    },
    [
      h.p
        .class('dose-text')
        .children('Claude peut préparer un brouillon que tu pourras relire et modifier.'),
      AskNote(h, { assistant: true, leaves: LEAVES, without: '' }),
      h.div.class('season-actions').children(
        h.button
          .ref(Ask)
          .attrs({ type: 'button', 'aria-disabled': held(props.asking) })
          .class('secondary')
          .on('click', ReviewMessage.ClickedAsk())
          .on('focusin', ReviewMessage.MovedAsk({ left: false }))
          .on('focusout', ReviewMessage.MovedAsk({ left: true }))
          .children(
            Icon(h, 'sparkles', 18),
            props.asking ? 'Claude rédige…' : 'Rédiger le bilan avec Claude'
          )
      ),
      ErrorLine(h, props.error),
    ]
  )

const Empty = (h: H, props: Asked) =>
  h.section
    .key('empty')
    .class('card season-review')
    .children(
      h.h2('Ton bilan'),
      h.p
        .class('dose-text')
        .children('Qu’est-ce qui a changé pour toi pendant cette saison\u00A0?'),
      h.div.class('season-actions').children(
        h.button
          .ref(Write)
          .attr('type', 'button')
          .class('primary small')
          .on('click', ReviewMessage.ClickedWrite())
          .children(Icon(h, 'pencil', 18), 'Écrire mon bilan')
      ),
      props.assistant && WithClaude(h, props)
    )

const OnFile = (h: H, { written_on, summary }: NonNullable<Season['review']>, today: string) =>
  h.section
    .key('written')
    .class('card season-review')
    .attr('data-state', 'written')
    .children(
      h.p.class('kicker').children(`Enregistré le ${dated(shortDate, written_on, today)}`),
      h.div.class('season-heading').children(
        h.h2.class('card-title').children('Ton bilan'),
        h.button
          .ref(Edit)
          .attrs({ type: 'button', 'aria-label': 'Modifier le bilan' })
          .class('icon-button')
          .on('click', ReviewMessage.ClickedWrite())
          .children(Icon(h, 'pencil', 18))
      ),
      h.p.class('season-text').children(summary),
      h.a
        .class('game-link')
        .attr('href', AppRoute.Season.href())
        .children(further(h, 'Préparer la prochaine saison'))
    )

const ReviewForm = (h: H, { _tag, text, isDraft }: Written, error: string | null) => {
  const isSaving = _tag === 'Saving'
  return h.section
    .key('form')
    .class('card season-review')
    .attr('data-state', 'writing')
    .children(
      h.h2(isDraft ? 'Brouillon de Claude' : 'Ton bilan'),
      h.p
        .class('game-note')
        .children(
          isDraft
            ? 'Relis le texte et modifie-le avant de l’enregistrer.'
            : 'Qu’aimerais-tu garder pour ta prochaine saison\u00A0?'
        ),
      h.form
        .attr('novalidate', '')
        .on('submit', ReviewMessage.Submitted())
        .children(
          h.label.class('dose-field').children(
            'Bilan de la saison',
            h.textarea
              .ref(Field)
              .attrs({
                rows: '7',
                required: '',
                maxlength: String(MAX),
                placeholder: 'Ce qui a marché pour moi…',
                readonly: isSaving ? '' : undefined,
                'aria-invalid': error !== null && Str.trim(text) === '' ? 'true' : undefined,
              })
              .value(text)
              .on('input', ({ value }) => ReviewMessage.Typed({ text: value }))
          ),
          h.p.class('season-count').children(`${fmt(text.length)} sur ${fmt(MAX)} caractères`),
          ErrorLine(h, error),
          h.div.class('season-actions').children(
            h.button
              .attrs({ type: 'submit', 'aria-disabled': held(isSaving) })
              .class('primary small')
              .children('Enregistrer le bilan'),
            h.button
              .attrs({ type: 'button', 'aria-disabled': held(isSaving) })
              .class('link')
              .on('click', ReviewMessage.ClickedCancel())
              .children('Annuler')
          )
        )
    )
}

const ReviewCardNoDeps = Html.component({
  name: 'ReviewCard',
  props: Schema.Struct({
    season: Json<Season>(),
    today: Schema.String,
    assistant: Schema.Boolean,
  }),
  model: Schema.Struct({
    stage: StageJson,
    // Whether « Avec Claude » is
    open: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
    said: Schema.String,
  }),
  message: ReviewMessage,
  // Back brings what was typed, never a call in flight
  restore: (model) =>
    UiStruct.evolve(model, {
      stage: StageJson.match(model.stage, {
        Reading: (stage) => stage,
        Asking: () => StageJson.Reading(),
        Writing: (stage) => stage,
        Saving: ({ text, isDraft }) => StageJson.Writing({ text, isDraft }),
      }),
      said: '',
    }),
}).make({
  init: () => ({ stage: StageJson.Reading(), open: false, error: null, said: '' }),
  update: ($, message) => {
    const { season } = $.props
    const { stage } = $.model
    return ReviewMessage.match(message, {
      Toggled: ({ open }) => $.evolve({ open }),
      // Whatever Claude is asked meanwhile: its draft would come too late
      ClickedWrite: () =>
        $.evolve({
          stage: StageJson.Writing({ text: season.review?.summary ?? '', isDraft: false }),
          error: null,
          said: '',
        }).run(focusField),
      ClickedAsk: () =>
        stage._tag === 'Reading'
          ? $.evolve({ stage: StageJson.Asking({ left: false }), error: null, said: '' }).run(
              // A tap gives a button no focus on every device, and only a focus can leave
              focusAsk,
              DraftSeasonReview.make({ id: season.id }).pipe(
                Command.match({
                  onSuccess: (text) => ReviewMessage.Drafted({ text }),
                  onFailure: (error) => ReviewMessage.FailedDraft({ reason: failureOf(error) }),
                })
              )
            )
          : $.model,
      MovedAsk: ({ left }) =>
        stage._tag === 'Asking' ? $.evolve({ stage: StageJson.Asking({ left }) }) : $.model,
      Drafted: ({ text }) =>
        stage._tag === 'Asking'
          ? $.evolve({
              stage: StageJson.Writing({ text, isDraft: true }),
              said: 'Claude a rédigé un brouillon.',
            }).run(...(stage.left ? [] : [focusField]))
          : $.model,
      FailedDraft: ({ reason }) =>
        stage._tag === 'Asking' ? $.evolve({ stage: StageJson.Reading(), error: reason }) : $.model,
      Typed: ({ text }) =>
        stage._tag === 'Writing' ? $.evolve({ stage: { ...stage, text }, error: null }) : $.model,
      Submitted: () => {
        if (stage._tag !== 'Writing') {
          return $.model
        }
        const { isDraft } = stage
        const text = Str.trim(stage.text)
        return text === ''
          ? $.evolve({ error: 'Écris ton bilan avant de l’enregistrer.' }).run(focusField)
          : $.evolve({ stage: StageJson.Saving({ text, isDraft }), error: null, said: '' }).run(
              SaveSeason.make({ id: season.id, season: { review: text } }).pipe(
                Command.match({
                  onSuccess: () => ReviewMessage.Saved(),
                  onFailure: (error) => ReviewMessage.FailedSave({ reason: failureOf(error) }),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            )
      },
      Saved: () =>
        $.evolve({ stage: StageJson.Reading(), said: 'Bilan enregistré.' }).run(focusEdit),
      FailedSave: ({ reason }) =>
        stage._tag === 'Saving'
          ? $.evolve({
              stage: StageJson.Writing({ text: stage.text, isDraft: stage.isDraft }),
              error: reason,
            })
          : $.model,
      ClickedCancel: () => {
        if (stage._tag !== 'Writing') {
          return $.model
        }
        const opener = season.review === null ? focusWrite : focusEdit
        return $.evolve({ stage: StageJson.Reading(), error: null, said: '' }).run(
          stage.isDraft ? focusAsk : opener
        )
      },
    })
  },
  view: (h, { stage, open, error, said }) => {
    const { season, today, assistant } = h.props
    const card = () => {
      if (stage._tag === 'Writing' || stage._tag === 'Saving') {
        return ReviewForm(h, stage, error)
      }
      return season.review === null
        ? Empty(h, { assistant, open, asking: stage._tag === 'Asking', error })
        : OnFile(h, season.review, today)
    }
    return h.div
      .class('season-copy')
      .children(
        h.p.key('said').class('sr-only').attr('role', 'status').children(said),
        card(),
        h.a
          .key('back')
          .class('game-link')
          .attr('href', seasonHref(season.id))
          .children(further(h, 'Retour à Progression'))
      )
  },
})

export const ReviewCard = ReviewCardNoDeps.pipe(
  Component.provide(Layer.mergeAll(SaveSeason.layer, DraftSeasonReview.layer))
)
