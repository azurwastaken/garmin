import { Effect, Layer, Result } from 'effect'
import type { Duration } from 'effect'
import { TestHost } from 'effect/ui/testing'

import { Refused } from '../../api/rpcs.ts'
import { savedSeason, seasonsOn, timeOf, withoutSeason } from '../../game/season.ts'
import type { Season, SeasonList } from '../../game/season.ts'
import type { Changed } from '../../json-files.ts'
import { apiOf } from '../testing.ts'

import {
  LAKE,
  PATHS,
  SEASONS,
  SPRING,
  SUMMER,
  TODAY,
  UNDER_WAY,
  WINTER,
} from './testing-seasons.ts'
import { VIEW } from './testing.ts'

// The made-up seasons (testing-seasons.ts) as their server has them: it answers their reads and their writes
// with the core's own functions, as the real one does

type Calls = Parameters<typeof apiOf>[0]

// Its seasons, how long a read and a write take, and what it refuses a write with change as a test says, its
// writes counted; a call of the test's own takes the place of its answer
export const seasonsOf = (calls: Calls = {}) => {
  const server: {
    seasons: SeasonList
    read: Duration.Input
    write: Duration.Input
    refusal: string | null
    writes: number
  } = {
    seasons: [SPRING, SUMMER, WINTER, LAKE, PATHS],
    read: 0,
    write: 0,
    refusal: null,
    writes: 0,
  }

  const written = (change: () => Result.Result<Changed<SeasonList, Season>, string>) => {
    server.writes += 1
    return Effect.suspend(() => {
      const result = server.refusal === null ? change() : Result.fail(server.refusal)
      if (Result.isFailure(result)) {
        return Effect.fail(new Refused({ status: 400, message: result.failure }))
      }
      server.seasons = result.success.next
      return Effect.succeed(result.success.answer)
    }).pipe(Effect.delay(server.write))
  }

  const layer = apiOf({
    Settings: () =>
      Effect.succeed({
        theme: 'paper' as const,
        features: ['game' as const, 'goals' as const, 'races' as const],
      }),
    Progression: () => Effect.succeed(VIEW),
    Seasons: () =>
      Effect.suspend(() => {
        const { head, ahead, past } = seasonsOn(server.seasons, TODAY)
        const view = {
          ...SEASONS,
          head: head && { ...UNDER_WAY, season: head, time: timeOf(head, TODAY) },
          ahead,
          past,
        }
        return Effect.delay(Effect.succeed(view), server.read)
      }),
    SaveSeason: ({ id, season }) =>
      written(() =>
        savedSeason(
          server.seasons,
          id,
          season,
          SEASONS.choices,
          Date.parse(`${TODAY}T09:00:00.000Z`)
        )
      ),
    DeleteSeason: ({ id }) => written(() => withoutSeason(server.seasons, id)),
    ...calls,
  })
  return { server, layer: layer.pipe(Layer.provideMerge(TestHost.layer())) }
}
