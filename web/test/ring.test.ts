import { describe, expect, it } from 'vitest'
import { ringSlots } from '../src/scene/ringSlots.js'

describe('ringSlots', () => {
  it('spaces slots evenly around the circle', () => {
    const slots = ringSlots(4)
    expect(slots).toHaveLength(4)
    for (let i = 1; i < slots.length; i++) {
      expect(slots[i]! - slots[i - 1]!).toBeCloseTo(Math.PI / 2, 6)
    }
  })

  it('starts at zero', () => {
    expect(ringSlots(3)[0]).toBe(0)
  })

  it('handles a single node', () => {
    expect(ringSlots(1)).toEqual([0])
  })

  it('handles zero nodes', () => {
    expect(ringSlots(0)).toEqual([])
  })

  it('keeps the first slot stable as the ring grows', () => {
    expect(ringSlots(5)[0]).toBe(ringSlots(6)[0])
  })
})
