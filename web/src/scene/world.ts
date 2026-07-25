import * as THREE from 'three'
import { BG, FOG_FAR, FOG_NEAR, MUTED, REDUCED_MOTION, RIG_SPIN_RATE, easeFactor } from '../theme.js'
import { Ambient } from './ambient.js'

export interface FrameContext {
  /** seconds since start */
  t: number
  /** clamped delta, safe to integrate with */
  dt: number
  /** unclamped delta, for the easing factor */
  rawDt: number
  ease(k: number): number
}

export type FrameFn = (ctx: FrameContext) => void

const DUST_COUNT = 320

/**
 * Owns the renderer, the fog, the dust and the frame loop. Everything else
 * registers a FrameFn, so the loop lives in exactly one place.
 */
export class World {
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(46, 1, 0.1, 60)
  readonly rig = new THREE.Group()
  /** gates every automatic motion in the scene */
  readonly ambient = new Ambient()

  readonly #renderer: THREE.WebGLRenderer
  readonly #start = performance.now()
  readonly #frames: FrameFn[] = []
  readonly #fog: THREE.Fog
  #lastT = 0
  #running = false
  #desaturation = 0

  constructor(canvas: HTMLCanvasElement) {
    this.#renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    this.#renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.#renderer.setClearColor(BG, 1)

    this.#fog = new THREE.Fog(BG, FOG_NEAR, FOG_FAR)
    this.scene.fog = this.#fog
    this.scene.add(this.rig)
    this.scene.add(this.#makeDust())

    this.camera.position.set(0, 0.8, 9)
    this.camera.lookAt(0, 0, 0)

    this.#resize()
    addEventListener('resize', () => this.#resize())
  }

  add(fn: FrameFn): void {
    this.#frames.push(fn)
  }

  /** 0 = connected and vivid, 1 = the cluster has gone quiet. */
  setDesaturation(amount: number): void {
    this.#desaturation = amount
  }

  start(): void {
    if (this.#running) return
    this.#running = true
    this.#renderer.setAnimationLoop(() => this.#frame())
  }

  dispose(): void {
    this.#renderer.setAnimationLoop(null)
    this.#renderer.dispose()
    this.#running = false
  }

  #makeDust(): THREE.Points {
    const geo = new THREE.BufferGeometry()
    const pos = new Float32Array(DUST_COUNT * 3)
    for (let i = 0; i < DUST_COUNT; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 24
      pos[i * 3 + 1] = (Math.random() - 0.5) * 14
      pos[i * 3 + 2] = -3 - Math.random() * 14
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    return new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color: MUTED, size: 0.02, transparent: true, opacity: 0.55 }),
    )
  }

  #resize(): void {
    this.#renderer.setSize(innerWidth, innerHeight, false)
    this.camera.aspect = innerWidth / innerHeight
    this.camera.updateProjectionMatrix()
  }

  #frame(): void {
    const t = (performance.now() - this.#start) / 1000
    const rawDt = t - this.#lastT
    this.#lastT = t
    const ctx: FrameContext = {
      t,
      dt: Math.min(rawDt, 0.05),
      rawDt,
      ease: (k) => easeFactor(k, rawDt),
    }

    // the ambient gate is resolved before anything reads it
    this.ambient.update(ctx)

    // the slow drift that keeps the cluster feeling alive
    if (!REDUCED_MOTION) this.rig.rotation.z += ctx.dt * RIG_SPIN_RATE * this.ambient.level

    for (const fn of this.#frames) fn(ctx)

    // pulling the fog in is a cheap way to let the world recede into the dark
    this.#fog.near = FOG_NEAR - this.#desaturation * 7
    this.#fog.far = FOG_FAR - this.#desaturation * 9

    this.#renderer.render(this.scene, this.camera)
  }
}
