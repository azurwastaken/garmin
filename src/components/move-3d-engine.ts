import {
  BoxGeometry,
  type BufferGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShadowMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three'

import { BODY, lengthOf, type Move, poseAt } from '#src/strength/moves.ts'
import {
  fixedShapes,
  type Joints3,
  joints3,
  movingShapes,
  type Shape3,
  type V3,
  viewOf,
} from '#src/strength/moves3d.ts'

// The drawn moves as a lit 3D mannequin in the manner of a coach app's (a smooth grey body, an
// orange shirt, black shorts, dark shoes, on white with its shadow): one WebGL renderer for every
// figure on the page, each drawn into its own canvas, the ones off screen left alone; a still one
// drawn once.

const FOV = 30

// Its colours
const SKIN = new MeshStandardMaterial({ color: 0x8f9194, roughness: 0.55, metalness: 0.05 })
const SHIRT = new MeshStandardMaterial({ color: 0xf2772a, roughness: 0.7 })
const SHORTS = new MeshStandardMaterial({ color: 0x1d1d1f, roughness: 0.8 })
const SHOES = new MeshStandardMaterial({ color: 0x2c2d30, roughness: 0.6 })
const SOLES = new MeshStandardMaterial({ color: 0xe9e9e9, roughness: 0.8 })
const PROP = new MeshStandardMaterial({ color: 0xd9d6d0, roughness: 0.85 })
const PAD = new MeshStandardMaterial({ color: 0x3a3a3c, roughness: 0.7 })
const STEEL = new MeshStandardMaterial({ color: 0x5b5e63, roughness: 0.35, metalness: 0.6 })
const CABLE = new MeshStandardMaterial({ color: 0x2f5bd3, roughness: 0.5 })

const Y = new Vector3(0, 1, 0)
const vec = (p: V3) => new Vector3(p[0], p[1], p[2])

// A capsule along its length from `a` to `b` (a limb keeps its length: built once)
const capsule = (radius: number, length: number, material: MeshStandardMaterial) => {
  const mesh = new Mesh(new CapsuleGeometry(radius, Math.max(0.001, length), 6, 14), material)
  mesh.castShadow = true
  return mesh
}
const between = (mesh: Mesh, a: Vector3, b: Vector3, along = 0.5) => {
  mesh.position.copy(a).lerp(b, along)
  const direction = b.clone().sub(a)
  if (direction.lengthSq() > 1e-9) mesh.quaternion.setFromUnitVectors(Y, direction.normalize())
}

// A body part oriented by two axes: its length (local Y) and its width (local X)
const oriented = (mesh: Mesh, center: Vector3, length: Vector3, width: Vector3) => {
  const y = length.clone().normalize()
  const x = width
    .clone()
    .sub(y.clone().multiplyScalar(width.dot(y)))
    .normalize()
  const z = new Vector3().crossVectors(x, y)
  mesh.position.copy(center)
  mesh.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(x, y, z))
}

interface Limb {
  readonly upper: Mesh
  readonly sleeve: Mesh
  readonly lower: Mesh
  readonly end: Mesh
}

class Mannequin {
  readonly group = new Group()
  private readonly torso = capsule(0.115, 0.3, SHIRT)
  private readonly chest = capsule(0.07, 0.28, SHIRT)
  private readonly pelvis = capsule(0.105, 0.12, SHORTS)
  private readonly neck = capsule(0.045, 0.06, SKIN)
  private readonly head = new Mesh(new SphereGeometry(0.1, 24, 18), SKIN)
  private readonly arms: Record<'near' | 'far', Limb>
  private readonly legs: Record<'near' | 'far', Limb & { readonly sole: Mesh }>

  constructor() {
    this.head.castShadow = true
    this.head.scale.set(0.88, 1.12, 0.95)
    const arm = (): Limb => ({
      upper: capsule(0.042, BODY.upperArm, SKIN),
      sleeve: capsule(0.052, 0.1, SHIRT),
      lower: capsule(0.034, BODY.forearm, SKIN),
      end: new Mesh(new SphereGeometry(0.042, 14, 10), SKIN),
    })
    const leg = () => ({
      upper: capsule(0.066, BODY.thigh, SKIN),
      sleeve: capsule(0.079, 0.17, SHORTS),
      lower: capsule(0.05, BODY.shin, SKIN),
      end: capsule(0.045, BODY.foot - 0.04, SHOES),
      sole: capsule(0.047, BODY.foot - 0.05, SOLES),
    })
    this.arms = { near: arm(), far: arm() }
    this.legs = { near: leg(), far: leg() }
    this.group.add(this.torso, this.chest, this.pelvis, this.neck, this.head)
    for (const key of ['near', 'far'] as const) {
      const arm = this.arms[key]
      const leg = this.legs[key]
      this.group.add(arm.upper, arm.sleeve, arm.lower, arm.end)
      this.group.add(leg.upper, leg.sleeve, leg.lower, leg.end, leg.sole)
    }
  }

