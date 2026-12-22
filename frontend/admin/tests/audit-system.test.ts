import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  HIDDEN,
  redactAudit,
  auditSummary,
  auditQuery,
  auditList,
  type AuditFilters,
} from '../src/domain/audit'
import { systemStatus, queueStats, queueWorkload } from '../src/domain/system'
const makeApi = (f: typeof fetch) =>
  new XboardApi({ apiOrigin: 'https://backend.invalid', securePath: 'admin-test' }, '', f)
const filters: AuditFilters = {
  current: 2,
  pageSize: 10,
  action: 'user.update',
  adminId: '7',
  keyword: 'name&sort=1',
}
const raw = {
  id: 12,
  admin_id: 7,
  action: 'user.update',
  method: 'POST',
  uri: '/api/v2/private-entry/user/update?token=canary-uri',
  request_data: JSON.stringify({
    id: 2,
    arbitrary: 'canary-unknown',
    config: { secret: 'canary-nested' },
  }),
  ip: '192.168.2.3',
  created_at: 1796190000,
  admin: { id: 7, email: 'canary-email@example.invalid', token: 'canary-admin-token' },
  added_secret: 'canary-added',
}
const json = (data: unknown) => new Response(JSON.stringify({ data }))
it('redacts credentials recursively while preserving ordinary business values', () => {
  const r = redactAudit({
    id: 4,
    password: 123,
    config: { safe: '普通配置', token: 'never-show' },
    list: [{ enabled: false, description: 'canary' }],
    innocuous: 'Bearer canary',
    amount: 999,
    code: 'canary',
    null: null,
  })
  expect(r).toEqual({
    id: 4,
    password: HIDDEN,
    config: { safe: '普通配置', token: HIDDEN },
    list: [{ enabled: false, description: 'canary' }],
    innocuous: HIDDEN,
    amount: 999,
    code: 'canary',
    null: null,
  })
  expect(JSON.stringify(r)).not.toContain('never-show')
})
it('redacts embedded JSON credentials and URL query secrets while retaining ordinary fields', () => {
  const row = auditSummary({
    ...raw,
    request_data: JSON.stringify({
      nested_json: '{"token":"canary"}',
      callback: 'https://x.invalid/?secret=canary',
      url: 'canary',
      status: 0,
      show: false,
    }),
  })
  expect(row.request).toEqual({
    nested_json: { token: HIDDEN },
    callback: 'https://x.invalid/?secret=' + HIDDEN,
    url: 'canary',
    status: 0,
    show: false,
  })
  expect(JSON.stringify(row)).not.toContain('canary-uri')
  expect(JSON.stringify(row.request)).not.toContain('"token":"canary"')
})
it('sanitizes raw audit rows before returning them to the query cache', async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ data: { data: [raw], total: 41 } })))
  const r = await auditList(makeApi(fetcher), filters)
  expect(r.total).toBe(41)
  expect(r.lastPage).toBe(5)
  expect(JSON.stringify(r)).not.toMatch(
    /canary-uri|canary-nested|canary-admin-token|canary-added|private-entry/,
  )
  expect(r.data[0].path).toContain('/api/…/user/update?token=')
  expect(r.data[0].admin).toBe('canary-email@example.invalid')
  expect(r.data[0].ip).toBe('192.168.2.3')
})
it('uses backend GET filters and URL encoding with no write body', async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ data: { data: [], total: 0 } })))
  await auditList(makeApi(fetcher), filters)
  const [path, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
  const url = new URL(path)
  expect(init.method).toBe('GET')
  expect(init.body).toBeUndefined()
  expect(Object.fromEntries(url.searchParams)).toEqual({
    current: '2',
    page_size: '10',
    action: 'user.update',
    admin_id: '7',
    keyword: 'name&sort=1',
  })
})
it('omits empty filters and rejects invalid input before fetching', async () => {
  expect(auditQuery({ ...filters, action: '', adminId: '', keyword: '' })).toBe(
    'current=2&page_size=10',
  )
  const fetcher = vi.fn()
  for (const invalid of [
    { current: 0 },
    { pageSize: 5 },
    { adminId: '1.5' },
    { adminId: '-1' },
    { adminId: '999999999999999999999' },
  ]) {
    await expect(auditList(makeApi(fetcher), { ...filters, ...invalid })).rejects.toThrow()
  }
  expect(fetcher).not.toHaveBeenCalled()
  expect(
    auditQuery({ ...filters, action: 'custom_resource.custom_method', keyword: 'x'.repeat(250) }),
  ).toContain('action=custom_resource.custom_method')
})
it('bounds malformed, huge, deep, array and key data without leaking fragments', () => {
  expect(auditSummary({ ...raw, request_data: 'canary not JSON' }).request).toBe(
    '[非 JSON 请求数据，已隐藏]',
  )
  expect(auditSummary({ ...raw, request_data: 'x'.repeat(100001) }).request).toBe(
    '[数据过大，已隐藏]',
  )
  expect(redactAudit({ 'https://canary.invalid': 'canary' })).toEqual({ '[字段1]': 'canary' })
  expect(redactAudit(Array(50).fill('canary')) as unknown[]).toHaveLength(31)
  let deep: unknown = 'canary'
  for (let i = 0; i < 15; i++) deep = { child: deep }
  expect(JSON.stringify(redactAudit(deep))).not.toContain('canary')
  expect(JSON.stringify(redactAudit(deep))).toContain('层级已省略')
})
it('handles deleted admins and IPv6 without retaining extra metadata', () => {
  const r = auditSummary({
    ...raw,
    admin: null,
    ip: '2001:db8:0:0:0:1',
    method: 'bad canary',
    action: 'bad/canary',
    created_at: 'invalid',
  })
  expect(r.admin).toBe('—')
  expect(r.ip).toBe('2001:db8:0:0:0:1')
  expect(r.method).toBe('—')
  expect(r.path).toContain('/api/…/user/update')
  expect(r.createdAt).toBeNull()
})
it('rejects malformed pagination rather than presenting a false empty list', async () => {
  for (const body of [
    { data: [], total: -1 },
    { data: null, total: 1 },
    { data: [], total: '1' },
    { data: [{}], total: 1 },
  ]) {
    await expect(
      auditList(
        makeApi(async () => new Response(JSON.stringify(body))),
        filters,
      ),
    ).rejects.toThrow()
  }
})
it('parses string schedule timestamps and preserves false and zero', async () => {
  const r = await systemStatus(
    makeApi(async () =>
      json({
        schedule: false,
        horizon: true,
        schedule_last_runtime: '1796190000',
        token: 'canary',
      }),
    ),
  )
  expect(r).toEqual({ schedule: false, horizon: true, lastRuntime: 1796190000 })
  expect(JSON.stringify(r)).not.toContain('canary')
})
it('does not convert missing or malformed runtime metrics into healthy zeroes', async () => {
  const api = makeApi(async () =>
    json({
      schedule: 'true',
      horizon: null,
      schedule_last_runtime: 'not a timestamp',
      failedJobs: -1,
      processes: '10',
      jobsPerMinute: 0,
    }),
  )
  expect(await systemStatus(api)).toEqual({ schedule: null, horizon: null, lastRuntime: null })
  const r = await queueStats(api)
  expect(r.processes).toBeNull()
  expect(r.failedJobs).toBeNull()
  expect(r.jobsPerMinute).toBe(0)
  expect(r.status).toBeNull()
})
it('normalizes only allowed queue stats and discards payloads or exceptions', async () => {
  const r = await queueStats(
    makeApi(async () =>
      json({
        status: true,
        failedJobs: 0,
        jobsPerMinute: 3,
        pausedMasters: 0,
        processes: 10,
        recentJobs: 186,
        periods: { failedJobs: 10080, recentJobs: 60 },
        queueWithMaxRuntime: 'traffic_fetch',
        queueWithMaxThroughput: 'traffic_fetch',
        payload: 'canary',
        exception: 'canary',
      }),
    ),
  )
  expect(r.failedPeriod).toBe(10080)
  expect(r.recentPeriod).toBe(60)
  expect(r.maxRuntime).toBe('traffic_fetch')
  expect(JSON.stringify(r)).not.toContain('canary')
})
it('loads workload as a GET and keeps zero queue counts without raw extras', async () => {
  const fetcher = vi.fn(async () =>
    json([
      {
        name: 'redis:order_handle',
        length: 0,
        wait: 0,
        processes: 1,
        split_queues: { token: 'canary' },
        payload: 'canary',
      },
    ]),
  )
  expect(await queueWorkload(makeApi(fetcher))).toEqual([
    { name: 'redis:order_handle', length: 0, wait: 0, processes: 1 },
  ])
  expect((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].method).toBe('GET')
})
it('rejects unexpected queue envelopes and does not swallow permission/network errors', async () => {
  await expect(queueWorkload(makeApi(async () => json({ data: [] })))).rejects.toThrow(
    '队列负载响应格式不匹配',
  )
  await expect(systemStatus(makeApi(async () => json([])))).rejects.toThrow(
    '运行状态响应格式不匹配',
  )
  await expect(
    queueStats(makeApi(async () => new Response('{}', { status: 403 }))),
  ).rejects.toThrow()
  await expect(
    auditList(
      makeApi(async () => {
        throw Error('offline')
      }),
      filters,
    ),
  ).rejects.toThrow()
})
