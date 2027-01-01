import { Array as Arr, Option, String as Str, pipe } from 'effect'
import { describe, expect, test } from 'vitest'

import { anatomyCatalog } from '../../test/fixtures.ts'
import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'
import { quoted, sessionName } from '../format.ts'
import { goalView, knownOn, pianoGoal, PLAY } from '../goals/testing.ts'
import { bodyHistory } from '../journal/history.ts'
import type { Thing } from '../memory/thing.ts'
import type { MorningInputs } from '../morning/morning.ts'
import { bodyLead } from '../ui/body/words.ts'

import { painSubject } from './brief.ts'
import type { Brief, Span } from './day.ts'
import {
  activity,
  at,
  caffeine,
  DAY,
  dayInput,
  food,
  night,
  pain,
  planned,
  raceOn,
  readings,
  session,
  tooFew,
} from './testing.ts'
import type { Situation } from './testing.ts'
import { dayViewOf } from './view.ts'

const OFF = { connected: false, trouble: 'Garmin non connecté', syncing: false, last_ok: null }

const CHICKEN: Thing = {
  id: instantOf(at('06:00', '2026-12-01')),
  text: 'Sortir le poulet du congélateur',
  due: { day: DAY, clock: '19:00' },
  done: null,
}

// The programme's session of today, proposed and in no calendar
const PROPOSAL = {
  strength: {
    from: 'proposal' as const,
    title: 'Renfo A',
    exercises: [],
    flags: 0,
    moves: [],
    session: 'A',
    place: { best: 'home' as const, why: 'sans charge lourde' },
    min_days_apart: 2,
  },
}

