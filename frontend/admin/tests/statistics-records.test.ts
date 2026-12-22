import { expect, it, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import { parseStatRecords, statRecords, type RecordMetric } from '../src/domain/statistics-records'
const row = {
  record_at: 1796169600,
  record_type: 'd',
  paid_total: '12.34',
  commission_total: '1.25',
  register_count: 3,
  token: 'canary-token',
}
it.each([
  ['paid_total', 12.34],
  ['commission_total', 1.25],
  ['register_count', 3],
] as const)('keeps selected metric units without dividing money twice (%s)', (type, value) => {
  const parsed = parseStatRecords([row], type)
  expect(parsed).toEqual([{ at: 1796169600, period: 'd', value }])
  expect(JSON.stringify(parsed)).not.toContain('canary')
})
it('preserves missing dates and sorts actual records without filling fabricated zeros', () => {
  expect(
    parseStatRecords([{ ...row, record_at: 1796342400 }, row], 'paid_total').map((r) => r.at),
  ).toEqual([1796169600, 1796342400])
  expect(parseStatRecords([], 'register_count')).toEqual([])
})
it.each([
  { record_at: 0 },
  { record_at: 'bad' },
  { record_type: 'unknown' },
  { register_count: 1.5 },
  { register_count: -1 },
  { register_count: null },
])('rejects malformed or missing record values (%j)', (patch) =>
  expect(() => parseStatRecords([{ ...row, ...patch }], 'register_count')).toThrow(),
)
it('rejects null as unavailable rather than inventing an empty list', () =>
  expect(() => parseStatRecords(null, 'paid_total')).toThrow())
it('rejects duplicate timestamp/period records', () =>
  expect(() => parseStatRecords([row, row], 'paid_total')).toThrow('重复'))
it('requests only a supported type and makes no promise about ignored date parameters', async () => {
  const f = vi.fn(async () => new Response(JSON.stringify({ data: [row] })))
  await statRecords(
    new XboardApi({ apiOrigin: 'https://backend.invalid', securePath: 'x' }, '', f),
    'paid_total',
  )
  expect(f.mock.calls[0][0]).toBe(
    'https://backend.invalid/api/v2/x/stat/getStatRecord?type=paid_total',
  )
  expect(f.mock.calls[0][1].method).toBe('GET')
  expect(f.mock.calls[0][1].body).toBeUndefined()
})
it('rejects unsupported types before fetching', async () => {
  const f = vi.fn()
  await expect(
    statRecords(
      new XboardApi({ apiOrigin: 'https://backend.invalid', securePath: 'x' }, '', f),
      'bad' as RecordMetric,
    ),
  ).rejects.toThrow('类型无效')
  expect(f).not.toHaveBeenCalled()
})
