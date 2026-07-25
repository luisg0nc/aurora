import { describe, expect, it } from 'vitest'
import {
  nodeBreathFromCpu,
  nodeFillFromMemory,
  podScaleFromMemory,
  podSpinFromCpu,
  shareOfAllocatable,
} from '../src/scene/metricsVisual.js'

const MI = 1024 ** 2
const GI = 1024 ** 3

describe('podScaleFromMemory', () => {
  it('gives idle pods the floor size', () => {
    expect(podScaleFromMemory(0)).toBeCloseTo(0.72, 6)
    expect(podScaleFromMemory(2 * MI)).toBeCloseTo(0.72, 6)
  })

  it('grows with memory', () => {
    expect(podScaleFromMemory(256 * MI)).toBeGreaterThan(podScaleFromMemory(32 * MI))
  })

  it('caps so one fat pod cannot swallow the shell', () => {
    expect(podScaleFromMemory(64 * GI)).toBeCloseTo(1.6, 6)
  })

  it('is log-scaled, so a 10x jump low down shows as much as high up', () => {
    const low = podScaleFromMemory(80 * MI) - podScaleFromMemory(8 * MI)
    const high = podScaleFromMemory(800 * MI) - podScaleFromMemory(80 * MI)
    expect(Math.abs(low - high)).toBeLessThan(0.12)
  })

  it('survives nonsense input', () => {
    expect(podScaleFromMemory(-5)).toBeCloseTo(0.72, 6)
    expect(podScaleFromMemory(Number.NaN)).toBeCloseTo(0.72, 6)
    expect(Number.isFinite(podScaleFromMemory(Number.POSITIVE_INFINITY))).toBe(true)
  })
})

describe('podSpinFromCpu', () => {
  it('gives idle pods the floor rate but never stops them dead', () => {
    expect(podSpinFromCpu(0)).toBeCloseTo(0.45, 6)
    expect(podSpinFromCpu(0)).toBeGreaterThan(0)
  })

  it('speeds up with CPU', () => {
    expect(podSpinFromCpu(200)).toBeGreaterThan(podSpinFromCpu(20))
  })

  it('caps at the top so a hot pod does not strobe', () => {
    expect(podSpinFromCpu(8000)).toBeCloseTo(3.2, 6)
  })

  it('survives nonsense input', () => {
    expect(podSpinFromCpu(-1)).toBeCloseTo(0.45, 6)
    expect(podSpinFromCpu(Number.NaN)).toBeCloseTo(0.45, 6)
  })
})

describe('nodeFillFromMemory', () => {
  it('maps a percentage to a fraction', () => {
    expect(nodeFillFromMemory(0)).toBe(0)
    expect(nodeFillFromMemory(65)).toBeCloseTo(0.65, 6)
    expect(nodeFillFromMemory(100)).toBe(1)
  })

  it('clamps beyond the ends', () => {
    expect(nodeFillFromMemory(-10)).toBe(0)
    expect(nodeFillFromMemory(140)).toBe(1)
  })
})

describe('shareOfAllocatable', () => {
  it('turns a percentage into a bounded fraction', () => {
    expect(shareOfAllocatable(0)).toBe(0)
    expect(shareOfAllocatable(43)).toBeCloseTo(0.43, 6)
    expect(shareOfAllocatable(100)).toBe(1)
    expect(shareOfAllocatable(150)).toBe(1)
    expect(shareOfAllocatable(-3)).toBe(0)
  })
})

describe('nodeBreathFromCpu', () => {
  it('idles slowly and saturates fast', () => {
    expect(nodeBreathFromCpu(0)).toBeCloseTo(0.3, 6)
    expect(nodeBreathFromCpu(100)).toBeCloseTo(1.2, 6)
  })

  it('is monotonic', () => {
    expect(nodeBreathFromCpu(70)).toBeGreaterThan(nodeBreathFromCpu(30))
  })

  it('clamps beyond the ends', () => {
    expect(nodeBreathFromCpu(-20)).toBeCloseTo(0.3, 6)
    expect(nodeBreathFromCpu(400)).toBeCloseTo(1.2, 6)
  })
})