const RENFO = session('Renfo A', { sport: 'strength_training', kind: 'strength', minutes: 40 })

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
    [
      'Bonjour.',
      'Tu as bien dormi, 7 h 21, et ton cœur est calme.',
      'Fais la séance prévue.',
      '[Voir la séance → /semaine]',
    ],
  ],
  [
    'short night but the body ready',
    { clock: '07:42', night: night(19_800), planned: [session('Footing 45’')] },
    [
      'Bonjour.',
      'Nuit courte, 5 h 30, mais ton corps est prêt.',
      'Fais la séance prévue.',
      '[Voir la séance → /semaine]',
    ],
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
    [
      'Bonjour.',
      'Tu as dormi 7 h 21, mais ton corps récupère encore.',
      'Remplace par 30 min en facile.',
      '[Voir la séance → /semaine]',
    ],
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
      'Repos conseillé. Tu peux sauter «\u00A0Footing 45’\u00A0».',
    ],
  ],
  [
    'no night yet',
    { clock: '06:10', readings: readings(null), night: null, planned: [session('Footing 45’')] },
    [
      'Bonjour.',
      'La montre n’a pas encore envoyé ta nuit.',
      'Fais la séance prévue.',
      '[Voir la séance → /semaine]',
    ],
  ],
  [
    'too few nights',
    { clock: '07:42', readings: readings().slice(-3), plan: tooFew },
    [
      'Bonjour.',
      'Encore quelques nuits avant de lire ta récupération.',
      'Rien de prévu, repos ou 30 min en facile au plus.',
    ],
  ],
  [
    'ill',
    {
      clock: '08:00',
      statuses: [{ from: '2026-12-06', kind: 'ill', note: 'Rhume' }],
      planned: [session('Footing 45’')],
    },
    [
      'Bonjour.',
      'Tu es malade, le repos passe avant tout.',
      'Tu peux sauter «\u00A0Footing 45’\u00A0».',
    ],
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
      'Repos, pas de course aujourd’hui.',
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
      '[Voir la séance → /semaine]',
    ],
  ],
  [
    'no session',
    { clock: '07:42' },
    [
      'Bonjour.',
      'Tu as bien dormi, 7 h 21, et ton cœur est calme.',
      'Rien de prévu, repos ou sortie libre facile.',
    ],
  ],
  [
    'session done',
    { clock: '10:30', activities: [activity(1, '08:00')], planned: [session('Footing 45’')] },
    [
      'Bonjour.',
      'Tu as bien dormi, 7 h 21, et ton cœur est calme.',
      'Séance du jour faite, place à la récupération.',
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
    [
      'Bonjour.',
      'Tu as bien dormi, 7 h 21, et ton cœur est calme.',
      'Fais les séances prévues.',
      '[Voir la séance → /semaine]',
    ],
  ],
  [
    'a pain that caps running',
    { clock: '07:42', pains: [pain(3)], planned: [session('Footing 45’')] },
    [
      'Bonjour.',
      'Tu as bien dormi, 7 h 21, et ton cœur est calme.',
      'Ton tendon rotulien droit est à 3 sur 10.',
      'Fais la séance prévue en facile, arrête si la douleur dépasse 3 sur 10.',
      '[Voir la séance → /semaine]',
    ],
  ],
  [
    'the afternoon with the session still to do',
    { clock: '15:20', planned: [session('Footing 45’')] },
    ['Bonjour.', 'Fais la séance prévue.', '[Voir la séance → /semaine]'],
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
      // The dinner is now: what is left to eat first, then tomorrow
      'Il te manque 22 g de protéines.',
      'Séance faite, 2 h 04 de vélo.',
      'Demain, repos.',
      '[Noter le dîner → /repas]',
    ],
  ],
  [
    'over the target',
    { clock: '21:00', food: food([{ kcal: 2700, protein_g: 140 }]) },
    ['Bonsoir.', 'Tu as dépassé ta cible de 300 kcal, rien de grave.', '[Noter le dîner → /repas]'],
  ],
  [
    'over the target with a food without its kcal',
    {
      clock: '21:00',
      food: food([
        { kcal: 2700, protein_g: 140 },
        { kcal: null, protein_g: 0 },
      ]),
    },
    [
      'Bonsoir.',
      'Tu as dépassé ta cible d’au moins 300 kcal, rien de grave.',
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
    ['Bonjour.', 'Séance faite, 45 min de course.', 'Tout est fait pour aujourd’hui.'],
  ],
  [
    'bedtime near, nothing more to eat though 40 g are missing',
    {
      clock: '22:00',
      activities: [activity(1, '07:00')],
      planned: [session('Footing 45’')],
      food: food([{ kcal: 2300, protein_g: 90 }]),
    },
    [
      'Bonsoir.',
      'Endormi vers 23:10, lever à 07:10.',
      'Séance faite, 45 min de course.',
      'Demain, repos.',
    ],
  ],
  [
    'past midnight',
    { clock: '00:40' },
    ['Il est tard.', 'Couche-toi maintenant. Tu peux encore dormir 6 h 30.'],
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
      'Rien de prévu, repos ou sortie libre facile.',
      '[Noter le petit-déjeuner → /repas]',
    ],
  ],
  [
    'the evening, session not done',
    { clock: '20:30', planned: [session('Footing 45’')] },
    ['Bonsoir.', 'Ta séance n’est pas faite, déplace-la ou laisse-la passer.', 'Demain, repos.'],
  ],
  [
    'early in the evening, two sessions left',
    { clock: '18:30', planned: [session('Footing 45’'), RENFO] },
    ['Bonsoir.', 'Fais les séances prévues.', 'Demain, repos.', '[Voir la séance → /semaine]'],
  ],
  [
    'the evening, two sessions not done',
    { clock: '20:30', planned: [session('Footing 45’'), RENFO] },
    [
      'Bonsoir.',
      'Tes séances ne sont pas faites, déplace-les ou laisse-les passer.',
      'Demain, repos.',
    ],
  ],
  [
    'the evening, one session done and one not',
    {
      clock: '20:30',
      planned: [session('Footing 45’'), RENFO],
      activities: [activity(1, '07:30', { sport: 'strength_training', minutes: 40, km: null })],
    },
    [
      'Bonsoir.',
      'Séance faite, 40 min de renfo.',
      'Il en reste une, déplace-la ou laisse-la passer.',
      'Demain, repos.',
    ],
  ],
  [
    'the evening, the programme’s proposal alone not done',
    { clock: '20:30', morning: PROPOSAL },
    ['Bonsoir.', 'Ta séance de renfo n’est pas faite, ce n’est pas grave.'],
  ],
  [
    'the evening, a session planned and the proposal not done',
    { clock: '20:30', planned: [session('Footing 45’')], morning: PROPOSAL },
    ['Bonsoir.', 'Ta séance n’est pas faite, déplace-la ou laisse-la passer.', 'Demain, repos.'],
  ],
  [
    'a pain with its everyday name, rising',
    {
      clock: '07:42',
      pains: [pain(2, 'vastus_lateralis_r', '2026-12-05'), pain(4, 'vastus_lateralis_r')],
      planned: [
        session('Seuil', { kind: 'quality', steps: 'warmup 15:00\n3× [interval 10:00 HR zone 4]' }),
      ],
    },
    [
      'Bonjour.',
      'Tu as bien dormi, 7 h 21, et ton cœur est calme.',
      'Ton quadriceps droit est à 4 sur 10, et ça monte.',
      'Remplace par 30 min en facile, arrête si la douleur dépasse 3 sur 10.',
      '[Voir la séance → /semaine]',
    ],
  ],
  [
    'an orange from a measure only missing',
    { clock: '07:42', readings: readings({ hrv: null }), planned: [session('Footing 45’')] },
    [
      'Bonjour.',
      'Tu as dormi 7 h 21, ta HRV n’a pas été mesurée cette nuit.',
      'Fais la séance prévue.',
      '[Voir la séance → /semaine]',
    ],
  ],
  [
    'an orange from a measure only missing, the watch off at night',
    {
      clock: '07:42',
      readings: readings({ hrv: null }),
      night: null,
      planned: [session('Footing 45’')],
    },
    [
      'Bonjour.',
      'Ta HRV n’a pas été mesurée cette nuit.',
      'Fais la séance prévue.',
      '[Voir la séance → /semaine]',
    ],
  ],
  [
    'away with a pain',
    {
      clock: '08:00',
      statuses: [{ from: '2026-12-05', to: '2026-12-12', kind: 'travel', note: 'Lyon' }],
      pains: [pain(3)],
      planned: [session('Footing 45’')],
    },
    [
      'Bonjour.',
      'Tu es en voyage.',
      'Ton tendon rotulien droit est à 3 sur 10.',
      'Fais la séance prévue en facile, arrête si la douleur dépasse 3 sur 10.',
      '[Voir la séance → /semaine]',
    ],
  ],
  [
    'Garmin disconnected, its nights kept',
    {
      clock: '07:42',
      planned: [session('Footing 45’')],
      garmin: { connected: false, trouble: 'Garmin non connecté', syncing: false, last_ok: null },
    },
    [
      'Bonjour.',
      'Tu as bien dormi, 7 h 21, et ton cœur est calme.',
      'Fais la séance prévue.',
      '[Voir la séance → /semaine]',
    ],
  ],
  [
    'bed past its hour, Garmin disconnected',
    { clock: '22:40', plan: planned(615), garmin: OFF },
    ['Bonsoir.', 'Il est l’heure de dormir. Tu peux encore dormir 8 h 30.'],
  ],
  [
    'late in the evening, before a bedtime past midnight',
    { clock: '23:05', plan: planned(750) },
    ['Il est tard.', 'Endormi vers 00:30, lever à 07:10.'],
  ],
  [
    'up early, two hours before the wake',
    { clock: '04:40', plan: planned(670, 1080) },
    [
      'Bonjour.',
      'Tu as bien dormi, 7 h 21, et ton cœur est calme.',
      'Rien de prévu, repos ou sortie libre facile.',
    ],
  ],
  [
    'in the night, Garmin disconnected',
    { clock: '02:30', garmin: OFF },
    ['Il est tard.', 'Couche-toi maintenant. Tu peux encore dormir 4 h 40.'],
  ],
  [
    'the session still to do while a thing is now',
    { clock: '18:30', planned: [session('Footing 45’')], things: [CHICKEN] },
    [
      'Bonsoir.',
      'N’oublie pas «\u00A0Sortir le poulet du congélateur\u00A0».',
      'Ta séance n’est pas faite, déplace-la ou laisse-la passer.',
      'Demain, repos.',
    ],
  ],
  [
    'Garmin disconnected, the day has its own',
    { clock: '15:00', activities: [activity(1, '07:00')], garmin: OFF },
    ['Bonjour.', 'Séance faite, 45 min de course.', 'Tout est fait pour aujourd’hui.'],
  ],
  [
    'a new account in the evening',
    {
      clock: '18:30',
      readings: [],
      plan: tooFew,
      night: null,
      garmin: OFF,
      food: food([]),
    },
    [
      'Bonsoir.',
      'Connecte ta montre Garmin pour que ta journée se remplisse.',
      'Rien de noté à manger aujourd’hui, note tes repas.',
      '[Connecter Garmin → /garmin]',
    ],
  ],
  [
    'a race tomorrow, and a pain',
    {
      clock: '07:42',
      planned: [session('Footing 20’')],
      pains: [pain(3)],
      races: [raceOn('2026-12-08')],
    },
    [
      'Bonjour.',
      'Demain, Ronde des Cratères, 26,3 km.',
      'Ton tendon rotulien droit est à 3 sur 10.',
      'Fais la séance prévue en facile, arrête si la douleur dépasse 3 sur 10.',
      '[Voir la séance → /semaine]',
    ],
  ],
  [
    'the evening before a race',
    { clock: '19:00', races: [raceOn('2026-12-08')], food: food([{ kcal: 2300, protein_g: 128 }]) },
    [
      'Bonsoir.',
      'Demain, Ronde des Cratères, 26,3 km.',
      'Endormi vers 23:10, lever à 07:10.',
      '[Noter le dîner → /repas]',
    ],
  ],
  [
    'the day of a race',
    { clock: '06:30', races: [raceOn(DAY)] },
    [
      'Bonjour.',
      'C’est jour de course, Ronde des Cratères, 26,3 km.',
      // The race's own plan: the morning does not know of the race
      'Suis ton plan, sans partir trop vite.',
    ],
  ],
  [
    'the day of a race, with a pain that stops a run',
    { clock: '06:30', races: [raceOn(DAY)], pains: [pain(5)] },
    [
      'Bonjour.',
      'C’est jour de course, Ronde des Cratères, 26,3 km.',
      'Ton tendon rotulien droit est à 5 sur 10.',
      'Pas de départ aujourd’hui, repos.',
    ],
  ],
  [
    'the day of a race, run',
    {
      clock: '15:00',
      races: [raceOn(DAY)],
      activities: [activity(1, '09:00', { minutes: 160, km: 26.3 })],
    },
    ['Bonjour.', 'Séance faite, 2 h 40 de course.', 'Tout est fait pour aujourd’hui.'],
  ],
  [
    'the day of a race, run without a distance',
    {
      clock: '15:00',
      races: [raceOn(DAY)],
      activities: [activity(1, '09:00', { minutes: 160, km: null })],
    },
    ['Bonjour.', 'Séance faite, 2 h 40 de course.', 'Tout est fait pour aujourd’hui.'],
  ],
  [
    'the day of a race, a warm-up done',
    {
      clock: '09:00',
      races: [raceOn(DAY)],
      activities: [activity(1, '08:10', { minutes: 10, elapsed_minutes: 10, km: 1.6 })],
    },
    [
      'Bonjour.',
      'C’est jour de course, Ronde des Cratères, 26,3 km.',
      'Suis ton plan, sans partir trop vite.',
    ],
  ],
  [
    'the day of a race, the ride to the start done',
    {
      clock: '13:00',
      races: [raceOn(DAY)],
      activities: [
        // As long as the race: a ride is never the race
        activity(1, '11:30', { sport: 'cycling', minutes: 50, elapsed_minutes: 50, km: 22 }),
      ],
    },
    [
      'Bonjour.',
      'C’est jour de course, Ronde des Cratères, 26,3 km.',
      'Suis ton plan, sans partir trop vite.',
    ],
  ],
  [
    'slept, and nothing measured yet',
    { clock: '07:10', readings: readings({ hrv: null, resting_hr: null }) },
    [
      'Bonjour.',
      'Tu as dormi 7 h 21, ta récupération n’est pas encore lue.',
      'Rien de prévu, repos ou 30 min en facile au plus.',
    ],
  ],
  [
    'no night, and Garmin refused the session',
    {
      clock: '07:10',
      readings: readings(null),
      night: null,
      garmin: { connected: true, trouble: 'Session Garmin refusée', syncing: false, last_ok: null },
    },
    [
      'Bonjour.',
      'La synchro Garmin a besoin de toi, ta nuit n’est pas arrivée.',
      'Rien de prévu, repos ou 30 min en facile au plus.',
    ],
  ],
  [
    'a pain gone',
    { clock: '07:42', pains: [pain(5, undefined, '2026-12-05'), pain(0)] },
    [
      'Bonjour.',
      'Tu as bien dormi, 7 h 21, et ton cœur est calme.',
      'Ton tendon rotulien droit ne fait plus mal.',
      'Rien de prévu, repos ou 30 min en facile au plus.',
    ],
  ],
  [
    'the afternoon, the protein behind no more than the kcal',
    { clock: '13:00', food: food([{ kcal: 500, protein_g: 40 }]) },
    [
      'Bonjour.',
      'Il te reste 1\u202F900 kcal à manger.',
      'Rien de prévu, repos ou sortie libre facile.',
      '[Noter le déjeuner → /repas]',
    ],
  ],
  [
    'the afternoon, the protein behind the kcal',
    { clock: '13:00', food: food([{ kcal: 1500, protein_g: 40 }]) },
    [
      'Bonjour.',
      'Il te manque 90 g de protéines.',
      'Rien de prévu, repos ou sortie libre facile.',
      '[Noter le déjeuner → /repas]',
    ],
  ],
  [
    'a new account in the afternoon',
    { clock: '15:00', readings: [], plan: tooFew, night: null, garmin: OFF },
    [
      'Bonjour.',
      'Connecte ta montre Garmin pour que ta journée se remplisse.',
      '[Connecter Garmin → /garmin]',
    ],
  ],
]

