import { it, expect, vi } from 'vitest'
import { ApiError } from '../src/api/client'
import { verifiedMutation, requiresReview } from '../src/domain/mutation'
import { ReadbackError, equivalent, upsertRecord } from '../src/domain/records'
it('returns only a verified readback, never the write receipt', async () => {
  const result = await verifiedMutation({
    write: async () => true,
    read: async () => ({ id: 1, value: 2 }),
    verify: (saved) => {
      expect(saved.value).toBe(2)
    },
  })
  expect(result).toEqual({ id: 1, value: 2 })
})
it('keeps validation errors retryable and does not query after a rejected write', async () => {
  const read = vi.fn()
  const error = new ApiError('invalid', 422, { name: ['required'] })
  await expect(
    verifiedMutation({
      write: async () => {
        throw error
      },
      read,
      verify: () => {},
    }),
  ).rejects.toBe(error)
  expect(read).not.toHaveBeenCalled()
  expect(requiresReview(error)).toBe(false)
})
it('blocks retries when a successful write cannot be read back', async () => {
  try {
    await verifiedMutation({
      write: async () => true,
      read: async () => {
        throw Error('network')
      },
      verify: () => {},
    })
    expect.fail()
  } catch (error) {
    expect(requiresReview(error)).toBe(true)
  }
})
it('blocks retries on an interrupted write and on a false success result', async () => {
  for (const write of [
    async () => {
      throw new ApiError('unknown', 0, {}, true)
    },
    async () => false,
  ]) {
    try {
      await verifiedMutation({ write, read: async () => 1, verify: () => {} })
      expect.fail()
    } catch (error) {
      expect(requiresReview(error)).toBe(true)
    }
  }
})
it('keeps silent field-loss errors reviewable', async () => {
  const error = new ReadbackError(['advanced'])
  await expect(
    verifiedMutation({
      write: async () => true,
      read: async () => ({}),
      verify: () => {
        throw error
      },
    }),
  ).rejects.toBe(error)
})
it('distinguishes false from a string zero and immediately replaces cached detail data', () => {
  expect(equivalent({ enabled: false }, { enabled: '0' })).toEqual([])
  expect(equivalent({ enabled: true }, { enabled: '0' })).toEqual(['enabled'])
  expect(upsertRecord([{ id: 1, value: 'old' }], { id: 1, value: 'new' })).toEqual([
    { id: 1, value: 'new' },
  ])
  expect(upsertRecord([], { id: 2 })).toEqual([{ id: 2 }])
})
