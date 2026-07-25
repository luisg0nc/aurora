import type { MetricsView, NodeView, PodView, SemanticEvent } from '../../../shared/protocol.js'

export interface NodeObservation {
  view: NodeView
}

export interface PodObservation {
  view: PodView
  /** deletionTimestamp is set */
  deleting: boolean
  /** any container is waiting on ContainerCreating or PodInitializing */
  pulling: boolean
  /** any container is waiting on CrashLoopBackOff */
  crashloop: boolean
  /** finishedAt of the newest OOMKilled termination, or null */
  lastOomAt: string | null
}

/** Anything that can feed the store: real informers or the fake cluster. */
export interface ClusterSource {
  start(sink: SourceSink): Promise<void>
  stop(): Promise<void>
}

export interface SourceSink {
  upsertNode(obs: NodeObservation): void
  removeNode(name: string): void
  upsertPod(obs: PodObservation): void
  removePod(uid: string): void
  /** a node's kubelet renewed its lease */
  heartbeat(node: string): void
  /** called once the initial list is applied; events are suppressed until then */
  synced(): void
  metrics(view: MetricsView): void
}

export type { MetricsView, NodeView, PodView, SemanticEvent }
