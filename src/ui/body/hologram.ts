import { Array as Arr } from 'effect'
import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  LineBasicMaterial,
  LineDashedMaterial,
  LineLoop,
  Mesh,
  NormalBlending,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three'

import type { ScenePalette } from '../../anatomy/catalog.ts'

import { TARGET_ACROSS } from './look.ts'
import type { HoloLook } from './look.ts'

// The body drawn as a hologram (a sheet's --body-drawing: hologram), in three.js, for scene.ts:
// light on black, each volume cut in thin horizontal slices, a floor of rings under the feet, a
// pain's pin a target. No texture, no pass of its own: one material per look, as the ink's.

// What every hologram material reads, shared and set by the scene: the arrival's scan line
// (metres, far above the model once it has passed), the metres one CSS pixel spans one metre from
// the camera, and the device pixels in a CSS pixel (1 or 2)
export interface SharedUniforms {
  readonly scan: { value: number }
  readonly perPixel: { value: number }
  readonly ratio: { value: number }
}

// The scan line once it has passed: above everything, the whole model drawn
export const SCAN_PASSED = 1000

const VERTEX = /* glsl */ `
varying vec3 vNormal;
varying vec3 vView;
varying float vHeight;
varying float vDepth;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vec4 view = viewMatrix * world;
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-view.xyz);
  vHeight = world.y;
  vDepth = -view.z;
  gl_Position = projectionMatrix * view;
}`

// The slices at the heights k·gap of the model, at least 5 CSS pixels apart. Their gap is half a
// millimetre doubled up to 6 times, from the metres a pixel spans there: a slice keeps its height,
// closer ones come in between. Each is a line of light √ratio device pixels wide whatever the
// distance (one on a computer; on a phone finer, not half as bright) and fades out before slices
// merge into a grey, counted in CSS pixels: a phone shows the slices a computer shows. `fwidth`,
// what a device pixel spans, is taken once on the height: it never jumps where the gap changes.
// Bright where the surface turns away, faint on faces seen straight on; the contour of the ink
// drawing over them, the body's outline from afar; the scan line lights what it reaches, and
// nothing above it is drawn yet.
const FRAGMENT = /* glsl */ `
uniform vec3 color;
uniform float opacity;
uniform float fill;
uniform float scan;
uniform float perPixel;
uniform float ratio;
varying vec3 vNormal;
varying vec3 vView;
varying float vHeight;
varying float vDepth;
const float FINEST = 0.0005;
const float LEVELS = 6.0;
const float APART = 5.0;
const float CONTOUR = 0.65;
float slicesEvery(float gap, float wide, float css) {
  float away = abs(fract(vHeight / gap + 0.5) - 0.5) * gap;
  return clamp(1.0 - away / wide, 0.0, 1.0) * (1.0 - smoothstep(0.2, 0.35, css / gap));
}
void main() {
  float pixel = max(fwidth(vHeight), 1e-7);
  float wide = pixel * sqrt(ratio);
  float css = pixel * ratio;
  float facing = abs(dot(normalize(vNormal), normalize(vView)));
  float contour = smoothstep(0.6, 0.97, 1.0 - facing);
  float level = clamp(log2(vDepth * perPixel * APART / FINEST), 0.0, LEVELS);
  float gap = FINEST * exp2(floor(level));
  float slices = max(
    slicesEvery(2.0 * gap, wide, css),
    slicesEvery(gap, wide, css) * (1.0 - fract(level))
  );
  float light = fill + CONTOUR * contour + slices * mix(0.4, 1.4, 1.0 - facing);
  float below = scan - vHeight;
  float line = clamp(1.0 - below / (2.0 * wide), 0.0, 1.0);
  float trail = 0.15 * opacity * exp(-max(below, 0.0) / 0.03);
  float alpha = clamp(light * opacity + line + trail, 0.0, 1.0) * step(0.0, below);
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}`

// How much of its look one surface gives of the light that adds up: tens of them overlap in the
// trunk, and they must not sum to a white
const ADDED = 0.3

// A look's material: the model's own light adds up, a look laid over keeps its hue (look.ts).
// Both faces in one draw: a ShaderMaterial's own way in three.js (forceSinglePass), and light that
// adds up does not depend on the order.
export const sliceMaterial = (look: HoloLook, shared: SharedUniforms) =>
  new ShaderMaterial({
    uniforms: {
      color: { value: new Color(look.color) },
      opacity: { value: look.laidOver ? look.opacity : look.opacity * ADDED },
      fill: { value: look.fill },
      scan: shared.scan,
      perPixel: shared.perPixel,
      ratio: shared.ratio,
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: look.laidOver ? NormalBlending : AdditiveBlending,
  })

const ringOf = (radius: number) =>
  new BufferGeometry().setFromPoints(
    Arr.makeBy(160, (index) => {
      const angle = (index / 160) * Math.PI * 2
      return new Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius)
    })
  )

// The floor under the feet (the model's origin): a dashed ring in the axis' colour and two thin
// circles in the base's, faint
export const floorOf = (palette: Pick<ScenePalette, 'axis' | 'base'>) => {
  const dashed = new LineLoop(
    ringOf(0.46),
    new LineDashedMaterial({ color: palette.axis, dashSize: 0.045, gapSize: 0.03 })
  )
  dashed.computeLineDistances()
  const faint = new LineBasicMaterial({ color: palette.base, transparent: true, opacity: 0.3 })
  return new Group().add(
    dashed,
    new LineLoop(ringOf(0.34), faint),
    new LineLoop(ringOf(0.2), faint)
  )
}

const TARGET_VERTEX = /* glsl */ `
uniform float size;
uniform float perPixel;
varying vec2 vAt;
varying float vHeight;
void main() {
  vHeight = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).y;
  vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float across = max(size, ${TARGET_ACROSS.toFixed(1)} * -center.z * perPixel);
  vAt = position.xy * 2.0;
  gl_Position = projectionMatrix * (center + vec4(position.xy * across, 0.0, 0.0));
}`

// A circle and a small cross, lines of light a pixel and a half wide whatever the size, once the
// scan line has reached it
const TARGET_FRAGMENT = /* glsl */ `
uniform vec3 color;
uniform float scan;
uniform float ratio;
varying vec2 vAt;
varying float vHeight;
void main() {
  float spanned = fwidth(length(vAt)) * sqrt(ratio);
  float circle = 1.0 - smoothstep(0.75 * spanned, 1.75 * spanned, abs(length(vAt) - 0.86));
  vec2 at = abs(vAt);
  float arm = step(0.14, max(at.x, at.y)) * step(max(at.x, at.y), 0.46);
  float plus = arm * (1.0 - smoothstep(0.5 * spanned, 1.5 * spanned, min(at.x, at.y)));
  gl_FragColor = vec4(color, max(circle, plus) * step(vHeight, scan));
  #include <colorspace_fragment>
}`

// A pain's pin as a target facing the camera, at least TARGET_ACROSS CSS pixels across (look.ts:
// what a pointer reaches), over the model whatever is in front; `size` its diameter in metres
export const targetOf = (color: string, size: number, shared: SharedUniforms) => {
  const target = new Mesh(
    new PlaneGeometry(1, 1),
    new ShaderMaterial({
      uniforms: {
        color: { value: new Color(color) },
        size: { value: size },
        scan: shared.scan,
        perPixel: shared.perPixel,
        ratio: shared.ratio,
      },
      vertexShader: TARGET_VERTEX,
      fragmentShader: TARGET_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    })
  )
  // After the model's light, over it
  target.renderOrder = 2
  return target
}
