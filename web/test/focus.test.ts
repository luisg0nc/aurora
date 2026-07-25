import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NamespaceFocus } from '../src/state/focus.js'

let f: NamespaceFocus

beforeEach(() => {
  f = new NamespaceFocus()
})

describe('NamespaceFocus resting state', () => {
  it('ghosts nothing when nothing is focused', () => {
    expect(f.isGhosted('media')).toBe(false)
    expect(f.active).toBe(false)
  })
})

describe('NamespaceFocus selection', () => {
  it('ghosts everything outside the focus', () => {
    f.toggle('media')
    expect(f.isGhosted('media')).toBe(false)
    expect(f.isGhosted('monitoring')).toBe(true)
    expect(f.active).toBe(true)
  })

  it('focuses several namespaces at once', () => {
    f.toggle('media')
    f.toggle('monitoring')
    expect(f.isGhosted('media')).toBe(false)
    expect(f.isGhosted('monitoring')).toBe(false)
    expect(f.isGhosted('kube-system')).toBe(true)
  })

  it('toggles back off', () => {
    f.toggle('media')
    f.toggle('media')
    expect(f.active).toBe(false)
    expect(f.isGhosted('monitoring')).toBe(false)
  })

  it('reports committed selection separately from ghosting', () => {
    f.toggle('media')
    expect(f.isSelected('media')).toBe(true)
    expect(f.isSelected('monitoring')).toBe(false)
  })

  it('clears everything', () => {
    f.toggle('media')
    f.toggle('monitoring')
    f.clear()
    expect(f.active).toBe(false)
  })
})

describe('NamespaceFocus hover preview', () => {
  it('previews without committing', () => {
    f.preview('media')
    expect(f.isGhosted('monitoring')).toBe(true)
    expect(f.isSelected('media')).toBe(false)
  })

  it('reverts when the pointer leaves', () => {
    f.preview('media')
    f.preview(null)
    expect(f.isGhosted('monitoring')).toBe(false)
  })

  it('takes precedence over the committed set while hovering', () => {
    f.toggle('media')
    f.preview('monitoring')
    expect(f.isGhosted('monitoring')).toBe(false)
    expect(f.isGhosted('media')).toBe(true)
  })

  it('falls back to the committed set once the hover ends', () => {
    f.toggle('media')
    f.preview('monitoring')
    f.preview(null)
    expect(f.isGhosted('media')).toBe(false)
    expect(f.isGhosted('monitoring')).toBe(true)
  })
})

describe('NamespaceFocus notifications', () => {
  it('notifies on toggle, preview and clear', () => {
    const fn = vi.fn()
    f.onChange(fn)
    f.toggle('media')
    f.preview('monitoring')
    f.preview(null)
    f.clear()
    expect(fn).toHaveBeenCalledTimes(4)
  })

  it('does not notify when a preview changes nothing', () => {
    const fn = vi.fn()
    f.onChange(fn)
    f.preview(null)
    expect(fn).not.toHaveBeenCalled()
  })
})
