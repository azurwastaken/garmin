// The exercises Garmin does not animate exactly, shown by a real person doing exactly them, without
// imports (the browser reads it too). Each was looked at frame by frame (2026-12-01): the same
// movement, the same support, the same legs; what still differs is said in the exercise's note
// (demos.ts). Two kinds:
// - a clip under a free licence that this server fetches once from where it is published and keeps
//   in data/demos/clips/ (demo-media.ts), then plays from here, looping the seconds that show the
//   movement and cropped to the person: the browser asks nobody else;
// - else a YouTube video, played by YouTube's own player (youtube-nocookie.com), loaded only when
//   tapped: nothing of it is downloaded or kept here.

export interface Credit {
  // Who made it, as the licence asks to name them
  readonly by: string
  readonly licence: string
  // The licence's text, when it has one
  readonly terms?: string
  // Where it is published
  readonly page: string
}

export interface ClipSource {
  readonly url: string
  readonly type: 'video/mp4' | 'video/webm' | 'video/quicktime'
}

export interface Clip {
  // In the order a video element tries them; served at /demo/clip/<id>/<n>
  readonly sources: ReadonlyArray<ClipSource>
  // The video's size in pixels
  readonly size: readonly [number, number]
  // The seconds looped
  readonly from: number
  readonly to: number
  // The part of the frame shown, as fractions of it: left, top, width, height
  readonly crop: readonly [number, number, number, number]
  readonly credit: Credit
}

const PUBLIC_DOMAIN = 'domaine public'
const BY_SA = {
  licence: 'CC BY-SA 4.0',
  terms: 'https://creativecommons.org/licenses/by-sa/4.0/deed.fr',
} as const
const mp4 = (url: string): ClipSource => ({ url, type: 'video/mp4' })
const pexels = (
  page: string,
  file: string,
  size: readonly [number, number],
  from: number,
  to: number,
  crop: readonly [number, number, number, number] = [0, 0, 1, 1]
): Clip => ({
  sources: [mp4(`https://videos.pexels.com/video-files/${file}`)],
  size,
  from,
  to,
  crop,
  credit: {
    by: 'Pexels',
    licence: 'licence Pexels',
    terms: 'https://www.pexels.com/license/',
    page: `https://www.pexels.com/video/${page}/`,
  },
})
const WIDE = [1280, 720] as const
const TALL = [720, 1280] as const
// A tall video's 3:4 part, from `top`
const portrait = (top: number) => [0, top, 1, 0.75] as const

