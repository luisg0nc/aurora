import { describe, expect, it } from 'vitest'
import { parseCpu, parseMemory } from '../src/k8s/metrics.js'

describe('parseCpu', () => {
  it('reads nanocores', () => {
    expect(parseCpu('522000000n')).toBe(522)
  })
  it('reads microcores', () => {
    expect(parseCpu('1500u')).toBe(2)
  })
  it('reads millicores', () => {
    expect(parseCpu('643m')).toBe(643)
  })
  it('reads whole cores', () => {
    expect(parseCpu('2')).toBe(2000)
  })
  it('returns zero for junk', () => {
    expect(parseCpu('')).toBe(0)
  })
})

describe('parseMemory', () => {
  it('reads Ki', () => {
    expect(parseMemory('2504704Ki')).toBe(2504704 * 1024)
  })
  it('reads Mi', () => {
    expect(parseMemory('2446Mi')).toBe(2446 * 1024 * 1024)
  })
  it('reads Gi', () => {
    expect(parseMemory('9Gi')).toBe(9 * 1024 ** 3)
  })
  it('reads decimal suffixes', () => {
    expect(parseMemory('1M')).toBe(1_000_000)
  })
  it('reads plain bytes', () => {
    expect(parseMemory('4096')).toBe(4096)
  })
  it('returns zero for junk', () => {
    expect(parseMemory('')).toBe(0)
  })
})
