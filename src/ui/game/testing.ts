import { instantOf } from '../../caffeine/intake.ts'
import type { Feat } from '../../game/achievements.ts'
import type { GameView } from '../../game/game.ts'
import type { PillarRank } from '../../game/ranks.ts'
import type { GoalRecords } from '../../game/records.ts'

// A made-up view of the /progression page, today Thursday 24 December 2026, for its tests: a goal
// counted in hours, one in times, the body's three domains, two lifts, two feats earned

export const TODAY = '2026-12-24'
const PIANO = instantOf(Date.parse('2026-09-07T07:00:00.000Z'))
const READING = instantOf(Date.parse('2026-11-02T18:00:00.000Z'))

export const PIANO_RANK: PillarRank = {
  id: PIANO,
  kind: 'goal',
  label: 'Apprendre le piano',
  level: 4,
  tier: 'Régulier',
  progress: 0.99,
  gate: 'Valide un jalon pour passer au niveau suivant.',
  done: 'Tu as cumulé 32 h sur «\u00A0Apprendre le piano\u00A0».',
  window: 'Depuis le début de l’objectif',
  metrics: [
    { label: 'Durée cumulée', value: '32 h', unit: 'sur 30 h' },
    { label: 'Jalons validés', value: '2', unit: 'sur 3' },
  ],
}
export const READING_RANK: PillarRank = {
  id: READING,
  kind: 'goal',
  label: 'Lire vingt livres',
  level: 2,
  tier: 'Débutant',
  progress: 0.6,
  gate: 'Encore 6 fois et un jalon pour atteindre le niveau 3.',
  done: 'Tu as pratiqué neuf fois pour «\u00A0Lire vingt livres\u00A0».',
  window: 'Depuis le début de l’objectif',
  metrics: [
    { label: 'Nombre de fois', value: '9', unit: 'sur 15' },
    { label: 'Jalons validés', value: '0', unit: 'sur 1' },
  ],
}
export const ENDURANCE: PillarRank = {
  id: null,
  kind: 'endurance',
  label: 'Endurance',
  level: 6,
  tier: 'Solide',
  progress: 0.92,
  gate: 'Encore 4 h d’endurance pour atteindre le niveau 7.',
  done: null,
  window: 'Sur les 90 derniers jours',
  metrics: [
    { label: 'Activité aérobie', value: '46 h', unit: 'sur 50 h' },
    { label: 'Semaines actives', value: '11', unit: 'sur 13' },
    { label: 'VO₂ max', value: '48', unit: 'ml/kg/min' },
  ],
}
const STRENGTH: PillarRank = {
  id: null,
  kind: 'strength',
  label: 'Renfo',
  level: 4,
  tier: 'Régulier',
  progress: 0.89,
  gate: 'Encore 2 séances pour atteindre le niveau 5.',
  done: null,
  window: 'Sur les 90 derniers jours',
  metrics: [
    { label: 'Séances terminées', value: '17', unit: 'sur 19' },
    { label: 'Force estimée', value: '1,28', unit: '× ton poids' },
  ],
}
const RECOVERY: PillarRank = {
  id: null,
  kind: 'recovery',
  label: 'Récupération',
  level: 7,
  tier: 'Avancé',
  progress: 0.95,
  gate: 'Encore 1 nuit de 7 h ou plus pour atteindre le niveau 8.',
  done: null,
  window: 'Sur les 28 derniers jours',
  metrics: [{ label: 'Nuits de 7 h ou plus', value: '21', unit: 'sur 22' }],
}

export const PIANO_RECORDS: GoalRecords = {
  id: PIANO,
  title: 'Apprendre le piano',
  best_week: { week: '2026-12-14', times: 5, minutes: 250 },
  longest_row: 4,
  longest: { day: '2026-12-19', minutes: 80 },
}
// Counted in times, no week held yet
export const READING_RECORDS: GoalRecords = {
  id: READING,
  title: 'Lire vingt livres',
  best_week: { week: '2026-12-21', times: 3, minutes: null },
  longest_row: null,
  longest: null,
}

export const FIRST_MILESTONE: Feat = {
  id: 'first_boss',
  title: 'Premier jalon',
  detail: 'Tu as validé un premier jalon pour «\u00A0Apprendre le piano\u00A0».',
  state: 'earned',
  on: '2026-11-20',
}
export const HABIT: Feat = {
  id: 'habit_anchored',
  title: 'Habitude ancrée',
  detail: 'Tu as tenu au moins 80 % de ton programme pendant quatre semaines de suite.',
  state: 'earned',
  on: '2026-12-20',
}
export const COMEBACK = {
  id: 'comeback',
  title: 'Retour au sommet',
  detail: 'Après un changement, retrouve ton rythme pendant deux semaines de suite.',
  state: 'under_way',
  now: 0,
  target: 2,
  unit: 'semaines',
} as const satisfies Feat
export const HOURS: Feat = {
  id: 'hours_100',
  title: 'Cent heures',
  detail: 'Cumule 100 h sur un même objectif.',
  state: 'under_way',
  now: 32,
  target: 100,
  unit: 'h',
}
// No weigh-in to hold a lift against
export const HEAVY: Feat = {
  id: 'strength_15bw',
  title: 'Une fois et demie ton poids',
  detail: 'Atteins une force estimée de 1,5 fois ton poids sur un exercice polyarticulaire.',
  state: 'unmeasured',
}
const BLOCK: Feat = {
  id: 'strength_block_8w',
  title: 'Huit semaines de renfo',
  detail: 'Suis le rythme prévu par ton programme pendant huit semaines de suite.',
  state: 'under_way',
  now: 6,
  target: 8,
  unit: 'semaines',
}

export const VIEW: GameView = {
  today: TODAY,
  pillars: [PIANO_RANK, READING_RANK, ENDURANCE, STRENGTH, RECOVERY],
  records: {
    goals: [PIANO_RECORDS, READING_RECORDS],
    lifts: [
      { key: 'SQUAT/LEG_PRESS', name: 'Presse à cuisses', top_kg: 80, e1rm_kg: 96 },
      {
        key: 'CALF_RAISE/STANDING_CALF_RAISE',
        name: 'Mollets debout',
        top_kg: 12.5,
        e1rm_kg: null,
      },
    ],
  },
  feats: [FIRST_MILESTONE, HABIT, COMEBACK, HOURS, HEAVY, BLOCK],
}

// The body's domains alone, nothing of them recorded yet
const waiting = (rank: PillarRank, gate: string): PillarRank => ({
  ...rank,
  level: 1,
  tier: 'Débutant',
  progress: 0,
  gate,
  done: null,
  window: 'En attente des premières données.',
  metrics: [],
})

// A first day, the goals and the strength on
export const FRESH: GameView = {
  today: TODAY,
  pillars: [
    waiting(PIANO_RANK, 'Note ta première séance.'),
    waiting(ENDURANCE, 'Une première sortie lancera ton suivi.'),
    waiting(STRENGTH, 'Termine ta première séance de renfo.'),
    waiting(RECOVERY, 'Tes premières nuits apparaîtront ici.'),
  ],
  records: { goals: [], lifts: [] },
  feats: [
    {
      id: 'first_boss',
      title: 'Premier jalon',
      detail: 'Valide un premier jalon dans un objectif.',
      state: 'under_way',
      now: 0,
      target: 1,
      unit: 'jalon',
    },
    COMEBACK,
    HEAVY,
  ],
}
