import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ClusterState } from '../src/state/cluster.js'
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

let state: ClusterState

beforeEach(() => {
  state = new ClusterState()
})

describe('ClusterState', () => {
  it('loads a snapshot', () => {
    state.apply({ type: 'snapshot', nodes: [node()], pods: [pod()], metrics: EMPTY_METRICS })
    expect(state.nodes.size).toBe(1)
    expect(state.pods.size).toBe(1)
  })

  it('replaces the whole model on a second snapshot', () => {
    state.apply({ type: 'snapshot', nodes: [node()], pods: [pod({ uid: 'a' })], metrics: EMPTY_METRICS })
    state.apply({ type: 'snapshot', nodes: [node()], pods: [pod({ uid: 'b' })], metrics: EMPTY_METRICS })
    expect([...state.pods.keys()]).toEqual(['b'])
  })

  it('reports what a reconnect snapshot changed', () => {
    state.apply({ type: 'snapshot', nodes: [node()], pods: [pod({ uid: 'a' })], metrics: EMPTY_METRICS })
    const seen: unknown[] = []
    state.onChange((c) => seen.push(c))
    state.apply({ type: 'snapshot', nodes: [node()], pods: [pod({ uid: 'b' })], metrics: EMPTY_METRICS })
    expect(seen).toEqual([
      { addedNodes: [], removedNodes: [], addedPods: ['b'], removedPods: ['a'], movedPods: [] },
    ])
  })

  it('applies deltas', () => {
    state.apply({ type: 'snapshot', nodes: [node()], pods: [], metrics: EMPTY_METRICS })
    state.apply({ type: 'delta', nodes: [], pods: [pod({ uid: 'a' })], removedNodes: [], removedPods: [] })
    expect(state.pods.get('a')?.uid).toBe('a')
  })

  it('removes pods on delta', () => {
    state.apply({ type: 'snapshot', nodes: [node()], pods: [pod({ uid: 'a' })], metrics: EMPTY_METRICS })
    state.apply({ type: 'delta', nodes: [], pods: [], removedNodes: [], removedPods: ['a'] })
    expect(state.pods.has('a')).toBe(false)
  })

  it('notices a pod changing node', () => {
    state.apply({ type: 'snapshot', nodes: [node()], pods: [pod({ uid: 'a', node: 'control-plane' })], metrics: EMPTY_METRICS })
    const fn = vi.fn()
    state.onChange(fn)
    state.apply({
      type: 'delta', nodes: [], pods: [pod({ uid: 'a', node: 'worker-1' })], removedNodes: [], removedPods: [],
    })
    expect(fn).toHaveBeenCalledWith(expect.objectContaining({ movedPods: ['a'] }))
  })

  it('stays quiet when a pod changes without moving', () => {
    // a restart is not a structural change; the scene has nothing to reconcile
    state.apply({ type: 'snapshot', nodes: [node()], pods: [pod({ uid: 'a' })], metrics: EMPTY_METRICS })
    const fn = vi.fn()
    state.onChange(fn)
    state.apply({
      type: 'delta', nodes: [], pods: [pod({ uid: 'a', restarts: 3 })], removedNodes: [], removedPods: [],
    })
    expect(fn).not.toHaveBeenCalled()
    expect(state.pods.get('a')?.restarts).toBe(3)
  })

  it('groups pods by node', () => {
    state.apply({
      type: 'snapshot', metrics: EMPTY_METRICS,
      nodes: [node(), node({ name: 'worker-1', role: 'worker' })],
      pods: [pod({ uid: 'a', node: 'control-plane' }), pod({ uid: 'b', node: 'worker-1' }), pod({ uid: 'c', node: 'control-plane' })],
    })
    expect(state.podsOn('control-plane').map((p) => p.uid).sort()).toEqual(['a', 'c'])
    expect(state.podsOn('worker-1')).toHaveLength(1)
  })

  it('stores metrics', () => {
    const metrics = { nodes: { 'control-plane': { cpuMillis: 1, cpuPercent: 2, memBytes: 3, memPercent: 4 } }, pods: {} }
    state.apply({ type: 'metrics', metrics })
    expect(state.metrics.nodes['control-plane']?.cpuPercent).toBe(2)
  })

  it('returns the events an event message carries', () => {
    const events = state.apply({ type: 'event', events: [{ kind: 'pod.ready', uid: 'a' }] })
    expect(events).toEqual([{ kind: 'pod.ready', uid: 'a' }])
  })

  it('returns no events for model messages', () => {
    expect(state.apply({ type: 'metrics', metrics: EMPTY_METRICS })).toEqual([])
  })

  it('ignores unknown message types', () => {
    expect(() => state.apply({ type: 'future' } as never)).not.toThrow()
  })
})
