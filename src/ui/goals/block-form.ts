import { Array as Arr, Option } from 'effect'
import { Component } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import type { Instant } from '../../caffeine/intake.ts'
import { CadenceJson, offered } from '../../goals/screen.ts'
import type { Cadence } from '../../goals/screen.ts'
import { Icon } from '../kit/icons.ts'

import { timedIn } from './draft.ts'
import type { Around, Form, Lack } from './draft.ts'
import { ErrorLine, Mark } from './parts.ts'
import { FIGURES, KINDS, SERIES } from './screen-words.ts'

// The settings of a block of a goal's screen (styles/screen.css): its title, then what its kind asks.

const Input = Html.ref('Input', 'input')
const Area = Html.ref('Area', 'textarea')
const Select = Html.ref('Select', 'select')
const silent = () => Component.noop

// The focus on the field to put right
export const focusField = (field: NonNullable<Lack['field']>) => {
  switch (field) {
    case 'title':
    case 'weeks': {
      return HtmlCommand.focus(Input.at(field), silent)
    }
    case 'lines': {
      return HtmlCommand.focus(Area, silent)
    }
    case 'action': {
      return HtmlCommand.focus(Select, silent)
    }
  }
}

interface Setting {
  readonly id: Instant
  readonly form: Form
  readonly lack: Lack | null
  // What the goal gives its blocks
  readonly around: Around
}
type Typed<M> = (form: Form) => M

const isAt = (lack: Lack | null, field: Lack['field']) =>
  lack?.field === field ? 'true' : undefined

const TextField = <M>(
  h: Html.H<M>,
  field: {
    readonly at: 'title' | 'weeks'
    readonly label: string
    readonly value: string
    readonly attrs: Readonly<Record<string, string>>
    readonly typed: (value: string) => M
  },
  lack: Lack | null
) =>
  h.label
    .key(field.at)
    .class('dose-field')
    .children(
      field.label,
      h.input
        .ref(Input.at(field.at))
        .attrs({ autocomplete: 'off', 'aria-invalid': isAt(lack, field.at), ...field.attrs })
        .value(field.value)
        .on('input', ({ value }) => field.typed(value))
    )

const LongField = <M>(
  h: Html.H<M>,
  field: {
    readonly label: string
    readonly value: string
    readonly rows: string
    readonly max: string
    readonly typed: (value: string) => M
  },
  lack: Lack | null
) =>
  h.label
    .key('long')
    .class('dose-field')
    .children(
      field.label,
      h.textarea
        .ref(Area)
        .attrs({ rows: field.rows, maxlength: field.max, 'aria-invalid': isAt(lack, 'lines') })
        .value(field.value)
        .on('input', ({ value }) => field.typed(value))
    )

interface Offer<A> {
  readonly value: A
  readonly words: string
}

const Choice = <M, A extends string>(
  h: Html.H<M>,
  field: {
    readonly label: string
    readonly value: A
    readonly options: ReadonlyArray<Offer<A>>
    readonly typed: (value: A) => M
  },
  lack: Lack | null
) =>
  h.label
    .key('choice')
    .class('dose-field')
    .children(
      field.label,
      h.select
        .ref(Select)
        .attr('aria-invalid', isAt(lack, 'action'))
        .value(field.value)
        .on('change', ({ value }) =>
          field.typed(
            Option.match(
              Arr.findFirst(field.options, (option) => option.value === value),
              { onNone: () => field.value, onSome: (option) => option.value }
            )
          )
        )
        .children(
          Arr.map(field.options, (option) =>
            h.option.key(option.value).attr('value', option.value).children(option.words)
          )
        )
    )

const optionsOf = <A extends string>(names: Readonly<Record<A, string>>, some: ReadonlyArray<A>) =>
  Arr.map(some, (value): Offer<A> => ({ value, words: names[value] }))

const CADENCES: Readonly<Record<Cadence, string>> = {
  daily: 'Chaque jour',
  weekly: 'Chaque semaine',
}

const FIGURES_ASKED = 'Choisis de 1 à 4 chiffres.'

