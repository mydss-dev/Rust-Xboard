import { expect, it, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  changeRedisCache,
  fetchRedisCache,
  parseRedisCacheStatus,
  redisCacheControls,
} from '../src/domain/redis-cache'
import { ReviewRequiredError } from '../src/domain/mutation'

const disabled = {
  configured: false,
  enabled: false,
  connected: false,
  cluster: false,
  cluster_configured: false,
  standalone_configured: false,
  state: 'disabled' as const,
  message: '未配置环境变量 REDIS_URL',
}
const fallback = {
  ...disabled,
  enabled: true,
  state: 'fallback' as const,
  message: '已自动回退到 PostgreSQL',
  last_error: '未配置环境变量 REDIS_URL',
}
const configured = { ...disabled, configured: true, standalone_configured: true }
const active = { ...configured, enabled: true, connected: true, state: 'active' as const }
const cluster = { ...active, cluster: true, cluster_configured: true }
const response = (data: unknown) => new Response(JSON.stringify({ data }))
const api = (fetch: typeof globalThis.fetch) =>
  new XboardApi(
    { apiOrigin: 'https://example.invalid', securePath: 'fixture' },
    'Bearer mock',
    fetch,
  )

it('reads the real Rust status DTO without inventing missing or stale status', async () => {
  const fetch = vi.fn().mockResolvedValue(response(fallback))
  expect(await fetchRedisCache(api(fetch))).toEqual(fallback)
  expect(fetch.mock.calls[0][0]).toBe('https://example.invalid/api/v2/fixture/system/redisCache')
  expect(fetch.mock.calls[0][1].method).toBe('GET')
  expect(() => parseRedisCacheStatus({ state: 'disabled' })).toThrow()
  expect(() => parseRedisCacheStatus({ ...active, connected: false })).toThrow('状态不一致')
  expect(() => parseRedisCacheStatus({ ...fallback, enabled: false })).toThrow('状态不一致')
})
it('disabled/unconfigured controls and fallback closure use reported capabilities', () => {
  expect(redisCacheControls(disabled)).toEqual({ toggleEnabled: false, toggleMode: false })
  expect(redisCacheControls(fallback)).toEqual({ toggleEnabled: true, toggleMode: false })
  expect(redisCacheControls(configured)).toEqual({ toggleEnabled: true, toggleMode: false })
  expect(redisCacheControls({ ...cluster, standalone_configured: false }).toggleMode).toBe(false)
  expect(redisCacheControls(cluster).toggleMode).toBe(true)
})
it('disabling fallback uses one POST and rereads the real endpoint', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(response(fallback))
    .mockResolvedValueOnce(response(disabled))
    .mockResolvedValueOnce(response(disabled))
  expect(await changeRedisCache(api(fetch), fallback, { enabled: false })).toEqual(disabled)
  expect(fetch.mock.calls.map((call) => call[1].method)).toEqual(['GET', 'POST', 'GET'])
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ enabled: false })
})
it('enabling and changing configured mode preserve both actual flags', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(response(configured))
    .mockResolvedValueOnce(response(active))
    .mockResolvedValueOnce(response(active))
  expect(await changeRedisCache(api(fetch), configured, { enabled: true })).toEqual(active)
  const current = { ...active, cluster_configured: true }
  const change = vi
    .fn()
    .mockResolvedValueOnce(response(current))
    .mockResolvedValueOnce(response(cluster))
    .mockResolvedValueOnce(response(cluster))
  expect(await changeRedisCache(api(change), current, { enabled: true, cluster: true })).toEqual(
    cluster,
  )
  expect(JSON.parse(change.mock.calls[1][1].body)).toEqual({ enabled: true, cluster: true })
})
it('missing environment variables or concurrent changes prevent a write', async () => {
  for (const [previous, fresh, payload] of [
    [disabled, disabled, { enabled: true }],
    [disabled, disabled, { enabled: false, cluster: true }],
    [configured, disabled, { enabled: true }],
  ] as const) {
    const fetch = vi.fn().mockResolvedValueOnce(response(fresh))
    await expect(changeRedisCache(api(fetch), previous, payload)).rejects.toThrow()
    expect(fetch).toHaveBeenCalledTimes(1)
  }
})
it('backend rejection and uncertain readback do not retry a switch', async () => {
  const rejected = vi
    .fn()
    .mockResolvedValueOnce(response(configured))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Redis 连接测试失败，已继续使用 PostgreSQL' }), {
        status: 400,
      }),
    )
  await expect(changeRedisCache(api(rejected), configured, { enabled: true })).rejects.toThrow(
    'Redis 连接测试失败',
  )
  expect(rejected).toHaveBeenCalledTimes(2)
  const mismatch = vi
    .fn()
    .mockResolvedValueOnce(response(configured))
    .mockResolvedValueOnce(response(active))
    .mockResolvedValueOnce(response(configured))
  await expect(
    changeRedisCache(api(mismatch), configured, { enabled: true }),
  ).rejects.toBeInstanceOf(ReviewRequiredError)
  expect(mismatch).toHaveBeenCalledTimes(3)
  const unavailable = vi
    .fn()
    .mockResolvedValueOnce(response(configured))
    .mockResolvedValueOnce(response(active))
    .mockRejectedValueOnce(new Error('network'))
  await expect(
    changeRedisCache(api(unavailable), configured, { enabled: true }),
  ).rejects.toBeInstanceOf(ReviewRequiredError)
  expect(unavailable).toHaveBeenCalledTimes(3)
})
