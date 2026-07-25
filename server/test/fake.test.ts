import { describe, expect, it, vi } from 'vitest'
import { FakeCluster } from '../src/k8s/fake.js'
import { ClusterStore } from '../src/model/store.js'
import type { SourceSink } from '../src/model/types.js'
import type { SemanticEvent } from '../../shared/protocol.js'

const sink = (): SourceSink & { calls: string[] } => {
  const calls: string[] = []
  return {
    calls,
    upsertNode: () => calls.push('upsertNode'),
    removeNode: () => calls.push('removeNode'),
    upsertPod: () => calls.push('upsertPod'),
    removePod: () => calls.push('removePod'),
    heartbeat: () => calls.push('heartbeat'),
    synced: () => calls.push('synced'),
    metrics: () => calls.push('metrics'),
  }
}

const drive = async (seed: number, ticks = 400): Promise<SemanticEvent[]> => {
  const events: SemanticEvent[] = []
  const store = new ClusterStore({
    onDelta: () => {},
    onEvents: (e) => events.push(...e),
    onMetrics: () => {},
  })
  const fake = new FakeCluster({ seed, tickMs: 0 })
  await fake.start(store)
  for (let i = 0; i < ticks; i++) {
    fake.tick()
    store.flush(i * 100)
  }
  await fake.stop()
  return events
}

describe('FakeCluster', () => {
  it('seeds four nodes and marks itself synced before any churn', async () => {
    const s = sink()
    const fake = new FakeCluster({ seed: 1, tickMs: 0 })
    await fake.start(s)
    const syncedAt = s.calls.indexOf('synced')
    expect(syncedAt).toBeGreaterThan(0)
    expect(s.calls.slice(0, syncedAt).filter((c) => c === 'upsertNode')).toHaveLength(4)
    await fake.stop()
  })

  it('produces exactly one control plane', async () => {
    const roles: string[] = []
    const fake = new FakeCluster({ seed: 1, tickMs: 0 })
    await fake.start({ ...sink(), upsertNode: (n) => roles.push(n.view.role) })
    expect(roles.filter((r) => r === 'control-plane')).toHaveLength(1)
    await fake.stop()
  })

  it('is deterministic for a given seed', async () => {
    const a = (await drive(42)).map((e) => e.kind)
    const b = (await drive(42)).map((e) => e.kind)
    expect(a).toEqual(b)
    expect(a.length).toBeGreaterThan(50)
  })

  it('exercises every animated event kind within 400 ticks', async () => {
    const seen = new Set((await drive(7)).map((e) => e.kind))
    for (const kind of [
      'pod.scheduled', 'pod.pulling', 'pod.ready', 'pod.restart', 'pod.crashloop',
      'pod.oomkilled', 'pod.terminating', 'pod.migrated',
      'node.notready', 'node.recovered', 'node.pressure', 'node.cordoned', 'node.heartbeat',
    ]) {
      expect(seen, `missing ${kind}`).toContain(kind)
    }
  })

  it('publishes metrics on start', async () => {
    const fn = vi.fn()
    const fake = new FakeCluster({ seed: 1, tickMs: 0 })
    await fake.start({ ...sink(), metrics: fn })
    expect(fn).toHaveBeenCalled()
    await fake.stop()
  })
})
