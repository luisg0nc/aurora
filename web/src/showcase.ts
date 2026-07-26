// A harness that plays one rule or one animation on its own, with nothing
// else moving, so each can be captured as a standalone clip for the README.
//
// It drives the real scene modules with a synthetic cluster and a fixed
// timestep, so a clip is byte-identical every time it is recorded.

import './style.css'
import * as THREE from 'three'
import type { NodeView, PodView, SemanticEvent } from '../../shared/protocol.js'
import { Effects } from './scene/anim/effects.js'
import { dispatchNodeEvent } from './scene/anim/node/index.js'
import { dispatchPodEvent } from './scene/anim/pod/index.js'
import { AnimQueue } from './scene/anim/queue.js'
import type { AnimContext } from './scene/anim/types.js'
import { CorePlane } from './scene/corePlane.js'
import { PodField } from './scene/podField.js'
import { Ring } from './scene/ring.js'
import { World } from './scene/world.js'
import { ClusterState } from './state/cluster.js'
import { NamespaceFocus } from './state/focus.js'
import { NamespacePalette } from './state/namespacePalette.js'
import { shareOfAllocatable } from './scene/metricsVisual.js'
import { fitDistance } from './scene/cameraMath.js'
import { clamp01, smooth } from './theme.js'

const MI = 1024 ** 2

interface Stage {
  world: World
  cores: CorePlane
  ring: Ring
  state: ClusterState
  focus: NamespaceFocus
  anim: AnimContext
  fire(event: SemanticEvent): void
}

interface Clip {
  /** file name and README anchor */
  id: string
  /** what the clip is showing */
  title: string
  /** seconds of captured footage */
  seconds: number
  /** frames stepped before capture, to let easings settle */
  warmup?: number
  /** true to let the ring turn; most clips freeze it so only the subject moves */
  drift?: boolean
  /**
   * Framing is derived from what the clip actually contains, because the ring
   * radius adapts to pod counts; a fixed distance drifts out of frame as soon
   * as the cloud sizes change. `pad` scales the computed extent.
   */
  camera: { at: 'core' | 'worker' | 'ring'; pad?: number; phi?: number; theta?: number }
  /** hide the core and links so only the subject node is on screen */
  isolate?: boolean
  build(s: Stage): void
  /** called once per captured frame, with the clip's own elapsed seconds */
  play?(s: Stage, t: number, frame: number): void
}

// ── synthetic cluster ────────────────────────────────────────────────

const node = (name: string, role: NodeView['role'], over: Partial<NodeView> = {}): NodeView => ({
  name,
  role,
  ready: true,
  schedulable: true,
  pressure: [],
  version: 'v1.34.3',
  createdAt: new Date(0).toISOString(),
  ...over,
})

const pod = (uid: string, ns: string, nodeName: string, over: Partial<PodView> = {}): PodView => ({
  uid,
  name: `${ns}-${uid}`,
  namespace: ns,
  node: nodeName,
  phase: 'Running',
  ready: true,
  containersReady: [1, 1],
  restarts: 0,
  ownerKey: `rs-${ns}`,
  cpuLimitMillis: null,
  memLimitBytes: null,
  createdAt: new Date(0).toISOString(),
  ...over,
})

const WORKER = 'worker-1'

/** One control plane and one worker, unless a clip asks for more. */
function baseNodes(extra: NodeView[] = []): NodeView[] {
  return [node('control-plane', 'control-plane'), node(WORKER, 'worker'), ...extra]
}

function load(
  s: Stage,
  nodes: NodeView[],
  pods: PodView[],
  podMetrics: Record<string, { cpuMillis: number; memBytes: number }> = {},
  nodeMetrics: Record<string, { cpuPercent: number; memPercent: number }> = {},
): void {
  const nm: Record<string, { cpuMillis: number; cpuPercent: number; memBytes: number; memPercent: number }> = {}
  for (const n of nodes) {
    const m = nodeMetrics[n.name] ?? { cpuPercent: 12, memPercent: 40 }
    nm[n.name] = { cpuMillis: m.cpuPercent * 40, cpuPercent: m.cpuPercent, memBytes: m.memPercent * 8e7, memPercent: m.memPercent }
  }
  s.state.apply({ type: 'snapshot', nodes, pods, metrics: { nodes: nm, pods: podMetrics } })
}

