import { describe, expect, it } from 'vitest'
import { MigrationTracker } from '../src/model/migration.js'
import type { PodView } from '../../shared/protocol.js'

const view = (over: Partial<PodView> = {}): PodView => ({
  uid: 'u1', name: 'p', namespace: 'default', node: 'control-plane', phase: 'Running',
  ready: true, containersReady: [1, 1], restarts: 0, ownerKey: 'rs1',
    cpuLimitMillis: null, memLimitBytes: null,
  createdAt: '2026-01-01T00:00:00.000Z', ...over,
})

describe('MigrationTracker', () => {
  it('matches a replacement pod on a different node', () => {
    const t = new MigrationTracker()
    t.noteTermination(view({ uid: 'old', node: 'worker-1' }), 1000)
    expect(t.matchSchedule(view({ uid: 'new', node: 'control-plane' }), 2000)).toEqual({ uid: 'old', node: 'worker-1' })
  })

  it('does not match a replacement on the same node', () => {
    const t = new MigrationTracker()
    t.noteTermination(view({ uid: 'old', node: 'worker-1' }), 1000)
    expect(t.matchSchedule(view({ uid: 'new', node: 'worker-1' }), 2000)).toBeNull()
  })

  it('does not match a different owner', () => {
    const t = new MigrationTracker()
    t.noteTermination(view({ uid: 'old', node: 'worker-1', ownerKey: 'rs1' }), 1000)
    expect(t.matchSchedule(view({ uid: 'new', node: 'control-plane', ownerKey: 'rs2' }), 2000)).toBeNull()
  })

  it('does not match ownerless pods', () => {
    const t = new MigrationTracker()
    t.noteTermination(view({ uid: 'old', node: 'worker-1', ownerKey: null }), 1000)
    expect(t.matchSchedule(view({ uid: 'new', node: 'control-plane', ownerKey: null }), 2000)).toBeNull()
  })

  it('expires the window', () => {
    const t = new MigrationTracker(30_000)
    t.noteTermination(view({ uid: 'old', node: 'worker-1' }), 1000)
    expect(t.matchSchedule(view({ uid: 'new', node: 'control-plane' }), 40_000)).toBeNull()
  })

  it('consumes a match so it cannot pair twice', () => {
    const t = new MigrationTracker()
    t.noteTermination(view({ uid: 'old', node: 'worker-1' }), 1000)
    expect(t.matchSchedule(view({ uid: 'a', node: 'control-plane' }), 2000)).toEqual({ uid: 'old', node: 'worker-1' })
    expect(t.matchSchedule(view({ uid: 'b', node: 'control-plane' }), 2000)).toBeNull()
  })

  it('never matches a pod against itself', () => {
    const t = new MigrationTracker()
    t.noteTermination(view({ uid: 'same', node: 'worker-1' }), 1000)
    expect(t.matchSchedule(view({ uid: 'same', node: 'control-plane' }), 2000)).toBeNull()
  })

  it('drops expired entries on prune', () => {
    const t = new MigrationTracker(30_000)
    t.noteTermination(view({ uid: 'old', node: 'worker-1' }), 1000)
    t.prune(100_000)
    expect(t.matchSchedule(view({ uid: 'new', node: 'control-plane' }), 100_001)).toBeNull()
  })
})