describe('the brief', () => {
  test.for(CASES)('%s', ([, situation, expected]) => {
    expect(said(dayViewOf(dayInput(situation)).brief)).toStrictEqual(expected)
  })
})

describe('the day', () => {
  test('leaves out the programme’s proposal while nothing came from the watch', () => {
    const sessions = (view: ReturnType<typeof dayViewOf>) =>
      Arr.filter([...view.moments, ...view.anytime], (moment) => moment.kind === 'session')
    const empty = dayViewOf(
      dayInput({
        clock: '10:00',
        readings: [],
        night: null,
        plan: tooFew,
        garmin: OFF,
        morning: PROPOSAL,
      })
    )
    expect(sessions(empty)).toStrictEqual([])
    expect(empty.brief.action).toStrictEqual({ label: 'Connecter Garmin', href: '/garmin' })
    expect(sessions(dayViewOf(dayInput({ clock: '10:00', morning: PROPOSAL })))).toHaveLength(1)
  })

  test('links the figures to their page, and launches the programme’s session in the player', () => {
    const view = dayViewOf(
      dayInput({
        clock: '07:42',
        planned: [session('Renfo B', { sport: 'strength_training', kind: 'strength' })],
        morning: {
          strength: {
            from: 'calendar',
            title: 'Renfo B',
            exercises: [],
            flags: 0,
            moves: [],
            session: 'B',
            place: { best: 'home', why: 'sans charge lourde' },
            min_days_apart: 2,
          },
        },
      })
    )
    expect(view.brief.lines[0]).toStrictEqual([
      'Tu as bien dormi, ',
      { text: '7 h 21', href: '/sleep', of: 'night' },
      ', et ton cœur est calme.',
    ])
    expect(view.brief.action).toStrictEqual({
      label: 'Lancer la séance',
      href: '/renfo/seance?id=B&variant=maison',
    })
    expect(view.anytime[0]).toMatchObject({
      kind: 'session',
      state: 'now',
      sport: 'strength_training',
      href: '/renfo/seance?id=B&variant=maison',
    })
  })

  test('opens the week for a session that is no strength session, and says its decision there', () => {
    const afternoon = dayViewOf(
      dayInput({ clock: '14:00', planned: [session('Footing 45’', { minutes: 45 })] })
    )
    expect(afternoon.anytime[0]).toMatchObject({ kind: 'session', href: '/semaine' })
    expect(afternoon.brief.action).toStrictEqual({ label: 'Voir la séance', href: '/semaine' })
    // What the dial shows first: the session, as the morning decided it
    expect(afternoon.brief.lines[0]).toStrictEqual(['Fais la séance prévue.'])
    const evening = dayViewOf(
      dayInput({
        clock: '19:00',
        activities: [activity(1, '07:00', { minutes: 50 }), activity(2, '12:00', { minutes: 40 })],
      })
    )
    expect(evening.brief.lines).toContainEqual([
      '2 séances faites, ',
      { text: '1 h 30', href: '/semaine' },
      ' en tout.',
    ])
  })

  test('says the night with its clocks and normals, the light, the week and the load', () => {
    const view = dayViewOf(
      dayInput({
        clock: '13:00',
        readings: readings({ hrv: 31 }),
        activities: [
          activity(1, '07:00', { day: '2026-12-07', minutes: 50 }),
          activity(2, '18:00', { day: '2026-12-07', sport: 'cycling', minutes: 60 }),
        ],
        planned: [
          session('Seuil', { day: '2026-12-07', minutes: 40 }),
          session('Sortie longue', { day: '2026-12-09', minutes: 100, kind: 'long' }),
        ],
      })
    )
    expect(view).toMatchObject({
      today: '2026-12-07',
      clock: '13:00',
      part: 'afternoon',
      light: 'orange',
      night: { from: '23:30', to: '06:51', hrv_normal: 40, resting_hr_normal: 54 },
    })
    expect(view.week.load).toStrictEqual({ last7: 420, before7: 380 })
    expect(view.week.done_min).toBe(110)
    expect(view.week.planned_min).toBe(100)
    expect(
      Arr.map(view.week.days, (day) => Arr.map(day.sessions, (one) => `${one.name} ${one.state}`))
    ).toStrictEqual([
      ['Course à pied done', 'Vélo done'],
      [],
      ['Sortie longue planned'],
      [],
      [],
      [],
      [],
    ])
    expect(view.week.days[0]?.today).toBe(true)
  })

  test('gives nothing of a part that is off, and no light or session without `today`', () => {
    const view = dayViewOf(
      dayInput({ clock: '07:42', today_on: false, planned: [session('Footing')] })
    )
    expect(view).toMatchObject({ light: null, energy: null, race: null, goals: [] })
    expect(Arr.map([...view.moments, ...view.anytime], (moment) => moment.kind)).toStrictEqual([
      'wake',
    ])
  })

  test('gives the energy, the nearest race to come and the open goals of the parts on', () => {
    const view = dayViewOf(
      dayInput({
        clock: '12:00',
        food: food([
          { kcal: 600, protein_g: 40 },
          { kcal: null, protein_g: 5 },
        ]),
        races: [
          {
            _tag: 'Race',
            slug: 'paris' as never,
            name: 'Marathon de Paris',
            date: '2027-04-11',
            km: 42.2,
            d_plus: 100,
            d_minus: 100,
            km_effort: 43,
            planned: true,
            predicted_s: 11_400,
          },
          {
            _tag: 'Race',
            slug: 'old' as never,
            name: 'Semi passé',
            date: '2026-10-01',
            km: 21.1,
            d_plus: 0,
            d_minus: 0,
            km_effort: 21,
            planned: false,
            predicted_s: null,
          },
          { _tag: 'Broken', slug: 'broken' as never, problem: 'GPX illisible' },
        ],
      })
    )
    expect(view.energy).toStrictEqual({
      eaten_kcal: 600,
      target_kcal: 2400,
      protein_g: 45,
      protein_target_g: 130,
      partial: ['kcal'],
    })
    expect(view.race).toStrictEqual({
      slug: 'paris',
      name: 'Marathon de Paris',
      date: '2027-04-11',
      days: 125,
      km: 42.2,
      predicted_s: 11_400,
    })
  })

  test('holds the night against the sleep page’s usual one, and the HRV against the verdict', () => {
    const view = dayViewOf(
      dayInput({ clock: '13:00', readings: readings({ hrv: 31 }), sleep_usual_s: 27_000 })
    )
    expect(view.night).toMatchObject({ sleep_usual_s: 27_000, hrv_normal: 40 })
    expect(view.night?.hrv_limit).toBeLessThan(40)
  })

  test('says only last night under « Ta nuit », none of the night before', () => {
    const view = dayViewOf(
      dayInput({ clock: '08:00', readings: readings(null), night: night(26_460, '2026-12-06') })
    )
    expect(view.night).toBeNull()
    expect(view.brief.lines[0]).toStrictEqual(['La montre n’a pas encore envoyé ta nuit.'])
  })

  test('counts the night the clocks go forward an hour shorter', () => {
    const input = dayInput({ clock: '23:30' })
    const view = dayViewOf({ ...input, at: at('23:30', '2027-03-27') })
    expect(view.brief.lines).toContainEqual([
      'Couche-toi maintenant. ',
      'Tu peux encore dormir ',
      { text: '6 h 40', href: '/sleep' },
      '.',
    ])
  })

  test('gives a session swapped for an easy one the swap’s minutes, in the brief and its row', () => {
    const view = dayViewOf(
      dayInput({
        clock: '14:00',
        readings: readings({ hrv: 31 }),
        planned: [session('Seuil', { kind: 'quality', minutes: 75 })],
      })
    )
    expect(said(view.brief)[1]).toBe('Remplace par 30 min en facile.')
    expect(view.anytime[0]).toMatchObject({ minutes: 30, detail: '30 min en facile' })
  })

  test('links the sync that needs the owner to the Garmin page', () => {
    const view = dayViewOf(
      dayInput({
        clock: '07:10',
        readings: readings(null),
        night: null,
        garmin: {
          connected: true,
          trouble: 'Session Garmin refusée',
          syncing: false,
          last_ok: null,
        },
      })
    )
    expect(view.brief.lines[0]?.[0]).toStrictEqual({ text: 'La synchro Garmin', href: '/garmin' })
  })

  test('names the last coffee at the last one more, not at the cut-off of a coffee alone', () => {
    const lastCoffee = (today: ReturnType<typeof caffeine>) =>
      Arr.findFirst(
        dayViewOf(dayInput({ clock: '08:30', caffeine: today })).moments,
        (moment) => moment.title === 'Dernier café'
      )
    expect(lastCoffee(caffeine())).toMatchObject({ value: { clock: '13:40' } })
    expect(Option.isNone(lastCoffee(caffeine({ one_more: null })))).toBe(true)
  })

  test('a plan sets tonight’s bed', () => {
    const view = dayViewOf(dayInput({ clock: '22:05', plan: planned(690, 1170) }))
    expect(Arr.findFirst(view.moments, (moment) => moment.kind === 'bed')).toMatchObject({
      // The hour to be asleep by: until the wake is time in bed, not sleep
      value: { clock: '23:30', state: 'now', title: 'Dormir', detail: 'lever à 07:30' },
    })
  })
})

