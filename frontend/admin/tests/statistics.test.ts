import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  metric,
  recentDays,
  dayRange,
  positiveId,
  rankQuery,
  orderStatistics,
  statisticsOverview,
  trafficRanking,
  userTraffic,
} from '../src/domain/statistics'
import {
  resetLogs,
  resetQuery,
  resetStatistics,
  resetHistory,
  type ResetFilters,
} from '../src/domain/traffic-records'
import { money } from '../src/domain/format'
it('keeps dashboard presets within an explicit local calendar range across month boundaries', () => {
  expect(recentDays(7, new Date(2026, 0, 3, 12))).toEqual({
    start: '2025-12-28',
    end: '2026-01-03',
  })
  expect(recentDays(30, new Date(2026, 11, 4, 12))).toEqual({
    start: '2026-11-05',
    end: '2026-12-04',
  })
})
it('keeps orphaned reset events visible and translates missing-user history errors', async () => {
  const d = await resetLogs(
    api(
      async () =>
        new Response(
          JSON.stringify({ data: {
            data: [{ ...log, user_email: 'N/A' }],
            pagination: { current_page: 1, last_page: 1, per_page: 10, total: 1 },
          } }),
        ),
    ),
    base,
  )
  expect(d.rows[0].user).toBe('用户已删除 / 无邮箱')
  await expect(
    resetHistory(
      api(
        async () =>
          new Response(
            JSON.stringify({ message: 'No query results for model [App\\Models\\User] 21076' }),
            { status: 404 },
          ),
      ),
      '21076',
      10,
    ),
  ).rejects.toThrow('用户不存在或已删除')
})
const api = (f: typeof fetch) =>
    new XboardApi(
      { apiOrigin: 'https://fixture.invalid', securePath: 'test' },
      'Bearer fixture-only',
      f,
    ),
  json = (data: unknown) => new Response(JSON.stringify({ data })),
  base: ResetFilters = {
    page: 1,
    size: 10,
    userId: '',
    email: '',
    type: '',
    source: '',
    start: '',
    end: '',
  },
  day = {
    date: '2026-12-01',
    paid_total: 12345,
    paid_count: 2,
    commission_total: 321,
    commission_count: 1,
    avg_order_amount: 6172.5,
    avg_commission_amount: 321,
  },
  log = {
    id: 1,
    user_id: 8,
    user_email: 'owner@example.invalid',
    reset_type: 'manual',
    trigger_source: 'manual',
    reset_time: '2026-12-01T12:00:00+08:00',
    old_traffic: { upload: 1024, download: 2048, total: 3072 },
    new_traffic: { upload: 0, download: 0, total: 0 },
    metadata: { token: 'canary', reason: 'private' },
    user: { token: 'canary' },
  }