export const CLIPS = {
  forearm_plank: pexels(
    'a-woman-doing-planking-6286164',
    '6286164/6286164-hd_1280_720_30fps.mp4',
    WIDE,
    0.5,
    19.5
  ),
  side_plank: pexels(
    'a-man-doing-a-side-plank-6023266',
    '6023266/6023266-hd_1280_720_25fps.mp4',
    WIDE,
    1.5,
    8.5
  ),
  chair_dips: pexels(
    'woman-working-out-4259087',
    '4259087/4259087-hd_1280_720_50fps.mp4',
    WIDE,
    0,
    10.4
  ),
  incline_push_up: pexels(
    'a-woman-doing-push-ups-on-the-wooden-bench-8402109',
    '8402109/8402109-hd_1280_720_30fps.mp4',
    WIDE,
    0,
    12.3
  ),
  chair_step_up: pexels(
    'a-woman-step-up-and-down-over-a-wooden-box-6739974',
    '6739974/6739974-hd_720_1280_25fps.mp4',
    TALL,
    0,
    16.4,
    [0, 0.1, 1, 0.76]
  ),
  reverse_lunge: pexels(
    'a-woman-doing-reverse-lunges-8456719',
    '8456719/8456719-hd_720_1280_25fps.mp4',
    TALL,
    1.3,
    16.4,
    portrait(0.14)
  ),
  calf_double: pexels(
    'person-doing-tiptoe-8480443',
    '8480443/8480443-hd_1280_720_25fps.mp4',
    WIDE,
    0,
    11.4
  ),
  quad_stretch: pexels(
    'woman-in-activewear-stretching-her-left-leg-5382875',
    '5382875/5382875-hd_720_1280_25fps.mp4',
    TALL,
    0,
    5.8,
    portrait(0.18)
  ),
  calf_wall: pexels(
    'man-and-woman-stretching-legs-4859233',
    '4859233/4859233-hd_1280_720_25fps.mp4',
    WIDE,
    0,
    17.5
  ),
  wall_push_up: pexels(
    'man-working-out-at-the-gym-4742759',
    '4742759/4742759-hd_1280_720_25fps.mp4',
    WIDE,
    0,
    8.6
  ),
  bulgarian_bench: {
    sources: [
      mp4('https://wger.de/media/exercise-video/1706/b49070e3-e460-4ad5-be17-fbcaa13ba6e9.mp4'),
    ],
    size: [1920, 1080],
    from: 0.3,
    to: 16,
    crop: [0, 0, 1, 1],
    credit: {
      by: 'Goulart, wger',
      ...BY_SA,
      page: 'https://wger.de/exercise/1706/view/',
    },
  },
  calf_seated: {
    sources: [
      mp4('https://wger.de/media/exercise-video/590/aced4d22-1d08-49a0-90e8-09b2c07b7f00.mp4'),
    ],
    size: [1920, 1080],
    from: 0.3,
    to: 20.4,
    crop: [0, 0, 1, 1],
    credit: {
      by: 'Goulart, wger',
      ...BY_SA,
      page: 'https://wger.de/exercise/590/view/',
    },
  },
  romanian_deadlift: {
    sources: [
      mp4(
        'https://d34w7g4gy10iej.cloudfront.net/video/1709/DOD_104808616/DOD_104808616-1024x576-1769k.mp4'
      ),
    ],
    size: [1024, 576],
    from: 18.5,
    to: 34.5,
    crop: [0, 0, 1, 1],
    credit: {
      by: 'U.S. Marine Corps (CPT Matthew Holfinger), DVIDS',
      licence: PUBLIC_DOMAIN,
      page: 'https://www.dvidshub.net/video/548437',
    },
  },
  pallof_press: {
    sources: [
      mp4(
        'https://d34w7g4gy10iej.cloudfront.net/video/2011/DOD_108077059/DOD_108077059-1024x576-1769k.mp4'
      ),
    ],
    size: [1024, 576],
    from: 14.5,
    to: 24.8,
    // Without the logo in the corner
    crop: [0.05, 0.11, 0.8, 0.8],
    credit: {
      by: 'U.S. Navy (MC2 Robert S. Price), DVIDS',
      licence: PUBLIC_DOMAIN,
      page: 'https://www.dvidshub.net/video/774026',
    },
  },
  leg_swings: {
    sources: [
      mp4(
        'https://d34w7g4gy10iej.cloudfront.net/video/1709/DOD_104849745/DOD_104849745-1024x576-1769k.mp4'
      ),
    ],
    size: [1024, 576],
    from: 16,
    to: 26.5,
    crop: [0, 0, 1, 1],
    credit: {
      by: 'U.S. Marine Corps (CPT Matthew Holfinger), DVIDS',
      licence: PUBLIC_DOMAIN,
      page: 'https://www.dvidshub.net/video/551823',
    },
  },
  superman: {
    // Wikimedia's own copies of it: WebM (VP9, seekable) for most browsers, QuickTime for Apple's
    sources: [
      {
        url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a4/Muscle_Strengthening_at_Home_-_Superman.webm/Muscle_Strengthening_at_Home_-_Superman.webm.240p.vp9.webm',
        type: 'video/webm',
      },
      {
        url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a4/Muscle_Strengthening_at_Home_-_Superman.webm/Muscle_Strengthening_at_Home_-_Superman.webm.360p.mpeg4.mov',
        type: 'video/quicktime',
      },
    ],
    size: [320, 240],
    from: 31,
    to: 50,
    crop: [0, 0.15, 1, 0.75],
    credit: {
      by: 'CDC, via Wikimedia Commons',
      licence: PUBLIC_DOMAIN,
      page: 'https://commons.wikimedia.org/wiki/File:Muscle_Strengthening_at_Home_-_Superman.webm',
    },
  },
} as const satisfies Record<string, Clip>

