import { describe, expect, it } from 'vitest'
import { formatAge, formatBytes, formatCpu } from '../src/ui/format.js'

const NOW = Date.parse('2026-07-25T12:00:00.000Z')

describe('formatAge', () => {
  it('reports seconds under a minute', () => {
    expect(formatAge('2026-07-25T11:59:30.000Z', NOW)).toBe('30s')
  })
  it('reports minutes under an hour', () => {
    expect(formatAge('2026-07-25T11:20:00.000Z', NOW)).toBe('40m')
  })
  it('reports hours under a day', () => {
    expect(formatAge('2026-07-25T02:00:00.000Z', NOW)).toBe('10h')
  })
  it('reports days beyond that', () => {
    expect(formatAge('2026-01-14T12:00:00.000Z', NOW)).toBe('192d')
  })
  it('never reports a negative age', () => {
    expect(formatAge('2026-07-25T12:00:30.000Z', NOW)).toBe('0s')
  })
})

describe('formatBytes', () => {
  it('uses Mi below a gigabyte', () => {
    expect(formatBytes(512 * 1024 ** 2)).toBe('512Mi')
  })
  it('uses Gi above it', () => {
    expect(formatBytes(Math.round(5.62 * 1024 ** 3))).toBe('5.6Gi')
  })
  it('handles zero', () => {
    expect(formatBytes(0)).toBe('0Mi')
  })
})

describe('formatCpu', () => {
  it('uses millicores below a core', () => {
    expect(formatCpu(522)).toBe('522m')
  })
  it('uses cores above it', () => {
    expect(formatCpu(1034)).toBe('1.03')
  })
  it('handles zero', () => {
    expect(formatCpu(0)).toBe('0m')
  })
})
