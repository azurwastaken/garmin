import { Array as Arr } from 'effect'

import type { BloodMarker, BloodRow } from '../../blood/analysis.ts'
import type { MarkerKey } from '../../blood/markers.ts'
import { fmt } from '../../format.ts'

// What /bilans says in French, without I/O: each marker in plain words before the lab's term, the
// page's sentence, and where a value stands against the lab's range. Words that describe, never a
// disease.

// What each marker measures, as one says it to someone who never read a lab report
export const PLAIN: Record<MarkerKey, string> = {
  hemoglobin: 'Ce qui porte l’oxygène',
  hematocrit: 'Part des globules rouges',
  leukocytes: 'Globules blancs',
  neutrophils: 'Globules blancs des premières défenses',
  lymphocytes: 'Globules blancs de l’immunité',
  platelets: 'Ce qui fait coaguler',
  ferritin: 'Réserves de fer',
  iron: 'Fer qui circule',
  transferrin: 'Transporteur du fer',
  transferrin_saturation: 'Remplissage du transporteur de fer',
  glucose: 'Sucre à jeun',
  hba1c: 'Sucre moyen des trois derniers mois',
  insulin: 'Hormone qui fait baisser le sucre',
  creatinine: 'Déchet des muscles filtré par les reins',
  egfr: 'Filtre des reins, estimé',
  cystatin_c: 'Autre repère du filtre des reins',
  urea: 'Déchet des protéines filtré par les reins',
  uric_acid: 'Déchet éliminé par les reins',
  cholesterol: 'Tout le cholestérol',
  hdl: 'Cholestérol ramené au foie',
  ldl: 'Cholestérol qui se dépose dans les artères',
  non_hdl: 'Cholestérol hors HDL',
  triglycerides: 'Graisses du sang',
  apob: 'Particules qui portent le cholestérol LDL',
  lpa: 'Particule de cholestérol fixée par les gènes',
  sodium: 'Sel du sang',
  potassium: 'Sel du cœur et des muscles',
  chloride: 'Sel du sang, avec le sodium',
  calcium: 'Calcium du sang',
  adjusted_calcium: 'Calcium, corrigé de l’albumine',
  magnesium: 'Minéral des muscles et des nerfs',
  phosphate: 'Minéral des os',
  ast: 'Enzyme du foie et des muscles',
  alt: 'Enzyme du foie surtout',
  ggt: 'Enzyme du foie',
  alp: 'Enzyme du foie et des os',
  ldh: 'Enzyme de tous les tissus',
  ck: 'Enzyme des muscles',
  bilirubin: 'Pigment que traite le foie',
  crp: 'Signe d’inflammation',
  tsh: 'Hormone qui commande la thyroïde',
  ft4: 'Hormone de la thyroïde',
  ft3: 'Hormone active de la thyroïde',
  vitamin_d: 'Vitamine du soleil et des os',
  vitamin_b12: 'Vitamine du sang et des nerfs',
  folate: 'Vitamine B9',
  testosterone: 'Hormone sexuelle',
  cortisol: 'Hormone du stress et du réveil',
  albumin: 'Principale protéine du sang',
  total_protein: 'Toutes les protéines du sang',
}

const COUNTS = ['Aucune', 'Une', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept', 'Huit', 'Neuf']

// « Trois », past nine in figures
const counted = (count: number) => COUNTS[count] ?? fmt(count)

export const isUrgent = (row: Pick<BloodRow, 'level'>) =>
  row.level.urgent.kind === 'low' || row.level.urgent.kind === 'high'

// The page's sentence: how many values sit in the lab's range, how many to look at first, and
// first of all a value a lab would phone a doctor for
export const bloodLead = (rows: ReadonlyArray<Pick<BloodRow, 'level' | 'place'>>): string => {
  const total = rows.length
  const inside = Arr.filter(rows, (row) => row.level.range === 'normal').length
  const look = Arr.filter(rows, (row) => row.place === 'look').length
  const urgent = Arr.filter(rows, isUrgent).length
  const alarm =
    urgent === 0
      ? ''
      : `${urgent === 1 ? 'Une valeur est' : `${counted(urgent)} valeurs sont`} au niveau où un labo appelle le médecin. `
  const ranged = () => {
    if (inside === total) {
      return total === 1
        ? 'Ta valeur est dans la norme du labo.'
        : `Tes ${fmt(total)} valeurs sont dans la norme du labo.`
    }
    if (inside === 0) {
      return total === 1
        ? 'Ta valeur n’est pas dans la norme du labo.'
        : `Aucune de tes ${fmt(total)} valeurs n’est dans la norme du labo.`
    }
    return `${fmt(inside)} ${inside === 1 ? 'valeur' : 'valeurs'} sur ${fmt(total)} ${inside === 1 ? 'est' : 'sont'} dans la norme du labo.`
  }
  const first = () => {
    if (look === 0) {
      return ''
    }
    const still = inside === total ? ' quand même' : ''
    return look === 1
      ? ` Une est${still} à regarder d’abord.`
      : ` ${counted(look)} sont${still} à regarder d’abord.`
  }
  return `${alarm}${ranged()}${first()}`
}

// A bound as the lab printed it, in French figures
const bound = (value: number) => fmt(value, 3)

// The lab's range in words: « 30 à 400 », « au moins 30 », « au plus 5 »; null without one
export const rangeOf = ({ low, high }: Pick<BloodMarker, 'low' | 'high'>): string | null => {
  if (low !== null && high !== null) {
    return `${bound(low)} à ${bound(high)}`
  }
  if (low !== null) {
    return `au moins ${bound(low)}`
  }
  return high === null ? null : `au plus ${bound(high)}`
}

// Where a value stands against the range: the words a status carries, and its kind. Without a
// place on it: no range printed, or a « < » or « > » that does not say which side it falls
export const standing = (
  row: Pick<BloodRow, 'level'> & { readonly marker: Pick<BloodMarker, 'low' | 'high'> }
): { readonly words: string; readonly kind: 'good' | 'bad' | 'wait' } => {
  switch (row.level.range) {
    case 'low': {
      return { words: 'Sous la norme', kind: 'bad' }
    }
    case 'high': {
      return { words: 'Au-dessus de la norme', kind: 'bad' }
    }
    case 'normal': {
      return { words: 'Dans la norme', kind: 'good' }
    }
    case 'none': {
      return rangeOf(row.marker) === null
        ? { words: 'Pas de norme imprimée', kind: 'wait' }
        : { words: 'Pas de chiffre exact', kind: 'wait' }
    }
  }
}
