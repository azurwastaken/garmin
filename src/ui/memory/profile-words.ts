import { Array as Arr, Option } from 'effect'

import { dayMonth, numberWord, quoted, withYear } from '../../format.ts'
import { FactCategoryJson, keptOf, CATEGORY_LABELS, waitingOf } from '../../profile/fact.ts'
import type { Fact, FactCategory, Facts, KeptFact } from '../../profile/fact.ts'
import type { AppRoute } from '../routes.ts'

// What the tab « À mon sujet » shows by its address, and what it says, in French

// The list, or in its place a form or the question before a fact goes
export type Screen =
  | { readonly _tag: 'List' }
  | { readonly _tag: 'Add' }
  | { readonly _tag: 'Edit'; readonly fact: Fact }
  | { readonly _tag: 'Erase'; readonly fact: Fact }

// The two that a form is
export type Writing = Extract<Screen, { readonly _tag: 'Add' | 'Edit' }>

const LIST: Screen = { _tag: 'List' }

// One that is no longer there, or that the address does not name, leaves the list
export const screenOf = (
  { form, id }: Extract<AppRoute, { readonly _tag: 'Profile' }>['search'],
  facts: Facts
): Screen => {
  if (form === undefined || form === 'add') {
    return form === undefined ? LIST : { _tag: 'Add' }
  }
  return Option.match(
    Arr.findFirst(facts, (fact) => fact.id === id),
    {
      onNone: () => LIST,
      onSome: (fact): Screen =>
        form === 'edit' ? { _tag: 'Edit', fact } : { _tag: 'Erase', fact },
    }
  )
}

// The page's name to the browser, and over a form its own
export const titleOf = (screen: Screen) => {
  switch (screen._tag) {
    case 'List': {
      return 'À mon sujet'
    }
    case 'Add': {
      return 'Ajouter une information'
    }
    case 'Edit': {
      return screen.fact.confirmed ? 'Modifier l’information' : 'Modifier la proposition'
    }
    case 'Erase': {
      return screen.fact.confirmed ? 'Effacer cette information ?' : 'Effacer cette proposition ?'
    }
  }
}

export const profileLead = (screen: Screen, facts: Facts) => {
  if (screen._tag !== 'List') {
    return 'Tu choisis ce que le coach peut retenir.'
  }
  const waiting = waitingOf(facts).length
  if (waiting > 0) {
    return waiting === 1
      ? 'Il te reste une proposition de Claude à relire.'
      : `Tu as ${numberWord(waiting) ?? waiting} propositions de Claude à relire.`
  }
  return keptOf(facts).length === 0
    ? 'Que veux-tu que le coach garde en tête ?'
    : 'Voici ce que le coach peut utiliser pour te répondre.'
}

export interface KeptCategory {
  readonly category: FactCategory
  // The latest first
  readonly facts: Arr.NonEmptyReadonlyArray<KeptFact>
}

// The categories that hold something, in their order
export const categoriesOf = (facts: Facts): ReadonlyArray<KeptCategory> => {
  const kept = Arr.reverse(keptOf(facts))
  return Arr.flatMap(FactCategoryJson.literals, (category) => {
    const inside = Arr.filter(kept, (fact) => fact.category === category)
    return Arr.isReadonlyArrayNonEmpty(inside) ? [{ category, facts: inside }] : []
  })
}

// 12 nov., 12 nov. 2025
export const addedOn = (fact: Fact, today: string) => withYear(dayMonth, fact.added_on, today)

export const SOURCES: Record<KeptFact['source'], string> = {
  user: 'Moi',
  claude: 'Claude · confirmé',
  experiment: 'Essai',
}

// What a write says once it is done
export const keptSaid = (category: FactCategory) =>
  `Information gardée dans ${quoted(CATEGORY_LABELS[category])}.`
export const savedSaid = (screen: Writing, category: FactCategory) => {
  if (screen._tag === 'Edit') {
    return screen.fact.confirmed ? 'Information modifiée.' : keptSaid(category)
  }
  return `Information ajoutée dans ${quoted(CATEGORY_LABELS[category])}.`
}
export const erasedSaid = ({ confirmed }: Fact) =>
  confirmed ? 'Information effacée.' : 'Proposition effacée.'
