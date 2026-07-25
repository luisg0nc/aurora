import * as THREE from 'three'
import { IVORY } from '../theme.js'
import type { FrameContext } from './world.js'

/** The control-plane node: the ivory octahedron everything orbits. */
export class CoreObject {
  readonly object = new THREE.Group()
  readonly shell: THREE.Mesh
  readonly inner: THREE.Mesh
  #focus = 0
  #pulse = 0

  constructor(rig: THREE.Group) {
    this.shell = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.55, 0),
      new THREE.MeshBasicMaterial({ color: IVORY, wireframe: true }),
    )
    this.inner = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.3, 0),
      new THREE.MeshBasicMaterial({ color: IVORY, transparent: true, opacity: 0.3 }),
    )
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

  update(ctx: FrameContext, boot: number): void {
    this.#pulse *= 1 - ctx.ease(0.08)

    const scale = boot * (1 + this.#focus * 0.45 + this.#pulse * 0.3)
    this.shell.rotation.y = ctx.t * 0.4
    this.shell.rotation.x = ctx.t * 0.23
    this.shell.scale.setScalar(Math.max(scale, 0.001))

    this.inner.rotation.y = -ctx.t * 0.55
    this.inner.scale.setScalar(
      Math.max((1 + Math.sin(ctx.t * 2.4) * 0.05) * boot * (1 + this.#focus * 0.6), 0.001),
    )
  }
}
