import 'maplibre-gl/dist/maplibre-gl.css'

import { Array as Arr, Option, Order, pipe, String as Str, Struct } from 'effect'
import {
  FullscreenControl,
  MapLibreMap,
  Marker,
  NavigationControl,
  setWorkerUrl,
  TerrainControl,
} from 'maplibre-gl'
import type {
  GeoJSONSource,
  MapMovementEvent,
  MapTouchEvent,
  MapWheelEvent,
  Subscription,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'

import type { Bounds } from '../../races/terrarium.ts'

import type { MapScene } from './race-map.ts'
import {
  closer,
  followCamera,
  frameOf,
  inwards,
  middle,
  orbitCamera,
  touchMovesMap,
  uncrowded,
  wheelMovesMap,
} from './race-scene.ts'
import type { Mode, Motion, NameBox } from './race-scene.ts'
import { EXAGGERATION, paletteOf, PHOTO_LAYERS, styleOf, tintOf, visibility } from './style.ts'
import { flightMs, nearest, pointAt, pointsOf, routeOf, sameTrack } from './track.ts'
import type { MapMark, TrackPoint } from './track.ts'

// The race map itself (MapLibre GL): a course in 3D on its elevation tiles, its marks, a cursor,
// a flight along it, an orbit around it and turns. In the browser only, and in a chunk of its
// own with MapLibre and its stylesheet: race-map.ts loads this module once its element nears the
// screen, the server never does. The map is made once and follows its scene from there: each
// update changes what differs, nothing is rebuilt.

setWorkerUrl(workerUrl)

// An Orbite press under reduced motion (°)
const ORBIT_STEP = 45
// MapLibre's words in French: its buttons' titles, and the gestures' help (on a touch screen one
// finger scrolls the page over the map and two move it)
const MAP_FR = {
  'AttributionControl.ToggleAttribution': 'Afficher ou masquer les crédits',
  'AttributionControl.MapFeedback': 'Signaler une erreur sur la carte',
  'FullscreenControl.Enter': 'Plein écran',
  'FullscreenControl.Exit': 'Quitter le plein écran',
  'Map.Title': 'Carte',
  'Marker.Title': 'Repère',
  'NavigationControl.ResetBearing': 'Remettre le nord en haut',
  'NavigationControl.ZoomIn': 'Zoomer',
  'NavigationControl.ZoomOut': 'Dézoomer',
  'TerrainControl.Enable': 'Afficher le relief',
  'TerrainControl.Disable': 'Masquer le relief',
  'CooperativeGesturesHandler.WindowsHelpText': 'Ctrl + molette pour zoomer la carte',
  'CooperativeGesturesHandler.MacHelpText': '⌘ + molette pour zoomer la carte',
  'CooperativeGesturesHandler.MobileHelpText': 'Deux doigts pour déplacer la carte',
}
const PADDING = 48
// What the map's bar, its controls and its credits leave of it to the course (px from each side):
// the bar over a wide map, under a phone's (race.css)
const ROOM = {
  wide: { left: 48, top: 112, right: 80, bottom: 48 },
  narrow: { left: 32, top: 48, right: 72, bottom: 48 },
}
const WIDE = 560

// What the map tells its page
export interface MapEvents {
  // The style and its first tiles are there
  readonly loaded: () => void
  // The course point under the pointer or the flight, none once the pointer leaves the route
  readonly hovered: (index: number | null) => void
  // A flight or an orbit ended: at the finish, or by the visitor's hand on the map
  readonly stopped: () => void
}

export interface RaceMapView {
  // The scene to draw from now on
  readonly update: (scene: MapScene) => void
  readonly remove: () => void
}

// A CSS token's value on the page
const token = (element: Element, name: string, fallback: string) => {
  const value = Str.trim(getComputedStyle(element).getPropertyValue(name))
  return value === '' ? fallback : value
}

const boxOf = (bounds: Bounds): [[number, number], [number, number]] => [
  [bounds[0], bounds[1]],
  [bounds[2], bounds[3]],
]

const same = <A>(a: ReadonlyArray<A>, b: ReadonlyArray<A>, equal: (x: A, y: A) => boolean) =>
  a === b ||
  (a.length === b.length &&
    Arr.every(a, (x, i) => {
      const y = b[i]
      return y !== undefined && equal(x, y)
    }))
const sameNumber = (x: number, y: number) => x === y

// A mark's name on the map, its size measured once
interface Name {
  readonly marker: Marker
  readonly kind: MapMark['kind']
  readonly width: number
  readonly height: number
}
const sameMark = (x: MapMark, y: MapMark) =>
  x.km === y.km && x.label === y.label && x.kind === y.kind

// The map in `element`, drawing `scene`. Throws where WebGL is not to be had.
export const openMap = (element: HTMLElement, scene: MapScene, events: MapEvents): RaceMapView => {
  // The page's colours, and what they dress: read again when the light of the hour moves
  const dressed = () => paletteOf((name, fallback) => token(element, name, fallback))
  let palette = dressed()
  const drawn = (of: MapScene) =>
    styleOf(of, { palette, ground: of.ground, origin: window.location.origin })
  const map = new MapLibreMap({
    container: element,
    maxPitch: 85,
    pitch: 62,
    bearing: -20,
    bounds: boxOf(scene.bounds),
    fitBoundsOptions: { padding: PADDING },
    attributionControl: { compact: true },
    cooperativeGestures: window.matchMedia('(pointer: coarse)').matches,
    locale: MAP_FR,
    style: drawn(scene),
  })
  map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right')
  map.addControl(new TerrainControl({ source: 'dem', exaggeration: EXAGGERATION }), 'top-right')
  const fullscreen = new FullscreenControl()
  map.addControl(fullscreen, 'top-right')

  // What the map draws, and what it is asked to: the same once loaded
  let shown: MapScene = { ...scene, hover: null, motion: 'still' }
  let wanted = scene
  let loaded = false
  // The names on the map, in their order of importance: the cutoffs, then the others
  let names: ReadonlyArray<Name> = []
  // What the map and the page keep for themselves over it: no name there
  let controls: ReadonlyArray<NameBox> = []
  // The running flight or orbit's end, without a word to the page
  let stop: (() => void) | undefined

  const warn = (error: unknown) => console.warn('race map', error)

  const setData = (
    id: 'route' | 'cuts' | 'cursor',
    data: ReturnType<typeof routeOf | typeof pointsOf>
  ) => {
    map.getSource<GeoJSONSource>(id)?.setData(data).catch(warn)
  }

  const place = (track: ReadonlyArray<TrackPoint>, marks: ReadonlyArray<MapMark>) => {
    for (const { marker } of names) {
      marker.remove()
    }
    names = pipe(
      marks,
      Arr.flatMap((mark): ReadonlyArray<Name> => {
        const point = track[pointAt(track, mark.km)]
        if (point === undefined) {
          return []
        }
        const label = document.createElement('div')
        label.className = `race-marker ${mark.kind}`
        label.textContent = mark.label
        label.title = mark.label
        const marker = new Marker({ element: label, anchor: 'bottom' })
          .setLngLat([point[0], point[1]])
          .addTo(map)
        return [{ marker, kind: mark.kind, width: label.offsetWidth, height: label.offsetHeight }]
      }),
      Arr.sortWith(({ kind }) => (kind === 'cutoff' ? 0 : 1), Order.Number)
    )
  }

  // The map's own corners, its buttons and its credit, and the page's bar over it from 600px: no
  // name goes under them (the bar under a phone's map is past its edge, and holds no name).
  // Measured at the start and at each resize, not at each frame.
  const controlsOf = (): ReadonlyArray<NameBox> => {
    const frame = element.getBoundingClientRect()
    return pipe(
      [
        ...element.querySelectorAll<HTMLElement>(
          '.maplibregl-ctrl-top-right, .maplibregl-ctrl-bottom-right'
        ),
        ...(element.parentElement?.querySelectorAll<HTMLElement>('.race-map-bar > *') ?? []),
      ],
      Arr.map((corner) => corner.getBoundingClientRect()),
      Arr.filter((box) => box.width > 0),
      Arr.map((box) => ({
        x: box.left - frame.left + box.width / 2,
        y: box.bottom - frame.top,
        width: box.width,
        height: box.height,
      }))
    )
  }

  // A name that would cover a more important one, or go under the map's controls, is a dot, until
  // the map is closer or turned
  const declutter = () => {
    const boxes = Arr.map(names, ({ marker, width, height }) => {
      const { x, y } = map.project(marker.getLngLat())
      return { x: x + inwards({ x, width }, element.clientWidth), y, width, height, point: x }
    })
    const written = uncrowded(boxes, controls)
    for (const [i, { marker }] of names.entries()) {
      const box = boxes[i]
      const crowded = written[i] === false
      marker.getElement().classList.toggle('crowded', crowded)
      // A dot stays on its point
      const aside = box === undefined || crowded ? 0 : Math.round(box.x - box.point)
      if (marker.getOffset().x !== aside) {
        marker.setOffset([aside, 0])
      }
    }
  }

  // The whole course, as large as its room allows
  const frame = ({ track, bounds }: MapScene) => {
    map.fitBounds(boxOf(bounds), { padding: PADDING, animate: false })
    const { clientWidth: width, clientHeight: height } = element
    const { left, top, right, bottom } = width < WIDE ? ROOM.narrow : ROOM.wide
    const camera = closer(
      frameOf(Arr.map(track, ([lon, lat]) => map.project([lon, lat]))),
      { left, top, right: width - right, bottom: height - bottom },
      { x: width / 2, y: height / 2 }
    )
    if (camera !== null) {
      map.jumpTo({
        center: map.unproject([camera.x, camera.y]),
        zoom: map.getZoom() + camera.zoom,
      })
    }
  }

  // Point i of the course on the map: the camera there, the page's cursor on it
  const follow = (track: ReadonlyArray<TrackPoint>, i: number) => {
    const camera = followCamera(track, i)
    if (camera === null) {
      return
    }
    map.jumpTo(camera)
    events.hovered(i)
  }

  // A frame of the orbit `elapsed` ms in: around the course's centre, never finished
  const orbitFrames = ({ bounds }: MapScene) => {
    const from = map.getCenter().toArray()
    const to = middle(bounds)
    const start = map.getBearing()
    return (elapsed: number) => {
      map.jumpTo(orbitCamera(from, to, start, elapsed))
      return false
    }
  }

  // A frame of the flight `elapsed` ms in: along the course behind the runner, finished at the end
  const flightFrames = ({ track }: MapScene) => {
    const duration = flightMs((track.at(-1)?.[3] ?? 0) / 1000)
    return (elapsed: number) => {
      const progress = Math.min(1, elapsed / duration)
      follow(track, Math.round(progress * (track.length - 1)))
      return progress === 1
    }
  }

  // The flight or the orbit: one frame loop, stopped at once by the visitor's own hand
  const start = (mode: Mode, of: MapScene) => {
    const advance = mode === 'orbit' ? orbitFrames(of) : flightFrames(of)
    let frame = 0
    let listeners: ReadonlyArray<Subscription> = []
    const end = () => {
      cancelAnimationFrame(frame)
      for (const listener of listeners) {
        listener.unsubscribe()
      }
      stop = undefined
    }
    const halt = () => {
      end()
      events.stopped()
    }
    // From the first frame's own timestamp, so never negative
    let started: number | undefined
    const tick = (now: number) => {
      started ??= now
      if (advance(now - started)) {
        halt()
      } else {
        frame = requestAnimationFrame(tick)
      }
    }
    // A click, or a gesture MapLibre acts on, stops the flight or the orbit; a one-finger scroll
    // (or a plain wheel) under cooperative gestures does not
    const cooperative = () => map.cooperativeGestures.isEnabled()
    const grab = (event: MapTouchEvent) => {
      if (touchMovesMap(cooperative(), event.originalEvent.touches.length)) {
        halt()
      }
    }
    const spin = ({ originalEvent: wheel }: MapWheelEvent) => {
      const bypassed = map.cooperativeGestures.isBypassed(wheel)
      if (wheelMovesMap(cooperative(), wheel.ctrlKey, bypassed)) {
        halt()
      }
    }
    // Keys, the compass and the zoom buttons move the map with their event; our own frames without
    const interrupt = (event: MapMovementEvent) => {
      if (event.originalEvent !== undefined) {
        halt()
      }
    }
    listeners = [
      map.on('mousedown', halt),
      map.on('touchstart', grab),
      map.on('wheel', spin),
      map.on('movestart', interrupt),
    ]
    stop = end
    frame = requestAnimationFrame(tick)
  }

  const move = (motion: Motion, of: MapScene) => {
    stop?.()
    if (motion !== 'still') {
      start(motion, of)
    }
  }

  // The map brought from what it draws to what it is asked: only what differs is touched
  const sync = () => {
    if (!loaded) {
      return
    }
    const from = shown
    const to = wanted
    shown = to
    const moved = !sameTrack(from.track, to.track)
    const cut = moved || !same(from.cuts, to.cuts, sameNumber)
    if (moved) {
      setData('route', routeOf(to.track))
      map.setPaintProperty('tint', 'color-relief-color', tintOf(to.track, palette))
    }
    if (cut) {
      setData('cuts', pointsOf(to.track, to.cuts))
    }
    if (moved || !same(from.marks, to.marks, sameMark)) {
      place(to.track, to.marks)
      map.triggerRepaint()
    }
    if (!same(from.bounds, to.bounds, sameNumber)) {
      frame(to)
    }
    if (from.ground !== to.ground) {
      for (const id of PHOTO_LAYERS) {
        if (map.getLayer(id) !== undefined) {
          map.setLayoutProperty(id, 'visibility', visibility(to.ground))
        }
      }
    }
    if (moved || from.hover !== to.hover) {
      setData('cursor', pointsOf(to.track, to.hover === null ? [] : [to.hover]))
    }
    if (from.motion !== to.motion) {
      move(to.motion, to)
    }
    // The presses the map has not done yet: a turn, and under reduced motion the flight's next
    // segment cut or the orbit's next 45°
    if (to.turned !== from.turned) {
      map.easeTo({ bearing: map.getBearing() + to.turned - from.turned })
    }
    if (to.flightSteps > from.flightSteps) {
      follow(to.track, to.cuts[(to.flightSteps - 1) % Math.max(1, to.cuts.length)] ?? 0)
    }
    if (to.orbitSteps > from.orbitSteps) {
      map.easeTo({
        center: [...middle(to.bounds)],
        bearing: map.getBearing() + ORBIT_STEP * (to.orbitSteps - from.orbitSteps),
      })
    }
  }

  // The light of the hour has moved (ui/light.ts): the page's new colours on the map as it is, its
  // course, its cursor, its relief shown or not and its camera untouched
  const dress = () => {
    palette = dressed()
    // None while it loads, and while the map's WebGL context is lost, whatever its type says: the
    // `style.load` that ends either dresses it
    const style = Option.getOrUndefined(Option.fromNullishOr(map.getStyle()))
    if (style !== undefined) {
      map.setStyle({ ...style, ...Struct.pick(drawn(wanted), ['layers', 'sky']) })
    }
  }
  // Fired by its own change too: that second run finds nothing left to change, and stops there
  map.on('style.load', dress)
  const observer = new MutationObserver(dress)
  observer.observe(document.documentElement, { attributeFilter: ['data-light'] })

  frame(scene)
  place(scene.track, scene.marks)
  controls = controlsOf()
  // In and out of full screen, the whole course framed again in its new room, at the resize that
  // follows (at once for the CSS full screen of an iPhone, later for the browser's)
  let refit = false
  const toRefit = () => {
    refit = true
  }
  fullscreen.on('fullscreenstart', toRefit)
  fullscreen.on('fullscreenend', toRefit)
  map.on('resize', () => {
    controls = controlsOf()
    if (refit) {
      refit = false
      frame(wanted)
    }
  })
  map.on('render', declutter)
  map.on('mousemove', 'route', (event) => {
    events.hovered(nearest(wanted.track, event.lngLat.lng, event.lngLat.lat))
  })
  map.on('mouseleave', 'route', () => events.hovered(null))
  map.on('load', () => {
    loaded = true
    events.loaded()
    sync()
  })
  map.on('error', (event) => warn(event.error))

  return {
    update: (next) => {
      wanted = next
      // A change the map refuses is not the page's end: the next one is tried again
      try {
        sync()
      } catch (error) {
        warn(error)
      }
    },
    remove: () => {
      observer.disconnect()
      stop?.()
      for (const { marker } of names) {
        marker.remove()
      }
      map.remove()
    },
  }
}
