import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { createHttpServer } from './http.js'
import { FakeCluster } from './k8s/fake.js'
import { ClusterStore } from './model/store.js'
import type { ClusterSource } from './model/types.js'
import { SocketHub } from './wire/socket.js'

const FLUSH_MS = 120

const here = dirname(fileURLToPath(import.meta.url))
const port = Number(process.env['PORT'] ?? 8080)
const webRoot = process.env['AURORA_WEB_ROOT'] ?? join(here, '../../web/dist')
const useFake = process.argv.includes('--fake') || process.env['AURORA_FAKE'] === '1'

const http = createHttpServer(webRoot)
const wss = new WebSocketServer({ server: http, path: '/ws' })

// hub and store reference each other: the hub needs a snapshot on connect
const hub: SocketHub = new SocketHub(wss, () => store.snapshot())
const store: ClusterStore = new ClusterStore(hub)
hub.attach()

// the live source is imported lazily so chaos mode needs no kubeconfig
const source: ClusterSource = useFake
  ? new FakeCluster()
  : new (await import('./k8s/informers.js')).LiveCluster()

await source.start(store)

const flush = setInterval(() => store.flush(Date.now()), FLUSH_MS)

http.listen(port, () => {
  console.info(`aurora listening on :${port} (${useFake ? 'chaos' : 'live'} cluster, web root ${webRoot})`)
})

const shutdown = (): void => {
  clearInterval(flush)
  hub.close()
  void source.stop().finally(() => http.close(() => process.exit(0)))
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