// An open goal whose one action, read by hand, was kept that many days in a row, up to yesterday
const reading = (streak: number) =>
  ({
    id: instantOf(at('06:00', '2026-11-01')),
    title: 'Lire plus',
    state: { kind: 'open' },
    followed: {
      verdict: null,
      adherence: {
        week: { done: 0, due: 0 },
        actions: [
          {
            action: {
              id: instantOf(at('06:01', '2026-11-01')),
              text: 'lire dix pages',
              cue: 'Au lit',
              per_week: 7,
              check: null,
            },
            streak,
            days: [{ day: DAY, state: 'open', dose: null, amount: null }],
            this_week: { days: [], rate: { done: 0, due: 7 } },
          },
        ],
      },
    },
  }) as never

describe('a goal’s action today', () => {
  const ID = instantOf(at('06:00', '2026-11-02'))
  interface Asked {
    // Days of December, and as of noon on which
    readonly ticks: ReadonlyArray<string>
    readonly today: string
    readonly perWeek?: number
    readonly from?: string
    readonly ill?: ReadonlyArray<string>
  }
  // An action ticked by hand, as the home has it: asked for, done, or not there
  const asked = ({ ticks, today, perWeek = 3, from = '2026-11-02', ill = [] }: Asked) => {
    const goal = goalView(
      {
        id: ID,
        title: 'Lire plus',
        why: null,
        by: null,
        state: { kind: 'open' },
        measure: null,
        method: {
          name: 'Dix pages',
          why: null,
          from,
          actions: [
            { id: ID, from, text: 'Dix pages', cue: 'au lit', per_week: perWeek, check: null },
          ],
          former: [],
        },
        past: [],
        ticks: Arr.map(ticks, (day) => ({ action: ID, day: `2026-12-${day}` })),
      },
      {
        today: `2026-12-${today}`,
        facts: new Map(),
        resting: new Set(Arr.map(ill, (day) => `2026-12-${day}`)),
        away: new Map(),
        hard: new Map(),
      }
    )
    const input = dayInput({ clock: '12:00', goals: [goal] })
    const { anytime } = dayViewOf({ ...input, at: at('12:00', `2026-12-${today}`) })
    return Arr.flatMap(anytime, ({ kind, state }) => (kind === 'action' ? [state] : []))
  }

  // The week goes from Monday the 7th to Sunday the 13th
  const CASES: ReadonlyArray<readonly [string, Asked, ReadonlyArray<string>]> = [
    ['twice of three, by Friday', { ticks: ['07', '09'], today: '11' }, ['now']],
    ['three of three, by Saturday', { ticks: ['07', '09', '11'], today: '12' }, []],
    ['three at the end of last week', { ticks: ['04', '05', '06'], today: '09' }, ['now']],
    [
      'ill until Wednesday, twice since: all these four days asked',
      { ticks: ['10', '11'], today: '12', ill: ['07', '08', '09'] },
      [],
    ],
    [
      'every day, begun yesterday: too soon to say its week is held',
      { ticks: ['12'], today: '13', perWeek: 7, from: '2026-12-12' },
      ['now'],
    ],
    [
      'begun today, a Sunday: its week asks nothing yet, nor is it held',
      { ticks: [], today: '13', from: '2026-12-13' },
      ['now'],
    ],
    ['kept today, the third', { ticks: ['07', '09', '11'], today: '11' }, ['done']],
    ['kept today, past the three', { ticks: ['07', '08', '09', '11'], today: '11' }, ['done']],
  ]
  test.for(CASES)('%s', ([, given, expected]) => {
    expect(asked(given)).toStrictEqual(expected)
  })
})

describe('a goal’s action with a dose, today', () => {
  const ID = instantOf(at('06:00', '2026-11-02'))
  const DOSE = { unit: 'min', target: 45, short: 10, step: 5 }
  // 45 minutes a day, ten on a bad one, with what is noted today; null: ticked alone
  const studying = (noted?: number | null) => {
    const amount = noted === null || noted === undefined ? {} : { amount: noted }
    return goalView(
      {
        id: ID,
        title: 'Finance quantitative',
        why: null,
        by: null,
        state: { kind: 'open' },
        measure: null,
        method: {
          name: 'Une séance',
          why: null,
          from: '2026-11-02',
          actions: [
            {
              id: ID,
              from: '2026-11-02',
              text: 'Étudier',
              cue: 'Après le café',
              per_week: 5,
              check: null,
              dose: DOSE,
            },
          ],
          former: [],
        },
        past: [],
        ticks: noted === undefined ? [] : [{ action: ID, day: DAY, ...amount }],
      },
      { today: DAY, facts: new Map(), resting: new Set(), away: new Map(), hard: new Map() }
    )
  }
  const studied = (situation: Partial<Situation> = {}, noted?: number | null) =>
    Arr.findFirst(
      dayViewOf(dayInput({ clock: '12:00', goals: [studying(noted)], ...situation })).anytime,
      (moment) => moment.kind === 'action'
    )

  test.for([
    ['nothing yet', undefined, 'now', { amount: null, state: 'open' }],
    ['six minutes, too few to save it', 6, 'now', { amount: 6, state: 'open' }],
    ['the short version', 10, 'done', { amount: 10, state: 'saved' }],
    ['the target', 45, 'done', { amount: 45, state: 'kept' }],
    ['ticked alone, a whole one', null, 'done', { amount: 45, state: 'kept' }],
  ] as const)('says its goal, its dose and what is noted: %s', ([, noted, state, dose]) => {
    expect(studied({}, noted)).toMatchObject({
      value: {
        title: 'Étudier',
        detail: 'Finance quantitative · Après le café',
        state,
        tick: {
          of: 'action',
          goal: ID,
          action: ID,
          dose: {
            asked: DOSE,
            since: '2026-11-02',
            ease: null,
            at: dayInput({ clock: '12:00' }).at,
            ...dose,
          },
        },
      },
    })
  })

  const RED = readings({ hrv: 20, resting_hr: 70 })
  const LONG = session('Sortie longue', { kind: 'long', minutes: 120 })
  const HARD = session('Seuil', { kind: 'quality', minutes: 60 })
  test.for<readonly [string, Partial<Situation>, string | null]>([
    ['an easy day', { planned: [session('Footing')] }, null],
    ['a red light', { readings: RED }, 'Feu rouge ce matin. Tu peux te limiter à 10 min.'],
    [
      'a night under 6 h 30',
      { night: night(21_000) },
      'Tu as dormi 5 h 50. 10 min suffisent pour aujourd’hui.',
    ],
    ['a night of 6 h 30', { night: night(23_400) }, null],
    [
      'a long run',
      { planned: [LONG] },
      'Tu as une sortie longue aujourd’hui. Essaie la version courte.',
    ],
    [
      'a hard session, done already',
      { planned: [HARD], activities: [activity(1, '07:00', { z45_minutes: 30, minutes: 60 })] },
      'Tu as une séance dure aujourd’hui. Essaie la version courte.',
    ],
    [
      'a red light before a long run',
      { readings: RED, planned: [LONG] },
      'Feu rouge ce matin. Tu peux te limiter à 10 min.',
    ],
    [
      'a hard session the morning swaps for an easy one',
      { readings: readings({ hrv: 31 }), planned: [HARD] },
      null,
    ],
    [
      'a hard session the morning rests',
      { statuses: [{ from: DAY, kind: 'ill', note: 'Rhume' }], planned: [HARD] },
      null,
    ],
    ['the morning’s part off', { today_on: false, readings: RED, planned: [LONG] }, null],
  ])('puts the short version first on a hard day: %s', ([, situation, ease]) => {
    expect(studied(situation)).toMatchObject({ value: { tick: { dose: { ease } } } })
  })
})

