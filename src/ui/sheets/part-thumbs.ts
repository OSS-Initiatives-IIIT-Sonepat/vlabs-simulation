/**
 * One shared WebGL renderer draws each catalog part once into a transparent
 * PNG. Cards show that image — a WebGL context per card would blow the
 * browser's context limit.
 */

import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { CatalogEntry } from '../../model/catalog'
import type { ComponentInstance } from '../../model/types'
import { buildComponentObject, disposeComponentObject } from '../../three/component-meshes'

const cache = new Map<string, string>()

type Job = { entry: CatalogEntry; done: (url: string) => void }

const queue: Job[] = []
let pumping = false
let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null

function pinsFor(entry: CatalogEntry): THREE.Vector3[] {
  const n = Math.max(1, entry.pins.length)
  if (entry.placement === 'dip' || entry.placement === 'footprint') {
    const half = Math.ceil(n / 2)
    const pins: THREE.Vector3[] = []
    const pitch = n > 16 ? 0.55 : 0.85
    for (let i = 0; i < half; i++) pins.push(new THREE.Vector3(i * pitch, 0, 0.55))
    for (let i = half; i < n; i++) pins.push(new THREE.Vector3((n - 1 - i) * pitch, 0, -0.55))
    return pins
  }
  if (entry.offboard) {
    const { terminals, y } = entry.offboard
    return terminals.map((t) => new THREE.Vector3(t.x, y, t.z))
  }
  if (entry.placement === 'offboard') {
    return entry.pins.map((_, i) => new THREE.Vector3(i * 2.2, 1.1, 0))
  }
  const span = n <= 2 ? 2.4 : 1.3
  return entry.pins.map((_, i) => new THREE.Vector3((i - (n - 1) / 2) * span, 0, 0))
}

function ensure(): boolean {
  if (renderer && scene && camera) return true
  if (typeof document === 'undefined') return false
  try {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
    r.setPixelRatio(2)
    r.setSize(192, 128, false)
    r.setClearColor(0x000000, 0)
    r.outputColorSpace = THREE.SRGBColorSpace
    r.toneMapping = THREE.ACESFilmicToneMapping
    r.toneMappingExposure = 1.05
    const s = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(r)
    const room = new RoomEnvironment()
    s.environment = pmrem.fromScene(room, 0.04).texture
    room.dispose()
    pmrem.dispose()
    s.add(new THREE.AmbientLight(0xffffff, 0.55))
    const key = new THREE.DirectionalLight(0xffffff, 2.2)
    key.position.set(4, 7, 5)
    s.add(key)
    const fill = new THREE.DirectionalLight(0xdde7ff, 0.6)
    fill.position.set(-4, 3, -2)
    s.add(fill)
    renderer = r
    scene = s
    camera = new THREE.PerspectiveCamera(32, 192 / 128, 0.05, 200)
    return true
  } catch {
    return false
  }
}

function renderOne(entry: CatalogEntry): string | null {
  const hit = cache.get(entry.type)
  if (hit) return hit
  if (!ensure() || !renderer || !scene || !camera) return null
  const comp: ComponentInstance = { id: 'thumb', type: entry.type }
  let built: ReturnType<typeof buildComponentObject> | null = null
  try {
    built = buildComponentObject(comp, entry, pinsFor(entry))
    scene.add(built.object)
    built.object.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(built.object)
    const sphere = box.getBoundingSphere(new THREE.Sphere())
    const radius = Math.max(sphere.radius, 0.4)
    const dist = radius / Math.sin(THREE.MathUtils.degToRad(16))
    camera.position.set(
      sphere.center.x + dist * 0.55,
      sphere.center.y + dist * 0.42,
      sphere.center.z + dist * 0.72,
    )
    camera.lookAt(sphere.center)
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
    const url = renderer.domElement.toDataURL('image/png')
    cache.set(entry.type, url)
    return url
  } catch {
    return null
  } finally {
    if (built) {
      scene.remove(built.object)
      disposeComponentObject(built.object)
    }
  }
}

function pump(): void {
  if (pumping) return
  pumping = true
  const step = () => {
    const job = queue.shift()
    if (!job) {
      pumping = false
      return
    }
    const url = renderOne(job.entry)
    if (url) job.done(url)
    requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

export function peekThumb(type: string): string | null {
  return cache.get(type) ?? null
}

/** Queue a thumbnail. Returns a cancel function for unmount. */
export function enqueueThumb(entry: CatalogEntry, done: (url: string) => void): () => void {
  const hit = cache.get(entry.type)
  if (hit) {
    done(hit)
    return () => {}
  }
  const job: Job = { entry, done }
  queue.push(job)
  pump()
  return () => {
    const i = queue.indexOf(job)
    if (i >= 0) queue.splice(i, 1)
  }
}
