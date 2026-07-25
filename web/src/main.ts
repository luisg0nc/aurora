import './style.css'
import { AuroraSocket } from './net/socket.js'
import { CoreObject } from './scene/coreObject.js'
import { Ring } from './scene/ring.js'
import { World } from './scene/world.js'
import { ClusterState } from './state/cluster.js'
import { REDUCED_MOTION, clamp01, smooth } from './theme.js'

const canvas = document.getElementById('aurora') as HTMLCanvasElement
const state = new ClusterState()
const world = new World(canvas)
const core = new CoreObject(world.rig)
const ring = new Ring(world, core, state)

world.add((ctx) => {
  const boot = REDUCED_MOTION ? 1 : smooth(clamp01(ctx.t / 0.55))
  core.update(ctx, boot)
  ring.update(ctx)
})
world.start()

const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
new AuroraSocket(url, {
  onMessage: (m) => state.apply(m),
  onStatus: (s) => console.info('socket', s),
}).connect()