/** Push fresh metrics mid-clip, so a rule can be shown changing. */
function meter(
  s: Stage,
  podMetrics: Record<string, { cpuMillis: number; memBytes: number }>,
  nodeMetrics: Record<string, { cpuPercent: number; memPercent: number }> = {},
): void {
  const nm: Record<string, { cpuMillis: number; cpuPercent: number; memBytes: number; memPercent: number }> = {}
  for (const n of s.state.nodes.values()) {
    const m = nodeMetrics[n.name] ?? {
      cpuPercent: s.state.metrics.nodes[n.name]?.cpuPercent ?? 12,
      memPercent: s.state.metrics.nodes[n.name]?.memPercent ?? 40,
    }
    nm[n.name] = { cpuMillis: m.cpuPercent * 40, cpuPercent: m.cpuPercent, memBytes: m.memPercent * 8e7, memPercent: m.memPercent }
  }
  s.state.apply({ type: 'metrics', metrics: { nodes: nm, pods: { ...s.state.metrics.pods, ...podMetrics } } })
}

/** 0 to 1 across the clip, held at each end so the change reads clearly. */
const sweep = (t: number, from: number, to: number): number =>
  Math.min(Math.max((t - from) / (to - from), 0), 1)

/** Pods spread over several namespaces, for the clips that need a backdrop. */
function mixedPods(count: number, nodeName = WORKER): PodView[] {
  const namespaces = ['media', 'monitoring', 'kube-system', 'flux-system', 'longhorn-system', 'default']
  return Array.from({ length: count }, (_, i) =>
    pod(`p${i}`, namespaces[i % namespaces.length]!, nodeName),
  )
}

/**
 * Deterministic noise. The README claims every clip is reproducible, and a
 * clip whose whole point is chaos needs the chaos to land the same way twice.
 */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A cluster big enough to look like somebody's actual production estate. */
function busyCluster(): { nodes: NodeView[]; pods: PodView[] } {
  const r = rng(0x4155)
  const namespaces = [
    'media', 'monitoring', 'kube-system', 'flux-system', 'longhorn-system',
    'default', 'ingress', 'databases', 'observability', 'cert-manager',
  ]
  const nodes: NodeView[] = []
  for (let i = 1; i <= 3; i++) nodes.push(node(`control-plane-${i}`, 'control-plane'))
  for (let i = 1; i <= 24; i++) {
    // a real estate of this size always has a couple of sick machines
    const sick = i === 7 || i === 18
    nodes.push(
      node(`worker-${i}`, 'worker', {
        ready: i !== 7,
        schedulable: i !== 18,
        pressure: sick && i === 7 ? ['memory'] : [],
      }),
    )
  }

  const pods: PodView[] = []
  let n = 0
  for (const host of nodes) {
    const control = host.role === 'control-plane'
    const count = control ? 5 + Math.floor(r() * 4) : 6 + Math.floor(r() * 7)
    for (let i = 0; i < count; i++) {
      pods.push(pod(`b${n++}`, namespaces[Math.floor(r() * namespaces.length)]!, host.name))
    }
  }
  return { nodes, pods }
}

// ── the clips ────────────────────────────────────────────────────────

