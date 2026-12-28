import { describe, it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  securityList,
  securityDashboard,
  securityIpDetail,
  securityConfig,
  saveSecurityConfig,
  setGuardBan,
  cancelRiskBurn,
  cleanSecurityLogs,
} from '../src/domain/subscribe-security'
const config = { apiOrigin: 'https://backend.example', securePath: 'fixture' }
function fixture(data: unknown, status = 200) {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ data }), { status }))
  const api = new XboardApi(config, 'Bearer fixture', fetcher)
  const request = () => {
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    return { url, method: init.method, body: init.body ? JSON.parse(String(init.body)) : undefined }
  }
  return { api, fetcher, request }
}
const guard = {
  max_unique_ips: 5,
  time_window_hours: 24,
  action_mode: 'alert_only',
  enable_subnet_grouping: false,
  ip_whitelist: '',
  enable_telegram_notify: true,
  rate_limit_seconds: 60,
  log_retention_days: 30,
  exclude_admin: true,
  ban_reason: '订阅共享滥用',
}
const risk = {
  ip_limit_enabled: false,
  max_unique_ips: 3,
  ip_window_seconds: 3600,
  ip_block_seconds: 3600,
  ip_action: 'alert_only',
  rate_enabled: false,
  max_pulls: 5,
  rate_window_seconds: 3600,
  rate_block_seconds: 300,
  rate_action: 'alert_only',
  ua_blacklist_enabled: false,
  ua_blacklist: '',
  ua_action: 'alert_only',
  burn_enabled: false,
  burn_delay_seconds: 60,
  exclude_admin: true,
}
describe('real Rust subscription safety DTOs', () => {
  it('uses the two-field page contract and preserves false success filter', async () => {
    const log = {
      id: 1,
      user_id: null,
      email: null,
      ip: '192.0.2.1',
      ip_region: null,
      client: 'unknown',
      user_agent: null,
      token_prefix: null,
      success: false,
      failure_reason: 'invalid token',
      created_at: 1735459200,
      user_banned: false,
    }
    const f = fixture({ data: [log], total: 1 })
    const query = { current: 2, page_size: 20, success: false, start_ts: 1735459200 }
    expect(await securityList(f.api, 'guard', 'logs', query)).toEqual({ data: [log], total: 1 })
    expect(f.request()).toEqual({
      url: 'https://backend.example/api/v2/fixture/system/subscribe-guard/logs',
      method: 'POST',
      body: query,
    })
  })
  it('rejects malformed data, never treats failed query as an empty page', async () => {
    const f = fixture({ data: [{ id: 1 }], total: 1 })
    await expect(securityList(f.api, 'risk', 'events', {})).rejects.toThrow('格式异常')
    await expect(securityList(f.api, 'guard', 'burns', {})).rejects.toThrow('无效')
    expect(f.fetcher).toHaveBeenCalledTimes(1)
  })
  it('uses real chrono ISO timestamp in per-IP detail, not the seconds used in list', async () => {
    const data = {
      user_id: 4,
      email: 'fixture@example.test',
      hours: 24,
      unique_ips: 1,
      total_pulls: 2,
      ips: [{ ip: '192.0.2.1', region: null, pull_count: 2, last_pull: '2026-12-28T00:00:00Z' }],
    }
    const f = fixture(data)
    expect(await securityIpDetail(f.api, 4, 24)).toEqual(data)
    expect(f.request().body).toEqual({ user_id: 4, hours: 24 })
  })
  it('only reads dashboard statistics; rejects missing counts', async () => {
    const data = { today_allowed: 1, today_blocked: 0, pending_burns: 0, total_events: 1 }
    const f = fixture(data)
    expect(await securityDashboard(f.api, 'risk')).toEqual(data)
    expect(f.request().method).toBe('GET')
    await expect(securityDashboard(fixture({}).api, 'guard')).rejects.toThrow()
  })
  it.each([
    ['guard', guard],
    ['risk', risk],
  ] as const)(
    'round-trips all existing %s settings with no defaults or additional fields',
    async (area, data) => {
      const f = fixture(data)
      expect(await securityConfig(f.api, area)).toEqual(data)
      expect(f.request().method).toBe('GET')
      const write = fixture(true)
      await saveSecurityConfig(write.api, area, data)
      expect(write.request().body).toEqual(data)
    },
  )
  it('rejects invalid threshold and false config success', async () => {
    const f = fixture(false)
    await expect(
      saveSecurityConfig(f.api, 'risk', { ...risk, ip_window_seconds: 0 }),
    ).rejects.toThrow('超出')
    expect(f.fetcher).not.toHaveBeenCalled()
    await expect(saveSecurityConfig(f.api, 'guard', guard)).rejects.toThrow('未确认')
  })
  it('requires actual success for explicit manual ban/unban operations', async () => {
    const f = fixture(true)
    await setGuardBan(f.api, 4, true)
    expect(f.request()).toEqual({
      url: 'https://backend.example/api/v2/fixture/system/subscribe-guard/ban',
      method: 'POST',
      body: { user_id: 4 },
    })
    await expect(setGuardBan(fixture(false).api, 4, false)).rejects.toThrow('未确认')
  })
  it('checks cancelled boolean rather than truthiness of the returned object', async () => {
    const f = fixture({ cancelled: false })
    await expect(cancelRiskBurn(f.api, { user_id: 4, status: 'rotated' })).rejects.toThrow(
      '不可取消',
    )
    expect(f.fetcher).not.toHaveBeenCalled()
    await expect(cancelRiskBurn(f.api, { user_id: 4, status: 'pending' })).rejects.toThrow('未确认')
    expect(f.request().body).toEqual({ user_id: 4 })
    await cancelRiskBurn(fixture({ cancelled: true }).api, { user_id: 4, status: 'pending' })
  })
  it('uses days for guard and inclusive timestamp range for risk, rejects zero days', async () => {
    const f = fixture({ deleted: 2 })
    expect(await cleanSecurityLogs(f.api, 'guard', 30, 1735459200)).toBe(2)
    expect(f.request().body).toEqual({ days: 30 })
    const r = fixture({ deleted: 0 })
    expect(await cleanSecurityLogs(r.api, 'risk', 30, 1735459200)).toBe(0)
    expect(r.request().body).toEqual({ start_at: 0, end_at: 1735459200 - 30 * 86400 })
    const invalid = fixture({})
    await expect(cleanSecurityLogs(invalid.api, 'guard', 0)).rejects.toThrow('保留天数')
    expect(invalid.fetcher).not.toHaveBeenCalled()
    await expect(cleanSecurityLogs(invalid.api, 'risk', 30)).rejects.toThrow('字段格式异常')
  })
})
