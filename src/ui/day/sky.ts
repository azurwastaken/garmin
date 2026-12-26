import {
  Array as Arr,
  Effect,
  Function as Fn,
  Number as Num,
  Option,
  Schema,
  Stream,
  String as Str,
} from 'effect'
import { Mount } from 'effect/ui'

import type { Part } from '../../day/day.ts'

// The light of the hour behind the top of the home page, alive: the sun at its place in the sky of
// Paris (at night, the moon and a few stars), thin clouds that drift. Drawn over the sheet's own
// gradient (home.css), which stays alone without WebGL; still for whoever asked for less motion.

// The minutes of the day it is, and those the sun rises and sets at
const SUN = { minutes: Schema.Finite, rise: Schema.Finite, set: Schema.Finite }
interface Sun {
  readonly minutes: number
  readonly rise: number
  readonly set: number
}

export interface Light {
  // Whether it is the sun
  readonly day: boolean
  // Across the sky, 0 at its left edge, and down from its top
  readonly x: number
  readonly y: number
  // How high it stands: 0 at the horizon, 1 at its highest
  readonly height: number
}

// The colour of the sky (home.css) is the part of the day's, but follows the sun rather than the clock:
// a winter's morning before its rise is still the night, an afternoon after its set the evening
const WITHOUT_SUN = {
  morning: 'night',
  afternoon: 'evening',
  evening: 'evening',
  night: 'night',
} satisfies Record<Part, Part>
export const tintOf = (part: Part, light: Light): Part => (light.day ? part : WITHOUT_SUN[part])

// The sun goes from the left at its rise to the right at its set, the moon the same way after it
export const lightOf = ({ minutes, rise, set }: Sun): Light => {
  const day = Num.between(minutes, { minimum: rise, maximum: set })
  const along = day
    ? (minutes - rise) / (set - rise)
    : ((minutes - set + 1440) % 1440) / (1440 - set + rise)
  const height = Math.sin(Math.PI * along)
  return { day, x: 0.06 + 0.88 * along, y: 0.62 - 0.5 * height, height }
}

type Color = readonly [red: number, green: number, blue: number]
const lightness = ([red, green, blue]: Color) => 0.3 * red + 0.6 * green + 0.1 * blue
const mixed = (a: Color, b: Color, share: number): Color => [
  a[0] + (b[0] - a[0]) * share,
  a[1] + (b[1] - a[1]) * share,
  a[2] + (b[2] - a[2]) * share,
]

