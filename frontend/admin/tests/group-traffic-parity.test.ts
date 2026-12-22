import { it, expect, vi } from 'vitest'
import { sortGroups } from '../src/domain/group'
import { exportResetLogs, resetSourceLabel, type ResetFilters } from '../src/domain/traffic-records'
import { XboardApi } from '../src/api/client'
const filters: ResetFilters = {
  page: 2,
  size: 20,
  userId: '7',
  email: 'name+tag@example.test',
  type: 'manual',
  source: 'manual',
  start: '2026-12-01',
  end: '',
}
const api = (fetcher: typeof fetch) =>
  new XboardApi({ apiOrigin: 'https://fixture.invalid', securePath: 'test' }, '', fetcher)
const log = {
  id: 1,
  user_id: 7,
  user_email: '=DANGEROUS@example.test',
  reset_type: 'manual',
  trigger_source: 'order',
  reset_time: '2026-12-01T00:00:00Z',
  old_traffic: { upload: 1024, download: 2048, total: 3072 },
  new_traffic: { upload: 0, download: 0, total: 0 },
  metadata: { secret: 'never-export' },
}
const page = (data: unknown[], total: number) =>
  new Response(
    JSON.stringify({ data: { data, pagination: { current_page: 1, last_page: 1, per_page: 10000, total } } }),
  )
it('sorts the full group collection before pagination without mutating it', () => {
  const rows = [
    { id: 1, name: '甲', users_count: 3, server_count: 2 },
    { id: 3, name: '乙', users_count: 5, server_count: null },
    { id: 2, name: '丙', users_count: 5, server_count: 8 },
  ]
  expect(sortGroups(rows).map((r) => r.id)).toEqual([3, 2, 1])
  expect(rows.map((r) => r.id)).toEqual([1, 3, 2])
})
it('exports applied log filters with full emails and escaped CSV, without sending writes', async () => {
  const f = vi.fn(async () => page([log], 1)),
    result = await exportResetLogs(api(f), filters)
  const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
  expect(Object.fromEntries(new URL(url).searchParams)).toMatchObject({
    page: '1',
    per_page: '10000',
    user_id: '7',
    user_email: filters.email,
    start_date: '2026-12-01',
  })
  expect(init.method).toBe('GET')
  expect(result.count).toBe(1)
  expect(await result.blob.text()).toContain("'=DANGEROUS@example.test")
  expect(await result.blob.text()).not.toContain('never-export')
  expect(resetSourceLabel('order')).toBe('订单')
  expect(resetSourceLabel('gift_card')).toBe('礼品卡')
})
it('refuses truncated or duplicate exports instead of claiming a full download', async () => {
  for (const [rows, total] of [
    [[log], 10001],
    [[log], 2],
    [[log, log], 2],
  ] as [(typeof log)[], number][])
    await expect(
      exportResetLogs(
        api(async () => page(rows, total)),
        filters,
      ),
    ).rejects.toThrow()
})