describe('the evening’s last words', () => {
  test('say tomorrow’s session as the morning reads it, or its rest, and nothing when nobody plans', () => {
    const tomorrow = addDays(DAY, 1)
    const evening = (rows: Situation['planned'], planned: Situation['planned'] = []) =>
      said(
        dayViewOf(
          dayInput({
            clock: '20:30',
            planned,
            morning: { planned: Arr.map(rows ?? [], (row, index) => ({ ...row, id: index + 1 })) },
          })
        ).brief
      )
    expect(
      evening([session('Sortie longue', { day: tomorrow, kind: 'long', minutes: 100 })])
    ).toStrictEqual(['Bonsoir.', 'Demain, sortie longue, 1 h 40.'])
    expect(
      evening([
        session('Renfo A', { day: tomorrow, sport: 'strength_training', kind: 'strength' }),
        session('Footing', { day: tomorrow, minutes: 40 }),
      ])
    ).toStrictEqual(['Bonsoir.', 'Demain, footing, 40 min.'])
    expect(evening([], [session('Seuil', { day: addDays(DAY, 2) })])).toStrictEqual([
      'Bonsoir.',
      'Demain, repos.',
    ])
    expect(evening([])).toStrictEqual(['Bonsoir.'])
  })

  test.for([
    ['ill until further notice', { from: '2026-12-06', kind: 'ill' }, []],
    ['injured until further notice', { from: '2026-12-01', kind: 'injured' }, []],
    [
      'ill until today',
      { from: '2026-12-06', to: DAY, kind: 'ill' },
      ['Demain, sortie longue, 1 h 40.'],
    ],
    ['away', { from: '2026-12-06', kind: 'travel' }, ['Demain, sortie longue, 1 h 40.']],
  ] as const)('%s, tomorrow’s session', ([, status, expected]) => {
    const long = { ...session('Sortie longue', { kind: 'long', minutes: 100 }), id: 1 }
    const lines = (clock: string) =>
      said(
        dayViewOf(
          dayInput({
            clock,
            statuses: [{ ...status, note: 'Notée' }],
            morning: { planned: [{ ...long, day: addDays(DAY, 1) }] },
          })
        ).brief
      )
    const tomorrow = (clock: string) => Arr.filter(lines(clock), Str.startsWith('Demain'))
    expect(tomorrow('20:30')).toStrictEqual(expected)
    expect(tomorrow('22:00')).toStrictEqual(expected)
  })

  // The evening of a red day, with what the calendar holds: its hard session is advised on another day
  const redEvening = (planned: NonNullable<Situation['planned']>, kept: number | null = null) =>
    dayViewOf({
      ...dayInput({ clock: '20:30', readings: readings({ hrv: 31, resting_hr: 62 }), planned }),
      kept,
    })
  const hard = (day: string) => session('Seuil', { day, steps: '3× [interval 10:00 HR zone 4]' })

  // Tomorrow is free: neither that session nor a rest is said of it before the calendar has it
  test('say nothing of tomorrow while a move there is only advised, and the session once it is made', () => {
    const advised = redEvening([hard(DAY)])
    expect(advised.anytime[0]?.detail).toBe('Report conseillé · demain')
    expect(said(advised.brief)).toStrictEqual(['Bonsoir.'])
    expect(advised.check_in.next).toBeNull()

    const moved = redEvening([hard(addDays(DAY, 1))])
    expect(moved.anytime).toStrictEqual([])
    expect(said(moved.brief)).toStrictEqual(['Bonsoir.', 'Demain, séance de qualité, 45 min.'])
    expect(moved.check_in.next).toMatchObject({ name: 'Seuil', minutes: 45 })
  })

  test('say a session kept today as planned, and tomorrow’s rest beside it', () => {
    const kept = redEvening([hard(DAY)], 1)
    expect(kept.anytime[0]?.detail).toBe('45 min')
    expect(said(kept.brief)).toStrictEqual(['Bonsoir.', 'Demain, repos.'])
    // Another one, and the advice stands
    const other = redEvening([hard(DAY)], 2)
    expect(other.anytime[0]?.detail).toBe('Report conseillé · demain')
    expect(said(other.brief)).toStrictEqual(['Bonsoir.'])
  })

  test('say tomorrow’s own session beside a move advised further', () => {
    const advised = redEvening([hard(DAY), session('Footing', { day: addDays(DAY, 1) })])
    expect(advised.anytime[0]?.detail).toBe('Report conseillé · mercredi 9 décembre')
    expect(said(advised.brief)).toStrictEqual(['Bonsoir.', 'Demain, footing, 45 min.'])
    expect(advised.check_in.next).toMatchObject({ name: 'Footing', minutes: 45 })
  })

  test('say a streak of five days and more, never at night, beside an illness nor over the lantern', () => {
    const kept = reading(6)
    expect(said(dayViewOf(dayInput({ clock: '15:00', goals: [kept] })).brief)).toContain(
      'Lire dix pages, six jours de suite.'
    )
    expect(said(dayViewOf(dayInput({ clock: '15:00', goals: [reading(53)] })).brief)).toContain(
      'Lire dix pages, 53 jours de suite.'
    )
    expect(
      Arr.join(said(dayViewOf(dayInput({ clock: '15:00', goals: [reading(4)] })).brief), ' ')
    ).not.toContain('de suite')
    expect(
      Arr.join(said(dayViewOf(dayInput({ clock: '00:30', goals: [kept] })).brief), ' ')
    ).not.toContain('de suite')
    // The bed is now: the sentence is the night's
    expect(
      Arr.join(said(dayViewOf(dayInput({ clock: '22:00', goals: [kept] })).brief), ' ')
    ).not.toContain('de suite')
    expect(
      Arr.join(
        said(
          dayViewOf(
            dayInput({
              clock: '15:00',
              goals: [kept],
              statuses: [{ from: '2026-12-06', kind: 'ill', note: 'Rhume' }],
            })
          ).brief
        ),
        ' '
      )
    ).not.toContain('de suite')
    // The lantern under these words says the days in a row
    const lantern = { days: 6, stage: 3, sentence: 'Six jours tenus de suite.' } as const
    const lit = dayViewOf({ ...dayInput({ clock: '15:00', goals: [kept] }), lantern })
    expect(Arr.join(said(lit.brief), ' ')).not.toContain('de suite')
  })

  test('say a thing to remember in its words, or without them when they are long', () => {
    const long = {
      ...CHICKEN,
      text: 'Appeler le garage pour la révision et demander le devis des pneus avant',
    }
    expect(said(dayViewOf(dayInput({ clock: '19:10', things: [long] })).brief)[1]).toBe(
      'Une chose à ne pas oublier maintenant.'
    )
  })
})

