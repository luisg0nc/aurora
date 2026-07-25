import { describe, expect, it } from 'vitest'
import {
  CONTENT_RADIUS,
  MAX_DISTANCE,
  MIN_DISTANCE,
  PAN_LIMIT,
  applyDrag,
  clampDistance,
  clampPan,
  dollyBy,
  fitDistance,
  midpoint,
  pinchGap,
} from '../src/scene/cameraMath.js'

const base = () => ({ theta: 0, phi: Math.PI / 2, distance: 9 })

describe('clampDistance', () => {
  it('keeps the camera out of the core', () => {
    expect(clampDistance(0.1)).toBe(MIN_DISTANCE)
  })
  it('keeps the cluster from vanishing', () => {
    expect(clampDistance(1000)).toBe(MAX_DISTANCE)
  })
  it('leaves sane values alone', () => {
    expect(clampDistance(9)).toBe(9)
  })
})

describe('applyDrag', () => {
  it('turns horizontal drag into azimuth', () => {
    expect(applyDrag(base(), 100, 0).theta).not.toBe(0)
  })

  it('turns vertical drag into elevation', () => {
    expect(applyDrag(base(), 0, 100).phi).not.toBeCloseTo(Math.PI / 2, 6)
  })

  it('never lets phi reach the poles', () => {
    expect(applyDrag(base(), 0, -100000).phi).toBeGreaterThan(0)
    expect(applyDrag(base(), 0, 100000).phi).toBeLessThan(Math.PI)
  })

  it('leaves distance untouched', () => {
    expect(applyDrag(base(), 50, 50).distance).toBe(9)
  })

  it('does not mutate its input', () => {
    const s = base()
    applyDrag(s, 100, 100)
    expect(s).toEqual({ theta: 0, phi: Math.PI / 2, distance: 9 })
  })
})

describe('dollyBy', () => {
  it('scales the distance', () => {
    expect(dollyBy(10, 0.5)).toBe(5)
  })
  it('clamps at both ends', () => {
    expect(dollyBy(10, 0.001)).toBe(MIN_DISTANCE)
    expect(dollyBy(10, 1000)).toBe(MAX_DISTANCE)
  })
  it('is the identity at ratio 1', () => {
    expect(dollyBy(9, 1)).toBe(9)
  })
})

describe('pinch helpers', () => {
  it('measures the gap between two touches', () => {
    expect(pinchGap({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5)
  })
  it('finds the midpoint', () => {
    expect(midpoint({ x: 0, y: 0 }, { x: 10, y: 20 })).toEqual({ x: 5, y: 10 })
  })
  it('reports a zero gap for coincident touches', () => {
    expect(pinchGap({ x: 7, y: 7 }, { x: 7, y: 7 })).toBe(0)
  })
})

describe('fitDistance', () => {
  it('fits the content on a wide desktop viewport', () => {
    const d = fitDistance(16 / 9, 46)
    expect(d).toBeGreaterThan(6)
    expect(d).toBeLessThan(10)
  })

  it('pulls much further back on a portrait phone', () => {
    const phone = fitDistance(390 / 844, 46)
    const desktop = fitDistance(16 / 9, 46)
    expect(phone).toBeGreaterThan(desktop * 1.8)
  })

  it('is bounded by the horizontal field of view when narrow', () => {
    // at aspect 1 the two constraints meet; below it, width binds
    expect(fitDistance(0.9, 46)).toBeGreaterThan(fitDistance(1.0, 46))
    expect(fitDistance(1.4, 46)).toBe(fitDistance(1.0, 46))
  })

  it('actually fits the content radius horizontally', () => {
    const aspect = 0.5
    const d = fitDistance(aspect, 46)
    const halfWidth = Math.tan((46 * Math.PI) / 360) * aspect * d
    expect(halfWidth).toBeGreaterThanOrEqual(CONTENT_RADIUS - 1e-6)
  })

  it('never returns a nonsense distance for a degenerate aspect', () => {
    expect(Number.isFinite(fitDistance(0, 46))).toBe(true)
    expect(fitDistance(0, 46)).toBe(MAX_DISTANCE)
  })
})

describe('clampPan', () => {
  it('leaves a nearby target alone', () => {
    expect(clampPan(1, 2, 3)).toEqual({ x: 1, y: 2, z: 3 })
  })

  it('reins in a target that ran away', () => {
    const p = clampPan(1000, 0, 0)
    expect(p.x).toBeCloseTo(PAN_LIMIT, 6)
  })

  it('preserves direction while clamping', () => {
    const p = clampPan(300, 400, 0)
    expect(Math.hypot(p.x, p.y, p.z)).toBeCloseTo(PAN_LIMIT, 6)
    expect(p.y / p.x).toBeCloseTo(4 / 3, 6)
  })

  it('handles the origin without dividing by zero', () => {
    expect(clampPan(0, 0, 0)).toEqual({ x: 0, y: 0, z: 0 })
  })
})
