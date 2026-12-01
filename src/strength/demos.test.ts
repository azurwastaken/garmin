import { expect, layer } from '@effect/vitest'
import { Effect, Option } from 'effect'
import { describe, it } from 'vitest'

import { testLayer } from '../../test/fixtures.ts'
import { fakeGarmin, json } from '../../test/garmin.ts'

import { type Clip, CLIPS, clipRatio, embedUrl, isClip, isVideo, VIDEOS } from './clips.ts'
import { DemoMedia, demoFile, demoResponse, orderClips, rangeOf } from './demo-media.ts'
import { type Demo, DEMOS, DRILL_DEMOS, demoOf, drillDemo, isAnimated } from './demos.ts'
import { runId } from './dose.ts'
import { HOME_SESSIONS } from './home.ts'
import { DEFAULT_PROGRAM, sessionPlan } from './program.ts'
import { GYM_WARMUP } from './steps.ts'

// A demonstration in a word: where it comes from and which
const source = (demo: Demo | null) => {
  if (demo === null) return null
  switch (demo.kind) {
    case 'garmin':
      return `garmin ${demo.key}`
    case 'clip':
      return `clip ${demo.clip}`
    case 'video':
      return `youtube ${demo.video}`
    case 'search':
      return `search ${demo.search}`
  }
}

// Shown, never only a search: Garmin's animation, a kept clip or a YouTube video, each one listed
const shownDone = (demo: Demo) =>
  (demo.kind === 'garmin' && isAnimated(demo.key)) ||
  (demo.kind === 'clip' && isClip(demo.clip)) ||
  (demo.kind === 'video' && isVideo(demo.video))