// The sessions of a red Monday by the calendar's ids: the first to move is advised on Tuesday, the next
// on a day of its own
describe('a rest in the home’s words, and a session kept against it', () => {
  const RED = readings({ hrv: 31, resting_hr: 62 })
  const RUN = { ...session('Sortie longue', { minutes: 75 }), id: 11 }
  const LIFT = { ...session('Renfo B', { sport: 'strength_training', minutes: 35 }), id: 12 }
  const EASY = { ...session('Footing'), id: 13 }
  // Two hard ones, never on two days that follow; the first with the day Garmin's plan put in its name
  const THRESHOLD = { ...session('Seuil 3×10 - lun 07/12', { minutes: 50 }), id: 14 }
  const HILLS = { ...session('Côtes courtes', { minutes: 40 }), id: 15 }
  // Two of one name as their rows say it
  const FIRST = { ...session('Fractionné - lun 07/12', { minutes: 50 }), id: 16 }
  const SECOND = { ...session('Fractionné', { minutes: 40 }), id: 17 }
  const TOMORROW = addDays(DAY, 1)
  // A run on every day of the week to come but these, in days from now
  const busyBut = (...free: ReadonlyArray<number>) =>
    Arr.map(Arr.difference(Arr.range(1, 7), free), (offset) => ({
      ...session('Footing'),
      id: 20 + offset,
      day: addDays(DAY, offset),
    }))
  const keeping = (kept: number | null, situation: Partial<Situation>) =>
    dayViewOf({ ...dayInput({ clock: '12:30', readings: RED, ...situation }), kept })
  const linesOf = (view: ReturnType<typeof keeping>) =>
    Arr.flatMap([...view.moments, ...view.anytime], ({ detail, kind, title }) =>
      kind === 'session' ? [`${title} · ${detail}`] : []
    )
  // The sentence of the day's decision, the afternoon's first
  const sentenceOf = ({ brief }: ReturnType<typeof keeping>) => said(brief)[1]
  const inCalendar = (...planned: MorningInputs['planned']) => ({ morning: { planned } })

  test.for<[string, Partial<Situation>, number | null, string, ReadonlyArray<string>]>([
    [
      'none, one to move',
      inCalendar(RUN),
      null,
      'Repos conseillé. Tu peux reporter «\u00A0Sortie longue\u00A0» à demain.',
      ['Sortie longue · Report conseillé · demain'],
    ],
    [
      'the only one',
      inCalendar(RUN),
      11,
      'Ta séance est toujours prévue aujourd’hui. Le repos reste conseillé.',
      ['Sortie longue · 1 h 15'],
    ],
    [
      'none, two advised',
      inCalendar(RUN, LIFT),
      null,
      'Repos conseillé. Tu peux reporter «\u00A0Sortie longue\u00A0» à demain et «\u00A0Renfo B\u00A0» au mercredi 9 décembre.',
      [
        'Sortie longue · Report conseillé · demain',
        'Renfo B · Report conseillé · mercredi 9 décembre',
      ],
    ],
    [
      'the first of two',
      inCalendar(RUN, LIFT),
      11,
      'Ta sortie longue est toujours prévue aujourd’hui. Le repos reste conseillé. Tu peux reporter «\u00A0Renfo B\u00A0» au mercredi 9 décembre.',
      ['Sortie longue · 1 h 15', 'Renfo B · Report conseillé · mercredi 9 décembre'],
    ],
    [
      'the first of two, the order changed',
      inCalendar(LIFT, RUN),
      11,
      'Ta sortie longue est toujours prévue aujourd’hui. Le repos reste conseillé. Tu peux reporter «\u00A0Renfo B\u00A0» à demain.',
      ['Renfo B · Report conseillé · demain', 'Sortie longue · 1 h 15'],
    ],
    [
      'the second of three',
      inCalendar(RUN, LIFT, EASY),
      12,
      'Ta séance de renfo est toujours prévue aujourd’hui. Le repos reste conseillé. Tu peux reporter «\u00A0Sortie longue\u00A0» à demain et sauter «\u00A0Footing\u00A0».',
      [
        'Sortie longue · Report conseillé · demain',
        'Renfo B · 35 min',
        'Footing · Repos conseillé',
      ],
    ],
    [
      'none, two of one kind',
      inCalendar(THRESHOLD, HILLS),
      null,
      'Repos conseillé. Tu peux reporter «\u00A0Seuil 3×10\u00A0» à demain et «\u00A0Côtes courtes\u00A0» au jeudi 10 décembre.',
      [
        'Seuil 3×10 · Report conseillé · demain',
        'Côtes courtes · Report conseillé · jeudi 10 décembre',
      ],
    ],
    [
      'the first of two of one kind',
      inCalendar(THRESHOLD, HILLS),
      14,
      'La séance «\u00A0Seuil 3×10\u00A0» est toujours prévue aujourd’hui. Le repos reste conseillé. Tu peux reporter «\u00A0Côtes courtes\u00A0» au jeudi 10 décembre.',
      ['Seuil 3×10 · 50 min', 'Côtes courtes · Report conseillé · jeudi 10 décembre'],
    ],
    [
      'none, one to move beside an easy one',
      inCalendar(RUN, EASY),
      null,
      'Repos conseillé. Tu peux reporter «\u00A0Sortie longue\u00A0» à demain et sauter «\u00A0Footing\u00A0».',
      ['Sortie longue · Report conseillé · demain', 'Footing · Repos conseillé'],
    ],
    [
      'the one to move beside an easy one',
      inCalendar(RUN, EASY),
      11,
      'Ta sortie longue est toujours prévue aujourd’hui. Le repos reste conseillé. Tu peux sauter «\u00A0Footing\u00A0».',
      ['Sortie longue · 1 h 15', 'Footing · Repos conseillé'],
    ],
    [
      'none, two to move beside an easy one',
      inCalendar(RUN, LIFT, EASY),
      null,
      'Repos conseillé. Tu peux reporter «\u00A0Sortie longue\u00A0» à demain et «\u00A0Renfo B\u00A0» au mercredi 9 décembre, et sauter «\u00A0Footing\u00A0».',
      [
        'Sortie longue · Report conseillé · demain',
        'Renfo B · Report conseillé · mercredi 9 décembre',
        'Footing · Repos conseillé',
      ],
    ],
    // No day is left: why it is skipped, and for which when the sentence has another
    [
      'none, one to move beside one without a free day',
      inCalendar(RUN, LIFT, ...busyBut(1)),
      null,
      'Repos conseillé. Tu peux reporter «\u00A0Sortie longue\u00A0» à demain et sauter «\u00A0Renfo B\u00A0». Aucun autre créneau ne convient cette semaine pour le renfo.',
      ['Sortie longue · Report conseillé · demain', 'Renfo B · Repos conseillé'],
    ],
    [
      'the one to move beside one without a free day',
      inCalendar(RUN, LIFT, ...busyBut(1)),
      11,
      'Ta sortie longue est toujours prévue aujourd’hui. Le repos reste conseillé. Tu peux sauter «\u00A0Renfo B\u00A0». Aucun autre créneau ne convient cette semaine.',
      ['Sortie longue · 1 h 15', 'Renfo B · Repos conseillé'],
    ],
    [
      'none, one to move beside a hard one without a free day',
      inCalendar(RUN, THRESHOLD, ...busyBut(1)),
      null,
      'Repos conseillé. Tu peux reporter «\u00A0Sortie longue\u00A0» à demain et sauter «\u00A0Seuil 3×10\u00A0». Aucun autre créneau ne convient cette semaine pour la séance de qualité.',
      ['Sortie longue · Report conseillé · demain', 'Seuil 3×10 · Repos conseillé'],
    ],
    // Its kind would not say which of the two
    [
      'none, one to move beside one of its kind without a free day',
      inCalendar(THRESHOLD, HILLS, ...busyBut(1)),
      null,
      'Repos conseillé. Tu peux reporter «\u00A0Seuil 3×10\u00A0» à demain et sauter «\u00A0Côtes courtes\u00A0». Aucun autre créneau ne convient cette semaine.',
      ['Seuil 3×10 · Report conseillé · demain', 'Côtes courtes · Repos conseillé'],
    ],
    [
      'the first of one kind with one without a free day, beside another to move',
      inCalendar(THRESHOLD, RUN, HILLS, ...busyBut(1, 4)),
      14,
      'La séance «\u00A0Seuil 3×10\u00A0» est toujours prévue aujourd’hui. Le repos reste conseillé. Tu peux reporter «\u00A0Sortie longue\u00A0» au vendredi 11 décembre et sauter «\u00A0Côtes courtes\u00A0». Aucun autre créneau ne convient cette semaine.',
      [
        'Seuil 3×10 · 50 min',
        'Sortie longue · Report conseillé · vendredi 11 décembre',
        'Côtes courtes · Repos conseillé',
      ],
    ],
    [
      'none, an easy one',
      inCalendar(EASY),
      null,
      'Repos conseillé. Tu peux sauter «\u00A0Footing\u00A0».',
      ['Footing · Repos conseillé'],
    ],
    [
      'none, one without a free day',
      inCalendar(LIFT, ...busyBut()),
      null,
      'Repos conseillé. Tu peux sauter «\u00A0Renfo B\u00A0». Aucun autre créneau ne convient cette semaine.',
      ['Renfo B · Repos conseillé'],
    ],
    [
      'none, two without a free day',
      inCalendar(RUN, LIFT, ...busyBut()),
      null,
      'Repos conseillé. Tu peux sauter «\u00A0Sortie longue\u00A0» et «\u00A0Renfo B\u00A0». Aucun autre créneau ne convient cette semaine.',
      ['Sortie longue · Repos conseillé', 'Renfo B · Repos conseillé'],
    ],
    [
      'none, an easy one beside one without a free day',
      inCalendar(EASY, LIFT, ...busyBut()),
      null,
      'Repos conseillé. Tu peux sauter «\u00A0Footing\u00A0» et «\u00A0Renfo B\u00A0». Aucun autre créneau ne convient cette semaine pour le renfo.',
      ['Footing · Repos conseillé', 'Renfo B · Repos conseillé'],
    ],
    [
      'none, an easy one beside two without a free day',
      inCalendar(RUN, EASY, LIFT, ...busyBut()),
      null,
      'Repos conseillé. Tu peux sauter «\u00A0Sortie longue\u00A0», «\u00A0Footing\u00A0» et «\u00A0Renfo B\u00A0». Aucun autre créneau ne convient cette semaine pour la sortie longue ni pour le renfo.',
      ['Sortie longue · Repos conseillé', 'Footing · Repos conseillé', 'Renfo B · Repos conseillé'],
    ],
    // Their lengths tell two of one name apart, when they can
    [
      'none, two of one name',
      inCalendar(FIRST, SECOND),
      null,
      'Repos conseillé. Tu peux reporter «\u00A0Fractionné\u00A0» (50 min) à demain et «\u00A0Fractionné\u00A0» (40 min) au jeudi 10 décembre.',
      [
        'Fractionné · Report conseillé · demain',
        'Fractionné · Report conseillé · jeudi 10 décembre',
      ],
    ],
    [
      'the first of two of one name',
      inCalendar(FIRST, SECOND),
      16,
      'La séance «\u00A0Fractionné\u00A0» (50 min) est toujours prévue aujourd’hui. Le repos reste conseillé. Tu peux reporter «\u00A0Fractionné\u00A0» (40 min) au jeudi 10 décembre.',
      ['Fractionné · 50 min', 'Fractionné · Report conseillé · jeudi 10 décembre'],
    ],
    [
      'the second of two of one name',
      inCalendar(FIRST, SECOND),
      17,
      'La séance «\u00A0Fractionné\u00A0» (40 min) est toujours prévue aujourd’hui. Le repos reste conseillé. Tu peux reporter «\u00A0Fractionné\u00A0» (50 min) à demain.',
      ['Fractionné · Report conseillé · demain', 'Fractionné · 40 min'],
    ],
    [
      'the second of two alike',
      inCalendar(FIRST, { ...SECOND, minutes: 50 }),
      17,
      'La séance «\u00A0Fractionné\u00A0» est toujours prévue aujourd’hui. Le repos reste conseillé. Tu peux reporter «\u00A0Fractionné\u00A0» à demain.',
      ['Fractionné · Report conseillé · demain', 'Fractionné · 50 min'],
    ],
    [
      'none, two of one name, the length of one unknown',
      inCalendar(FIRST, { ...SECOND, minutes: null }),
      null,
      'Repos conseillé. Tu peux reporter «\u00A0Fractionné\u00A0» à demain et «\u00A0Fractionné\u00A0» au jeudi 10 décembre.',
      [
        'Fractionné · Report conseillé · demain',
        'Fractionné · Report conseillé · jeudi 10 décembre',
      ],
    ],
    // Another entry of the calendar once moved
    [
      'moved since from another window',
      inCalendar(LIFT, { ...RUN, id: 33, day: TOMORROW }),
      11,
      'Repos conseillé. Tu peux reporter «\u00A0Renfo B\u00A0» au mercredi 9 décembre.',
      ['Renfo B · Report conseillé · mercredi 9 décembre'],
    ],
    [
      'moved since, beside one of its name',
      inCalendar(SECOND, { ...FIRST, id: 33, day: TOMORROW }),
      16,
      'Repos conseillé. Tu peux reporter «\u00A0Fractionné\u00A0» au jeudi 10 décembre.',
      ['Fractionné · Report conseillé · jeudi 10 décembre'],
    ],
    [
      'the only one, moved since',
      inCalendar({ ...RUN, id: 33, day: TOMORROW }),
      11,
      'Repos complet aujourd’hui.',
      [],
    ],
    [
      'erased since on Garmin',
      inCalendar(LIFT),
      11,
      'Repos conseillé. Tu peux reporter «\u00A0Renfo B\u00A0» à demain.',
      ['Renfo B · Report conseillé · demain'],
    ],
    [
      'the only one of the calendar, beside the programme’s own',
      { morning: { planned: [RUN], ...PROPOSAL } },
      11,
      'Ta sortie longue est toujours prévue aujourd’hui. Le repos reste conseillé. Tu peux reporter «\u00A0Renfo A\u00A0» au mercredi 9 décembre.',
      ['Sortie longue · 1 h 15', 'Renfo A · Report conseillé · mercredi 9 décembre'],
    ],
  ])('%s', ([, situation, kept, sentence, lines]) => {
    const view = keeping(kept, situation)
    expect(sentenceOf(view)).toBe(sentence)
    expect(linesOf(view)).toStrictEqual(lines)
  })

  test('leaves the night, the pain and the status their words, three at most', () => {
    const kept = 'Ta séance est toujours prévue aujourd’hui. Le repos reste conseillé.'
    const morning = (situation: Partial<Situation>) =>
      said(keeping(11, { clock: '07:42', ...inCalendar(RUN), ...situation }).brief)
    const pains = [pain(3)]
    expect(morning({ pains })).toStrictEqual([
      'Bonjour.',
      'Tu as dormi 7 h 21, mais ton corps demande du repos.',
      'Ton tendon rotulien droit est à 3 sur 10.',
      kept,
    ])
    const statuses = [{ from: DAY, kind: 'travel' as const, note: 'Notée' }]
    expect(morning({ pains, statuses })).toStrictEqual([
      'Bonjour.',
      'Tu es en voyage.',
      'Ton tendon rotulien droit est à 3 sur 10.',
      kept,
    ])
    // Without an end either, a trip is no illness to get over
    const none = said(keeping(null, { ...inCalendar(LIFT, ...busyBut()), statuses }).brief)
    expect(none).toStrictEqual([
      'Bonjour.',
      'Tu es en voyage.',
      'Repos conseillé. Tu peux sauter «\u00A0Renfo B\u00A0». Aucun autre créneau ne convient cette semaine.',
    ])
  })

  // An illness says the rest: the decision goes to what can be done, unless a race has taken its place
  const ill = (to?: string) => ({
    statuses: [
      { from: DAY, kind: 'ill' as const, note: 'Rhume', ...(to === undefined ? {} : { to }) },
    ],
  })
  const ILL = 'Tu es malade, le repos passe avant tout.'
  const RACE = 'Demain, Ronde des Cratères, 26,3 km.'
  const races = [raceOn(TOMORROW)]
  const dated =
    'Tu peux reporter «\u00A0Sortie longue\u00A0» au jeudi 10 décembre et sauter «\u00A0Footing\u00A0».'
  const open =
    'Tu peux reporter «\u00A0Sortie longue\u00A0» quand tu iras mieux et sauter «\u00A0Footing\u00A0».'
  test.for<[string, Partial<Situation>, string]>([
    ['the morning', { clock: '07:42' }, `${ILL} ${dated}`],
    ['the afternoon', {}, `${ILL} ${dated}`],
    ['the morning before a race', { clock: '07:42', races }, `${ILL} ${RACE} ${dated}`],
    ['the afternoon before a race', { races }, `${RACE} Repos conseillé. ${dated}`],
    ['without an end', ill(), `${ILL} ${open}`],
    ['without an end, before a race', { races, ...ill() }, `${RACE} Repos conseillé. ${open}`],
    ['no session, the morning', { clock: '07:42', ...inCalendar() }, ILL],
    [
      'no session, the morning before a race',
      { clock: '07:42', races, ...inCalendar() },
      `${ILL} ${RACE}`,
    ],
    [
      'no session, the afternoon before a race',
      { races, ...inCalendar() },
      `${RACE} Repos complet aujourd’hui.`,
    ],
    [
      'without an end, two to put off',
      { ...inCalendar(RUN, LIFT, EASY), ...ill() },
      `${ILL} Tu peux reporter «\u00A0Sortie longue\u00A0» et «\u00A0Renfo B\u00A0» quand tu iras mieux, et sauter «\u00A0Footing\u00A0».`,
    ],
    [
      'one without a free day once it has ended',
      inCalendar(RUN, LIFT, ...busyBut(3)),
      `${ILL} Tu peux reporter «\u00A0Sortie longue\u00A0» au jeudi 10 décembre et sauter «\u00A0Renfo B\u00A0». Aucun autre créneau ne convient cette semaine pour le renfo.`,
    ],
    [
      'an end past the week',
      ill(addDays(DAY, 8)),
      `${ILL} Tu peux sauter «\u00A0Sortie longue\u00A0» et «\u00A0Footing\u00A0». Aucun autre créneau ne convient cette semaine pour la sortie longue.`,
    ],
  ])('says the rest once, an illness over it: %s', ([, situation, sentences]) => {
    const view = keeping(null, {
      ...inCalendar(RUN, EASY),
      ...ill(addDays(DAY, 2)),
      readings: readings(),
      ...situation,
    })
    expect(Arr.join(said({ ...view.brief, action: null }), ' ')).toBe(`Bonjour. ${sentences}`)
  })

  // None to three sessions in a day, every free day, one or none, a red light or an illness, before an
  // answer and after any
  test('says the rest once and names each session once, whatever the day', () => {
    const days = Arr.filter(
      Arr.reduce(
        [RUN, LIFT, EASY, THRESHOLD, HILLS],
        [[]] as ReadonlyArray<MorningInputs['planned']>,
        (all, one) => [...all, ...Arr.map(all, (some) => [...some, one])]
      ),
      ({ length }) => length <= 3
    )
    expect(days).toHaveLength(26)
    for (const today of days) {
      // The one free day comes after the illness's end, or it would be none
      for (const week of [[], busyBut(3), busyBut()]) {
        for (const status of [{}, ill(addDays(DAY, 2)), ill()]) {
          for (const kept of [null, ...Arr.map(today, ({ id }) => id)]) {
            const view = keeping(kept, { ...inCalendar(...today, ...week), ...status })
            const text = Arr.join(said({ ...view.brief, action: null }), ' ')
            const times = (what: RegExp | string) => Str.split(text, what).length - 1
            expect(times(/repos/iu), text).toBe(1)
            for (const { id, name } of today) {
              const named = times(quoted(sessionName(name)))
              // The one kept goes by its kind, or by its name
              const isSaid = id === kept && times('toujours prévue') === 1
              expect(isSaid ? Math.max(named, 1) : named, `${name}: ${text}`).toBe(1)
            }
          }
        }
      }
    }
  })

  // Another advice has come since, which has no answer
  test.for<[string, Partial<Situation>, string, string]>([
    [
      'the light orange',
      { readings: readings({ hrv: 31 }) },
      'Remplace par 30 min en facile.',
      '30 min en facile',
    ],
    ['the light green', { readings: readings() }, 'Fais la séance prévue.', '1 h 15'],
    [
      'an illness without an end',
      ill(),
      'Tu peux reporter «\u00A0Sortie longue\u00A0» quand tu iras mieux.',
      'Repos conseillé',
    ],
    [
      'an illness until tonight',
      ill(DAY),
      'Tu peux reporter «\u00A0Sortie longue\u00A0» à demain.',
      'Report conseillé · demain',
    ],
  ])('says nothing of it once it is no longer that rest: %s', ([, situation, text, detail]) => {
    const view = keeping(11, { ...inCalendar(RUN), ...situation })
    expect(said(view.brief)).toContain(text)
    expect(linesOf(view)).toStrictEqual([`Sortie longue · ${detail}`])
  })

  // The only session moved and nothing left of the afternoon: a complete rest stands alone, or the
  // illness that says it, unless something the day asked was done. Any other day without a session says
  // it is over as before
  const REST = 'Repos complet aujourd’hui.'
  const OVER = 'Tout est fait pour aujourd’hui.'
  const moved = { ...RUN, id: 33, day: TOMORROW }
  const coffee = { day: DAY, kind: 'espresso' as const, mg: 63, note: null, clock: '08:10' }
  const played = {
    goals: [goalView(pianoGoal({ ticks: [{ action: PLAY, day: DAY }] }), knownOn(DAY))],
  }
  test.for<[string, Partial<Situation>, ReadonlyArray<string>]>([
    ['nothing', {}, [REST]],
    [
      'nothing but a coffee',
      {
        caffeine: caffeine({
          intakes: [{ ...coffee, time: instantOf(at(coffee.clock)) }],
          one_more: null,
        }),
      },
      [REST],
    ],
    ['nothing, ill', { ...ill(addDays(DAY, 2)), readings: readings() }, [ILL]],
    [
      'nothing, on a trip',
      { statuses: [{ from: DAY, kind: 'travel', note: '' }] },
      ['Tu es en voyage.', REST],
    ],
    [
      'a thing to remember',
      { things: [{ ...CHICKEN, done: instantOf(at('10:00')) }] },
      [REST, OVER],
    ],
    ['an action', played, [REST, OVER]],
    ['an action, ill', { ...ill(addDays(DAY, 2)), ...played }, [ILL, OVER]],
    [
      'the dinner, noted early',
      {
        clock: '17:45',
        food: food([{ meal: 'dinner', time: `${DAY} 17:30:00`, kcal: 2300, protein_g: 128 }]),
      },
      [REST, OVER],
    ],
    [
      'a session the morning counts for none',
      {
        activities: [activity(1, '10:00', { sport: 'breathwork', minutes: 10 })],
        morning: { planned: [moved], done: [] },
      },
      ['Séance faite, 10 min d’activité.', OVER],
    ],
    [
      'nothing, on a green light',
      { readings: readings() },
      ['Rien de prévu, repos ou sortie libre facile.', OVER],
    ],
  ])(
    'says a complete rest alone, unless something was done that day: %s',
    ([, situation, lines]) => {
      const view = keeping(null, { ...inCalendar(moved), ...situation })
      expect(said({ ...view.brief, action: null })).toStrictEqual(['Bonjour.', ...lines])
    }
  )
})

