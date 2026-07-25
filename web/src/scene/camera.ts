import * as THREE from 'three'
import type { FrameContext } from './world.js'

export const MIN_DISTANCE = 1.6
export const MAX_DISTANCE = 26

const POLE_MARGIN = 0.08
const DRAG_SPEED = 0.005
const IDLE_MS = 6000
const AMBIENT_RATE = 0.02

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
 * values toward it, so nothing ever snaps. After a spell without input the
 * ambient drift resumes and Aurora goes back to being a wall piece.
 */
export class CameraRig {
  readonly #camera: THREE.PerspectiveCamera
  readonly #lookTarget = new THREE.Vector3()
  readonly #look = new THREE.Vector3()
  readonly #offset = new THREE.Vector3()
  #target: OrbitState = { theta: 0, phi: 1.25, distance: 9 }
  #live: OrbitState = { theta: 0, phi: 1.25, distance: 9 }
  #lastInput = -Infinity
  #dragging: 'orbit' | 'pan' | null = null
  #lastX = 0
  #lastY = 0

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLElement) {
    this.#camera = camera
    this.#attach(dom)
  }

  get idle(): boolean {
    return performance.now() - this.#lastInput > IDLE_MS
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
    if (this.idle) this.#target.theta += ctx.dt * AMBIENT_RATE

    const k = ctx.ease(0.08)
    this.#live.theta += (this.#target.theta - this.#live.theta) * k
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
