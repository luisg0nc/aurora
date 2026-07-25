import { describe, expect, it } from 'vitest'
import { connectionTint } from '../src/net/health.js'

describe('connectionTint', () => {
  it('is clear while connected', () => {
    expect(connectionTint(0)).toBe(0)
  })

  it('ramps in over the first seconds', () => {
    expect(connectionTint(2)).toBeGreaterThan(0)
    expect(connectionTint(2)).toBeLessThan(0.85)
  })

  it('holds short of fully gray so the scene stays legible', () => {
    expect(connectionTint(60)).toBeCloseTo(0.85, 6)
  })

  it('is monotonic', () => {
    for (let t = 0; t < 10; t += 0.5) {
      expect(connectionTint(t + 0.5)).toBeGreaterThanOrEqual(connectionTint(t))
    }
  })
})