describe('a pain that rises or falls', () => {
  const from = addDays(DAY, -2)
  test.for([
    [[3, 6, 4], 'Ton tendon rotulien droit est à 4 sur 10, et ça baisse.', 'va mieux'],
    [[6, 3, 4], 'Ton tendon rotulien droit est à 4 sur 10, et ça monte.', 'fait plus mal'],
  ] as const)('%j: the home and the body page say the same', ([levels, home, body]) => {
    const pains = Arr.map(levels, (level, index) =>
      pain(level, 'patellar_ligament_r', addDays(from, index))
    )
    expect(said(dayViewOf(dayInput({ clock: '07:42', pains })).brief)).toContain(home)
    const history = bodyHistory({ from, to: DAY }, pains, anatomyCatalog)
    const structures = Arr.map(history.structures, (trend) => ({
      ...trend,
      label: trend.names?.label ?? null,
    }))
    expect(bodyLead(structures, 7, DAY)).toContain(`Ton tendon rotulien droit ${body}`)
  })
})

describe('a pain said plainly', () => {
  test.for([
    ['gastrocnémien médial (mollet), côté droit', 'Ton mollet droit est'],
    ['vaste latéral (quadriceps), côté gauche', 'Ton quadriceps gauche est'],
    ['supra-épineux (coiffe des rotateurs), côté droit', 'Ta coiffe des rotateurs droite est'],
    ['tendon rotulien, côté droit', 'Ton tendon rotulien droit est'],
    ['bourse sous-acromiale, côté droit', 'Ta bourse sous-acromiale droite est'],
    ['aponévrose plantaire, côté gauche', 'Ton aponévrose plantaire gauche est'],
    ['ligaments croisés, côté droit', 'Tes ligaments croisés droits sont'],
    ['multifide (érecteur du rachis), côté droit', 'Ton multifide droit est'],
    ['ligne blanche', 'Ta ligne blanche est'],
    ['medial_head_of_gastrocnemius_r', 'Ta douleur notée est'],
  ] as const)('%s', ([label, said]) => {
    expect(painSubject(label)).toBe(said)
  })
})