  pose(j: Joints3) {
    const hip = vec(j.hip)
    const neck = vec(j.neck)
    const lateral = vec(j.lateral)
    const spine = neck.clone().sub(hip)
    // The trunk: wide across, flatter front to back, its shirt from the shorts to the shoulders
    oriented(this.torso, hip.clone().lerp(neck, 0.52), spine, lateral)
    this.torso.scale.set(1.45, 1, 0.95)
    oriented(this.chest, neck.clone().lerp(hip, 0.1), lateral, spine)
    oriented(this.pelvis, hip, lateral, spine)
    this.pelvis.scale.set(1.1, 1, 1)
    between(this.neck, neck, vec(j.head), 0.35)
    this.head.position.copy(vec(j.head))
    if (spine.lengthSq() > 1e-9)
      this.head.quaternion.setFromUnitVectors(Y, spine.clone().normalize())
    for (const key of ['near', 'far'] as const) {
      const arm = this.arms[key]
      const [shoulder, elbow, wrist] = j.arms[key].points.map(vec)
      if (shoulder !== undefined && elbow !== undefined && wrist !== undefined) {
        between(arm.upper, shoulder, elbow)
        between(arm.sleeve, shoulder, elbow, 0.18)
        between(arm.lower, elbow, wrist)
        arm.end.position.copy(wrist).add(wrist.clone().sub(elbow).normalize().multiplyScalar(0.04))
      }
      const leg = this.legs[key]
      const [root, knee, ankle, toe] = j.legs[key].points.map(vec)
      if (root !== undefined && knee !== undefined && ankle !== undefined) {
        between(leg.upper, root, knee)
        between(leg.sleeve, root, knee, 0.2)
        between(leg.lower, knee, ankle)
        const tip = toe ?? ankle.clone().add(vec(j.toward).multiplyScalar(BODY.foot))
        between(leg.end, ankle, tip, 0.55)
        between(leg.sole, ankle, tip, 0.55)
        leg.sole.position.add(new Vector3(0, -0.012, 0))
      }
    }
  }
}

const geometryOf = (shape: Shape3): Object3D => {
  switch (shape.kind) {
    case 'box': {
      const size = [0, 1, 2].map((axis) =>
        Math.abs((shape.max[axis] ?? 0) - (shape.min[axis] ?? 0))
      )
      const mesh = new Mesh(
        new BoxGeometry(size[0], size[1], size[2]),
        shape.tone === 'pad' ? PAD : PROP
      )
      mesh.position.set(
        (shape.min[0] + shape.max[0]) / 2,
        (shape.min[1] + shape.max[1]) / 2,
        (shape.min[2] + shape.max[2]) / 2
      )
      mesh.castShadow = true
      mesh.receiveShadow = true
      return mesh
    }
    case 'cylinder':
    case 'cable': {
      const from = vec(shape.from)
      const to = vec(shape.to)
      const radius = shape.kind === 'cable' ? 0.008 : shape.radius
      const mesh = new Mesh(
        new CylinderGeometry(radius, radius, Math.max(0.001, from.distanceTo(to)), 12),
        shape.kind === 'cable' ? CABLE : PROP
      )
      between(mesh, from, to)
      mesh.castShadow = true
      return mesh
    }
    case 'dumbbell': {
      const group = new Group()
      const bar = new Mesh(new CylinderGeometry(0.014, 0.014, 0.3, 10), STEEL)
      bar.rotation.x = Math.PI / 2
      group.add(bar)
      for (const z of [-0.11, 0.11]) {
        const plate = new Mesh(new CylinderGeometry(0.055, 0.055, 0.05, 18), STEEL)
        plate.rotation.x = Math.PI / 2
        plate.position.z = z
        plate.castShadow = true
        group.add(plate)
      }
      group.position.copy(vec(shape.at))
      return group
    }
    case 'barbell': {
      const group = new Group()
      const bar = new Mesh(new CylinderGeometry(0.014, 0.014, 1.7, 10), STEEL)
      bar.rotation.x = Math.PI / 2
      group.add(bar)
      for (const z of [-0.62, 0.62]) {
        const plate = new Mesh(new CylinderGeometry(0.2, 0.2, 0.05, 28), PAD)
        plate.rotation.x = Math.PI / 2
        plate.position.z = z
        plate.castShadow = true
        group.add(plate)
      }
      group.position.copy(vec(shape.at))
      return group
    }
  }
}

