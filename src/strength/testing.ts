import { Array as Arr } from 'effect'

import { both, DEFAULT_PROGRAM } from './program.ts'
import type { Exercise, StrengthProgram } from './program.ts'

// The default programme and one exercise more, last of its first session: as Claude puts one in, and
// takes it out again
export const withExercise = (
  exercise: Pick<Exercise, 'dose' | 'garmin' | 'id' | 'name' | 'primary' | 'secondary'>
): StrengthProgram => ({
  ...DEFAULT_PROGRAM,
  sessions: Arr.map(DEFAULT_PROGRAM.sessions, (session, index) =>
    index === 0 ? { ...session, exercises: [...session.exercises, exercise.id] } : session
  ),
  exercises: [
    ...DEFAULT_PROGRAM.exercises,
    {
      per_side: false,
      rest_s: 90,
      cue: 'Sans élan.',
      regression: 'Moins lourd.',
      maison: null,
      ...exercise,
    },
  ],
})

// The library's `barbell_bench_press`, under an id of the programme's own
export const WITH_BENCH_PRESS = withExercise({
  id: 'developpe_couche',
  name: 'Développé couché',
  garmin: { category: 'BENCH_PRESS', exercise_name: 'BARBELL_BENCH_PRESS', match: 'exact' },
  dose: { sets: 3, reps: 10, load: 'RPE 7, 60 kg à la barre' },
  primary: both('pectoralis_major_sternocostal_head'),
  secondary: both('deltoid_clavicular_part', 'lateral_head_of_triceps_brachii'),
})
