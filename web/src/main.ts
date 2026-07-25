import './style.css'
import { AuroraSocket } from './net/socket.js'
import { CoreObject } from './scene/coreObject.js'
import { World } from './scene/world.js'
import { ClusterState } from './state/cluster.js'
import { REDUCED_MOTION, clamp01, smooth } from './theme.js'

const canvas = document.getElementById('aurora') as HTMLCanvasElement
const state = new ClusterState()
const world = new World(canvas)
const core = new CoreObject(world.rig)

world.add((ctx) => {
  const boot = REDUCED_MOTION ? 1 : smooth(clamp01(ctx.t / 0.55))
  core.update(ctx, boot)
})
world.start()

const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
new AuroraSocket(url, {
  onMessage: (m) => state.apply(m),
  onStatus: (s) => console.info('socket', s),
}).connect()
