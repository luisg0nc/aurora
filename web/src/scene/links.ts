import * as THREE from 'three'
import { IVORY, LINK_GRAY } from '../theme.js'
import type { FrameContext } from './world.js'

const PACKETS_PER_LINK = 4
const CAPACITY = 96

interface Packet {
  node: string
  t: number
  dir: number
  speed: number
}

interface Link {
  line: THREE.Line
  geo: THREE.BufferGeometry
  mat: THREE.LineBasicMaterial
}

/** Lines from the core to each node, with ivory motes riding them. */
export class LinkField {
  readonly #rig: THREE.Group
  readonly #links = new Map<string, Link>()
  readonly #packets: Packet[] = []
  readonly #mesh: THREE.InstancedMesh
  readonly #dummy = new THREE.Object3D()
  readonly #a = new THREE.Vector3()

  constructor(rig: THREE.Group) {
    this.#rig = rig
    this.#mesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.035, 6, 6),
      new THREE.MeshBasicMaterial({ color: IVORY }),
      CAPACITY,
    )
    this.#mesh.frustumCulled = false
    rig.add(this.#mesh)
  }

  /** Add and remove links so they match current node membership. */
  sync(names: string[]): void {
    const wanted = new Set(names)

    for (const [name, link] of this.#links) {
      if (wanted.has(name)) continue
      link.line.removeFromParent()
      link.geo.dispose()
      link.mat.dispose()
      this.#links.delete(name)
    }

    for (const name of names) {
      if (this.#links.has(name)) continue
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()])
      const mat = new THREE.LineBasicMaterial({ color: LINK_GRAY, transparent: true, opacity: 0 })
      const line = new THREE.Line(geo, mat)
      line.frustumCulled = false
      this.#rig.add(line)
      this.#links.set(name, { line, geo, mat })

      for (let i = 0; i < PACKETS_PER_LINK; i++) {
        this.#packets.push({
          node: name,
          t: Math.random(),
          dir: Math.random() > 0.5 ? 1 : -1,
          speed: 0.24 + Math.random() * 0.3,
        })
      }
    }

    for (let i = this.#packets.length - 1; i >= 0; i--) {
      if (!wanted.has(this.#packets[i]!.node)) this.#packets.splice(i, 1)
    }
  }

  /** Send a fast mote from the core to a node, for a scheduling decision. */
  dispatch(node: string): void {
    if (!this.#links.has(node)) return
    this.#packets.push({ node, t: 0, dir: 1, speed: 1.5 })
  }

  update(
    ctx: FrameContext,
    positions: Map<string, THREE.Vector3>,
    joins: Map<string, number>,
    dim: number,
  ): void {
    for (const [name, link] of this.#links) {
      const p = positions.get(name)
      if (p === undefined) continue
      const attr = link.geo.attributes['position'] as THREE.BufferAttribute
      attr.setXYZ(0, 0, 0, 0)
      attr.setXYZ(1, p.x, p.y, p.z)
      attr.needsUpdate = true
      link.mat.opacity = 0.5 * (joins.get(name) ?? 0) * (1 - dim)
    }

    let i = 0
    for (const pk of this.#packets) {
      pk.t += pk.speed * ctx.dt * pk.dir
      if (pk.t > 1 || pk.t < 0) {
        // a dispatched mote settles into the ambient flow once it lands
        if (pk.speed > 1) pk.speed = 0.24 + Math.random() * 0.3
        pk.t = Math.min(Math.max(pk.t, 0), 1)
        pk.dir *= -1
      }

      const target = positions.get(pk.node)
      if (target === undefined || i >= CAPACITY) continue

      this.#a.set(0, 0, 0).lerp(target, pk.t)
      this.#a.z += Math.sin(pk.t * Math.PI) * 0.25
      this.#dummy.position.copy(this.#a)
      const s = (0.6 + Math.sin(pk.t * Math.PI) * 0.7) * (joins.get(pk.node) ?? 0)
      this.#dummy.scale.setScalar(Math.max(s, 0.001))
      this.#dummy.updateMatrix()
      this.#mesh.setMatrixAt(i++, this.#dummy.matrix)
    }

    // park unused instances
    this.#dummy.scale.setScalar(0.0001)
    this.#dummy.updateMatrix()
    for (; i < CAPACITY; i++) this.#mesh.setMatrixAt(i, this.#dummy.matrix)

    this.#mesh.instanceMatrix.needsUpdate = true
  }
}