it('distinguishes numeric DB strings, zero, null and unsafe or malformed values', () => {
  expect(metric('0', true)).toBe(0)
  expect(metric(null)).toBeNull()
  expect(metric('123.25')).toBe(123.25)
  for (const v of ['', 'NaN', '1e9', true, Infinity, '9007199254740993'])
    expect(() => metric(v)).toThrow()
  expect(() => metric(0.5, true)).toThrow()
})
it('rejects invalid dates, reversed ranges, IDs and ranking timestamps', () => {
  expect(dayRange('2026-12-01', '2026-12-02')).toEqual({
    start_date: '2026-12-01',
    end_date: '2026-12-02',
  })
  for (const d of ['2026-02-30', '2026-99-01', 'bad'])
    expect(() => dayRange(d, '2026-12-02')).toThrow()
  expect(() => dayRange('2026-12-02', '2026-12-01')).toThrow()
  for (const id of ['0', '-1', '1.5', '9007199254740993']) expect(() => positiveId(id)).toThrow()
  expect(() => rankQuery('node', 'bad', 'bad')).toThrow()
  expect(() => rankQuery('node', '2026-12-02T12:00', '2026-12-01T12:00')).toThrow()
})
it('sends financial date filters using GET and converts integer cents and fractional-cent averages', async () => {
  const f = vi.fn(async () =>
      json({ list: [day], summary: { ...day, avg_paid_amount: 6172.5, commission_rate: 2.6 } }),
    ),
    d = await orderStatistics(api(f), { start: '2026-12-01', end: '2026-12-02' }),
    [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
  expect(new URL(url).searchParams.get('start_date')).toBe('2026-12-01')
  expect(new URL(url).searchParams.has('type')).toBe(false)
  expect(init.method).toBe('GET')
  expect(init.body).toBeUndefined()
  expect(money(d.rows[0].paid_total, 'cent')).toBe('123.45')
  expect(money(d.rows[0].avg_order_amount, 'cent')).toBe('61.73')
})
it('sorts daily records without filling absent days or converting missing summaries to zero', async () => {
  const rows = [
      { ...day, date: '2026-12-02' },
      { ...day, date: '2026-11-30', paid_total: 0 },
    ],
    d = await orderStatistics(
      api(async () => json({ list: rows, summary: { paid_total: 0 } })),
      { start: '2026-11-30', end: '2026-12-02' },
    )
  expect(d.rows.map((r) => r.date)).toEqual(['2026-11-30', '2026-12-02'])
  expect(d.summary.paid_total).toBe(0)
  expect(d.summary.commission_total).toBeNull()
})
it('rejects duplicate or out-of-range daily rows', async () => {
  for (const rows of [[day, day], [{ ...day, date: '2026-11-01' }]])
    await expect(
      orderStatistics(
        api(async () => json({ list: rows, summary: {} })),
        { start: '2026-12-01', end: '2026-12-02' },
      ),
    ).rejects.toThrow()
})
it('whitelists overview fields and normalizes traffic aggregate strings', async () => {
  const d = await statisticsOverview(
    api(async () =>
      json({
        todayIncome: '12345',
        totalUsers: 3,
        todayTraffic: { upload: '0', download: '1024', total: '1024' },
        secret: 'canary',
        user: { token: 'canary' },
      }),
    ),
  )
  expect(d.todayIncome).toBe(12345)
  expect(d.todayTraffic).toEqual({ upload: 0, download: 1024, total: 1024 })
  expect(d.activeUsers).toBeNull()
  expect(JSON.stringify(d)).not.toContain('canary')
})
it.each([1, 7, 30])('includes exactly %i Shanghai midnight buckets in both periods', (days) => {
  const query = new URLSearchParams(rankQuery('node', '2026-12-01', '2026-12-' + String(days).padStart(2, '0')))
  const start = Number(query.get('start_time'))
  const end = Number(query.get('end_time'))
  const first = Date.UTC(2026, 10, 30, 16) / 1000
  const records = Array.from({ length: 65 }, (_, i) => first + (i - 32) * 86400)
  const current = records.filter(t => t >= start && t <= end)
  const previous = records.filter(t => t >= start - (end - start) && t < start)
  expect(current).toHaveLength(days)
  expect(current[0]).toBe(first)
  expect(previous).toHaveLength(days)
  expect(previous[0]).toBe(first - days * 86400)
})
const rankResponse = (data: unknown[]) => json({ timestamp: '2026-12-02T16:00:00Z', data })
it('uses ranking type/time filters and full user emails, with no percentage when previous is zero', async () => {
  const f = vi.fn(async () =>
      rankResponse([
        {
          id: '8',
          name: 'owner@example.invalid',
          value: '2048',
          previousValue: '0',
          change: 0,
          token: 'canary',
        },
      ]),
    ),
    d = await trafficRanking(api(f), 'user', '2026-12-01', '2026-12-02'),
    u = new URL((f.mock.calls[0] as unknown as [string])[0])
  expect(u.searchParams.get('type')).toBe('user')
  expect(u.searchParams.get('start_time')).toBe(String(Date.UTC(2026, 10, 30, 15, 59, 59) / 1000))
  expect(u.searchParams.get('end_time')).toBe(String(Date.UTC(2026, 11, 2, 15, 59, 59) / 1000))
  expect(d[0].change).toBeNull()
  expect(d[0].value).toBe(2048)
  expect(d[0].name).toBe('owner@example.invalid')
  expect(JSON.stringify(d)).not.toContain('canary')
})
it('retains node names and negative period comparisons while rejecting negative traffic', async () => {
  const d = await trafficRanking(
    api(async () =>
      rankResponse([{ id: '2', name: 'Node 2', value: 100, previousValue: 200, change: -50 }]),
    ),
    'node',
    '2026-12-01',
    '2026-12-02',
  )
  expect(d[0]).toMatchObject({ name: 'Node 2', change: -50, previousValue: 200 })
  await expect(
    trafficRanking(
      api(async () => rankResponse([{ id: '2', value: -1, previousValue: 0 }])),
      'node',
      '2026-12-01',
      '2026-12-02',
    ),
  ).rejects.toThrow()
})
it('uses current/pageSize for user traffic and strips credentials', async () => {
  const f = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ data: {
            data: [
              {
                id: 1,
                user_id: 8,
                u: '1024',
                d: 0,
                server_rate: '1.5',
                record_type: 'd',
                record_at: 1796083200,
                token: 'canary',
              },
            ],
            total: 12,
          } }),
        ),
    ),
    d = await userTraffic(api(f), '8', 2, 10),
    u = new URL((f.mock.calls[0] as unknown as [string])[0])
  expect(Object.fromEntries(u.searchParams)).toEqual({ user_id: '8', current: '2', pageSize: '10' })
  expect(d.lastPage).toBe(2)
  expect(d.rows[0].rate).toBe(1.5)
  expect(JSON.stringify(d)).not.toContain('canary')
})
it('rejects invalid user pagination before requests', async () => {
  const f = vi.fn()
  for (const args of [
    ['0', 1, 10],
    ['8', 0, 10],
    ['8', 1, 3],
  ] as const)
    await expect(userTraffic(api(f), ...args)).rejects.toThrow()
  expect(f).not.toHaveBeenCalled()
})
it('maps reset filters to page/per_page and restricts filters to supported source names', () => {
  const q = new URLSearchParams(
    resetQuery({
      ...base,
      page: 2,
      size: 20,
      userId: '8',
      email: ' test+name@x.invalid ',
      type: 'monthly',
      source: 'auto',
      start: '2026-12-01',
      end: '2026-12-02',
    }),
  )
  expect(Object.fromEntries(q)).toEqual({
    page: '2',
    per_page: '20',
    user_id: '8',
    user_email: 'test+name@x.invalid',
    reset_type: 'monthly',
    trigger_source: 'auto',
    start_date: '2026-12-01',
    end_date: '2026-12-02',
  })
  expect(resetQuery({ ...base, source: 'order' })).toContain('trigger_source=order')
  expect(resetQuery({ ...base, source: 'gift_card' })).toContain('trigger_source=gift_card')
  expect(() => resetQuery({ ...base, source: 'other' })).toThrow('不受后端支持')
  expect(resetQuery({ ...base, start: '2026-12-01' })).toContain('start_date=2026-12-01')
  expect(resetQuery({ ...base, email: 'a'.repeat(201) + '@example.test' })).toContain('user_email=')
})
it('parses nested reset pagination and removes arbitrary metadata/user fields from cache results', async () => {
  const d = await resetLogs(
    api(
      async () =>
        new Response(
          JSON.stringify({ data: {
            data: [log],
            pagination: { current_page: 1, last_page: 2, per_page: 10, total: 12 },
          } }),
        ),
    ),
    base,
  )
  expect(d.total).toBe(12)
  expect(d.rows[0].old.total).toBe(3072)
  expect(d.rows[0].next.total).toBe(0)
  expect(d.rows[0].user).toBe('owner@example.invalid')
  expect(JSON.stringify(d)).not.toMatch(/canary|private|metadata/)
})
it('rejects malformed reset page envelopes', async () => {
  await expect(
    resetLogs(
      api(async () => new Response(JSON.stringify({ data: { data: [], total: 0 } }))),
      base,
    ),
  ).rejects.toThrow()
  await expect(
    resetLogs(
      api(
        async () =>
          new Response(
            JSON.stringify({ data: {
              data: [],
              pagination: { current_page: 1, last_page: 1, per_page: 10, total: -1 },
            } }),
          ),
      ),
      base,
    ),
  ).rejects.toThrow()
})
it('handles an independent 1–365-day reset-stat window without assuming subcounts equal total', async () => {
  const f = vi.fn(async () =>
    json({ total_resets: 10, auto_resets: 2, manual_resets: 3, cron_resets: 1 }),
  )
  expect(await resetStatistics(api(f), 30)).toEqual({ total: 10, auto: 2, manual: 3, cron: 1 })
  expect((f.mock.calls[0] as unknown as [string])[0]).toContain('stats?days=30')
  await expect(resetStatistics(api(f), 366)).rejects.toThrow()
  expect(f).toHaveBeenCalledTimes(1)
})
it('requests bounded recent history and strips embedded user secrets and metadata', async () => {
  const f = vi.fn(async () =>
      json({
        user: {
          id: 8,
          email: 'owner@example.invalid',
          reset_count: 9,
          last_reset_at: null,
          next_reset_at: null,
          token: 'canary',
        },
        history: [log],
      }),
    ),
    d = await resetHistory(api(f), '8', 20)
  expect((f.mock.calls[0] as unknown as [string])[0]).toContain('user/8/history?limit=20')
  expect(d.user.count).toBe(9)
  expect(d.rows).toHaveLength(1)
  expect(d.user.email).toBe('owner@example.invalid')
  expect(JSON.stringify(d)).not.toMatch(/canary|metadata/)
  await expect(resetHistory(api(f), '8', 51)).rejects.toThrow()
})
it('propagates permission/network errors and never posts financial or reset operations', async () => {
  const calls: RequestInit[] = [],
    f = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      calls.push(init!)
      return new Response('{}', { status: 403 })
    })
  await expect(resetStatistics(api(f), 30)).rejects.toThrow()
  expect(calls.every((c) => c.method === 'GET' && c.body === undefined)).toBe(true)
  await expect(
    orderStatistics(
      api(async () => {
        throw Error('offline')
      }),
      { start: '2026-12-01', end: '2026-12-02' },
    ),
  ).rejects.toThrow()
})
