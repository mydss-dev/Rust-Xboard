import { it, expect, vi } from 'vitest'
import { readSelectedRows, runSelectedRows, selectionCsv } from '../src/domain/list-selection'
const rows = [
  { id: 1, name: 'one', show: false },
  { id: 2, name: 'two', show: false },
  { id: 3, name: 'three', show: false },
]
it('checks the whole selected range before any write', async () => {
  const execute = vi.fn(),
    confirmed = vi.fn()
  await expect(
    runSelectedRows({ rows, load: async () => rows.slice(0, 2), execute, onConfirmed: confirmed }),
  ).rejects.toThrow('已变化')
  expect(execute).not.toHaveBeenCalled()
  expect(confirmed).not.toHaveBeenCalled()
})
it('rejects a changed later row before writing earlier rows', async () => {
  const execute = vi.fn()
  await expect(
    runSelectedRows({
      rows,
      load: async () => rows.map((r) => (r.id === 3 ? { ...r, show: true } : r)),
      execute,
      onConfirmed: vi.fn(),
    }),
  ).rejects.toThrow('已变化')
  expect(execute).not.toHaveBeenCalled()
})
it('stops at the first failed record and only confirms completed writes', async () => {
  const execute = vi.fn(async (r) => {
      if (r.id === 2) throw Error('failed')
    }),
    confirmed: string[] = []
  await expect(
    runSelectedRows({
      rows,
      load: async () => rows,
      execute,
      onConfirmed: (id) => confirmed.push(id),
    }),
  ).rejects.toThrow('failed')
  expect(execute.mock.calls.map(([r]) => r.id)).toEqual([1, 2])
  expect(confirmed).toEqual(['1'])
})
it('runs in selected order even when the server returns another order', async () => {
  const confirmed: string[] = []
  await runSelectedRows({
    rows: [rows[2], rows[0]],
    load: async () => rows,
    execute: vi.fn(),
    onConfirmed: (id) => confirmed.push(id),
  })
  expect(confirmed).toEqual(['3', '1'])
})
it.each([
  [],
  [{ id: 1 }, { id: 1 }],
  [{ name: 'missing' }],
  Array.from({ length: 501 }, (_, id) => ({ id })),
])('rejects invalid selection before querying', async (...args) => {
  const selected = args as unknown as typeof rows,
    load = vi.fn(async () => rows)
  await expect(readSelectedRows(selected, load)).rejects.toThrow()
  expect(load).not.toHaveBeenCalled()
})
it('rejects ambiguous server identities', async () => {
  await expect(readSelectedRows([rows[0]], async () => [rows[0], rows[0]])).rejects.toThrow(
    '已变化',
  )
})
it('only exports explicit columns and escapes formulas, quotes and newlines', async () => {
  const text = await selectionCsv(
    [{ id: 1, name: ' =HYPERLINK("x")\nnext', secret: 'private', extra: { zero: 0, off: false } }],
    [
      ['id', 'ID'],
      ['name', '名称'],
      ['extra', '扩展'],
    ],
  ).text()
  expect(text).not.toContain('private')
  expect(text).not.toContain('secret')
  expect(text).toContain("' =HYPERLINK")
  expect(text).toContain('""x""')
  expect(text).toContain('""off"":false')
})