const CLIPS: Clip[] = [
  // ---- ambient ----
  {
    id: 'cluster',
    title: 'A whole cluster, running',
    seconds: 7,
    drift: true,
    warmup: 260,
    camera: { at: 'ring', pad: 0.88 },
    build: (s) => {
      const { nodes, pods } = busyCluster()
      const r = rng(0x9e37)
      const podMetrics: Record<string, { cpuMillis: number; memBytes: number }> = {}
      for (const p of pods) {
        podMetrics[p.uid] = { cpuMillis: r() ** 2 * 900, memBytes: r() ** 1.6 * 1.4e9 }
      }
      const nodeMetrics: Record<string, { cpuPercent: number; memPercent: number }> = {}
      for (const n of nodes) {
        nodeMetrics[n.name] = {
          cpuPercent: Math.round(10 + r() * 75),
          memPercent: Math.round(20 + r() * 65),
        }
      }
      load(s, nodes, pods, podMetrics, nodeMetrics)
    },
    play: (s, _t, frame) => {
      const r = rng(0x1234 + frame)
      const workers = [...s.state.nodes.values()].filter((n) => n.role === 'worker')
      const pods = [...s.state.pods.values()]
      if (workers.length === 0 || pods.length === 0) return

      // leases stagger across the fleet the way real kubelets do
      if (frame % 3 === 0) {
        const all = [...s.state.nodes.keys()]
        s.fire({ kind: 'node.heartbeat', name: all[(frame / 3) % all.length]! })
      }
      // and something is always being scheduled, dying or coming back
      if (frame % 7 === 2) {
        const p = pods[Math.floor(r() * pods.length)]!
        s.fire({ kind: 'pod.scheduled', uid: p.uid, node: p.node ?? workers[0]!.name })
      }
      if (frame % 11 === 5) s.fire({ kind: 'pod.crashloop', uid: pods[Math.floor(r() * pods.length)]!.uid })
      if (frame % 17 === 9) s.fire({ kind: 'pod.oomkilled', uid: pods[Math.floor(r() * pods.length)]!.uid })
      if (frame % 23 === 3) s.fire({ kind: 'pod.terminating', uid: pods[Math.floor(r() * pods.length)]!.uid })
      if (frame % 13 === 7) {
        s.fire({ kind: 'pod.restart', uid: pods[Math.floor(r() * pods.length)]!.uid, count: 2 })
      }
    },
  },
  {
    id: 'alive',
    title: 'The cluster is never still',
    seconds: 6,
    drift: true,
    warmup: 200,
    camera: { at: 'ring', pad: 1.05 },
    build: (s) => load(s, baseNodes([node('worker-2', 'worker'), node('worker-3', 'worker')]),
      [...mixedPods(8, WORKER), ...mixedPods(6, 'worker-2'), ...mixedPods(4, 'worker-3'), ...mixedPods(10, 'control-plane')]),
  },
  {
    id: 'namespace-colour',
    title: 'Pod colour is its namespace',
    seconds: 4,
    warmup: 90,
    camera: { at: 'worker', pad: 1.1 },
    isolate: true,
    build: (s) => load(s, baseNodes(), mixedPods(12)),
  },

  // ---- load as motion ----
  {
    id: 'pod-size-memory',
    title: 'Pod size is memory',
    seconds: 6,
    warmup: 140,
    camera: { at: 'worker', pad: 1 },
    isolate: true,
    build: (s) =>
      load(s, baseNodes(), [pod('steady', 'media', WORKER), pod('growing', 'media', WORKER)], {
        steady: { cpuMillis: 2, memBytes: 10 * MI },
        growing: { cpuMillis: 2, memBytes: 10 * MI },
      }),
    play: (s, t) => {
      // one pod's working set climbs while its neighbour holds still
      const k = sweep(t, 0.6, 3.4)
      meter(s, { growing: { cpuMillis: 2, memBytes: (10 + k * 890) * MI } })
    },
  },
  {
    id: 'pod-tumble-cpu',
    title: 'Pod tumble is CPU',
    seconds: 5,
    warmup: 140,
    camera: { at: 'worker', pad: 1 },
    isolate: true,
    build: (s) =>
      load(s, baseNodes(), [pod('idle', 'media', WORKER), pod('busy', 'media', WORKER)], {
        idle: { cpuMillis: 0, memBytes: 60 * MI },
        busy: { cpuMillis: 0, memBytes: 60 * MI },
      }),
    play: (s, t) => {
      const k = sweep(t, 0.8, 3)
      meter(s, { busy: { cpuMillis: k * 480, memBytes: 60 * MI } })
    },
  },
  {
    id: 'pod-heat',
    title: 'Pods near their limit are flung outward',
    seconds: 7,
    warmup: 200,
    camera: { at: 'worker', pad: 1.15 },
    isolate: true,
    build: (s) =>
      load(
        s,
        baseNodes(),
        [
          pod('roomy', 'media', WORKER, { memLimitBytes: 2048 * MI }),
          pod('tight', 'media', WORKER, { memLimitBytes: 256 * MI }),
          pod('mid', 'media', WORKER, { memLimitBytes: 512 * MI }),
          ...mixedPods(5),
        ],
        {
          roomy: { cpuMillis: 2, memBytes: 120 * MI },
          tight: { cpuMillis: 2, memBytes: 40 * MI },
          mid: { cpuMillis: 2, memBytes: 60 * MI },
        },
      ),
    play: (s, t) => {
      // the tightly limited pod fills up and is pushed to the edge
      const k = sweep(t, 0.8, 4)
      meter(s, {
        roomy: { cpuMillis: 2, memBytes: (120 + k * 300) * MI },
        tight: { cpuMillis: 2, memBytes: (40 + k * 208) * MI },
      })
    },
  },
  {
    id: 'node-breath-cpu',
    title: 'Nodes breathe with CPU',
    seconds: 6,
    warmup: 160,
    camera: { at: 'ring', pad: 0.95 },
    build: (s) =>
      load(s, baseNodes([node('worker-2', 'worker'), node('worker-3', 'worker')]), [], {}, {
        'control-plane': { cpuPercent: 5, memPercent: 30 },
        [WORKER]: { cpuPercent: 4, memPercent: 30 },
        'worker-2': { cpuPercent: 4, memPercent: 30 },
      }),
    play: (s, t) => {
      const k = sweep(t, 0.5, 2.5)
      meter(s, {}, {
        'control-plane': { cpuPercent: 5, memPercent: 30 },
        [WORKER]: { cpuPercent: 4, memPercent: 30 },
        'worker-2': { cpuPercent: 4 + k * 94, memPercent: 30 },
      })
    },
  },
  {
    id: 'node-vessel-memory',
    title: 'Nodes fill up with memory',
    seconds: 6,
    warmup: 200,
    camera: { at: 'ring', pad: 0.95 },
    build: (s) =>
      load(s, baseNodes([node('worker-2', 'worker'), node('worker-3', 'worker')]), [], {}, {
        'control-plane': { cpuPercent: 10, memPercent: 10 },
        [WORKER]: { cpuPercent: 10, memPercent: 10 },
        'worker-2': { cpuPercent: 10, memPercent: 10 },
      }),
    play: (s, t) => {
      const k = sweep(t, 0.5, 3.5)
      meter(s, {}, {
        'control-plane': { cpuPercent: 10, memPercent: 10 + k * 80 },
        [WORKER]: { cpuPercent: 10, memPercent: 10 },
        'worker-2': { cpuPercent: 10, memPercent: 10 + k * 80 },
      })
    },
  },
  {
    id: 'core-load',
    title: 'The control plane fills and spins with its own load',
    seconds: 6,
    warmup: 160,
    camera: { at: 'core', pad: 1.15 },
    build: (s) => load(s, [node('control-plane', 'control-plane')], [], {}, { 'control-plane': { cpuPercent: 4, memPercent: 8 } }),
    play: (s, t) => {
      const k = sweep(t, 0.5, 4)
      meter(s, {}, { 'control-plane': { cpuPercent: 4 + k * 92, memPercent: 8 + k * 84 } })
    },
  },

  // ---- pod events ----
  ...([
    ['pod-scheduled', 'A pod is scheduled', 'pod.scheduled'],
    ['pod-pulling', 'A pod pulls its image', 'pod.pulling'],
    ['pod-ready', 'A pod becomes ready', 'pod.ready'],
    ['pod-restart', 'A pod restarts', 'pod.restart'],
    ['pod-crashloop', 'A pod is crashlooping', 'pod.crashloop'],
    ['pod-oomkilled', 'A pod is OOM killed', 'pod.oomkilled'],
    ['pod-terminating', 'A pod terminates', 'pod.terminating'],
  ] as const).map<Clip>(([id, title, kind]) => ({
    id,
    title,
    seconds: kind === 'pod.crashloop' ? 6 : 4,
    warmup: 120,
    camera: { at: 'worker', pad: 1.1 },
    isolate: true,
    build: (s) => load(s, baseNodes(), [pod('subject', 'media', WORKER), ...mixedPods(4)]),
    play: (s, _t, frame) => {
      if (frame !== 6) return
      const event =
        kind === 'pod.scheduled'
          ? { kind, uid: 'subject', node: WORKER }
          : kind === 'pod.restart'
            ? { kind, uid: 'subject', count: 3 }
            : { kind, uid: 'subject' }
      s.fire(event as SemanticEvent)
    },
  })),
  {
    id: 'pod-migrated',
    title: 'A pod migrates to another node',
    seconds: 5,
    warmup: 120,
    camera: { at: 'ring', pad: 1 },
    build: (s) =>
      load(s, baseNodes([node('worker-2', 'worker'), node('worker-3', 'worker')]), [
        pod('subject', 'media', 'worker-2'),
        ...mixedPods(3),
        ...mixedPods(3, 'worker-2'),
      ]),
    play: (s, _t, frame) => {
      if (frame === 8) s.fire({ kind: 'pod.migrated', uid: 'subject', from: WORKER, to: 'worker-2' })
    },
  },

  // ---- node events ----
  ...([
    ['node-joined', 'A node joins the cluster', 'node.joined'],
    ['node-pressure', 'A node reports memory pressure', 'node.pressure'],
    ['node-cordoned', 'A node is cordoned', 'node.cordoned'],
  ] as const).map<Clip>(([id, title, kind]) => ({
    id,
    title,
    seconds: 5,
    warmup: 140,
    camera: { at: 'ring', pad: 0.95 },
    build: (s) => load(s, baseNodes([node('worker-2', 'worker'), node('worker-3', 'worker')]), mixedPods(6)),
    play: (s, _t, frame) => {
      if (frame !== 8) return
      if (kind === 'node.cordoned') {
        const v = s.state.nodes.get(WORKER)!
        s.state.apply({ type: 'delta', nodes: [{ ...v, schedulable: false }], pods: [], removedNodes: [], removedPods: [] })
      }
      if (kind === 'node.pressure') {
        const v = s.state.nodes.get(WORKER)!
        s.state.apply({ type: 'delta', nodes: [{ ...v, pressure: ['memory'] }], pods: [], removedNodes: [], removedPods: [] })
        s.fire({ kind, name: WORKER, kinds: ['memory'] })
        return
      }
      s.fire({ kind, name: WORKER } as SemanticEvent)
    },
  })),
  {
    id: 'node-notready',
    title: 'A node goes NotReady, then recovers',
    seconds: 9,
    warmup: 140,
    camera: { at: 'ring', pad: 0.95 },
    build: (s) => load(s, baseNodes([node('worker-2', 'worker'), node('worker-3', 'worker')]), mixedPods(6)),
    play: (s, _t, frame) => {
      const flip = (ready: boolean): void => {
        const v = s.state.nodes.get(WORKER)!
        s.state.apply({ type: 'delta', nodes: [{ ...v, ready }], pods: [], removedNodes: [], removedPods: [] })
      }
      if (frame === 8) {
        flip(false)
        s.fire({ kind: 'node.notready', name: WORKER })
      }
      if (frame === 150) {
        flip(true)
        s.fire({ kind: 'node.recovered', name: WORKER })
      }
    },
  },
  {
    id: 'heartbeat',
    title: 'Kubelet heartbeats run the links',
    seconds: 6,
    warmup: 140,
    camera: { at: 'ring', pad: 0.95 },
    build: (s) => load(s, baseNodes([node('worker-2', 'worker'), node('worker-3', 'worker')]), mixedPods(4)),
    play: (s, _t, frame) => {
      if (frame % 55 === 8) s.fire({ kind: 'node.heartbeat', name: WORKER })
      if (frame % 55 === 30) s.fire({ kind: 'node.heartbeat', name: 'worker-2' })
    },
  },

  // ---- the rail's focus ----
  {
    id: 'namespace-focus',
    title: 'Focusing a namespace ghosts the rest',
    seconds: 7,
    warmup: 160,
    camera: { at: 'worker', pad: 1.1 },
    isolate: true,
    build: (s) => load(s, baseNodes(), mixedPods(14)),
    play: (s, _t, frame) => {
      if (frame === 20) s.focus.toggle('media')
      if (frame === 130) s.focus.clear()
    },
  },
  {
    id: 'connection-lost',
    title: 'Losing the server reads as the cluster going quiet',
    seconds: 6,
    warmup: 160,
    camera: { at: 'ring', pad: 1 },
    build: (s) => load(s, baseNodes([node('worker-2', 'worker'), node('worker-3', 'worker')]), mixedPods(8)),
    play: (s, t, frame) => {
      if (frame < 30) {
        s.world.setDesaturation(0)
        return
      }
      s.world.setDesaturation(Math.min((t - 1) / 4, 1) * 0.85)
    },
  },
]

