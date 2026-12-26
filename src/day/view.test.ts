import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import type { Brief, Span } from './day.ts'
import {
  activity,
  caffeine,
  dayInput,
  food,
  night,
  pain,
  planned,
  readings,
  session,
  tooFew,
} from './testing.ts'
import type { Situation } from './testing.ts'
import { dayViewOf } from './view.ts'

const textOf = (span: Span) => (typeof span === 'string' ? span : span.text)
const said = (brief: Brief) => [
  brief.hello,
  ...Arr.map(brief.lines, (line) => Arr.join(Arr.map(line, textOf), '')),
  ...(brief.action === null ? [] : [`[${brief.action.label} → ${brief.action.href}]`]),
]

const CASES: ReadonlyArray<readonly [string, Situation, ReadonlyArray<string>]> = [
  [
    'good night and a session',
    { clock: '07:42', planned: [session('Footing 45’')] },
    ['Bonjour.', 'Tu as bien dormi, 7 h 21, et ton cœur est calme.', 'Fais la séance prévue.'],
  ],
  [
    'short night but the body ready',
    { clock: '07:42', night: night(19_800), planned: [session('Footing 45’')] },
    ['Bonjour.', 'Nuit courte, 5 h 30, mais ton corps est prêt.', 'Fais la séance prévue.'],
  ],
  [
    'orange',
    {
      clock: '07:42',
      readings: readings({ hrv: 31 }),
      planned: [
        session('Seuil 3×10', {
          kind: 'quality',
          steps: 'warmup 15:00\n3× [interval 10:00 HR zone 4]',
        }),
      ],
    },
    ['Bonjour.', 'Tu as dormi 7 h 21, mais ton corps récupère encore.', "Remplace par 30' facile."],
  ],
  [
    'red',
    {
      clock: '07:42',
      readings: readings({ hrv: 31, resting_hr: 62 }),
      planned: [session('Footing 45’')],
    },
    [
      'Bonjour.',
      'Tu as dormi 7 h 21, mais ton corps demande du repos.',
      'Repos : saute cette séance facile.',
    ],
  ],
  [
    'no night yet',
    { clock: '06:10', readings: readings(null), night: null, planned: [session('Footing 45’')] },
    ['Bonjour.', 'La montre n’a pas encore envoyé ta nuit.', 'Fais la séance prévue.'],
  ],
  [
    'too few nights',
    { clock: '07:42', readings: readings().slice(-3), plan: tooFew },
    [
      'Bonjour.',
      'Encore quelques nuits avant de lire ta récupération.',
      "Rien de prévu : repos, ou 30' facile au plus.",
    ],
  ],
  [
    'ill',
    {
      clock: '08:00',
      statuses: [{ from: '2026-12-06', kind: 'ill', note: 'Rhume' }],
      planned: [session('Footing 45’')],
    },
    ['Bonjour.', 'Tu es malade, le repos passe avant tout.', 'Repos : saute cette séance facile.'],
  ],
  [
    'injured',
    {
      clock: '08:00',
      statuses: [{ from: '2026-12-01', kind: 'injured', note: 'Entorse' }],
      planned: [session('Footing 45’')],
    },
    [
      'Bonjour.',
      'Tu te remets d’une blessure.',
      'Tu as bien dormi, 7 h 21, et ton cœur est calme.',
      "Pas de course aujourd'hui : repos.",
    ],
  ],
  [
    'away',
    {
      clock: '08:00',
      statuses: [{ from: '2026-12-05', to: '2026-12-12', kind: 'travel', note: 'Lyon' }],
      planned: [session('Footing 45’')],
    },
    [
      'Bonjour.',
      'Tu es en voyage.',
      'Tu as bien dormi, 7 h 21, et ton cœur est calme.',
      'Fais la séance prévue.',
    ],
  ],
  [
    'no session',
    { clock: '07:42' },
    [
      'Bonjour.',
      'Tu as bien dormi, 7 h 21, et ton cœur est calme.',
      'Rien de prévu : repos, ou une sortie libre facile.',
    ],
  ],
  [
    'session done',
    { clock: '10:30', activities: [activity(1, '08:00')], planned: [session('Footing 45’')] },
    [
      'Bonjour.',
      'Tu as bien dormi, 7 h 21, et ton cœur est calme.',
      'Séance du jour faite : place à la récupération.',
    ],
  ],
  [
    'two sessions',
    {
      clock: '07:42',
      planned: [
        session('Footing 45’'),
        session('Renfo A', { sport: 'strength_training', kind: 'strength' }),
      ],
    },
    ['Bonjour.', 'Tu as bien dormi, 7 h 21, et ton cœur est calme.', 'Fais les séances prévues.'],
  ],
  [
    'a pain that caps running',
    { clock: '07:42', pains: [pain(3)], planned: [session('Footing 45’')] },
    [
      'Bonjour.',
      'Tu as bien dormi, 7 h 21, et ton cœur est calme.',
      'Fais la séance prévue en facile, arrête si la douleur dépasse 3/10.',
      'Tendon rotulien, côté droit, à 3 sur 10.',
    ],
  ],
  [
    'the afternoon with the session still to do',
    { clock: '15:20', planned: [session('Footing 45’')] },
    ['Bon après-midi.', 'Ta séance n’est pas encore faite.', 'Fais la séance prévue.'],
  ],
  [
    'the evening with food left to eat',
    {
      clock: '19:30',
      activities: [
        activity(1, '12:15', { sport: 'cycling', minutes: 124, elapsed_minutes: 130, km: 61 }),
      ],
      planned: [session('Vélo 2 h', { sport: 'cycling' })],
      food: food([{ kcal: 1800, protein_g: 108 }]),
    },
    [
      'Bonsoir.',
      'Séance faite, 2 h 04 de vélo.',
      'Il te manque 22 g de protéines.',
      'Au lit vers 23:10 pour 8 h de sommeil.',
      '[Noter le dîner → /repas]',
    ],
  ],
  [
    'over the target',
    { clock: '21:00', food: food([{ kcal: 2700, protein_g: 140 }]) },
    [
      'Bonsoir.',
      'Tu as dépassé ta cible de 300 kcal, rien de grave.',
      'Au lit vers 23:10 pour 8 h de sommeil.',
      '[Noter le dîner → /repas]',
    ],
  ],
  [
    'everything done',
    {
      clock: '17:00',
      activities: [activity(1, '07:00')],
      planned: [session('Footing 45’')],
      plan: tooFew,
    },
    ['Bon après-midi.', 'Séance faite, 45 min de course.', 'Tout est fait pour aujourd’hui.'],
  ],
  [
    'bedtime near',
    {
      clock: '22:00',
      activities: [activity(1, '07:00')],
      planned: [session('Footing 45’')],
      food: food([{ kcal: 2300, protein_g: 128 }]),
    },
    ['Bonsoir.', 'Au lit vers 23:10 pour 8 h de sommeil.', 'Séance faite, 45 min de course.'],
  ],
  [
    'past midnight',
    { clock: '00:40' },
    ['Il est tard.', 'Couche-toi maintenant, chaque heure de sommeil compte.'],
  ],
  [
    'only the core on',
    { clock: '07:42', today_on: false, planned: [session('Footing 45’')] },
    ['Bonjour.', 'Tu as dormi 7 h 21.'],
  ],
  [
    'an empty database',
    {
      clock: '09:00',
      readings: [],
      night: null,
      plan: tooFew,
      garmin: { connected: false, trouble: 'Garmin non connecté', syncing: false, last_ok: null },
    },
    [
      'Bonjour.',
      'Connecte ta montre Garmin pour que ta journée se remplisse.',
      '[Connecter Garmin → /garmin]',
    ],
  ],
  [
    'breakfast to note',
    { clock: '07:42', food: food([]), caffeine: caffeine() },
    [
      'Bonjour.',
      'Tu as bien dormi, 7 h 21, et ton cœur est calme.',
      'Rien de prévu : repos, ou une sortie libre facile.',
      '[Noter le petit-déjeuner → /repas]',
    ],
  ],
  [
    'the evening, session not done',
    { clock: '20:30', planned: [session('Footing 45’')] },
    [
      'Bonsoir.',
      'La séance n’est pas faite, ce n’est pas grave.',
      'Au lit vers 23:10 pour 8 h de sommeil.',
    ],
  ],
]

describe('the brief', () => {
  test.for(CASES)('%s', ([, situation, expected]) => {
    expect(said(dayViewOf(dayInput(situation)).brief)).toStrictEqual(expected)
  })
})
