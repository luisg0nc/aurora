import * as THREE from 'three'
import { BG, FOG_NEAR_SCALE, FOG_SPAN, MUTED, REDUCED_MOTION, RIG_SPIN_RATE, easeFactor } from '../theme.js'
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
const DUST_COUNT_SMALL = 140

const isSmallViewport = (): boolean => Math.min(innerWidth, innerHeight) < 620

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
  readonly #resizeHandlers: (() => void)[] = []
  readonly #fog: THREE.Fog
  readonly #canvas: HTMLCanvasElement
  #lastT = 0
  #running = false
  #desaturation = 0
  #viewDistance = 9

  constructor(canvas: HTMLCanvasElement, opts: { preserveDrawingBuffer?: boolean } = {}) {
    this.#canvas = canvas
    // phones have punishing pixel ratios; 1.6 still looks clean and keeps
    // the frame budget sane on a Pi-class GPU
    // the showcase screenshots the canvas between rendered frames, and
    // without a preserved buffer the compositor hands back an empty surface
    this.#renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isSmallViewport(),
      preserveDrawingBuffer: opts.preserveDrawingBuffer === true,
    })
    this.#renderer.setPixelRatio(Math.min(devicePixelRatio, isSmallViewport() ? 1.6 : 2))
    this.#renderer.setClearColor(BG, 1)

    this.#fog = new THREE.Fog(BG, 9, 22)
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

  /** Called after the renderer and camera have been resized. */
  onResize(fn: () => void): void {
    this.#resizeHandlers.push(fn)
  }

  /** 0 = connected and vivid, 1 = the cluster has gone quiet. */
  setDesaturation(amount: number): void {
    this.#desaturation = amount
  }

  /** How far the camera currently sits, so the fog can track it. */
  setViewDistance(distance: number): void {
    this.#viewDistance = distance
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
    const count = isSmallViewport() ? DUST_COUNT_SMALL : DUST_COUNT
    const geo = new THREE.BufferGeometry()
    const pos = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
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
    // the canvas is sized in dvh, which does not match innerHeight while a
    // mobile browser's chrome is sliding in and out
    const w = this.#canvas.clientWidth || innerWidth
    const h = this.#canvas.clientHeight || innerHeight
    this.#renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    for (const fn of this.#resizeHandlers) fn()
  }

  /**
   * Render exactly one frame with a fixed delta. The showcase uses this to
   * produce deterministic clips: wall-clock stepping would make every capture
   * land on slightly different phases.
   */
  step(dt: number): void {
    this.#lastT += dt
    this.#render(this.#lastT, dt)
  }

  #frame(): void {
    const t = (performance.now() - this.#start) / 1000
    const rawDt = t - this.#lastT
    this.#lastT = t
    this.#render(t, rawDt)
  }

  #render(t: number, rawDt: number): void {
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
    const near = this.#viewDistance * FOG_NEAR_SCALE
    this.#fog.near = near - this.#desaturation * near * 0.78
    this.#fog.far = near + FOG_SPAN - this.#desaturation * (near * 0.78 + 9)

    this.#renderer.render(this.scene, this.camera)
  }
}
