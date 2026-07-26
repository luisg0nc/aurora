import { describe, expect, it } from 'vitest'
import { HUES, NAMESPACE_SWATCHES, dim } from '../../shared/palette.js'
import { NamespacePalette } from '../src/state/namespacePalette.js'

describe('dim', () => {
  it('darkens a colour without shifting its hue', () => {
    const out = dim(0x35c5de, 0.6)
    expect((out >> 16) & 0xff).toBe(Math.round(0x35 * 0.6))
    expect((out >> 8) & 0xff).toBe(Math.round(0xc5 * 0.6))
    expect(out & 0xff).toBe(Math.round(0xde * 0.6))
  })

  it('is the identity at factor 1', () => {
    expect(dim(0xff4b3a, 1)).toBe(0xff4b3a)
  })
})

describe('NAMESPACE_SWATCHES', () => {
  it('offers sixteen swatches', () => {
    expect(NAMESPACE_SWATCHES).toHaveLength(16)
  })

  it('starts with the eight taxonomy hues unchanged', () => {
    expect(NAMESPACE_SWATCHES.slice(0, 8)).toEqual([...HUES])
  })

  it('has no duplicates', () => {
    expect(new Set(NAMESPACE_SWATCHES).size).toBe(16)
  })

  it('keeps every swatch visible on the charcoal background', () => {
    for (const c of NAMESPACE_SWATCHES) {
      const lum = ((c >> 16) & 0xff) * 0.3 + ((c >> 8) & 0xff) * 0.6 + (c & 0xff) * 0.1
      expect(lum).toBeGreaterThan(60)
    }
  })
})

describe('NamespacePalette', () => {
  it('gives every namespace a swatch from the palette', () => {
    const p = new NamespacePalette()
    p.sync(['media', 'monitoring'])
    expect(NAMESPACE_SWATCHES).toContain(p.colorOf('media'))
  })

  it('is stable: a namespace keeps its colour across syncs', () => {
    const p = new NamespacePalette()
    p.sync(['media'])
    const first = p.colorOf('media')
    p.sync(['media', 'monitoring', 'kube-system', 'flux-system'])
    expect(p.colorOf('media')).toBe(first)
  })

  it('gives distinct colours to sixteen namespaces', () => {
    const p = new NamespacePalette()
    const names = Array.from({ length: 16 }, (_, i) => `ns-${i}`)
    p.sync(names)
    expect(new Set(names.map((n) => p.colorOf(n))).size).toBe(16)
  })

  it('reuses slots beyond sixteen rather than failing', () => {
    const p = new NamespacePalette()
    const names = Array.from({ length: 20 }, (_, i) => `ns-${i}`)
    p.sync(names)
    for (const n of names) expect(NAMESPACE_SWATCHES).toContain(p.colorOf(n))
    expect(p.known()).toHaveLength(20)
  })

  it('assigns on demand for a namespace never synced', () => {
    const p = new NamespacePalette()
    expect(NAMESPACE_SWATCHES).toContain(p.colorOf('surprise'))
  })

  it('is deterministic for the same insertion order', () => {
    const names = ['media', 'monitoring', 'kube-system', 'longhorn-system']
    const a = new NamespacePalette()
    const b = new NamespacePalette()
    a.sync(names)
    b.sync(names)
    expect(names.map((n) => a.colorOf(n))).toEqual(names.map((n) => b.colorOf(n)))
  })

  it('gives a realistic fifteen-namespace cluster distinct colours', () => {
    const p = new NamespacePalette()
    const real = [
      'longhorn-system', 'monitoring', 'kube-system', 'media', 'metallb-system',
      'flux-system', 'argocd', 'staging', 'default', 'cert-manager',
      'postgres', 'redis', 'observability', 'harbor', 'ingress-nginx',
    ]
    p.sync(real)
    expect(new Set(real.map((n) => p.colorOf(n))).size).toBe(15)
  })

  it('reports what it has assigned', () => {
    const p = new NamespacePalette()
    p.sync(['b', 'a'])
    expect(p.known().sort()).toEqual(['a', 'b'])
  })
})
