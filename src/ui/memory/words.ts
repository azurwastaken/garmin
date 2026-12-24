import { addDays } from '../../days.ts'
import { longDay, withYear } from '../../format.ts'
import type { Due } from '../../memory/due.ts'
import type { Thing } from '../../memory/thing.ts'

// What the memory's rows and its box say of a date, in French

const at = (said: string, due: Due) => (due.clock === null ? said : `${said} à ${due.clock}`)

// A row's date: hier, aujourd’hui, demain, else the day in full (its year when not this one)
export const whenWords = (due: Due, today: string) => {
  const near: Readonly<Record<string, string>> = {
    [addDays(today, -1)]: 'hier',
    [today]: 'aujourd’hui',
    [addDays(today, 1)]: 'demain',
  }
  return at(near[due.day] ?? withYear(longDay, due.day, today), due)
}

// A date kept, in full: « vendredi 25 décembre à 14:00 », or « sans date »
export const dueWords = (due: Due | null, today: string) =>
  due === null ? 'sans date' : at(withYear(longDay, due.day, today), due)

// What the box says back once it kept: what was understood in full, so a wrong date is seen
export const keptWords = (kept: ReadonlyArray<Thing>, today: string) => {
  const [thing] = kept
  if (kept.length > 1 || thing === undefined) {
    return `${kept.length} choses gardées.`
  }
  return thing.due === null ? 'Gardé, sans date.' : `Gardé pour le ${dueWords(thing.due, today)}.`
}
