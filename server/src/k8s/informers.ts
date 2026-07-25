import {
  CoreV1Api,
  KubeConfig,
  makeInformer,
  type Informer,
  type V1Node,
  type V1Pod,
} from '@kubernetes/client-node'
import type { ClusterSource, SourceSink } from '../model/types.js'
import { adaptNode, adaptPod } from './adapt.js'
import { collectMetrics, parseCpu, parseMemory, type Capacity } from './metrics.js'

const METRICS_MS = 5000
const RESTART_MS = 3000

export class LiveCluster implements ClusterSource {
  readonly #kc = new KubeConfig()
  readonly #capacity = new Map<string, Capacity>()
  /** `namespace/name` to uid; metrics-server omits uids, so we map them back */
  readonly #podUids = new Map<string, string>()
  #nodeInformer: Informer<V1Node> | null = null
  #podInformer: Informer<V1Pod> | null = null
  #metricsTimer: ReturnType<typeof setInterval> | null = null
  #stopped = false

  async start(sink: SourceSink): Promise<void> {
    // in-cluster when the service account is mounted, kubeconfig otherwise
    this.#kc.loadFromDefault()
    const core = this.#kc.makeApiClient(CoreV1Api)

    const nodes = makeInformer(this.#kc, '/api/v1/nodes', () => core.listNode())
    const pods = makeInformer(this.#kc, '/api/v1/pods', () => core.listPodForAllNamespaces())
    this.#nodeInformer = nodes
    this.#podInformer = pods

    const rememberCapacity = (n: V1Node): void => {
      const name = n.metadata?.name
      const alloc = n.status?.allocatable
      if (name === undefined || alloc === undefined) return
      this.#capacity.set(name, {
        cpuMillis: parseCpu(alloc['cpu'] ?? '0'),
        memBytes: parseMemory(alloc['memory'] ?? '0'),
      })
    }

    nodes.on('add', (n) => {
      rememberCapacity(n)
      sink.upsertNode(adaptNode(n))
    })
    nodes.on('update', (n) => {
      rememberCapacity(n)
      sink.upsertNode(adaptNode(n))
    })
    nodes.on('delete', (n) => {
      const name = n.metadata?.name
      if (name === undefined) return
      this.#capacity.delete(name)
      sink.removeNode(name)
    })

    const trackUid = (p: V1Pod): void => {
      const { name, namespace, uid } = p.metadata ?? {}
      if (name !== undefined && namespace !== undefined && uid !== undefined) {
        this.#podUids.set(`${namespace}/${name}`, uid)
      }
    }

    pods.on('add', (p) => {
      trackUid(p)
      sink.upsertPod(adaptPod(p))
    })
    pods.on('update', (p) => {
      trackUid(p)
      sink.upsertPod(adaptPod(p))
    })
    pods.on('delete', (p) => {
      const { name, namespace, uid } = p.metadata ?? {}
      if (name !== undefined && namespace !== undefined) this.#podUids.delete(`${namespace}/${name}`)
      if (uid !== undefined) sink.removePod(uid)
    })

    // a watch dying is routine; restart it and keep the last good model on screen
    for (const informer of [nodes, pods]) {
      informer.on('error', (err: unknown) => {
        if (this.#stopped) return
        console.warn('informer error, restarting shortly', err)
        setTimeout(() => {
          if (!this.#stopped) void informer.start().catch(() => {})
        }, RESTART_MS)
      })
    }

    await nodes.start()
    await pods.start()
    sink.synced()

    const poll = async (): Promise<void> => {
      try {
        sink.metrics(
          await collectMetrics(this.#kc, this.#capacity, (ns, name) => this.#podUids.get(`${ns}/${name}`)),
        )
      } catch (err) {
        console.warn('metrics unavailable', err instanceof Error ? err.message : err)
      }
    }
    await poll()
    this.#metricsTimer = setInterval(() => void poll(), METRICS_MS)
    this.#metricsTimer.unref?.()
  }

  async stop(): Promise<void> {
    this.#stopped = true
    if (this.#metricsTimer !== null) clearInterval(this.#metricsTimer)
    this.#metricsTimer = null
    await this.#nodeInformer?.stop()
    await this.#podInformer?.stop()
  }
}
