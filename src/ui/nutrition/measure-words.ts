import { fmt, signed } from '../../format.ts'
import type { Part } from '../../nutrition/measure.ts'

import { dateSaid } from './words.ts'

// The words of the body's measurements, shared by their pages (/nutrition/mensurations)

export const PART_NAMES: Record<Part, string> = {
  waist: 'Taille',
  chest: 'Poitrine',
  shoulders: 'Épaules',
  left_arm: 'Bras gauche',
  right_arm: 'Bras droit',
  left_thigh: 'Cuisse gauche',
  right_thigh: 'Cuisse droite',
  hips: 'Hanches',
}

export const NOT_LOADED = 'Les mensurations ne se chargent pas.'
export const NONE_YET = 'Aucune mesure pour le moment.'

export const cm = (value: number) => `${fmt(value, 1)}\u00A0cm`

// −1 cm, +0,5 cm, 0 cm
export const changeWords = (change: number) => `${signed(change, 1)}\u00A0cm`

// The way to the erasing of a day's sheet, whatever its count
export const eraseWords = (day: string, today: string) =>
  `Effacer les mesures du ${dateSaid(day, today)}`

// Its button, and with its day the question
export const eraseAsked = (count: number) =>
  count === 1 ? 'Effacer la mesure' : `Effacer les ${count} mesures`
