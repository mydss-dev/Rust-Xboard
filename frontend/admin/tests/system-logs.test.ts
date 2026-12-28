import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { refreshLogPages } from '../src/domain/system-logs'
import { describe, it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  logList,
  logQuery,
  initialLogFilters,
  cleanupPayload,
  cleanupLogs,
} from '../src/domain/system-logs'
import {
  bans,
  banPayload,
  banIp,
  unbanIp,
  policyPayload,
  ipPolicy,
  saveIpPolicy,
} from '../src/domain/ip-ban'
import { requiresReview } from '../src/domain/mutation'
const json = (data: unknown) => new Response(JSON.stringify({ data }))
const api = (f: typeof fetch) =>
  new XboardApi({ apiOrigin: 'https://test.invalid', securePath: 'fixture' }, '', f)
const job = {
  id: 1,
  queue: 'fixture',
  job_name: 'test job',
  success: false,
  error: 'full failure',
  attempts: 1,
  duration_ms: 42,
  started_at: 100,
  finished_at: 101,
}
const ban = {
  ip: '198.51.100.9',
  note: 'fixture',
  reason: 'manual',
  count: 0,
  window_minutes: 0,
  banned_at: 100,
  expires_at: 700,
}
const policy = {
  ip_ban_enable: false,
  ip_ban_probe_threshold: 30,
  ip_ban_login_threshold: 20,
  ip_ban_node_key_threshold: 30,
  ip_ban_window_minutes: 10,
  ip_ban_minutes: 60,
  ip_ban_whitelist: '',
}
describe('real log API contracts', () => {
  it('passes actual pagination and success=false, filters mail local day as exclusive next day', async () => {
    const query = logQuery('mail', {
      ...initialLogFilters,
      current: 2,
      size: 10,
      keyword: ' example ',
      success: 'failure',
      template: 'notify',
      start: '2026-12-20',
      end: '2026-12-20',
    })
    const p = new URLSearchParams(query)
    expect(Object.fromEntries(p)).toMatchObject({
      current: '2',
      page_size: '10',
      keyword: 'example',
      success: 'false',
      template_name: 'notify',
    })
    expect(p.get('start')).toBe(new Date('2026-12-20T00:00:00').toISOString())
    expect(p.get('end')).toBe(new Date('2026-12-21T00:00:00').toISOString())
    expect(() =>
      logQuery('mail', { ...initialLogFilters, start: '2026-12-21', end: '2026-12-20' }),
    ).toThrow('开始日期')
    const f = vi.fn().mockResolvedValue(json({ data: [job], total: 21 }))
    expect(
      await logList(api(f), 'job', {
        ...initialLogFilters,
        current: 2,
        size: 10,
        success: 'failure',
      }),
    ).toMatchObject({ data: [job], total: 21, lastPage: 3 })
    expect(f.mock.calls[0][0]).toContain('system/getJobRunLog?current=2&page_size=10&success=false')
  })
  it('rejects malformed page and invalid log outcomes instead of fake empty data', async () => {
    for (const body of [
      { data: [job], total: '1' },
      { data: [{ ...job, success: 0 }], total: 1 },
      { data: [job, job], total: 2 },
    ])
      await expect(
        logList(api(vi.fn().mockResolvedValue(json(body))), 'job', initialLogFilters),
      ).rejects.toThrow()
  })
  it('preview is read-only (dry_run), only explicit confirm deletes, custom before only mail', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(json({ matched: 3, deleted: 0 }))
      .mockResolvedValueOnce(json({ matched: 3, deleted: 3 }))
    expect(await cleanupLogs(api(f), 'login', '7d', true)).toEqual({ matched: 3, deleted: 0 })
    expect(await cleanupLogs(api(f), 'login', '7d', false)).toEqual({ matched: 3, deleted: 3 })
    expect(f.mock.calls.map((c) => JSON.parse(c[1].body))).toEqual([
      { range: '7d', dry_run: true },
      { range: '7d', dry_run: false },
    ])
    expect(() => cleanupPayload('job', 'all', true, '2026-12-20T00:00')).toThrow('不支持')
    expect(() => cleanupPayload('mail', 'all', true, '2099-12-20T00:00')).toThrow('未来')
    expect(cleanupPayload('mail', 'all', true, '2020-12-20T00:00')).toMatchObject({
      before: new Date('2020-12-20T00:00').toISOString(),
    })
    const malformed = vi.fn().mockResolvedValue(json({ matched: 1, deleted: 1 }))
    await expect(cleanupLogs(api(malformed), 'audit', '7d', true)).rejects.toThrow('格式')
    await expect(
      cleanupLogs(api(vi.fn().mockResolvedValue(json(true))), 'job', '7d', false),
    ).rejects.toSatisfy(requiresReview)
  })
})
describe('IP ban contracts', () => {
  it('omits empty duration for server default; rejects invalid input without clamping', () => {
    expect(banPayload('198.51.100.9', ' fixture ', '')).toEqual({ ip: ban.ip, note: 'fixture' })
    for (const minutes of ['0', '-1', '43201', '1.2', 'abc'])
      expect(() => banPayload(ban.ip, '', minutes)).toThrow('时长')
    expect(() => banPayload('2001:db8::/64', '', '')).toThrow('单个')
    expect(() => banPayload(ban.ip, 'a'.repeat(201), '')).toThrow('备注')
  })
  it('verifies ban by normalized address and duration, unban by unchanged list/readback', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(json({ ip: ban.ip, minutes: 10 }))
      .mockResolvedValueOnce(json({ list: [ban] }))
    expect(await banIp(api(f), ban.ip, 'fixture', '10')).toEqual([ban])
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({
      ip: ban.ip,
      note: 'fixture',
      minutes: 10,
    })
    const g = vi
      .fn()
      .mockResolvedValueOnce(json({ list: [ban] }))
      .mockResolvedValueOnce(json({ ip: ban.ip, existed: true }))
      .mockResolvedValueOnce(json({ list: [] }))
    expect(await unbanIp(api(g), ban)).toEqual([])
    expect(JSON.parse(g.mock.calls[1][1].body)).toEqual({ ip: ban.ip })
    const stale = vi.fn().mockResolvedValueOnce(json({ list: [] }))
    await expect(unbanIp(api(stale), ban)).rejects.toThrow('变化')
    expect(stale).toHaveBeenCalledTimes(1)
    await expect(bans(api(vi.fn().mockResolvedValue(json({ list: [{}] }))))).rejects.toThrow('格式')
  })
  it('writes only changed policy fields, rejects invalid threshold and stale readback', async () => {
    expect(policyPayload(policy, { ...policy, ip_ban_minutes: '61' })).toEqual({
      ip_ban_minutes: 61,
    })
    expect(() => policyPayload(policy, { ...policy, ip_ban_minutes: '' })).toThrow('整数')
    const f = vi
      .fn()
      .mockResolvedValueOnce(json({ safe: policy }))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(json({ safe: { ...policy, ip_ban_minutes: 61 } }))
    expect(await saveIpPolicy(api(f), policy, { ...policy, ip_ban_minutes: '61' })).toEqual({
      ...policy,
      ip_ban_minutes: 61,
    })
    expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ ip_ban_minutes: 61 })
    await expect(ipPolicy(api(vi.fn().mockResolvedValue(json({ safe: {} }))))).rejects.toThrow(
      '格式',
    )
  })
})


