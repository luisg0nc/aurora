// A synthetic cluster that misbehaves on purpose.
//
// You cannot iterate on a crashloop animation against a cluster that
// crashloops once a day. This speaks the same protocol as the real thing
// and scripts every event kind on a loop.

import type { MetricsView, PodPhase, PressureKind } from '../../../shared/protocol.js'
import type { ClusterSource, PodObservation, SourceSink } from '../model/types.js'

const NODE_NAMES = ['control-plane', 'worker-1', 'worker-2', 'worker-3'] as const
const NAMESPACES = ['kube-system', 'flux-system', 'longhorn-system', 'media', 'cert-manager', 'monitoring']
const WORKLOADS = ['coredns', 'traefik', 'grafana', 'api', 'web', 'worker', 'gateway', 'indexer']
const START_POPULATION = [16, 12, 3, 6]
/** ticks between kubelet lease renewals, mirroring the real ~10s cadence */
const HEARTBEAT_TICKS = 11

/** Mulberry32: tiny, fast, reproducible for a given seed. */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Fate = 'ready' | 'crash' | 'oom' | 'die' | 'migrate' | 'idle'

interface FakePod {
  obs: PodObservation
  /** ticks until the next scripted transition */
  timer: number
  next: Fate
}

interface FakeNode {
  ready: boolean
  schedulable: boolean
  pressure: PressureKind[]
}

export class FakeCluster implements ClusterSource {
  readonly #rand: () => number
  readonly #tickMs: number
  #sink: SourceSink | null = null
  #timer: ReturnType<typeof setInterval> | null = null
  readonly #pods = new Map<string, FakePod>()
  readonly #nodes = new Map<string, FakeNode>()
  #seq = 0
  #ticks = 0

  constructor(opts: { seed?: number; tickMs?: number } = {}) {
    this.#rand = rng(opts.seed ?? 1)
    this.#tickMs = opts.tickMs ?? 900
  }

  async start(sink: SourceSink): Promise<void> {
    this.#sink = sink

    for (const name of NODE_NAMES) {
      this.#nodes.set(name, { ready: true, schedulable: true, pressure: [] })
      this.#emitNode(name)
    }

    // a starting population skewed the way the real cluster is
    for (const [i, name] of NODE_NAMES.entries()) {
      for (let p = 0; p < START_POPULATION[i]!; p++) this.#spawn(name, true)
    }

    sink.synced()
    this.#publishMetrics()

    if (this.#tickMs > 0) {
      this.#timer = setInterval(() => this.tick(), this.#tickMs)
      this.#timer.unref?.()
    }
  }

