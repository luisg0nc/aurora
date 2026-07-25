import * as THREE from 'three'
import type { FrameContext } from './world.js'

export const MIN_DISTANCE = 1.6
export const MAX_DISTANCE = 26

const POLE_MARGIN = 0.08
const DRAG_SPEED = 0.005
/**
 * The ambient camera sways rather than orbits. Unbounded rotation eventually
 * brings the ring edge-on, where it collapses into a line and the whole
 * composition is lost. The rig's own spin supplies the continuous motion.
 */
const AMBIENT_RATE = 0.06
const AMBIENT_SWAY = 0.28
/** Quiet time before the sway starts winding back up. */
const IDLE_MS = 2500
/** How gently the sway accelerates back in, so it never grabs the camera. */
const SPINUP = 0.02

export interface OrbitState {
  theta: number
  phi: number
  distance: number
}

export const clampDistance = (d: number): number => Math.min(Math.max(d, MIN_DISTANCE), MAX_DISTANCE)

export function applyDrag(state: OrbitState, dx: number, dy: number): OrbitState {
  return {
    theta: state.theta - dx * DRAG_SPEED,
    phi: Math.min(Math.max(state.phi - dy * DRAG_SPEED, POLE_MARGIN), Math.PI - POLE_MARGIN),
    distance: state.distance,
  }
}

/**
 * Damped orbit camera. Input writes a target; the frame loop eases the live
 * values toward it, so nothing ever snaps. A slow sway rides on top while
 * nobody is driving, so Aurora keeps breathing on its own, and yields the
 * moment someone takes the camera.
 */
export class CameraRig {
  readonly #camera: THREE.PerspectiveCamera
  readonly #lookTarget = new THREE.Vector3()
  readonly #look = new THREE.Vector3()
  readonly #offset = new THREE.Vector3()
  #target: OrbitState = { theta: 0, phi: 1.25, distance: 9 }
  #live: OrbitState = { theta: 0, phi: 1.25, distance: 9 }
  #dragging: 'orbit' | 'pan' | null = null
  #lastX = 0
  #lastY = 0
  #lastInput = -Infinity
  #ambientPhase = 0
  /** current sway speed; eases to zero while the user is driving */
  #ambientSpeed = 0

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLElement) {
    this.#camera = camera
    this.#attach(dom)
  }

  /** True while a pointer is down, even if it is being held still. */
  #driving(): boolean {
    return this.#dragging !== null
  }

  focusOn(target: THREE.Vector3, distance: number): void {
    this.#lookTarget.copy(target)
    this.#target.distance = clampDistance(distance)
  }

  release(): void {
    this.#lookTarget.set(0, 0, 0)
    this.#target.distance = 9
  }

  #attach(dom: HTMLElement): void {
    dom.addEventListener('contextmenu', (e) => e.preventDefault())

    dom.addEventListener('pointerdown', (e) => {
      this.#dragging = e.button === 2 || e.shiftKey ? 'pan' : 'orbit'
      this.#lastX = e.clientX
      this.#lastY = e.clientY
      this.#lastInput = performance.now()
      dom.setPointerCapture(e.pointerId)
    })

    dom.addEventListener('pointermove', (e) => {
      if (this.#dragging === null) return
      const dx = e.clientX - this.#lastX
      const dy = e.clientY - this.#lastY
      this.#lastX = e.clientX
      this.#lastY = e.clientY
      this.#lastInput = performance.now()

      if (this.#dragging === 'orbit') {
        this.#target = applyDrag(this.#target, dx, dy)
        return
      }
      // pan in the camera's own plane, so it feels like moving the world
      const scale = this.#live.distance * 0.0015
      this.#offset.set(-dx * scale, dy * scale, 0).applyQuaternion(this.#camera.quaternion)
      this.#lookTarget.add(this.#offset)
    })

    const stop = (e: PointerEvent): void => {
      this.#dragging = null
      this.#lastInput = performance.now()
      if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId)
    }
    dom.addEventListener('pointerup', stop)
    dom.addEventListener('pointercancel', stop)

    dom.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        this.#lastInput = performance.now()
        this.#target.distance = clampDistance(this.#target.distance * (1 + Math.sign(e.deltaY) * 0.12))
      },
      { passive: false },
    )
  }

  update(ctx: FrameContext): void {
    // The sway yields to the user, asymmetrically: it cuts out the instant
    // they touch the camera, and only creeps back after a few quiet seconds.
    // Easing it down as well would leave it drifting under their hand for a
    // second, which reads as the camera fighting them. Freezing the phase
    // rather than the offset means it resumes where it stopped, no snap.
    const idle = !this.#driving() && performance.now() - this.#lastInput > IDLE_MS
    this.#ambientSpeed = idle
      ? this.#ambientSpeed + (AMBIENT_RATE - this.#ambientSpeed) * ctx.ease(SPINUP)
      : 0
    this.#ambientPhase += ctx.dt * this.#ambientSpeed
    const sway = Math.sin(this.#ambientPhase) * AMBIENT_SWAY

    const k = ctx.ease(0.08)
    this.#live.theta += (this.#target.theta + sway - this.#live.theta) * k
    this.#live.phi += (this.#target.phi - this.#live.phi) * k
    this.#live.distance += (this.#target.distance - this.#live.distance) * k
    this.#look.lerp(this.#lookTarget, k)

    const { theta, phi, distance } = this.#live
    this.#camera.position.set(
      this.#look.x + distance * Math.sin(phi) * Math.sin(theta),
      this.#look.y + distance * Math.cos(phi),
      this.#look.z + distance * Math.sin(phi) * Math.cos(theta),
    )
    this.#camera.lookAt(this.#look)
  }
}
