import { describe, expect, it } from 'vitest'
import { HUES, hueFor } from '../../shared/palette.js'

describe('hueFor', () => {
  it('is stable across calls', () => {
    expect(hueFor('kube-system')).toBe(hueFor('kube-system'))
  })

  it('always returns a palette hue', () => {
    for (const ns of ['default', 'flux-system', 'longhorn-system', 'media', 'cert-manager']) {
      expect(HUES).toContain(hueFor(ns))
    }
  })

  it('separates common namespaces', () => {
    const hues = new Set(['kube-system', 'media', 'cert-manager', 'monitoring'].map(hueFor))
    expect(hues.size).toBeGreaterThan(1)
  })
})
