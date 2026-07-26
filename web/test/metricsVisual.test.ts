import { describe, expect, it } from 'vitest'
import {
  nodeBreathFromCpu,
  nodeFillFromMemory,
  podScaleFromMemory,
  podHeat,
  podPulseFromHeat,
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

const unbounded = { cpuLimitMillis: null, memLimitBytes: null }

describe('podHeat', () => {
  it('is the share of its memory limit', () => {
    expect(podHeat({ cpuMillis: 0, memBytes: 128 * MI }, { cpuLimitMillis: null, memLimitBytes: 256 * MI }))
      .toBeCloseTo(0.5, 6)
  })

  it('is the share of its cpu limit', () => {
    expect(podHeat({ cpuMillis: 150, memBytes: 0 }, { cpuLimitMillis: 200, memLimitBytes: null }))
      .toBeCloseTo(0.75, 6)
  })

  it('takes whichever resource is closer to its ceiling', () => {
    const heat = podHeat(
      { cpuMillis: 180, memBytes: 64 * MI },
      { cpuLimitMillis: 200, memLimitBytes: 1024 * MI },
    )
    expect(heat).toBeCloseTo(0.9, 6)
  })

  it('ranks a tightly limited pod above a bigger comfortable one', () => {
    const tight = podHeat({ cpuMillis: 0, memBytes: 180 * MI }, { cpuLimitMillis: null, memLimitBytes: 256 * MI })
    const roomy = podHeat({ cpuMillis: 0, memBytes: 860 * MI }, { cpuLimitMillis: null, memLimitBytes: 2048 * MI })
    expect(tight).toBeGreaterThan(roomy)
  })

  it('clamps a pod over its limit rather than exceeding one', () => {
    expect(podHeat({ cpuMillis: 0, memBytes: 900 * MI }, { cpuLimitMillis: null, memLimitBytes: 256 * MI })).toBe(1)
  })

  it('falls back to absolute size when nothing is bounded', () => {
    const small = podHeat({ cpuMillis: 0, memBytes: 4 * MI }, unbounded)
    const large = podHeat({ cpuMillis: 0, memBytes: 900 * MI }, unbounded)
    expect(small).toBe(0)
    expect(large).toBeGreaterThan(0.9)
  })

  it('treats a zero limit as no limit rather than dividing by zero', () => {
    const h = podHeat({ cpuMillis: 5, memBytes: 4 * MI }, { cpuLimitMillis: 0, memLimitBytes: 0 })
    expect(Number.isFinite(h)).toBe(true)
    expect(h).toBe(0)
  })

  it('is zero for an idle bounded pod', () => {
    expect(podHeat({ cpuMillis: 0, memBytes: 0 }, { cpuLimitMillis: 200, memLimitBytes: 256 * MI })).toBe(0)
  })
})

describe('podPulseFromHeat', () => {
  it('does not pulse at rest', () => {
    expect(podPulseFromHeat(0)).toBe(0)
  })
  it('reaches about two beats a second when saturated', () => {
    expect(podPulseFromHeat(1)).toBeCloseTo(2, 6)
  })
  it('clamps beyond the ends', () => {
    expect(podPulseFromHeat(4)).toBeCloseTo(2, 6)
    expect(podPulseFromHeat(-1)).toBe(0)
  })
})
