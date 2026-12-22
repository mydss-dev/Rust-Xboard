import { describe, expect, it } from 'vitest'
import { pageSelection, updateSelection } from '../src/domain/selection'

describe('table selection', () => {
  it('shows mixed state only for a partially selected current page', () => {
    expect(pageSelection([], new Set([8]))).toBe(false)
    expect(pageSelection([1, 2], new Set([8]))).toBe(false)
    expect(pageSelection([1, 2], new Set([1, 8]))).toBe('indeterminate')
    expect(pageSelection([1, 2], new Set([1, 2, 8]))).toBe(true)
  })
  it('changes only the current page and preserves selections on other pages', () => {
    const previous = new Set([1, 8])
    const added = updateSelection(previous, [1, 2, 3], true)
    expect([...added]).toEqual([1, 8, 2, 3])
    expect([...updateSelection(added, [1, 2, 3], false)]).toEqual([8])
    expect([...previous]).toEqual([1, 8])
  })
  it('stops at the selection limit and still permits removal at that limit', () => {
    const previous = new Set(Array.from({ length: 499 }, (_, i) => i + 1))
    const full = updateSelection(previous, [499, 500, 501], true, 500)
    expect(full.size).toBe(500)
    expect(full.has(500)).toBe(true)
    expect(full.has(501)).toBe(false)
    expect(updateSelection(full, [499, 500], false, 500).size).toBe(498)
  })
})