it.each([['system-logs', 'job'], ['system-logs', 'login'], ['system-logs', 'mail'], ['audit']])(
  'cleanup clears fresh cached first page and alternate filters (%s %s)',
  async (...parts) => {
    const prefix = parts.filter((key): key is string => typeof key === 'string')
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 10_000, retry: false } } })
    const first = [...prefix, { current: 1, keyword: 'deleted' }]
    const second = [...prefix, { current: 2, keyword: 'deleted' }]
    const other = [...prefix, { current: 1, keyword: 'other' }]
    const unrelated = ['unrelated']
    const stale = { data: ['removed'], total: 11 }
    const fresh = { data: [], total: 0 }
    client.setQueryData(first, stale)
    client.setQueryData(second, stale)
    client.setQueryData(other, stale)
    client.setQueryData(unrelated, 'keep')
    const readSecond = vi.fn(async () => fresh)
    const observer = new QueryObserver(client, { queryKey: second, queryFn: readSecond })
    const unsubscribe = observer.subscribe(() => {})
    try {
      expect(readSecond).not.toHaveBeenCalled() // all pages initially fresh
      await refreshLogPages(client, prefix)
      expect(readSecond).toHaveBeenCalledOnce()
      expect(client.getQueryData(second)).toEqual(fresh)
      expect(client.getQueryData(first)).toBeUndefined()
      expect(client.getQueryData(other)).toBeUndefined()
      expect(client.getQueryData(unrelated)).toBe('keep')
      const readFirst = vi.fn(async () => fresh)
      // Returning to page 1 must really fetch, not supply the still-fresh 10 old rows.
      expect(await client.fetchQuery({ queryKey: first, queryFn: readFirst })).toEqual(fresh)
      expect(readFirst).toHaveBeenCalledOnce()
    } finally {
      unsubscribe()
      client.clear()
    }
  },
)
