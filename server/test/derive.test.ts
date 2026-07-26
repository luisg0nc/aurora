import { describe, expect, it } from 'vitest'
import { deriveNode, derivePod } from '../src/model/derive.js'
import type { NodeObservation, PodObservation, SemanticEvent } from '../src/model/types.js'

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
    name: 'worker-1', role: 'worker', ready: true, schedulable: true,
    pressure: [], version: 'v1.34.3', createdAt: '2026-01-01T00:00:00.000Z', ...over,
  },
})

const kinds = (evts: SemanticEvent[]): string[] => evts.map((e) => e.kind)

describe('derivePod', () => {
  it('emits scheduled when a pod first appears on a node', () => {
    expect(derivePod(null, pod({ ready: false, phase: 'Pending' }))).toEqual([
      { kind: 'pod.scheduled', uid: 'u1', node: 'control-plane' },
    ])
  })

  it('emits nothing when a pod appears without a node', () => {
    expect(derivePod(null, pod({ node: null, phase: 'Pending', ready: false }))).toEqual([])
  })

  it('emits scheduled when an unscheduled pod gets a node', () => {
    const before = pod({ node: null, phase: 'Pending', ready: false })
    const after = pod({ node: 'worker-1', phase: 'Pending', ready: false })
    expect(derivePod(before, after)).toEqual([{ kind: 'pod.scheduled', uid: 'u1', node: 'worker-1' }])
  })

  it('emits pulling on the rising edge only', () => {
    const idle = pod({ ready: false })
    const pulling = pod({ ready: false }, { pulling: true })
    expect(kinds(derivePod(idle, pulling))).toEqual(['pod.pulling'])
    expect(kinds(derivePod(pulling, pulling))).toEqual([])
  })

  it('emits ready when the Ready condition flips true', () => {
    expect(kinds(derivePod(pod({ ready: false }), pod({ ready: true })))).toEqual(['pod.ready'])
  })

  it('does not re-emit ready while it stays true', () => {
    expect(derivePod(pod({ ready: true }), pod({ ready: true }))).toEqual([])
  })

  it('emits one restart even when the count jumps', () => {
    expect(derivePod(pod({ restarts: 2 }), pod({ restarts: 5 }))).toEqual([
      { kind: 'pod.restart', uid: 'u1', count: 5 },
    ])
  })

  it('emits crashloop on entry and cleared on exit', () => {
    const healthy = pod()
    const sick = pod({ ready: false }, { crashloop: true })
    expect(kinds(derivePod(healthy, sick))).toEqual(['pod.crashloop'])
    expect(kinds(derivePod(sick, sick))).toEqual([])
    expect(kinds(derivePod(sick, healthy))).toContain('pod.crashloop.cleared')
  })

  it('emits oomkilled when a newer OOM termination appears', () => {
    const before = pod({ restarts: 1 }, { lastOomAt: null })
    const after = pod({ restarts: 2 }, { lastOomAt: '2026-01-01T10:00:00.000Z' })
    expect(kinds(derivePod(before, after))).toEqual(['pod.oomkilled'])
  })

  it('suppresses the restart that accompanies an oomkill', () => {
    const before = pod({ restarts: 1 }, { lastOomAt: null })
    const after = pod({ restarts: 2 }, { lastOomAt: '2026-01-01T10:00:00.000Z' })
    expect(kinds(derivePod(before, after))).not.toContain('pod.restart')
  })

  it('does not re-emit oomkilled for the same termination', () => {
    const oomed = pod({ restarts: 2 }, { lastOomAt: '2026-01-01T10:00:00.000Z' })
    expect(derivePod(oomed, oomed)).toEqual([])
  })

  it('emits terminating when deletionTimestamp appears', () => {
    expect(kinds(derivePod(pod(), pod({}, { deleting: true })))).toEqual(['pod.terminating'])
  })

  it('emits terminating exactly once', () => {
    const dying = pod({}, { deleting: true })
    expect(derivePod(dying, dying)).toEqual([])
  })

  it('emits terminating when the object is deleted outright', () => {
    expect(kinds(derivePod(pod(), null))).toEqual(['pod.terminating'])
  })

  it('emits nothing when a pod that was already terminating disappears', () => {
    expect(derivePod(pod({}, { deleting: true }), null)).toEqual([])
  })
})

describe('deriveNode', () => {
  it('emits joined when a ready node appears', () => {
    expect(deriveNode(null, node())).toEqual([{ kind: 'node.joined', name: 'worker-1' }])
  })

  it('emits nothing when a not-ready node appears', () => {
    expect(deriveNode(null, node({ ready: false }))).toEqual([])
  })

  it('emits notready and recovered on readiness flips', () => {
    expect(kinds(deriveNode(node(), node({ ready: false })))).toEqual(['node.notready'])
    expect(kinds(deriveNode(node({ ready: false }), node()))).toEqual(['node.recovered'])
  })

  it('emits pressure when one rises and cleared when all fall', () => {
    const calm = node()
    const stressed = node({ pressure: ['memory'] })
    expect(deriveNode(calm, stressed)).toEqual([
      { kind: 'node.pressure', name: 'worker-1', kinds: ['memory'] },
    ])
    expect(kinds(deriveNode(stressed, calm))).toEqual(['node.pressure.cleared'])
  })

  it('re-emits pressure when the set of pressures changes', () => {
    const one = node({ pressure: ['memory'] })
    const two = node({ pressure: ['memory', 'disk'] })
    expect(deriveNode(one, two)).toEqual([
      { kind: 'node.pressure', name: 'worker-1', kinds: ['memory', 'disk'] },
    ])
  })

  it('emits cordoned and uncordoned on schedulability flips', () => {
    expect(kinds(deriveNode(node(), node({ schedulable: false })))).toEqual(['node.cordoned'])
    expect(kinds(deriveNode(node({ schedulable: false }), node()))).toEqual(['node.uncordoned'])
  })

  it('emits nothing when a node is deleted', () => {
    expect(deriveNode(node(), null)).toEqual([])
  })
})
