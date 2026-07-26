import './style.css'
import * as THREE from 'three'
import type { SemanticEvent } from '../../shared/protocol.js'
import { connectionTint } from './net/health.js'
import { AuroraSocket } from './net/socket.js'
import { Effects } from './scene/anim/effects.js'
import { dispatchNodeEvent } from './scene/anim/node/index.js'
import { dispatchPodEvent } from './scene/anim/pod/index.js'
import { AnimQueue } from './scene/anim/queue.js'
import type { AnimContext } from './scene/anim/types.js'
import { CameraRig } from './scene/camera.js'
import { CoreObject } from './scene/coreObject.js'
import { Picker, type Picked } from './scene/picking.js'
import { PodField } from './scene/podField.js'
import { shareOfAllocatable } from './scene/metricsVisual.js'
import { Ring } from './scene/ring.js'
import { World } from './scene/world.js'
import { ClusterState } from './state/cluster.js'
import { NamespaceFocus } from './state/focus.js'
import { NamespacePalette } from './state/namespacePalette.js'
import { InfoPanel } from './ui/panel.js'
import { Rail } from './ui/rail.js'
import { REDUCED_MOTION, clamp01, smooth } from './theme.js'

const canvas = document.getElementById('aurora') as HTMLCanvasElement
const state = new ClusterState()
const world = new World(canvas)
const core = new CoreObject(world.rig)
const palette = new NamespacePalette()
const focus = new NamespaceFocus()
const ring = new Ring(world, core, state, palette, focus)
const cameraRig = new CameraRig(world.camera, canvas, world.ambient)
const panel = new InfoPanel(state)
const rail = new Rail(state, palette, focus)

// keep the whole cluster framed when the viewport changes, phone rotation included
world.onResize(() => cameraRig.reframe())

// the control plane runs pods too, so it gets a shell of its own
const corePods = new PodField(core.object, world.rig, state, palette, focus)
const controlPlane = (): string | null =>
  [...state.nodes.values()].find((n) => n.role === 'control-plane')?.name ?? null

state.onChange(() => {
  palette.sync([...state.pods.values()].map((p) => p.namespace))
  rail.refresh()
  const cp = controlPlane()
  corePods.sync(cp === null ? [] : state.podsOn(cp).map((p) => p.uid))
})

const queue = new AnimQueue()
const effects = new Effects(world.rig)

const fieldFor = (uid: string): PodField | null => {
  const node = state.pods.get(uid)?.node
  if (node === undefined || node === null) return null
  if (node === controlPlane()) return corePods
  return ring.podFields.get(node) ?? null
}

const animCtx: AnimContext = {
  queue,
  ring,
  core,
  state,
  effects,
  fieldFor,
  nodePosition: (name) => (name === controlPlane() ? core.object.position : ring.positionOf(name)),
}

/** Events arrive in batches; stagger them so a rollout reads as a wave. */
function handleEvents(all: SemanticEvent[]): void {
  for (const event of all) rail.push(event)
  if (REDUCED_MOTION || all.length === 0) return

  // heartbeats are already spaced ten seconds apart; staggering them behind
  // a burst of pod churn would misreport when the cluster actually beat
  const events: SemanticEvent[] = []
  for (const event of all) {
    if (event.kind === 'node.heartbeat') dispatchNodeEvent(event, animCtx)
    else events.push(event)
  }
  if (events.length === 0) return

  queue.addStaggered(
    events.map((event) => ({
      duration: 0,
      onUpdate: () => {},
      onDone: () => {
        if (!dispatchPodEvent(event, animCtx)) dispatchNodeEvent(event, animCtx)
      },
    })),
    45,
    900,
  )
}

// ── focus ────────────────────────────────────────────────────────────
const focusPos = new THREE.Vector3()
const projected = new THREE.Vector3()
let selected: Picked | null = null
let lastPanelRefresh = 0
let lastRailRefresh = 0
let framedRadius = 3
/** when the socket went away, or null while connected */
let offlineSince: number | null = null