// ── driver ───────────────────────────────────────────────────────────

const params = new URLSearchParams(location.search)
const wanted = params.get('clip')
const clip = CLIPS.find((c) => c.id === wanted) ?? CLIPS[0]!

const canvas = document.getElementById('aurora') as HTMLCanvasElement
const state = new ClusterState()
const world = new World(canvas, { preserveDrawingBuffer: true })
const palette = new NamespacePalette()
const focus = new NamespaceFocus()
const cores = new CorePlane(world.rig, state, palette, focus)
const ring = new Ring(world, state, palette, focus)
const queue = new AnimQueue()
const effects = new Effects(world.rig)

const fieldFor = (uid: string): PodField | null => {
  const on = state.pods.get(uid)?.node
  if (on === undefined || on === null) return null
  return cores.podFieldFor(on) ?? ring.podFields.get(on) ?? null
}

const anim: AnimContext = {
  queue,
  ring,
  core: cores,
  state,
  effects,
  fieldFor,
  nodePosition: (name) => cores.positionOf(name) ?? ring.positionOf(name),
}

state.onChange(() => {
  palette.sync([...state.pods.values()].map((p) => p.namespace))
})

const stage: Stage = {
  world,
  cores,
  ring,
  state,
  focus,
  anim,
  fire: (event) => {
    if (!dispatchPodEvent(event, anim)) dispatchNodeEvent(event, anim)
  },
}

