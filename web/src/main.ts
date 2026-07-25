import './style.css'
import type { SemanticEvent } from '../../shared/protocol.js'
import { AuroraSocket } from './net/socket.js'
import { Effects } from './scene/anim/effects.js'
import { dispatchNodeEvent } from './scene/anim/node/index.js'
import { dispatchPodEvent } from './scene/anim/pod/index.js'
import { AnimQueue } from './scene/anim/queue.js'
import type { AnimContext } from './scene/anim/types.js'
import { CoreObject } from './scene/coreObject.js'
import { PodField } from './scene/podField.js'
import { Ring } from './scene/ring.js'
import { World } from './scene/world.js'
import { ClusterState } from './state/cluster.js'
import { REDUCED_MOTION, clamp01, smooth } from './theme.js'

const canvas = document.getElementById('aurora') as HTMLCanvasElement
const state = new ClusterState()
const world = new World(canvas)
const core = new CoreObject(world.rig)
const ring = new Ring(world, core, state)

// the control plane runs pods too, so it gets a shell of its own
const corePods = new PodField(core.object, world.rig, state)
const controlPlane = (): string | null =>
  [...state.nodes.values()].find((n) => n.role === 'control-plane')?.name ?? null

state.onChange(() => {
  const cp = controlPlane()
  corePods.sync(cp === null ? [] : state.podsOn(cp).map((p) => p.uid))
})

const queue = new AnimQueue()
const effects = new Effects(world.rig)

const animCtx: AnimContext = {
  queue,
  ring,
  core,
  state,
  effects,
  fieldFor: (uid) => {
    const node = state.pods.get(uid)?.node
    if (node === undefined || node === null) return null
    if (node === controlPlane()) return corePods
    return ring.podFields.get(node) ?? null
  },
  nodePosition: (name) => (name === controlPlane() ? core.object.position : ring.positionOf(name)),
}

/** Events arrive in batches; stagger them so a rollout reads as a wave. */
function handleEvents(events: SemanticEvent[]): void {
  if (REDUCED_MOTION || events.length === 0) return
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

world.add((ctx) => {
  const boot = REDUCED_MOTION ? 1 : smooth(clamp01(ctx.t / 0.55))
  core.update(ctx, boot)
  ring.update(ctx)
  corePods.update(ctx, 0)
  queue.update(ctx)
  effects.update(ctx)
})
world.start()

const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
new AuroraSocket(url, {
  onMessage: (m) => handleEvents(state.apply(m)),
  onStatus: (s) => console.info('socket', s),
}).connect()