export type ClipId = keyof typeof CLIPS
export const isClip = (id: string): id is ClipId => Object.hasOwn(CLIPS, id)

// The clip's source n as this app serves it
export const clipSourceUrl = (id: ClipId, n: number) => `/demo/clip/${id}/${n}`

// A clip's displayed proportions, from its crop
export const clipRatio = (clip: Clip) =>
  (clip.size[0] * clip.crop[2]) / (clip.size[1] * clip.crop[3])

export interface Video {
  // YouTube's id of the video
  readonly id: string
  readonly channel: string
  // Seconds, when only a part of it shows the exercise
  readonly start?: number
  readonly end?: number
}

export const VIDEOS = {
  bulgarian_chair: { id: 'zFbhMqkvg6o', channel: 'Ashley Poelhuis Fitness' },
  step_down: { id: 'bU2QdjhPJkU', channel: 'Unbroken Rehab and Athletics' },
  single_leg_sit: { id: 'ZZ7FBU9sGxA', channel: 'Strong Band' },
  single_leg_rdl: { id: 'P6LVXX5iv5Q', channel: 'Girls Gone Strong' },
  calf_step: { id: 'vucf2Xk5bp8', channel: 'TruestarHealth' },
  calf_single: { id: 'NLV5HbYKgxg', channel: 'PhysiHub Library' },
  calf_bent: { id: '4i53Hkh1rdY', channel: 'Rehab My Patient' },
  dead_bug: { id: 'g_BYB0R-4Ws', channel: 'Children’s Hospital Colorado' },
  side_plank_abduction: { id: 'khGht6lHoeQ', channel: 'Catalyst Athletics' },
  copenhagen: { id: '1uOkRLSRgqI', channel: 'Rehab My Patient' },
  bridge_chair: { id: '_EndMtcyybM', channel: 'keGri' },
  nordic_curl: { id: 'v31DMiLfM4U', channel: 'E3 Rehab' },
  hamstring_bridge: { id: 'e_oqvfA7Wjc', channel: 'Optimal Physio' },
  shoulder_taps: { id: 'xlXn0wKRHBQ', channel: 'CrossFit' },
  pogo_hops: { id: '-RmDmTvGzqA', channel: 'PLAE' },
  wall_sit: { id: 'km0ebrE10F0', channel: 'Supero Fitness' },
  chair_squat: { id: '9FwV5CKn9-Y', channel: 'Banff Sport Medicine Foundation' },
  incline_mountain_climber: { id: 'mYBDOL8h0Ao', channel: 'Pro Gym Workout' },
  pike_push_up: { id: 'XckEEwa1BPI', channel: 'NASM' },
  prone_ytw: { id: '8gBSQQSqXTg', channel: 'MTB Strength Coach' },
  hollow_hold: { id: 'mSAFNXXfQuo', channel: 'Third Space London' },
  march: { id: '-aQbL65YHR0', channel: 'OriGym' },
  side_lunge: { id: 'RH8MBd5UljA', channel: 'TRedTraining' },
  psoas_kneeling: { id: 'VwyFi2vpMO0', channel: 'Ryan Klepps' },
  ankle_circles: { id: '6XX3R9ibBfw', channel: 'Rehab My Patient' },
  knee_to_wall: { id: 'Clutk_VsgUY', channel: 'Live Lean TV' },
} as const satisfies Record<string, Video>

export type VideoId = keyof typeof VIDEOS
export const isVideo = (id: string): id is VideoId => Object.hasOwn(VIDEOS, id)

// YouTube's own player without its tracking cookies: muted, looping, inline, nothing suggested
// from other channels at the end
export const embedUrl = (video: Video) => {
  const query = new URLSearchParams({
    autoplay: '1',
    mute: '1',
    loop: '1',
    playlist: video.id,
    playsinline: '1',
    rel: '0',
  })
  if (video.start !== undefined) query.set('start', String(video.start))
  if (video.end !== undefined) query.set('end', String(video.end))
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.id)}?${query}`
}

// The video on YouTube, for its credit
export const watchUrl = (video: Video) =>
  `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`