clip.build(stage)

// the ring only turns for the clip that is about ambient motion
if (clip.drift !== true) world.ambient.setHeld(true)

// a clip about one node should show one node and nothing else
if (clip.isolate === true) {
  cores.group.visible = false
  ring.links.setVisible(false)
}

const target = new THREE.Vector3()
const DT = 1 / 30

// the same per-frame wiring main.ts installs; without it the nodes never
// join the ring and only the effects layer moves
world.add((ctx) => {
  const boot = smooth(clamp01(ctx.t / 0.55))

  ring.coreReach = cores.reach()
  cores.update(ctx, boot, world.ambient.level)
  ring.update(ctx)
  queue.update(ctx)
  effects.update(ctx)
})

/** How wide the subject of this clip is, in world units. */
function extent(): number {
  const spec = clip.camera
  if (spec.at === 'worker') {
    return (ring.podFields.get(WORKER)?.reach() ?? 1) + 0.45
  }
  if (spec.at === 'core') {
    return Math.max(cores.reach(), 0.6) + 0.8
  }
  return ring.radius + cores.reach() * 0.55 + 0.7
}

function aim(): void {
  const spec = clip.camera
  if (spec.at === 'worker') {
    const n = ring.nodes.get(WORKER)
    if (n !== undefined) n.object.getWorldPosition(target)
  } else if (spec.at === 'core') {
    cores.primary?.object.getWorldPosition(target)
  } else {
    target.set(0, 0, 0)
  }

  // the ring lives in the XY plane, so a ring clip has to be viewed close to
  // front-on or it collapses into a line and the framing maths, which assumes
  // a sphere, leaves it tiny
  const distance = fitDistance(world.camera.aspect, world.camera.fov, extent() * (spec.pad ?? 1))
  const phi = spec.phi ?? (spec.at === 'ring' ? 1.3 : 1.15)
  const theta = spec.theta ?? (spec.at === 'ring' ? 0.12 : 0.45)
  world.camera.position.set(
    target.x + distance * Math.sin(phi) * Math.sin(theta),
    target.y + distance * Math.cos(phi),
    target.z + distance * Math.sin(phi) * Math.cos(theta),
  )
  world.camera.lookAt(target)
}

let frame = 0

function advance(): void {
  world.step(DT)
  aim()
}

// settle every easing before the first captured frame
for (let i = 0; i < (clip.warmup ?? 60); i++) advance()

const api = {
  id: clip.id,
  title: clip.title,
  frames: Math.round(clip.seconds * 30),
  /** render exactly one frame of the clip and return once it is on screen */
  tick(): void {
    clip.play?.(stage, frame * DT, frame)
    advance()
    frame++
  },
}
;(window as unknown as Record<string, unknown>)['__showcase'] = api
;(window as unknown as Record<string, unknown>)['__clips'] = CLIPS.map((c) => ({
  id: c.id,
  title: c.title,
  frames: Math.round(c.seconds * 30),
}))
