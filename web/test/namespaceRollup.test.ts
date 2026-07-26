import { describe, expect, it } from 'vitest'
import { ClusterState } from '../src/state/cluster.js'
import { clusterTotals, rollupNamespaces } from '../src/state/namespaceRollup.js'
import { EMPTY_METRICS, type NodeView, type PodView } from '../../shared/protocol.js'

const node = (over: Partial<NodeView> = {}): NodeView => ({
  name: 'control-plane', role: 'control-plane', ready: true, schedulable: true,
  pressure: [], version: 'v1', createdAt: '2026-01-01T00:00:00.000Z', ...over,
})

const pod = (over: Partial<PodView> = {}): PodView => ({
  uid: 'u1', name: 'p', namespace: 'default', node: 'control-plane', phase: 'Running',
  ready: true, containersReady: [1, 1], restarts: 0, ownerKey: null,
  cpuLimitMillis: null, memLimitBytes: null,
  createdAt: '2026-01-01T00:00:00.000Z', ...over,
})

const loaded = (): ClusterState => {
  const s = new ClusterState()
  s.apply({
    type: 'snapshot',
    nodes: [node(), node({ name: 'worker-1', role: 'worker' })],
    pods: [
      pod({ uid: 'a', namespace: 'media' }),
      pod({ uid: 'b', namespace: 'media' }),
      pod({ uid: 'c', namespace: 'media' }),
      pod({ uid: 'd', namespace: 'monitoring' }),
      pod({ uid: 'e', namespace: 'kube-system' }),
    ],
    metrics: {
      nodes: {
        'control-plane': { cpuMillis: 600, cpuPercent: 20, memBytes: 4e9, memPercent: 70 },
        'worker-1': { cpuMillis: 300, cpuPercent: 10, memBytes: 2e9, memPercent: 50 },
      },
      pods: {
        a: { cpuMillis: 10, memBytes: 100 },
        b: { cpuMillis: 5, memBytes: 50 },
        d: { cpuMillis: 90, memBytes: 900 },
      },
    },
  })
  return s
}

describe('rollupNamespaces', () => {
  it('counts pods per namespace', () => {
    const rows = rollupNamespaces(loaded())
    expect(rows.find((r) => r.name === 'media')?.pods).toBe(3)
    expect(rows.find((r) => r.name === 'monitoring')?.pods).toBe(1)
  })

  it('sorts by pod count descending', () => {
    expect(rollupNamespaces(loaded())[0]!.name).toBe('media')
  })

  it('breaks ties by name so the order never flickers', () => {
    const rows = rollupNamespaces(loaded())
    const ones = rows.filter((r) => r.pods === 1).map((r) => r.name)
    expect(ones).toEqual([...ones].sort())
  })

  it('sums the metrics it has', () => {
    const media = rollupNamespaces(loaded()).find((r) => r.name === 'media')!
    expect(media.cpuMillis).toBe(15)
    expect(media.memBytes).toBe(150)
  })

  it('treats a pod with no metrics as zero rather than dropping it', () => {
    const rows = rollupNamespaces(loaded())
    expect(rows.find((r) => r.name === 'kube-system')).toEqual({
      name: 'kube-system', pods: 1, cpuMillis: 0, memBytes: 0,
    })
  })

  it('returns nothing for an empty cluster', () => {
    expect(rollupNamespaces(new ClusterState())).toEqual([])
  })
})

describe('clusterTotals', () => {
  it('counts nodes and pods', () => {
    const t = clusterTotals(loaded())
    expect(t.nodes).toBe(2)
    expect(t.pods).toBe(5)
  })

  it('averages node percentages', () => {
    const t = clusterTotals(loaded())
    expect(t.cpuPercent).toBe(15)
    expect(t.memPercent).toBe(60)
  })

  it('reports zeroes rather than NaN with no metrics', () => {
    const s = new ClusterState()
    s.apply({ type: 'snapshot', nodes: [node()], pods: [], metrics: EMPTY_METRICS })
    expect(clusterTotals(s)).toEqual({ nodes: 1, pods: 0, cpuPercent: 0, memPercent: 0 })
  })
})
