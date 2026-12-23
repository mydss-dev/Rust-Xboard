import { expect, it, vi } from 'vitest'
import { XboardApi, type RecordData } from '../src/api/client'
import {
  resetSnapshot,
  resetContext,
  resetSingleUser,
  bulkMailScope,
  bulkMailPreview,
  queueBulkMail,
  telegramSettings,
  registerTelegramWebhook,
} from '../src/domain/admin-actions'
import { requiresReview } from '../src/domain/mutation'
const canary = 'private-action-canary'
function fixture() {
  const user: RecordData = {
    id: 1,
    email: 'admin@fixture.invalid',
    u: 1024,
    d: 2048,
    transfer_enable: 1073741824,
    plan_id: 1,
    banned: false,
    expired_at: null,
    reset_count: 2,
    last_reset_at: 1,
    next_reset_at: null,
    token: canary,
  }
  let history: RecordData[] = [{ id: 5, trigger_source: 'auto', metadata: canary }],
    mode = 'normal',
    count = 2
  const settings = {
    telegram_bot_token: canary,
    telegram_webhook_url: 'https://hook.fixture.invalid',
  }
  const events: { path: string; body: RecordData | undefined }[] = []
  const expired = vi.fn()
  const fetcher = vi.fn<typeof fetch>(async (input, options) => {
    const url = new URL(String(input)),
      p = url.pathname.split('/fixture/')[1],
      body = options?.body ? JSON.parse(String(options.body)) : undefined
    events.push({ path: p, body })
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status })
    const failure = () => json({ message: canary, errors: { config: [canary] } }, Number(mode))
    if (p === 'user/getUserInfoById')
      return mode === 'read404' ? json({}, 404) : json({ data: user })
    if (p === 'plan/fetch') return json({ data: mode === 'missing-plan' ? [] : [{ id: 1, prices: {} }] })
    if (p?.includes('/history'))
      return json({
        data: {
          user: {
            id: 1,
            reset_count: user.reset_count,
            last_reset_at: user.last_reset_at,
            next_reset_at: user.next_reset_at,
          },
          history,
        },
      })
    if (p === 'traffic-reset/reset-user') {
      if (['400', '401', '403', '422', '500'].includes(mode)) return failure()
      const old = { upload: user.u, download: user.d }
      user.u = 0
      user.d = 0
      user.reset_count = Number(user.reset_count) + 1
      user.last_reset_at = 1796300000
      if (mode !== 'no-log')
        history = [
          {
            id: 6,
            trigger_source: 'manual',
            reset_type: 'monthly',
            old_traffic: old,
            metadata: canary,
          },
          ...history,
        ]
      if (mode === 'wrong-count') user.reset_count = 7
      if (mode === 'wrong-old') (history[0].old_traffic as RecordData).upload = 9
      if (mode === 'quota-change') user.transfer_enable = 5
      if (mode === 'null-u') user.u = null
      if (mode === 'post-read404') mode = 'read404'
      return json({
        data: mode === 'false' ? false : { user_id: 1, email: user.email, next_reset_at: null },
      })
    }
    if (p === 'user/fetch' && body?.filter?.some((f: RecordData) => f.id === 'id')) {
      const ids = body.filter.find((f: RecordData) => f.id === 'id').value
      const data = ids.includes(1) ? [user] : []
      return json({ data: { data, total: data.length, current_page: 1, per_page: 500, last_page: 1 } })
    }
    if (p === 'user/fetch')
      return json({ data: {
        data: Array.from({ length: count }, (_, i) => ({
          id: i + 1,
          email: 'user' + i + '@fixture.invalid',
          token: canary,
        })),
        total: count,
        current_page: 1,
        per_page: 20,
        last_page: 1,
      } })
    if (p === 'user/sendMail' && body?.preview) {
      const rows =
        body.scope === 'selected'
          ? body.user_ids.includes(1)
            ? [user]
            : []
          : Array.from({ length: count }, (_, i) => ({
              id: i + 1,
              email: 'user' + i + '@fixture.invalid',
              token: canary,
            }))
      return json({
        data: { count: rows.length, rows: rows.slice(0, 20), signature: 'a'.repeat(64) },
      })
    }
    if (p === 'user/sendMail' || p === 'config/setTelegramWebhook') {
      if (['400', '401', '403', '422', '500'].includes(mode)) return failure()
      if (mode === 'network') throw Error(canary)
      if (mode === 'html') return new Response(canary)
      return json({
        data:
          mode === 'false'
            ? false
            : p === 'user/sendMail'
              ? { sent: body.scope === 'selected' ? body.user_ids.length : count }
              : {
                  success: true,
                  webhook_url: 'https://fixture.invalid/?access_token=' + canary,
                  config: canary,
                },
      })
    }
    if (p === 'config/fetch') return json({ data: { telegram: settings } })
    throw Error('Unhandled fixture endpoint ' + p)
  })
  return {
    api: new XboardApi(
      { apiOrigin: 'https://fixture.invalid', securePath: 'fixture' },
      'Bearer fixture',
      fetcher,
      expired,
    ),
    user,
    settings,
    events,
    expired,
    setMode: (v: string) => (mode = v),
    setCount: (v: number) => (count = v),
  }
}
it('reset performs a fresh check, one minimal POST and user+new manual log readback without retaining metadata', async () => {
  const f = fixture(),
    before = await resetSnapshot(f.api, '1'),
    saved = await resetSingleUser(f.api, before)
  expect(saved.u).toBe(0)
  expect(saved.reset_count).toBe(3)
  expect(saved.token).toBeUndefined()
  expect(JSON.stringify(before)).not.toContain(canary)
  expect(f.events.filter((e) => e.body)).toEqual([
    { path: 'traffic-reset/reset-user', body: { user_id: 1 } },
  ])
  expect(f.events.at(-1)?.path).toContain('/history')
})
it.each(['0', '-1', '1x', '9007199254740992'])(
  'invalid reset ID %s makes no requests',
  async (id) => {
    const f = fixture()
    await expect(resetSnapshot(f.api, id)).rejects.toThrow()
    expect(f.events).toHaveLength(0)
  },
)
it.each([
  { banned: true },
  { expired_at: 1 },
  { plan_id: null },
  { reset_count: null },
  { u: -1 },
  { d: Number.MAX_SAFE_INTEGER },
  { transfer_enable: 'bad' },
])('ineligible or malformed user %# stops before reset', async (patch) => {
  const f = fixture()
  Object.assign(f.user, patch)
  await expect(resetSnapshot(f.api, '1')).rejects.toThrow()
  expect(f.events.some((e) => e.body)).toBe(false)
})
it('dangling plan reference is rejected', async () => {
  const f = fixture()
  f.setMode('missing-plan')
  await expect(resetSnapshot(f.api, '1')).rejects.toThrow('套餐不存在')
})
it('an ineligible user can still inspect reset history without exposing credentials or allowing a write', async () => {
  const f = fixture()
  f.user.banned = true
  const context = await resetContext(f.api, '1')
  expect(context.unavailable).toContain('未封禁')
  expect(context.history).toHaveLength(1)
  expect(context.snapshot.user.email).toBe('admin@fixture.invalid')
  expect(JSON.stringify(context)).not.toContain(canary)
  expect(f.events.some((e) => e.path === 'traffic-reset/reset-user')).toBe(false)
})
it('concurrent traffic changes require a new confirmation without writing', async () => {
  const f = fixture(),
    s = await resetSnapshot(f.api, '1')
  f.user.u = 8
  await expect(resetSingleUser(f.api, s)).rejects.toThrow('已变化')
  expect(f.events.some((e) => e.body)).toBe(false)
})
it.each(['no-log', 'wrong-count', 'wrong-old', 'quota-change', 'null-u', 'post-read404', 'false'])(
  'reset acknowledged but %s must require review',
  async (mode) => {
    const f = fixture(),
      s = await resetSnapshot(f.api, '1')
    f.setMode(mode)
    const e = await resetSingleUser(f.api, s).catch((e) => e)
    expect(requiresReview(e)).toBe(true)
    expect(JSON.stringify(e) + e.message).not.toContain(canary)
    expect(f.events.filter((e) => e.path === 'traffic-reset/reset-user')).toHaveLength(1)
  },
)
it.each([400, 401, 403, 422, 500])(
  'reset HTTP%s is sanitized and normal auth applies',
  async (status) => {
    const f = fixture(),
      s = await resetSnapshot(f.api, '1')
    f.setMode(String(status))
    const e = await resetSingleUser(f.api, s).catch((e) => e)
    expect(requiresReview(e)).toBe(status >= 500)
    expect(e.message + JSON.stringify(e)).not.toContain(canary)
    expect(f.expired).toHaveBeenCalledTimes([401, 403].includes(status) ? 1 : 0)
  },
)
it('mail scopes are explicit and do not inherit pagination or widen selected IDs', () => {
  expect(bulkMailScope('selected', [], '1, 2')).toEqual({ scope: 'selected', user_ids: [1, 2] })
  expect(bulkMailScope('all', [], '')).toEqual({ scope: 'all' })
  expect(bulkMailScope('filtered', [{ id: 'banned', value: 'eq:0' }], '')).toEqual({
    scope: 'filtered',
    filter: [{ id: 'banned', value: 'eq:0' }],
  })
})
it.each(['', '0', '1,1', '1x', '1,all', Array.from({ length: 501 }, (_, i) => i + 1).join(',')])(
  'invalid selected IDs %# cannot fall back to all',
  (ids) => expect(() => bulkMailScope('selected', [], ids)).toThrow(),
)
it('mail preview shows full recipient emails, discards credentials, and sends exact scope as plain text', async () => {
  const f = fixture(),
    scope = bulkMailScope('filtered', [{ id: 'banned', value: 'eq:0' }], ''),
    preview = await bulkMailPreview(f.api, scope)
  expect(preview.rows[0]).toEqual({ id: 1, email: 'user0@fixture.invalid' })
  expect(f.events[0].body).toEqual({ ...scope, preview: true })
  expect(JSON.stringify(preview)).not.toContain(canary)
  await queueBulkMail(f.api, scope, preview, 'Subject', '<b>plain text</b>')
  expect(f.events.filter((e) => e.path === 'user/sendMail' && !e.body?.preview)).toEqual([
    {
      path: 'user/sendMail',
      body: {
        scope: 'filtered',
        filter: [{ id: 'banned', value: 'eq:0' }],
        recipient_signature: 'a'.repeat(64),
        subject: 'Subject',
        content: '<b>plain text</b>',
      },
    },
  ])
})
it('selected mail preview rechecks exact recipient identity with one batched read', async () => {
  const f = fixture(),
    scope = bulkMailScope('selected', [], '1'),
    p = await bulkMailPreview(f.api, scope)
  expect(p.rows).toEqual([{ id: 1, email: 'admin@fixture.invalid' }])
  expect(f.events).toHaveLength(1)
  expect(f.events[0]).toEqual({
    path: 'user/sendMail',
    body: { scope: 'selected', user_ids: [1], preview: true },
  })
  f.user.email = 'another@fixture.invalid'
  await expect(queueBulkMail(f.api, scope, p, 'Subject', 'Content')).rejects.toThrow('范围已变化')
  expect(f.events.some((e) => e.path === 'user/sendMail' && !e.body?.preview)).toBe(false)
})
it('missing selected recipients cannot silently widen scope or enqueue', async () => {
  const f = fixture()
  await expect(bulkMailPreview(f.api, bulkMailScope('selected', [], '1,9'))).rejects.toThrow(
    '读取不完整',
  )
  expect(f.events.some((e) => e.path === 'user/sendMail' && !e.body?.preview)).toBe(false)
})
it('mail follows required-only backend validation without invented length caps', async () => {
  const f = fixture(),
    scope = bulkMailScope('all', [], ''),
    p = await bulkMailPreview(f.api, scope)
  await queueBulkMail(f.api, scope, p, 'S'.repeat(256), 'C'.repeat(100001))
  expect(f.events.filter((e) => e.path === 'user/sendMail' && !e.body?.preview)).toHaveLength(1)
  await expect(queueBulkMail(f.api, scope, p, ' ', 'body')).rejects.toThrow('请填写')
})
it('mail recipient count changes block enqueue', async () => {
  const f = fixture(),
    scope = bulkMailScope('all', [], ''),
    p = await bulkMailPreview(f.api, scope)
  f.setCount(3)
  await expect(queueBulkMail(f.api, scope, p, 'S', 'C')).rejects.toThrow('范围已变化')
  expect(f.events.some((e) => e.path === 'user/sendMail' && !e.body?.preview)).toBe(false)
})
it.each(['false', '500', 'network', 'html', '422', '401'])(
  'mail %s never retries and never exposes backend details',
  async (mode) => {
    const f = fixture(),
      scope = bulkMailScope('all', [], ''),
      p = await bulkMailPreview(f.api, scope)
    f.setMode(mode)
    const e = await queueBulkMail(f.api, scope, p, 'S', 'C').catch((e) => e)
    expect(requiresReview(e)).toBe(!['422', '401'].includes(mode))
    expect(e.message + JSON.stringify(e)).not.toContain(canary)
    expect(f.events.filter((e) => e.path === 'user/sendMail' && !e.body?.preview)).toHaveLength(1)
  },
)
it('invalid mail scope cannot invoke backend fallback-to-all', async () => {
  const f = fixture()
  await expect(bulkMailPreview(f.api, { scope: 'unknown' })).rejects.toThrow()
  expect(f.events).toHaveLength(0)
})
it('Webhook uses saved config with an empty POST and discards signed URL', async () => {
  const f = fixture()
  expect(telegramSettings({ telegram: { ...f.settings, extra: 1 } })).toEqual(f.settings)
  expect(await registerTelegramWebhook(f.api, { ...f.settings })).toBeUndefined()
  expect(f.events.filter((e) => e.body)).toEqual([{ path: 'config/setTelegramWebhook', body: {} }])
})
it('Webhook changed token blocks write', async () => {
  const f = fixture()
  await expect(
    registerTelegramWebhook(f.api, { ...f.settings, telegram_bot_token: 'other' }),
  ).rejects.toThrow('已变化')
  expect(f.events.some((e) => e.body)).toBe(false)
})
it('Webhook missing saved token blocks all calls', async () => {
  const f = fixture()
  await expect(registerTelegramWebhook(f.api, {})).rejects.toThrow('先保存')
  expect(f.events).toHaveLength(0)
})
it.each(['false', '400', '401', '403', '422', '500', 'network', 'html'])(
  'Webhook %s can be partial; review without raw token or retries',
  async (mode) => {
    const f = fixture()
    f.setMode(mode)
    const e = await registerTelegramWebhook(f.api, { ...f.settings }).catch((e) => e)
    expect(requiresReview(e)).toBe(true)
    expect(e.message + JSON.stringify(e)).not.toContain(canary)
    expect(f.events.filter((e) => e.path === 'config/setTelegramWebhook')).toHaveLength(1)
  },
)
