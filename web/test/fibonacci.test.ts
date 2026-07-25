import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { fibonacciPoint, shellRadius } from '../src/scene/fibonacci.js'

const v = new THREE.Vector3()

describe('fibonacciPoint', () => {
  it('returns unit-length points', () => {
    for (let i = 0; i < 20; i++) {
      expect(fibonacciPoint(i, 20, v).length()).toBeCloseTo(1, 6)
    }
  })

  it('is deterministic', () => {
    const a = fibonacciPoint(3, 20, new THREE.Vector3()).clone()
    const b = fibonacciPoint(3, 20, new THREE.Vector3()).clone()
    expect(a.equals(b)).toBe(true)
  })

  it('spreads points apart', () => {
    const a = fibonacciPoint(0, 8, new THREE.Vector3()).clone()
    const b = fibonacciPoint(1, 8, new THREE.Vector3()).clone()
    expect(a.distanceTo(b)).toBeGreaterThan(0.3)
  })

  it('handles a single point without dividing by zero', () => {
    expect(Number.isFinite(fibonacciPoint(0, 1, v).length())).toBe(true)
  })
})

describe('shellRadius', () => {
  it('grows with pod count but sublinearly', () => {
    expect(shellRadius(1)).toBeCloseTo(0.47, 6)
    expect(shellRadius(16)).toBeCloseTo(0.62, 6)
    expect(shellRadius(64)).toBeCloseTo(0.82, 6)
    expect(shellRadius(64) / shellRadius(16)).toBeLessThan(2)
  })

  it('clears the 0.34 node prism even when empty', () => {
    expect(shellRadius(0)).toBeGreaterThan(0.34)
  })
})