/** Recomputes the framing target; called every frame so focus tracks motion. */
function trackFocus(): boolean {
  if (selected === null) return false

  if (selected.kind === 'core') {
    core.object.getWorldPosition(focusPos)
    cameraRig.focusOn(focusPos, 5.0)
    return true
  }

  if (selected.kind === 'node') {
    const node = ring.nodes.get(selected.name)
    if (node === undefined) return false
    node.object.getWorldPosition(focusPos)
    cameraRig.focusOn(focusPos, 4.2)
    return true
  }

  const field = fieldFor(selected.uid)
  if (field === null || !field.rigPositionOf(selected.uid, focusPos)) return false
  world.rig.localToWorld(focusPos)
  cameraRig.focusOn(focusPos, 1.7)
  return true
}

function select(picked: Picked | null): void {
  selected = picked
  if (picked === null) {
    cameraRig.release()
    panel.hide()
    return
  }
  if (!trackFocus()) {
    selected = null
    cameraRig.release()
    panel.hide()
    return
  }
  panel.show(picked)
}

new Picker(world, select).attach(canvas)

// drop focus if the thing being watched disappears
state.onChange((change) => {
  if (selected?.kind === 'pod' && change.removedPods.includes(selected.uid)) select(null)
  if (selected?.kind === 'node' && change.removedNodes.includes(selected.name)) select(null)
})

world.add((ctx) => {
  const boot = REDUCED_MOTION ? 1 : smooth(clamp01(ctx.t / 0.55))

  // ease the focus blend so the chosen object grows and its peers dim
  for (const [name, node] of ring.nodes) {
    const want = selected?.kind === 'node' && selected.name === name ? 1 : 0
    node.focus += (want - node.focus) * ctx.ease(0.06)
  }
  core.setFocus(selected?.kind === 'core' ? 1 : 0)

  const cp = controlPlane()
  const cpm = cp === null ? undefined : state.metrics.nodes[cp]
  // keep the ring wide enough that pod clouds never merge, and the camera
  // framed to whatever width that produces
  ring.coreReach = corePods.reach()
  const contentRadius = ring.radius + corePods.reach() * 0.5
  cameraRig.setContentRadius(contentRadius)
  // only re-frame when the cluster's extent actually changed; doing it every
  // frame would undo the user's scroll wheel on the next tick
  if (selected === null && Math.abs(contentRadius - framedRadius) > framedRadius * 0.08) {
    framedRadius = contentRadius
    cameraRig.reframe()
  }

  core.setView(cp === null ? null : (state.nodes.get(cp) ?? null))
  core.update(ctx, boot, {
    cpu: shareOfAllocatable(cpm?.cpuPercent ?? 0),
    memory: shareOfAllocatable(cpm?.memPercent ?? 0),
  })
  ring.update(ctx)
  corePods.update(ctx, 0, world.ambient.level)
  queue.update(ctx)
  effects.update(ctx)

  if (trackFocus()) {
    projected.copy(focusPos).project(world.camera)
    // the canvas is inset by the rail, so screen space is not page space
    const rect = canvas.getBoundingClientRect()
    panel.track(
      rect.left + (projected.x * 0.5 + 0.5) * rect.width,
      rect.top + (-projected.y * 0.5 + 0.5) * rect.height,
    )
    // metrics land every 5s; repaint at 2Hz so ages tick over too
    if (ctx.t - lastPanelRefresh > 0.5) {
      lastPanelRefresh = ctx.t
      panel.refresh()
    }
  }
  cameraRig.update(ctx)
  world.setViewDistance(cameraRig.distance)

  // metrics arrive without a model change, so the totals need their own beat
  if (ctx.t - lastRailRefresh > 2) {
    lastRailRefresh = ctx.t
    rail.refresh()
  }

  world.setDesaturation(
    offlineSince === null ? 0 : connectionTint((performance.now() - offlineSince) / 1000),
  )
})
world.start()

// tooling handle, the way luisg.me exposes window.__cluster
;(window as unknown as Record<string, unknown>)['__aurora'] = { state, world, ring, core, select, focus, palette }

const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
new AuroraSocket(url, {
  onMessage: (m) => handleEvents(state.apply(m)),
  onStatus: (s) => {
    offlineSince = s === 'open' ? null : (offlineSince ?? performance.now())
  },
}).connect()
