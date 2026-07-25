import type { V1ContainerStatus, V1Node, V1Pod } from '@kubernetes/client-node'
import type { PodPhase, PressureKind } from '../../../shared/protocol.js'
import type { NodeObservation, PodObservation } from '../model/types.js'

const PRESSURE_CONDITIONS: Record<string, PressureKind> = {
  MemoryPressure: 'memory',
  DiskPressure: 'disk',
  PIDPressure: 'pid',
}

const PULLING_REASONS = new Set(['ContainerCreating', 'PodInitializing', 'ImagePullBackOff', 'ErrImagePull'])

const iso = (v: Date | string | undefined): string =>
  v === undefined ? new Date(0).toISOString() : new Date(v).toISOString()

export function adaptNode(n: V1Node): NodeObservation {
  const conditions = n.status?.conditions ?? []
  const ready = conditions.some((c) => c.type === 'Ready' && c.status === 'True')
  const pressure = conditions
    .filter((c) => c.status === 'True' && c.type in PRESSURE_CONDITIONS)
    .map((c) => PRESSURE_CONDITIONS[c.type]!)

  const labels = n.metadata?.labels ?? {}
  const isControlPlane =
    'node-role.kubernetes.io/control-plane' in labels || 'node-role.kubernetes.io/master' in labels

  return {
    view: {
      name: n.metadata?.name ?? 'unknown',
      role: isControlPlane ? 'control-plane' : 'worker',
      ready,
      schedulable: n.spec?.unschedulable !== true,
      pressure,
      version: n.status?.nodeInfo?.kubeletVersion ?? '',
      createdAt: iso(n.metadata?.creationTimestamp),
    },
  }
}

export function adaptPod(p: V1Pod): PodObservation {
  const statuses: V1ContainerStatus[] = [
    ...(p.status?.initContainerStatuses ?? []),
    ...(p.status?.containerStatuses ?? []),
  ]
  const main = p.status?.containerStatuses ?? []

  let lastOomAt: string | null = null
  for (const s of statuses) {
    const term = s.lastState?.terminated
    if (term?.reason !== 'OOMKilled' || term.finishedAt === undefined) continue
    const at = iso(term.finishedAt)
    if (lastOomAt === null || at > lastOomAt) lastOomAt = at
  }

  return {
    view: {
      uid: p.metadata?.uid ?? '',
      name: p.metadata?.name ?? 'unknown',
      namespace: p.metadata?.namespace ?? 'default',
      node: p.spec?.nodeName ?? null,
      phase: (p.status?.phase as PodPhase | undefined) ?? 'Unknown',
      ready: (p.status?.conditions ?? []).some((c) => c.type === 'Ready' && c.status === 'True'),
      containersReady: [main.filter((s) => s.ready).length, main.length],
      restarts: statuses.reduce((sum, s) => sum + (s.restartCount ?? 0), 0),
      ownerKey: p.metadata?.ownerReferences?.[0]?.uid ?? null,
      createdAt: iso(p.metadata?.creationTimestamp),
    },
    deleting: p.metadata?.deletionTimestamp !== undefined,
    pulling: statuses.some((s) => PULLING_REASONS.has(s.state?.waiting?.reason ?? '')),
    crashloop: statuses.some((s) => s.state?.waiting?.reason === 'CrashLoopBackOff'),
    lastOomAt,
  }
}