  async stop(): Promise<void> {
    if (this.#timer !== null) clearInterval(this.#timer)
    this.#timer = null
    this.#sink = null
  }

  tick(): void {
    if (this.#sink === null) return
    this.#ticks++

    for (const [uid, fake] of [...this.#pods]) {
      if (--fake.timer > 0) continue
      this.#advance(uid, fake)
    }

    if (this.#rand() < 0.4) this.#spawn(this.#pickNode(), false)

    // node-level drama, rarer than pod churn
    const roll = this.#rand()
    if (roll < 0.025) this.#flipReady()
    else if (roll < 0.05) this.#flipPressure()
    else if (roll < 0.07) this.#flipCordon()

    // a node stops beating the moment it goes NotReady, which is the point:
    // the link falls silent before the node greys out
    if (this.#ticks % HEARTBEAT_TICKS === 0) {
      for (const name of NODE_NAMES) {
        if (this.#nodes.get(name)?.ready === true) this.#sink.heartbeat(name)
      }
    }

    if (this.#ticks % 5 === 0) this.#publishMetrics()
  }

  #pickNode(): string {
    const live = NODE_NAMES.filter((n) => this.#nodes.get(n)?.ready === true)
    const pool = live.length > 0 ? live : [...NODE_NAMES]
    return pool[Math.floor(this.#rand() * pool.length)]!
  }

  #spawn(node: string, settled: boolean, ownerKey?: string): string {
    const sink = this.#sink
    if (sink === null) return ''
    const uid = `pod-${++this.#seq}`
    const workload = WORKLOADS[Math.floor(this.#rand() * WORKLOADS.length)]!
    const namespace = NAMESPACES[Math.floor(this.#rand() * NAMESPACES.length)]!

    // three quarters declare limits, mirroring a real cluster where about
    // half do; a few are deliberately tight so pods visibly run hot
    const bounded = this.#rand() < 0.75
    const tight = bounded && this.#rand() < 0.3
    const memLimit = tight ? 48 * 1024 ** 2 : 512 * 1024 ** 2
    const cpuLimit = tight ? 60 : 500

    const obs: PodObservation = {
      view: {
        uid,
        name: `${workload}-${uid.slice(4)}`,
        namespace,
        node,
        phase: (settled ? 'Running' : 'Pending') as PodPhase,
        ready: settled,
        containersReady: settled ? [1, 1] : [0, 1],
        restarts: 0,
        ownerKey: ownerKey ?? `rs-${Math.floor(this.#rand() * 40)}`,
        cpuLimitMillis: bounded ? cpuLimit : null,
        memLimitBytes: bounded ? memLimit : null,
        createdAt: new Date(0).toISOString(),
      },
      deleting: false,
      pulling: !settled,
      crashloop: false,
      lastOomAt: null,
    }

    this.#pods.set(uid, {
      obs,
      timer: settled ? this.#life() : 2,
      next: settled ? this.#fate() : 'ready',
    })
    sink.upsertPod(obs)
    return uid
  }

  #life(): number {
    return 6 + Math.floor(this.#rand() * 40)
  }

  #fate(): Fate {
    const r = this.#rand()
    if (r < 0.2) return 'crash'
    if (r < 0.34) return 'oom'
    if (r < 0.54) return 'migrate'
    if (r < 0.76) return 'die'
    return 'idle'
  }

  #advance(uid: string, fake: FakePod): void {
    const sink = this.#sink
    if (sink === null) return
    const v = fake.obs.view

    switch (fake.next) {
      case 'ready':
        fake.obs = {
          ...fake.obs,
          pulling: false,
          crashloop: false,
          view: { ...v, phase: 'Running', ready: true, containersReady: [1, 1] },
        }
        fake.next = this.#fate()
        fake.timer = this.#life()
        sink.upsertPod(fake.obs)
        break

      case 'crash':
        fake.obs = {
          ...fake.obs,
          crashloop: true,
          view: { ...v, ready: false, containersReady: [0, 1], restarts: v.restarts + 1 },
        }
        fake.next = this.#rand() < 0.5 ? 'ready' : 'die'
        fake.timer = 4 + Math.floor(this.#rand() * 8)
        sink.upsertPod(fake.obs)
        break

      case 'oom':
        fake.obs = {
          ...fake.obs,
          lastOomAt: new Date(this.#ticks * 1000).toISOString(),
          view: { ...v, restarts: v.restarts + 1, ready: false, containersReady: [0, 1] },
        }
        fake.next = 'ready'
        fake.timer = 3
        sink.upsertPod(fake.obs)
        break

      case 'migrate': {
        const targets = NODE_NAMES.filter((n) => n !== v.node && this.#nodes.get(n)?.ready === true)
        if (targets.length === 0) {
          fake.next = 'die'
          fake.timer = 1
          break
        }
        this.#pods.delete(uid)
        sink.removePod(uid)
        this.#spawn(targets[Math.floor(this.#rand() * targets.length)]!, false, v.ownerKey ?? undefined)
        break
      }

      case 'die':
        this.#pods.delete(uid)
        sink.removePod(uid)
        break

      case 'idle':
        fake.next = this.#fate()
        fake.timer = this.#life()
        break
    }
  }

  // Unhealthy states are biased to be transient: a plain coin-flip toggle
  // random-walks into a permanently sick cluster, which is neither
  // realistic nor nice to look at.
  #flipReady(): void {
    // never the control plane; a dead core is not an interesting picture
    const sick = NODE_NAMES.slice(1).filter((n) => this.#nodes.get(n)?.ready === false)
    if (sick.length > 0 && this.#rand() < 0.75) {
      const name = sick[Math.floor(this.#rand() * sick.length)]!
      this.#nodes.get(name)!.ready = true
      this.#emitNode(name)
      return
    }
    if (sick.length >= 2) return
    const name = NODE_NAMES[1 + Math.floor(this.#rand() * 3)]!
    const state = this.#nodes.get(name)!
    if (!state.ready) return
    state.ready = false
    this.#emitNode(name)
  }

  #flipPressure(): void {
    const stressed = NODE_NAMES.filter((n) => (this.#nodes.get(n)?.pressure.length ?? 0) > 0)
    if (stressed.length > 0 && this.#rand() < 0.7) {
      const name = stressed[Math.floor(this.#rand() * stressed.length)]!
      this.#nodes.get(name)!.pressure = []
      this.#emitNode(name)
      return
    }
    const name = NODE_NAMES[Math.floor(this.#rand() * NODE_NAMES.length)]!
    const state = this.#nodes.get(name)!
    if (state.pressure.length > 0) return
    state.pressure = this.#rand() < 0.6 ? ['memory'] : ['disk']
    this.#emitNode(name)
  }

  #flipCordon(): void {
    const cordoned = NODE_NAMES.slice(1).filter((n) => this.#nodes.get(n)?.schedulable === false)
    if (cordoned.length > 0 && this.#rand() < 0.8) {
      const name = cordoned[Math.floor(this.#rand() * cordoned.length)]!
      this.#nodes.get(name)!.schedulable = true
      this.#emitNode(name)
      return
    }
    if (cordoned.length >= 1) return
    const name = NODE_NAMES[1 + Math.floor(this.#rand() * 3)]!
    const state = this.#nodes.get(name)!
    if (!state.schedulable) return
    state.schedulable = false
    this.#emitNode(name)
  }

  #emitNode(name: string): void {
    const sink = this.#sink
    const state = this.#nodes.get(name)
    if (sink === null || state === undefined) return
    sink.upsertNode({
      view: {
        name,
        role: name === NODE_NAMES[0] ? 'control-plane' : 'worker',
        ready: state.ready,
        schedulable: state.schedulable,
        pressure: state.pressure,
        version: 'v1.34.3',
        createdAt: new Date(0).toISOString(),
      },
    })
  }

  #publishMetrics(): void {
    const sink = this.#sink
    if (sink === null) return
    const metrics: MetricsView = { nodes: {}, pods: {} }
    for (const name of NODE_NAMES) {
      const load = 0.08 + this.#rand() * 0.6
      metrics.nodes[name] = {
        cpuMillis: Math.round(load * 4000),
        cpuPercent: Math.round(load * 100),
        memBytes: Math.round(load * 8e9),
        memPercent: Math.round(30 + load * 50),
      }
    }
    for (const uid of this.#pods.keys()) {
      metrics.pods[uid] = {
        cpuMillis: Math.round(this.#rand() * 250),
        memBytes: Math.round(this.#rand() * 5e8),
      }
    }
    sink.metrics(metrics)
  }
}
