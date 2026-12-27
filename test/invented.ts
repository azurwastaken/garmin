import {
  Array as Arr,
  Clock,
  ConfigProvider,
  Effect,
  FileSystem,
  Layer,
  Path,
  String as Str,
} from 'effect'
import { Argument, Command } from 'effect/cli'

import { instantOf } from '../src/caffeine/intake.ts'
import { addDays, parisWall } from '../src/days.ts'
import { Database } from '../src/db.ts'
import { runMain } from '../src/main.ts'
import type { Thing } from '../src/memory/thing.ts'
import { logPath } from '../src/strength/log.ts'
import type { SessionLog } from '../src/strength/log.ts'

import { answered, failedResult, init, printed } from './claude.ts'
import { apiSummary, dailyFile, fitRun, put } from './fixtures.ts'

// What the iPhone app is used on in its simulator (.github/workflows/ios.yml): a history all made up,
// laid out as the syncs and the pages lay it, whose last day is today. And beside it `claude`, which
// stands in for Claude Code: it answers one question, and fails on anything else.
//   node test/invented.ts <a directory to make>

const nights = (today: string) =>
  Effect.forEach(
    Arr.makeBy(40, (ago) => addDays(today, -ago)),
    (day) => put(`connect/daily/${Str.slice(day, 0, 4)}/${day}.json`, dailyFile(day)),
    { discard: true }
  )

const run = Effect.fnUntraced(function* (day: string) {
  const year = Str.slice(day, 0, 4)
  yield* put(`fit/${year}/101.fit`, fitRun({ start: `${day}T06:12:40Z` }))
  yield* put(
    `connect/activities/${year}/101.json`,
    apiSummary(101, { startTimeLocal: `${day} 07:12:40`, startTimeGMT: `${day} 06:12:40` })
  )
})

const planned = Effect.fnUntraced(function* (day: string) {
  yield* put(`connect/calendar/${Str.slice(day, 0, 7)}.json`, {
    calendarItems: [{ id: 1, itemType: 'workout', title: 'Footing', date: day, workoutId: 9 }],
  })
  yield* put('connect/workouts/9.json', {
    workoutId: 9,
    workoutName: 'Footing',
    sportType: { sportTypeKey: 'running' },
    estimatedDurationInSecs: 1800,
    workoutSegments: [],
  })
})

const lifted = (day: string) => {
  const session: SessionLog = {
    time: instantOf(Date.parse(`${day}T17:00:00Z`)),
    finished: instantOf(Date.parse(`${day}T17:20:00Z`)),
    source: 'home',
    session: 'chaise-jambes',
    title: 'Jambes à la chaise',
    variant: null,
    sets: Arr.makeBy(3, (nth) => ({
      exercise: 'chair_squat',
      name: 'Squat sur chaise',
      set: nth + 1,
      side: null,
      reps: 12,
      weight_kg: null,
      seconds: null,
      effort: null,
      target_reps: 12,
      target_seconds: null,
      target_kg: null,
      equipment: 'bodyweight',
    })),
  }
  return put(logPath(session.time), session)
}

// One late, which a widget shows at any hour, today's, and one that will ring tomorrow
const remembered = (today: string) => {
  const thing = (nth: number, text: string, day: string, clock: string | null = null): Thing => ({
    id: instantOf(Date.parse(`${addDays(today, -2)}T08:00:0${nth}Z`)),
    text,
    due: { day, clock },
    done: null,
  })
  return put('memory.json', [
    thing(1, 'Rappeler le garage', addDays(today, -1)),
    thing(2, 'Sortir le poulet', today),
    thing(3, 'Dentiste', addDays(today, 1), '14:00'),
  ])
}

const ANSWER = {
  meals: [],
  coffees: [],
  notes: [],
  statuses: [],
  things: [],
  answer: 'Oui, en facile.',
}

const claude = `#!/bin/sh
if grep 'je peux courir ce soir' > /dev/null; then
cat <<'END'
${answered(ANSWER)}
END
else
cat <<'END'
${printed(init, failedResult('API Error: Connection error.'))}
END
fi
`

const invent = Effect.fn('invent')(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  yield* fs.writeFileString(path.join(directory, 'claude'), claude, { mode: 0o755 })
  const { day: today } = parisWall(yield* Clock.currentTimeMillis)
  yield* nights(today)
  yield* run(addDays(today, -2))
  yield* planned(today)
  yield* lifted(addDays(today, -3))
  yield* remembered(today)
})

// `put` lays its files in data/, beside the database
const databaseIn = (directory: string) =>
  Database.layer.pipe(
    Layer.provide(
      ConfigProvider.layer(ConfigProvider.fromUnknown({ DATABASE_PATH: `${directory}/garmin.db` }))
    )
  )

const invented = Command.make(
  'invented',
  { directory: Argument.Directory('directory') },
  Effect.fn(function* ({ directory }) {
    const fs = yield* FileSystem.FileSystem
    // One that is there is refused: it could be somebody's own data
    yield* fs.makeDirectory(directory)
    // oxlint-disable-next-line effecttsgo/strict-effect-provide -- the entry point, where the directory is known
    yield* Effect.provide(invent(directory), databaseIn(directory))
  })
)

invented.pipe(Command.run({ version: '1.0.0' }), runMain)
