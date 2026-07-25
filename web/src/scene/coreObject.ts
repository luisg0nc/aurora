import * as THREE from 'three'
import { IVORY } from '../theme.js'
import type { FrameContext } from './world.js'

export interface CoreLoad {
  /** 0..1 share of allocatable CPU */
  cpu: number
  /** 0..1 share of allocatable memory */
  memory: number
}

/** The control-plane node: the ivory octahedron everything orbits. */
export class CoreObject {
  readonly object = new THREE.Group()
  readonly shell: THREE.Mesh
  readonly inner: THREE.Mesh
  readonly #innerMat: THREE.MeshBasicMaterial
  #focus = 0
  #pulse = 0
  #spin = 0
  /** eased CPU and memory shares, 0..1 */
  #cpu = 0
  #level = 0

  constructor(rig: THREE.Group) {
    this.shell = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.55, 0),
      new THREE.MeshBasicMaterial({ color: IVORY, wireframe: true }),
    )
    this.#innerMat = new THREE.MeshBasicMaterial({ color: IVORY, transparent: true, opacity: 0.3 })
    this.inner = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), this.#innerMat)
    this.object.add(this.shell, this.inner)
    this.object.userData['pick'] = { kind: 'core' }
    rig.add(this.object)
  }

  setFocus(amount: number): void {
    this.#focus = amount
  }

  /** A soft outward swell, used when the core dispatches a scheduling decision. */
  pulse(strength = 1): void {
    this.#pulse = Math.max(this.#pulse, strength)
  }

  /**
   * The control plane speaks the same language as the workers: the shell
   * turns faster with CPU, and the solid inner octahedron swells toward it
   * as memory fills. It is a vessel too, just a rounder one.
   */
  update(ctx: FrameContext, boot: number, load: CoreLoad = { cpu: 0, memory: 0 }): void {
    this.#pulse *= 1 - ctx.ease(0.08)
    this.#cpu += (load.cpu - this.#cpu) * ctx.ease(0.03)
    this.#level += (load.memory - this.#level) * ctx.ease(0.03)

    // integrated, so a change in CPU never snaps the rotation
    this.#spin += ctx.dt * (0.4 + this.#cpu * 1.1)

    const scale = boot * (1 + this.#focus * 0.45 + this.#pulse * 0.3)
    this.shell.rotation.y = this.#spin
    this.shell.rotation.x = this.#spin * 0.58
    this.shell.scale.setScalar(Math.max(scale, 0.001))

    const breath = 1 + Math.sin(ctx.t * (0.5 + this.#cpu * 1.6) * Math.PI * 2) * 0.05
    const fill = 0.42 + this.#level * 0.78
    this.inner.rotation.y = -this.#spin * 1.35
    this.inner.scale.setScalar(Math.max(breath * fill * boot * (1 + this.#focus * 0.6), 0.001))
    this.#innerMat.opacity = 0.18 + this.#level * 0.34
  }
}
