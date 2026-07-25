import { AuroraSocket } from './net/socket.js'
import { ClusterState } from './state/cluster.js'

const state = new ClusterState()
const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`

new AuroraSocket(url, {
  onMessage: (m) => {
    const events = state.apply(m)
    if (events.length > 0) console.info('events', events.map((e) => e.kind).join(' '))
  },
  onStatus: (s) => console.info('socket', s),
}).connect()

setInterval(() => {
  console.info(`nodes=${state.nodes.size} pods=${state.pods.size}`)
}, 5000)