describe('a session’s own words', () => {
  const detailOf = (situation: Situation) =>
    pipe(
      dayViewOf(dayInput(situation)).anytime,
      Arr.findFirst((moment) => moment.kind === 'session'),
      Option.map((moment) => moment.detail),
      Option.getOrUndefined
    )
  const quality = session('Seuil', {
    kind: 'quality',
    steps: 'warmup 15:00\n3× [interval 10:00 HR zone 4]',
    minutes: 50,
  })
  test.for([
    ['as planned', { clock: '07:42', planned: [session('Footing 45’')] }, '45 min'],
    ['an hour and more', { clock: '07:42', planned: [session('Vélo', { minutes: 75 })] }, '1 h 15'],
    [
      'in easy for a pain',
      { clock: '07:42', pains: [pain(3)], planned: [session('Footing')] },
      '45 min, en facile',
    ],
    [
      'swapped for an easy one',
      { clock: '07:42', readings: readings({ hrv: 31 }), planned: [quality] },
      '30 min en facile',
    ],
    [
      'an easy one skipped on a red day',
      {
        clock: '07:42',
        readings: readings({ hrv: 31, resting_hr: 62 }),
        planned: [session('Footing')],
      },
      'Repos conseillé',
    ],
    [
      'a hard one to move to tomorrow on a red day',
      { clock: '07:42', readings: readings({ hrv: 31, resting_hr: 62 }), planned: [quality] },
      'Report conseillé · demain',
    ],
    [
      'a hard one to move further on a red day',
      {
        clock: '07:42',
        readings: readings({ hrv: 31, resting_hr: 62 }),
        planned: [quality, session('Footing', { day: addDays(DAY, 1) })],
      },
      'Report conseillé · mercredi 9 décembre',
    ],
    // In no calendar, it has no id: a day on which nothing was kept is not its answer
    [
      'the programme’s own on a red day',
      { clock: '07:42', readings: readings({ hrv: 31, resting_hr: 62 }), morning: PROPOSAL },
      'Report conseillé · demain',
    ],
  ] as const)('%s', ([, situation, detail]) => {
    expect(detailOf(situation)).toBe(detail)
  })
})
