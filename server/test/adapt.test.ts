import { describe, expect, it } from 'vitest'
import { adaptNode, adaptPod } from '../src/k8s/adapt.js'

const nodeFixture = () => ({
  metadata: {
    name: 'control-plane',
    creationTimestamp: new Date('2026-01-01T00:00:00Z'),
    labels: { 'node-role.kubernetes.io/control-plane': 'true' } as Record<string, string>,
  },
  spec: {} as Record<string, unknown>,
  status: {
    nodeInfo: { kubeletVersion: 'v1.34.3' },
    conditions: [
      { type: 'Ready', status: 'True' },
      { type: 'MemoryPressure', status: 'False' },
      { type: 'DiskPressure', status: 'False' },
    ],
  },
})

const podFixture = () => ({
  metadata: {
    uid: 'u1',
    name: 'coredns-abc',
    namespace: 'kube-system',
    creationTimestamp: new Date('2026-01-01T00:00:00Z'),
    ownerReferences: [{ uid: 'rs1', kind: 'ReplicaSet', name: 'coredns', apiVersion: 'apps/v1' }],
  } as Record<string, unknown>,
  spec: { nodeName: 'control-plane' } as Record<string, unknown>,
  status: {
    phase: 'Running',
    conditions: [{ type: 'Ready', status: 'True' }],
    containerStatuses: [{ name: 'c', ready: true, restartCount: 0, state: { running: {} } }] as unknown[],
  },
})

describe('adaptNode', () => {
  it('marks the control plane by label', () => {
    expect(adaptNode(nodeFixture() as never).view.role).toBe('control-plane')
  })

  it('treats an unlabelled node as a worker', () => {
    const n = nodeFixture()
    n.metadata.labels = {}
    expect(adaptNode(n as never).view.role).toBe('worker')
  })

  it('reads readiness, version and schedulability', () => {
    const v = adaptNode(nodeFixture() as never).view
    expect(v).toMatchObject({ name: 'control-plane', ready: true, schedulable: true, version: 'v1.34.3' })
    expect(v.pressure).toEqual([])
  })

  it('collects active pressures', () => {
    const n = nodeFixture()
    n.status.conditions = [
      { type: 'Ready', status: 'True' },
      { type: 'MemoryPressure', status: 'True' },
      { type: 'DiskPressure', status: 'True' },
    ]
    expect(adaptNode(n as never).view.pressure).toEqual(['memory', 'disk'])
  })

  it('reports cordoned nodes as unschedulable', () => {
    const n = nodeFixture()
    n.spec['unschedulable'] = true
    expect(adaptNode(n as never).view.schedulable).toBe(false)
  })
})

describe('adaptPod', () => {
  it('reads identity, node and phase', () => {
    const v = adaptPod(podFixture() as never).view
    expect(v).toMatchObject({
      uid: 'u1',
      name: 'coredns-abc',
      namespace: 'kube-system',
      node: 'control-plane',
      phase: 'Running',
      ready: true,
      restarts: 0,
      ownerKey: 'rs1',
    })
    expect(v.containersReady).toEqual([1, 1])
  })

  it('reports an unscheduled pod with a null node', () => {
    const p = podFixture()
    p.spec = {}
    expect(adaptPod(p as never).view.node).toBeNull()
  })

  it('detects pulling', () => {
    const p = podFixture()
    p.status.containerStatuses = [
      { name: 'c', ready: false, restartCount: 0, state: { waiting: { reason: 'ContainerCreating' } } },
    ]
    expect(adaptPod(p as never).pulling).toBe(true)
  })

  it('detects crashloop', () => {
    const p = podFixture()
    p.status.containerStatuses = [
      { name: 'c', ready: false, restartCount: 4, state: { waiting: { reason: 'CrashLoopBackOff' } } },
    ]
    const obs = adaptPod(p as never)
    expect(obs.crashloop).toBe(true)
    expect(obs.view.restarts).toBe(4)
  })

  it('picks the newest OOM termination', () => {
    const p = podFixture()
    p.status.containerStatuses = [
      {
        name: 'a', ready: true, restartCount: 1, state: { running: {} },
        lastState: { terminated: { reason: 'OOMKilled', finishedAt: new Date('2026-01-01T10:00:00Z') } },
      },
      {
        name: 'b', ready: true, restartCount: 2, state: { running: {} },
        lastState: { terminated: { reason: 'OOMKilled', finishedAt: new Date('2026-01-01T12:00:00Z') } },
      },
    ]
    const obs = adaptPod(p as never)
    expect(obs.lastOomAt).toBe('2026-01-01T12:00:00.000Z')
    expect(obs.view.restarts).toBe(3)
  })

  it('ignores non-OOM terminations', () => {
    const p = podFixture()
    p.status.containerStatuses = [
      {
        name: 'a', ready: true, restartCount: 1, state: { running: {} },
        lastState: { terminated: { reason: 'Error', finishedAt: new Date('2026-01-01T10:00:00Z') } },
      },
    ]
    expect(adaptPod(p as never).lastOomAt).toBeNull()
  })

  it('sums limits across containers', () => {
    const p = podFixture()
    p.spec = {
      nodeName: 'control-plane',
      containers: [
        { name: 'a', resources: { limits: { cpu: '200m', memory: '256Mi' } } },
        { name: 'b', resources: { limits: { cpu: '300m', memory: '256Mi' } } },
      ],
    }
    const v = adaptPod(p as never).view
    expect(v.cpuLimitMillis).toBe(500)
    expect(v.memLimitBytes).toBe(512 * 1024 ** 2)
  })

  it('treats one unbounded container as an unbounded pod', () => {
    const p = podFixture()
    p.spec = {
      nodeName: 'control-plane',
      containers: [
        { name: 'a', resources: { limits: { cpu: '200m', memory: '256Mi' } } },
        { name: 'b', resources: {} },
      ],
    }
    const v = adaptPod(p as never).view
    expect(v.cpuLimitMillis).toBeNull()
    expect(v.memLimitBytes).toBeNull()
  })

  it('reports null when a pod declares no limits at all', () => {
    const p = podFixture()
    p.spec = { nodeName: 'control-plane', containers: [{ name: 'a' }] }
    const v = adaptPod(p as never).view
    expect(v.cpuLimitMillis).toBeNull()
    expect(v.memLimitBytes).toBeNull()
  })

  it('handles one resource being limited and the other not', () => {
    const p = podFixture()
    p.spec = {
      nodeName: 'control-plane',
      containers: [{ name: 'a', resources: { limits: { memory: '512Mi' } } }],
    }
    const v = adaptPod(p as never).view
    expect(v.cpuLimitMillis).toBeNull()
    expect(v.memLimitBytes).toBe(512 * 1024 ** 2)
  })

  it('ignores init container limits, which do not constrain a running pod', () => {
    const p = podFixture()
    p.spec = {
      nodeName: 'control-plane',
      initContainers: [{ name: 'init', resources: { limits: { cpu: '50m', memory: '64Mi' } } }],
      containers: [{ name: 'a', resources: { limits: { cpu: '100m', memory: '128Mi' } } }],
    }
    const v = adaptPod(p as never).view
    expect(v.cpuLimitMillis).toBe(100)
    expect(v.memLimitBytes).toBe(128 * 1024 ** 2)
  })

  it('flags deletion', () => {
    const p = podFixture()
    p.metadata['deletionTimestamp'] = new Date()
    expect(adaptPod(p as never).deleting).toBe(true)
  })
})