// The geometries under an object, freed (the materials are shared)
const dispose = (root: Object3D) => {
  root.traverse((object) => {
    if (object instanceof Mesh) (object.geometry as BufferGeometry).dispose()
  })
}

// --- One scene per figure, one renderer for all

interface Figure {
  readonly canvas: HTMLCanvasElement
  readonly move: Move
  readonly scene: Scene
  readonly camera: PerspectiveCamera
  readonly mannequin: Mannequin
  readonly moving: Group
  readonly still: boolean
  readonly start: number
  visible: boolean
  drawn: boolean
}

const figures = new Set<Figure>()
let renderer: WebGLRenderer | null = null
let frame = 0

const rendererOf = () => {
  if (renderer === null) {
    renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    renderer.outputColorSpace = SRGBColorSpace
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = PCFShadowMap
    renderer.setClearColor(new Color(0xffffff), 1)
  }
  return renderer
}

const sceneOf = (move: Move) => {
  const scene = new Scene()
  scene.background = new Color(0xffffff)
  scene.add(new HemisphereLight(0xffffff, 0xb8b8b8, 1.6))
  const sun = new DirectionalLight(0xffffff, 1.7)
  sun.position.set(1.5, 4, 2.5)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.radius = 4
  const area = sun.shadow.camera
  area.left = -2.5
  area.right = 2.5
  area.top = 2.5
  area.bottom = -2.5
  area.near = 0.5
  area.far = 10
  scene.add(sun, sun.target)
  const floor = new Mesh(new PlaneGeometry(12, 12), new ShadowMaterial({ opacity: 0.16 }))
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  scene.add(floor)
  for (const shape of fixedShapes(move)) scene.add(geometryOf(shape))
  return scene
}

const draw = (figure: Figure, now: number) => {
  const { canvas } = figure
  const width = Math.max(1, Math.round(canvas.clientWidth * Math.min(2, window.devicePixelRatio)))
  const height = Math.max(1, Math.round((width * 9) / 16))
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  const seconds = figure.still ? lengthOf(figure.move) * 0.45 : (now - figure.start) / 1000
  const j = joints3(poseAt(figure.move, seconds), figure.move.view)
  figure.mannequin.pose(j)
  dispose(figure.moving)
  figure.moving.clear()
  for (const shape of movingShapes(figure.move, j)) figure.moving.add(geometryOf(shape))
  const gl = rendererOf()
  gl.setSize(width, height, false)
  gl.render(figure.scene, figure.camera)
  canvas.getContext('2d')?.drawImage(gl.domElement, 0, 0, width, height)
  // A still drawn before its canvas had a width is drawn again
  figure.drawn = canvas.clientWidth > 16
}

const tick = (now: number) => {
  frame = 0
  let moving = false
  for (const figure of figures) {
    if (!figure.visible) continue
    if (figure.still && figure.drawn) continue
    draw(figure, now)
    if (!figure.still) moving = true
  }
  if (moving) frame = requestAnimationFrame(tick)
}

const wake = () => {
  if (frame === 0) frame = requestAnimationFrame(tick)
}

// A figure drawn into a canvas until disposed: moving, or still at the middle of its movement
export const show = (canvas: HTMLCanvasElement, move: Move, still: boolean) => {
  const scene = sceneOf(move)
  const mannequin = new Mannequin()
  const moving = new Group()
  scene.add(mannequin.group, moving)
  const view = viewOf(move, FOV)
  const camera = new PerspectiveCamera(FOV, 16 / 9, 0.05, 40)
  camera.position.set(...view.position)
  camera.lookAt(...view.target)
  const figure: Figure = {
    canvas,
    move,
    scene,
    camera,
    mannequin,
    moving,
    still,
    start: performance.now(),
    visible: false,
    drawn: false,
  }
  figures.add(figure)
  const watch = new IntersectionObserver((entries) => {
    figure.visible = entries.some((entry) => entry.isIntersecting)
    if (figure.visible) wake()
  })
  watch.observe(canvas)
  return () => {
    watch.disconnect()
    figures.delete(figure)
    dispose(scene)
  }
}