describe('the demonstrations', () => {
  it('show every exercise of the programme, at the gym and at home, and of the home sessions', () => {
    const ids = [
      ...['gym', 'maison'].flatMap((variant) =>
        ['A', 'B'].flatMap(
          (id) =>
            sessionPlan(
              DEFAULT_PROGRAM,
              id,
              '2026-12-10',
              variant as 'gym' | 'maison'
            )?.exercises.map((exercise) => runId(exercise)) ?? []
        )
      ),
      ...HOME_SESSIONS.flatMap((session) => session.exercises.map((exercise) => exercise.id)),
    ]
    expect(ids.filter((id) => !Object.hasOwn(DEMOS, id))).toEqual([])
    for (const [id, demo] of Object.entries(DEMOS)) expect(shownDone(demo), id).toBe(true)
  })

  it('show every warm-up and stretch too, all but the bike', () => {
    const drills = [
      ...GYM_WARMUP,
      ...HOME_SESSIONS.flatMap((session) => [...session.warmup, ...session.cooldown]),
    ]
    expect(
      drills.filter((drill) => drillDemo(drill.name) === null).map((drill) => drill.name)
    ).toEqual(['Vélo, rameur ou elliptique, facile'])
    for (const [name, demo] of Object.entries(DRILL_DEMOS)) expect(shownDone(demo), name).toBe(true)
  })

  // Each one looked at frame by frame: a change here is a new look
  it('resolve each exercise Garmin does not animate exactly to a person doing it', () => {
    const table = (demos: Readonly<Record<string, Demo>>) =>
      Object.fromEntries(
        Object.entries(demos)
          .filter(([, demo]) => demo.kind !== 'garmin')
          .map(([id, demo]) => [id, source(demo)])
      )
    expect(table(DEMOS)).toEqual({
      split_squat: 'clip bulgarian_bench',
      split_squat_maison: 'youtube bulgarian_chair',
      chair_split_squat: 'youtube bulgarian_chair',
      step_down: 'youtube step_down',
      step_down_maison: 'youtube single_leg_sit',
      romanian_deadlift: 'clip romanian_deadlift',
      romanian_deadlift_maison: 'youtube single_leg_rdl',
      chair_single_leg_rdl: 'youtube single_leg_rdl',
      calf_raise_straight: 'youtube calf_step',
      calf_raise_straight_maison: 'youtube calf_single',
      single_leg_calf_raise: 'youtube calf_single',
      calf_raise_bent: 'clip calf_seated',
      calf_raise_bent_maison: 'youtube calf_bent',
      bent_knee_calf_raise: 'youtube calf_bent',
      dead_bug: 'youtube dead_bug',
      side_plank_abduction: 'youtube side_plank_abduction',
      side_plank_abduction_maison: 'youtube side_plank_abduction',
      copenhagen_plank: 'youtube copenhagen',
      copenhagen_plank_maison: 'youtube copenhagen',
      single_leg_bridge_maison: 'youtube bridge_chair',
      chair_single_leg_bridge: 'youtube bridge_chair',
      nordic_curl: 'youtube nordic_curl',
      nordic_curl_maison: 'youtube hamstring_bridge',
      pallof_press: 'clip pallof_press',
      pallof_press_maison: 'youtube shoulder_taps',
      plank_shoulder_tap: 'youtube shoulder_taps',
      pogo_hops: 'youtube pogo_hops',
      chair_step_up: 'clip chair_step_up',
      wall_sit: 'youtube wall_sit',
      forearm_plank: 'clip forearm_plank',
      side_plank: 'clip side_plank',
      prone_back_extension: 'clip superman',
      chair_squat: 'youtube chair_squat',
      incline_push_up: 'clip incline_push_up',
      reverse_lunge: 'clip reverse_lunge',
      chair_dips: 'clip chair_dips',
      incline_mountain_climber: 'youtube incline_mountain_climber',
      pike_push_up: 'youtube pike_push_up',
      prone_ytw: 'youtube prone_ytw',
      hollow_hold: 'youtube hollow_hold',
    })
    expect(table(DRILL_DEMOS)).toEqual({
      'Montées sur pointes': 'clip calf_double',
      'Marche sur place, genoux hauts': 'youtube march',
      'Balancier de jambe avant-arrière': 'clip leg_swings',
      'Étirement des quadriceps debout': 'clip quad_stretch',
      'Mollets contre le mur': 'clip calf_wall',
      'Fentes latérales lentes': 'youtube side_lunge',
      'Fente du psoas, genou au sol': 'youtube psoas_kneeling',
      'Pompes contre le mur': 'clip wall_push_up',
      'Cercles de cheville': 'youtube ankle_circles',
      'Genou au mur (cheville)': 'youtube knee_to_wall',
    })
  })

  it('list no clip or video that nothing shows', () => {
    const used = new Set(
      [...Object.values(DEMOS), ...Object.values(DRILL_DEMOS)].map((demo) => source(demo))
    )
    expect(Object.keys(CLIPS).filter((id) => !used.has(`clip ${id}`))).toEqual([])
    expect(Object.keys(VIDEOS).filter((id) => !used.has(`youtube ${id}`))).toEqual([])
  })

  it('keep clips this server may fetch and serve: a free licence, its credit, a known host', () => {
    const hosts = new Set([
      'videos.pexels.com',
      'wger.de',
      'd34w7g4gy10iej.cloudfront.net',
      'upload.wikimedia.org',
    ])
    const licences = new Set(['licence Pexels', 'CC BY-SA 4.0', 'domaine public'])
    for (const [id, clip] of Object.entries<Clip>(CLIPS)) {
      expect(clip.sources.length, id).toBeGreaterThan(0)
      for (const { url } of clip.sources) {
        const parsed = new URL(url)
        expect(parsed.protocol, id).toBe('https:')
        expect(hosts.has(parsed.hostname), `${id}: ${parsed.hostname}`).toBe(true)
      }
      expect(licences.has(clip.credit.licence), id).toBe(true)
      // CC BY-SA: its author, its text and its page
      if (clip.credit.licence.startsWith('CC')) {
        expect(clip.credit.terms, id).toMatch(/^https:\/\/creativecommons\.org\//u)
      }
      expect(clip.credit.by.length, id).toBeGreaterThan(0)
      expect(new URL(clip.credit.page).protocol, id).toBe('https:')
      // A loop of a few seconds at least, in a crop inside the frame
      expect(clip.to - clip.from, id).toBeGreaterThanOrEqual(5)
      const [left, top, width, height] = clip.crop
      expect(left >= 0 && top >= 0 && left + width <= 1 && top + height <= 1, id).toBe(true)
      expect(clipRatio(clip), id).toBeGreaterThan(0.5)
      expect(clipRatio(clip), id).toBeLessThan(2.5)
    }
  })

  it('play YouTube videos with its player without cookies, muted and looping', () => {
    for (const [id, video] of Object.entries(VIDEOS)) {
      expect(video.id, id).toMatch(/^[A-Za-z0-9_-]{11}$/u)
      const url = new URL(embedUrl(video))
      expect(url.origin, id).toBe('https://www.youtube-nocookie.com')
      expect(url.pathname, id).toBe(`/embed/${video.id}`)
      expect(url.searchParams.get('mute'), id).toBe('1')
      expect(url.searchParams.get('playlist'), id).toBe(video.id)
    }
    expect(embedUrl({ id: 'abcdefghijk', channel: 'X', start: 5, end: 20 })).toBe(
      'https://www.youtube-nocookie.com/embed/abcdefghijk?autoplay=1&mute=1&loop=1&playlist=abcdefghijk&playsinline=1&rel=0&start=5&end=20'
    )
  })

  it('falls back to the exercise’s own Garmin key when animated, else a search for its name', () => {
    expect(demoOf('new_one', 'Pompes', { category: 'PUSH_UP', exercise_name: 'PUSH_UP' })).toEqual({
      kind: 'garmin',
      key: 'PUSH_UP/PUSH_UP',
      note: null,
    })
    expect(demoOf('new_one', 'Fente', { category: 'LUNGE', exercise_name: 'NOPE' })).toEqual({
      kind: 'search',
      search: 'Fente exercice',
    })
    expect(source(demoOf('dead_bug', 'Dead bug', null))).toBe('youtube dead_bug')
  })
})

describe('the animations’ files', () => {
  it('serve only an animated exercise’s five angles and the listed clips, never another path', () => {
    expect(demoFile('PUSH_UP/PUSH_UP/0.mp4')).toEqual({
      kind: 'garmin',
      key: 'PUSH_UP/PUSH_UP',
      angle: 0,
      file: 'mp4',
    })
    expect(demoFile('PLANK/SIDE_PLANK/4.jpg')).toEqual({
      kind: 'garmin',
      key: 'PLANK/SIDE_PLANK',
      angle: 4,
      file: 'jpg',
    })
    expect(demoFile('clip/forearm_plank/0')).toEqual({
      kind: 'clip',
      id: 'forearm_plank',
      source: 0,
    })
    expect(demoFile('clip/superman/1')).toEqual({ kind: 'clip', id: 'superman', source: 1 })
    for (const bad of [
      'clip/forearm_plank/1',
      'clip/superman/2',
      'clip/not_a_clip/0',
      'clip/../0',
      'clip/forearm_plank/0.mp4',
      'clip/constructor/0',
      'PUSH_UP/PUSH_UP/5.mp4',
      'PUSH_UP/NOT_ANIMATED/0.mp4',
      '../PUSH_UP/0.mp4',
      'PUSH_UP/PUSH_UP/0.gif',
      'PUSH_UP/PUSH_UP/detail.json',
      'push_up/push_up/0.mp4',
    ]) {
      expect(demoFile(bad), bad).toBeNull()
    }
  })

  it('puts the side view first', () => {
    const clip = (letter: string) => ({
      thumbnail: `/msn-workout/Strength/S_1-${letter}2.jpg`,
      video: `/msn-workout/Strength/S_1-${letter}2.mp4`,
    })
    expect(orderClips([clip('A'), clip('B'), clip('C'), clip('E')]).map((c) => c.video)).toEqual([
      clip('C').video,
      clip('A').video,
      clip('B').video,
      clip('E').video,
    ])
    expect(orderClips([clip('A'), clip('B')])).toEqual([clip('A'), clip('B')])
  })

  it('answers the ranges a video element asks', () => {
    expect(rangeOf(null, 100)).toBeNull()
    expect(rangeOf('bytes=0-', 100)).toEqual({ start: 0, end: 99 })
    expect(rangeOf('bytes=10-19', 100)).toEqual({ start: 10, end: 19 })
    expect(rangeOf('bytes=-10', 100)).toEqual({ start: 90, end: 99 })
    expect(rangeOf('bytes=50-500', 100)).toEqual({ start: 50, end: 99 })
    expect(rangeOf('bytes=200-', 100)).toBe('unsatisfiable')
    const bytes = Uint8Array.from({ length: 100 }, (_, i) => i)
    const partial = demoResponse(Option.some({ bytes, type: 'video/mp4' }), 'bytes=10-19')
    expect(partial.status).toBe(206)
    expect(partial.headers.get('content-range')).toBe('bytes 10-19/100')
    expect(demoResponse(Option.some({ bytes, type: 'video/mp4' }), null).status).toBe(200)
    expect(demoResponse(Option.none(), null).status).toBe(404)
  })
})

// A made-up Garmin: the push-up's detail page with three clips, each clip's bytes its own path
const garmin = fakeGarmin(({ url }) => {
  if (url.pathname === '/web-data/exercises/fr-FR/PUSH_UP/PUSH_UP.json') {
    return json({
      exerciseName: 'PUSH_UP',
      videos: ['A', 'C', 'E'].map((letter) => ({
        thumbnail: `/msn-workout/Strength/S_026-${letter}2.jpg`,
        video: `/msn-workout/Strength/S_026-${letter}2.mp4`,
      })),
    })
  }
  if (url.hostname === 'connectvideo.garmin.com') return new Response(url.pathname)
  if (url.hostname === 'videos.pexels.com') return new Response(`clip ${url.pathname}`)
  return new Response('Not found', { status: 404 })
})

layer(testLayer(DemoMedia.layer, garmin.layer))('DemoMedia', (it) => {
  it.effect('fetches an animation once, the side view first, then serves it from data/', () =>
    Effect.gen(function* () {
      const media = yield* DemoMedia
      const text = (found: Option.Option<{ readonly bytes: Uint8Array }>) =>
        Option.map(found, ({ bytes }) => new TextDecoder().decode(bytes))
      expect(text(yield* media.file('PUSH_UP/PUSH_UP', 0, 'mp4'))).toEqual(
        Option.some('/msn-workout/Strength/S_026-C2.mp4')
      )
      expect(text(yield* media.file('PUSH_UP/PUSH_UP', 1, 'jpg'))).toEqual(
        Option.some('/msn-workout/Strength/S_026-A2.jpg')
      )
      const asked = garmin.log.length
      expect(text(yield* media.file('PUSH_UP/PUSH_UP', 0, 'mp4'))).toEqual(
        Option.some('/msn-workout/Strength/S_026-C2.mp4')
      )
      expect(garmin.log.length).toBe(asked)
      // No fourth clip; an exercise Garmin cannot find
      expect(yield* media.file('PUSH_UP/PUSH_UP', 3, 'mp4')).toEqual(Option.none())
      expect(yield* media.file('PLANK/PLANK', 0, 'mp4')).toEqual(Option.none())
      // A generic client name, nothing of the user's
      expect(garmin.log.every((request) => request.headers['user-agent'] === 'Jarvis/1.0')).toBe(
        true
      )
    })
  )

  it.effect('fetches a free clip from its one address once, then serves it from data/', () =>
    Effect.gen(function* () {
      const media = yield* DemoMedia
      const first = yield* media.clip('forearm_plank', 0)
      expect(Option.map(first, ({ type }) => type)).toEqual(Option.some('video/mp4'))
      expect(Option.map(first, ({ bytes }) => new TextDecoder().decode(bytes))).toEqual(
        Option.some('clip /video-files/6286164/6286164-hd_1280_720_30fps.mp4')
      )
      const asked = garmin.log.length
      expect(Option.isSome(yield* media.clip('forearm_plank', 0))).toBe(true)
      expect(garmin.log.length).toBe(asked)
      // A source it does not list; one that cannot be reached
      expect(yield* media.clip('forearm_plank', 1)).toEqual(Option.none())
      expect(yield* media.clip('pallof_press', 0)).toEqual(Option.none())
      expect(garmin.log.every((request) => request.headers['user-agent'] === 'Jarvis/1.0')).toBe(
        true
      )
    })
  )
})