const VERTEX = 'attribute vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }'
// Clouds: three sizes of the same noise, stretched along the horizon. All fades toward the page.
const FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 size;
uniform float time;
uniform vec3 pale;
uniform vec3 glow;
uniform vec2 light;
uniform float halo;
uniform float clouds;
uniform float stars;
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y);
}
void main() {
  vec2 at = gl_FragCoord.xy / size;
  float wide = size.x / size.y;
  vec2 p = vec2(at.x * wide, at.y);
  float fade = smoothstep(0.0, 0.75, at.y);
  vec2 q = vec2(p.x * 1.4 - time * 0.014, p.y * 4.6);
  float n = 0.55 * noise(q) + 0.3 * noise(q * 2.1 + 7.0) + 0.15 * noise(q * 4.7 + vec2(time * 0.02, 19.0));
  float cloud = smoothstep(0.46, 0.86, n) * clouds * fade;
  float far = distance(p, vec2(light.x * wide, 1.0 - light.y));
  float sun = (0.7 * exp(-far * 3.4) + 0.3 * exp(-far * 11.0)) * halo * fade;
  vec2 cell = floor(gl_FragCoord.xy / 9.0);
  float lit = step(0.988, hash(cell + 3.0));
  float near = distance(fract(gl_FragCoord.xy / 9.0), vec2(0.5));
  float star = lit * smoothstep(0.17, 0.02, near) * (0.55 + 0.45 * sin(time * 0.8 + hash(cell) * 40.0)) * stars * fade * (1.0 - cloud);
  float cover = cloud + sun * (1.0 - cloud);
  vec3 color = pale * cloud + glow * sun * (1.0 - cloud);
  gl_FragColor = vec4(color + pale * star, min(1.0, cover + star));
}`

const program = (gl: WebGLRenderingContext) => {
  const made = gl.createProgram()
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(kind)
    if (shader === null) {
      return null
    }
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(made, shader)
  }
  gl.linkProgram(made)
  return gl.getProgramParameter(made, gl.LINK_STATUS) === true ? made : null
}

// A token of the sheet as the numbers a shader takes, whatever way the theme writes it
const tokenOf = (node: Element) => {
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const style = getComputedStyle(node)
  return {
    color: (name: string): Color => {
      if (probe === null) {
        return [0, 0, 0]
      }
      probe.fillStyle = style.getPropertyValue(name)
      probe.fillRect(0, 0, 1, 1)
      const [red = 0, green = 0, blue = 0] = probe.getImageData(0, 0, 1, 1).data
      return [red / 255, green / 255, blue / 255]
    },
    share: (name: string) =>
      Option.getOrElse(Num.parse(Str.trim(style.getPropertyValue(name))), () => 0),
  }
}

// About 24 images a second, at half the screen's fineness: what drifts slowly asks for no more
const EVERY_MS = 40
const FINENESS = 0.5

const paint = (canvas: HTMLCanvasElement, light: Light) => {
  const gl = canvas.getContext('webgl', { antialias: false, powerPreference: 'low-power' })
  const made = gl === null ? null : program(gl)
  if (gl === null || made === null) {
    return Fn.constVoid
  }
  gl.useProgram(made)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(gl.getAttribLocation(made, 'at'))
  gl.vertexAttribPointer(gl.getAttribLocation(made, 'at'), 2, gl.FLOAT, false, 0, 0)
  const at = (name: string) => gl.getUniformLocation(made, name)

  const dress = () => {
    const token = tokenOf(canvas)
    const [ink, surface] = [token.color('--ink'), token.color('--surface')]
    const pale = lightness(ink) > lightness(surface) ? ink : surface
    const glow = light.day ? mixed(token.color('--day'), pale, 0.2 + 0.6 * light.height) : pale
    gl.uniform3f(at('pale'), ...pale)
    gl.uniform3f(at('glow'), ...glow)
    gl.uniform2f(at('light'), light.x, light.y)
    gl.uniform1f(at('halo'), token.share('--sky-halo'))
    gl.uniform1f(at('clouds'), token.share('--sky-clouds'))
    gl.uniform1f(at('stars'), light.day ? 0 : 0.7)
  }
  const draw = (ms: number) => {
    gl.uniform1f(at('time'), ms / 1000)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  const still = matchMedia('(prefers-reduced-motion: reduce)')
  let last = 0
  let frame = 0
  const turn = (now: number) => {
    frame = requestAnimationFrame(turn)
    if (now - last >= EVERY_MS && !still.matches) {
      last = now
      draw(now)
    }
  }
  const sized = new ResizeObserver(() => {
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * FINENESS))
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * FINENESS))
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform2f(at('size'), canvas.width, canvas.height)
    draw(last)
  })
  // Nothing turns while it is out of sight
  const watched = new IntersectionObserver((entries) => {
    cancelAnimationFrame(frame)
    if (Arr.some(entries, (entry) => entry.isIntersecting)) {
      frame = requestAnimationFrame(turn)
    }
  })
  const scheme = matchMedia('(prefers-color-scheme: dark)')
  const listening = new AbortController()
  scheme.addEventListener(
    'change',
    () => {
      dress()
      draw(last)
    },
    { signal: listening.signal }
  )
  dress()
  sized.observe(canvas)
  watched.observe(canvas)
  return () => {
    cancelAnimationFrame(frame)
    listening.abort()
    sized.disconnect()
    watched.disconnect()
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

// Painted anew when the light has moved (the day read again), gone with its canvas
export const PaintSky = Mount.makeStream(
  'PaintSky',
  { args: SUN },
  (canvas: HTMLCanvasElement, sun) =>
    Stream.callback<never>(() =>
      Effect.acquireRelease(
        Effect.sync(() => paint(canvas, lightOf(sun))),
        (stop) => Effect.sync(stop)
      )
    )
)