// The figures the goal can have, and those the block has
const FiguresField = <M>(
  h: Html.H<M>,
  form: Extract<Form, { readonly kind: 'figures' }>,
  around: Around,
  typed: Typed<M>
) => {
  const { figures } = form
  return h.div
    .key('figures')
    .attrs({ role: 'group', 'aria-label': FIGURES_ASKED })
    .children(
      h.p.class('dose-text').children(FIGURES_ASKED),
      h.ul.class('coach-marks').children(
        Arr.map(Arr.union(offered(around).figures, figures), (figure) => {
          const done = figures.includes(figure)
          const others = Arr.filter(figures, (one) => one !== figure)
          return h.li.key(figure).children(
            h.div.class('coach-mark-line').children(
              Mark(h, {
                words: FIGURES[figure],
                by: null,
                done,
                pending: false,
                clicked: typed({ ...form, figures: done ? others : [...others, figure] }),
              })
            )
          )
        })
      )
    )
}

// What each kind asks beside its title
const Fields = <M>(h: Html.H<M>, { form, lack, around }: Setting, typed: Typed<M>) => {
  switch (form.kind) {
    case 'session': {
      return [
        Choice(
          h,
          {
            label: 'Action de la méthode',
            value: form.action,
            options: Arr.map(timedIn(around), ({ id, text }) => ({
              value: String(id),
              words: text,
            })),
            typed: (action) => typed({ ...form, action }),
          },
          lack
        ),
        LongField(
          h,
          {
            label: 'Consigne (facultative)',
            value: form.prompt,
            rows: '3',
            max: '300',
            typed: (prompt) => typed({ ...form, prompt }),
          },
          lack
        ),
      ]
    }
    case 'figures': {
      return [FiguresField(h, form, around, typed)]
    }
    case 'chart': {
      return [
        Choice(
          h,
          {
            label: 'Donnée',
            value: form.series,
            options: optionsOf(SERIES, Arr.union(offered(around).series, [form.series])),
            typed: (series) => typed({ ...form, series }),
          },
          lack
        ),
        TextField(
          h,
          {
            at: 'weeks',
            label: 'Nombre de semaines (4 à 16)',
            value: form.weeks,
            attrs: { type: 'number', inputmode: 'numeric', min: '4', max: '16' },
            typed: (weeks) => typed({ ...form, weeks }),
          },
          lack
        ),
      ]
    }
    case 'milestones': {
      return [
        h.label
          .key('completed')
          .class('switch')
          .children(
            h.span.class('switch-words').children('Montrer les jalons validés'),
            h.input
              .attrs({ type: 'checkbox', role: 'switch' })
              .checked(form.completed)
              .on('change', ({ checked }) => typed({ ...form, completed: checked }))
          ),
      ]
    }
    case 'list': {
      return [
        LongField(
          h,
          {
            label: 'Une ligne par élément, 20 au maximum',
            value: form.lines,
            rows: '6',
            max: '3220',
            typed: (lines) => typed({ ...form, lines }),
          },
          lack
        ),
      ]
    }
    case 'question': {
      return [
        Choice(
          h,
          {
            label: 'Fréquence',
            value: form.cadence,
            options: optionsOf(CADENCES, CadenceJson.literals),
            typed: (cadence) => typed({ ...form, cadence }),
          },
          lack
        ),
      ]
    }
    case 'note': {
      return [
        LongField(
          h,
          {
            label: 'Texte',
            value: form.text,
            rows: '3',
            max: '1000',
            typed: (text) => typed({ ...form, text }),
          },
          lack
        ),
      ]
    }
  }
}

export const BlockForm = <M>(
  h: Html.H<M>,
  setting: Setting,
  on: { readonly typed: Typed<M>; readonly submitted: M; readonly gaveUp: M }
) => {
  const { id, form, lack } = setting
  const { name, icon } = KINDS[form.kind]
  const isQuestion = form.kind === 'question'
  return h.form
    .key(`setting ${id}`)
    .class('card screen-slim screen-form')
    .attr('novalidate', '')
    .on('submit', on.submitted)
    .children(
      h.p.class('kicker').children(Icon(h, icon, 16), 'Réglages du bloc'),
      h.h2(name),
      TextField(
        h,
        {
          at: 'title',
          label: isQuestion ? 'Question' : 'Titre',
          value: form.title,
          attrs: { type: 'text', maxlength: isQuestion ? '200' : '80' },
          typed: (title) => on.typed({ ...form, title }),
        },
        lack
      ),
      ...Fields(h, setting, on.typed),
      ErrorLine(h, lack?.words ?? null),
      h.div
        .class('screen-actions')
        .children(
          h.button.attr('type', 'submit').class('primary').children('Valider le bloc'),
          h.button
            .attr('type', 'button')
            .class('game-link')
            .on('click', on.gaveUp)
            .children('Annuler')
        )
    )
}
