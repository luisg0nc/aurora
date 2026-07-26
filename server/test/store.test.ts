import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ClusterStore, type StoreListener } from '../src/model/store.js'
import type { NodeObservation, PodObservation } from '../src/model/types.js'

const pod = (
  over: Partial<PodObservation['view']> = {},
  obs: Partial<Omit<PodObservation, 'view'>> = {},
): PodObservation => ({
  view: {
    uid: 'u1', name: 'p', namespace: 'default', node: 'control-plane', phase: 'Running',
    ready: true, containersReady: [1, 1], restarts: 0, ownerKey: 'rs1',
    cpuLimitMillis: null, memLimitBytes: null,
    createdAt: '2026-01-01T00:00:00.000Z', ...over,
  },
  deleting: false, pulling: false, crashloop: false, lastOomAt: null, ...obs,
})

const node = (over: Partial<NodeObservation['view']> = {}): NodeObservation => ({
  view: {
    name: 'control-plane', role: 'control-plane', ready: true, schedulable: true,
    pressure: [], version: 'v1.34.3', createdAt: '2026-01-01T00:00:00.000Z', ...over,
  },
})

let listener: StoreListener
let store: ClusterStore

beforeEach(() => {
  listener = { onDelta: vi.fn(), onEvents: vi.fn(), onMetrics: vi.fn() }
  store = new ClusterStore(listener)
})

describe('ClusterStore before sync', () => {
  it('emits no events for the initial list', () => {
    store.upsertNode(node())
    store.upsertPod(pod())
    store.flush(1000)
    expect(listener.onEvents).not.toHaveBeenCalled()
  })

  it('swallows heartbeats from the initial lease list', () => {
    store.upsertNode(node())
    store.heartbeat('control-plane')
    store.flush(1000)
    expect(listener.onEvents).not.toHaveBeenCalled()
  })

  it('still puts initial objects in the snapshot', () => {
    store.upsertNode(node())
    store.upsertPod(pod())
    store.synced()
    const snap = store.snapshot()
    expect(snap.nodes).toHaveLength(1)
    expect(snap.pods).toHaveLength(1)
    expect(snap.type).toBe('snapshot')
  })
})

describe('ClusterStore after sync', () => {
  beforeEach(() => {
    store.upsertNode(node())
    store.synced()
    store.flush(1000)
    vi.clearAllMocks()
  })

  it('emits events for later changes', () => {
    store.upsertPod(pod({ ready: false, phase: 'Pending' }))
    store.flush(2000)
    expect(listener.onEvents).toHaveBeenCalledWith([
      { kind: 'pod.scheduled', uid: 'u1', node: 'control-plane' },
    ])
  })

  it('batches upserts into one delta', () => {
    store.upsertPod(pod({ uid: 'a' }))
    store.upsertPod(pod({ uid: 'b' }))
    store.flush(2000)
    expect(listener.onDelta).toHaveBeenCalledTimes(1)
    const delta = vi.mocked(listener.onDelta).mock.calls[0]![0]
    expect(delta.pods.map((p) => p.uid).sort()).toEqual(['a', 'b'])
  })

  it('coalesces repeated upserts of the same pod', () => {
    store.upsertPod(pod({ uid: 'a', restarts: 1 }))
    store.upsertPod(pod({ uid: 'a', restarts: 2 }))
    store.flush(2000)
    const delta = vi.mocked(listener.onDelta).mock.calls[0]![0]
    expect(delta.pods).toHaveLength(1)
    expect(delta.pods[0]!.restarts).toBe(2)
  })

  it('reports removals', () => {
    store.upsertPod(pod({ uid: 'a' }))
    store.flush(2000)
    vi.clearAllMocks()
    store.removePod('a')
    store.flush(3000)
    const delta = vi.mocked(listener.onDelta).mock.calls[0]![0]
    expect(delta.removedPods).toEqual(['a'])
  })

  it('does not flush an empty batch', () => {
    store.flush(2000)
    expect(listener.onDelta).not.toHaveBeenCalled()
    expect(listener.onEvents).not.toHaveBeenCalled()
  })

  it('drops a removed pod from the snapshot', () => {
    store.upsertPod(pod({ uid: 'a' }))
    store.removePod('a')
    store.flush(2000)
    expect(store.snapshot().pods).toHaveLength(0)
  })

  it('turns a cross-node replacement into a single migrated event', () => {
    store.upsertNode({ view: { ...node().view, name: 'worker-1', role: 'worker' } })
    store.upsertPod(pod({ uid: 'old', node: 'worker-1' }))
    store.flush(2000)
    vi.clearAllMocks()

    store.removePod('old')
    store.upsertPod(pod({ uid: 'new', node: 'control-plane', ready: false, phase: 'Pending' }))
    store.flush(3000)

    const events = vi.mocked(listener.onEvents).mock.calls.flatMap((c) => c[0])
    expect(events).toEqual([{ kind: 'pod.migrated', uid: 'new', from: 'worker-1', to: 'control-plane' }])
  })

  it('leaves an unmatched termination as a plain terminating event', () => {
    store.upsertPod(pod({ uid: 'old', ownerKey: null }))
    store.flush(2000)
    vi.clearAllMocks()
    store.removePod('old')
    store.flush(3000)
    const events = vi.mocked(listener.onEvents).mock.calls.flatMap((c) => c[0])
    expect(events).toEqual([{ kind: 'pod.terminating', uid: 'old' }])
  })

  it('emits a heartbeat for a known node', () => {
    store.heartbeat('control-plane')
    store.flush(2000)
    expect(vi.mocked(listener.onEvents).mock.calls.flatMap((c) => c[0])).toEqual([
      { kind: 'node.heartbeat', name: 'control-plane' },
    ])
  })

  it('ignores a heartbeat for a node it does not know', () => {
    store.heartbeat('ghost')
    store.flush(2000)
    expect(listener.onEvents).not.toHaveBeenCalled()
  })

  it('forwards metrics immediately and includes them in the snapshot', () => {
    const metrics = {
      nodes: { 'control-plane': { cpuMillis: 640, cpuPercent: 16, memBytes: 5_788_237_824, memPercent: 70 } },
      pods: {},
    }
    store.metrics(metrics)
    expect(listener.onMetrics).toHaveBeenCalledWith(metrics)
    expect(store.snapshot().metrics).toEqual(metrics)
  })
})
