import { describe, expect, it } from 'vitest'
import { MAX_DISTANCE, MIN_DISTANCE, applyDrag, clampDistance } from '../src/scene/camera.js'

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
