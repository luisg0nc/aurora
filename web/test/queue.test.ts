import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AnimQueue } from '../src/scene/anim/queue.js'
import { easeOutCubic, pulse } from '../src/scene/anim/ease.js'

const ctx = (dt: number) => ({ t: 0, dt, rawDt: dt, ease: (k: number) => k })

let q: AnimQueue

beforeEach(() => {
  q = new AnimQueue()
})

describe('AnimQueue tweens', () => {
  it('runs a tween from 0 to 1', () => {
    const seen: number[] = []
    q.add({ duration: 1, onUpdate: (p) => seen.push(p) })
    q.update(ctx(0.5))
    q.update(ctx(0.5))
    expect(seen[0]).toBeCloseTo(0.5, 6)
    expect(seen.at(-1)).toBe(1)
  })

  it('always delivers a final progress of exactly 1', () => {
    let last = 0
    q.add({ duration: 1, onUpdate: (p) => { last = p } })
    q.update(ctx(10))
    expect(last).toBe(1)
  })

  it('calls onDone once when finished', () => {
    const done = vi.fn()
    q.add({ duration: 0.5, onUpdate: () => {}, onDone: done })
    q.update(ctx(1))
    q.update(ctx(1))
    expect(done).toHaveBeenCalledTimes(1)
  })

  it('drops finished tweens', () => {
    q.add({ duration: 0.5, onUpdate: () => {} })
    expect(q.size).toBe(1)
    q.update(ctx(1))
    expect(q.size).toBe(0)
  })

  it('honours a delay', () => {
    const seen: number[] = []
    q.add({ duration: 1, delay: 1, onUpdate: (p) => seen.push(p) })
    q.update(ctx(0.5))
    expect(seen).toEqual([])
    q.update(ctx(1))
    expect(seen[0]).toBeCloseTo(0.5, 6)
  })

  it('staggers a burst so they do not all start together', () => {
    const started = new Set<number>()
    const tweens = Array.from({ length: 4 }, (_, i) => ({
      duration: 1,
      onUpdate: (p: number) => { if (p > 0) started.add(i) },
    }))
    q.addStaggered(tweens, 100, 1000)
    q.update(ctx(0.01))
    expect(started.size).toBe(1)
    q.update(ctx(1))
    expect(started.size).toBe(4)
  })

  it('compresses the gap when a burst would exceed the cap', () => {
    // 100 tweens at a 100ms gap would run for 10s; the cap must squeeze it
    const tweens = Array.from({ length: 100 }, () => ({ duration: 0.1, onUpdate: () => {} }))
    q.addStaggered(tweens, 100, 500)
    q.update(ctx(0.6))
    q.update(ctx(0.6))
    expect(q.size).toBe(0)
  })
})

describe('AnimQueue conditions', () => {
  it('runs a condition every frame until cleared', () => {
    const fn = vi.fn()
    q.condition('crash:u1', fn)
    q.update(ctx(0.1))
    q.update(ctx(0.1))
    expect(fn).toHaveBeenCalledTimes(2)
    q.clearCondition('crash:u1')
    q.update(ctx(0.1))
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('passes accumulated time to the condition', () => {
    const seen: number[] = []
    q.condition('k', (t) => seen.push(t))
    q.update(ctx(0.25))
    q.update(ctx(0.25))
    expect(seen).toEqual([0.25, 0.5])
  })

  it('replaces a condition registered under the same key', () => {
    const a = vi.fn()
    const b = vi.fn()
    q.condition('k', a)
    q.condition('k', b)
    q.update(ctx(0.1))
    expect(a).not.toHaveBeenCalled()
    expect(b).toHaveBeenCalledTimes(1)
  })

  it('reports whether a condition is active', () => {
    expect(q.hasCondition('k')).toBe(false)
    q.condition('k', () => {})
    expect(q.hasCondition('k')).toBe(true)
  })
})

describe('easing', () => {
  it('easeOutCubic is pinned at both ends', () => {
    expect(easeOutCubic(0)).toBe(0)
    expect(easeOutCubic(1)).toBe(1)
  })

  it('easeOutCubic front-loads', () => {
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5)
  })

  it('pulse rises and returns', () => {
    expect(pulse(0)).toBeCloseTo(0, 6)
    expect(pulse(0.5)).toBeCloseTo(1, 6)
    expect(pulse(1)).toBeCloseTo(0, 6)
  })
})
