import './style.css'
import { AuroraSocket } from './net/socket.js'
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

world.add((ctx) => {
  const boot = REDUCED_MOTION ? 1 : smooth(clamp01(ctx.t / 0.55))
  core.update(ctx, boot)
  ring.update(ctx)
  corePods.update(ctx, 0)
})
world.start()

const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
new AuroraSocket(url, {
  onMessage: (m) => state.apply(m),
  onStatus: (s) => console.info('socket', s),
}).connect()
