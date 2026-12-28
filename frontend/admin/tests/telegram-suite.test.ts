import { expect, it } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  type SuiteConfig,
  suiteGroups,
  decodeSuiteConfig,
  suitePayload,
  saveSuiteConfig,
  suiteBackup,
  previewSuiteRestore,
  restoreSuiteConfig,
  suiteDashboard,
  suiteLogs,
  suiteLogTabs,
  previewSuiteCleanup,
  applySuiteCleanup,
  syncSuiteCommands,
} from '../src/domain/telegram-suite'
const stringDefaults: Record<string, string> = {
  ticket_image_hosts: '',
  group_join_url: '',
  security_mail_subject: '{{site}} 账号安全提醒：{{event}}',
  security_mail_html: '<p>{{event}}</p>',
  checkin_reward_type: 'traffic',
  engagement_group_whitelist: '',
  engagement_group_chats: '',
  jackpot_period: 'week',
  jackpot_reward_type: 'traffic',
  report_chats: '',
}
const numberDefaults: Record<string, number> = {
  checkin_reward_min: 100,
  checkin_reward_max: 1024,
  checkin_reward_decimals: 1,
  checkin_group_cleanup_seconds: 0,
  engagement_group_cleanup_seconds: 0,
  jackpot_reward_amount: 1024,
  alert_traffic_gb: 50,
  broadcast_batch_size: 50,
  chat_cleanup_delay_seconds: 300,
}
const textKeys = [
  'ticket_image_hosts',
  'security_mail_html',
  'engagement_group_whitelist',
  'engagement_group_chats',
  'report_chats',
]
const values = Object.fromEntries(
  suiteGroups.flatMap(([, keys]) =>
    keys.map((key) => [key, stringDefaults[key] ?? numberDefaults[key] ?? false]),
  ),
)
function config(changes: Record<string, boolean | number | string> = {}): SuiteConfig {
  const current = { ...values, ...changes }
  return {
    items: Object.entries(current).map(([key, value]) => ({
      key,
      label: key,
      description: 'fixture',
      kind:
        typeof value === 'boolean'
          ? 'boolean'
          : typeof value === 'number'
            ? 'number'
            : textKeys.includes(key)
              ? 'text'
              : 'string',
      value,
      default: values[key],
    })),
    values: current,
  }
}
const before = config()
const json = (data: unknown) => new Response(JSON.stringify({ data }))
const failed = () =>
  new Response(JSON.stringify({ status: 'fail', message: '后端操作失败' }), { status: 400 })
const api = (responses: Response[], calls: unknown[][] = []) =>
  new XboardApi(
    { apiOrigin: 'https://fixture.invalid', securePath: 'fixture' },
    '',
    async (url, opts) => {
      const u = new URL(String(url))
      calls.push([
        u.pathname + u.search,
        opts?.method,
        opts?.body ? JSON.parse(String(opts.body)) : undefined,
      ])
      if (!responses.length) throw Error('unexpected API call')
      return responses.shift()!
    },
  )
const prefix = '/api/v2/fixture/system/telegram-suite/'
it('decodes all 42 server-defined fields and validates actual bounds and choices', () => {
  expect(before.items).toHaveLength(42)
  expect(decodeSuiteConfig(before)).toEqual(before)
  expect(() => decodeSuiteConfig({ ...before, items: before.items.slice(1) })).toThrow('不完整')
  expect(
    suitePayload(before, {
      checkin_reward_min: '12.5',
      broadcast_batch_size: '100',
      admin_enabled: true,
    }),
  ).toEqual({ checkin_reward_min: 12.5, broadcast_batch_size: 100, admin_enabled: true })
  for (const changes of [
    { broadcast_batch_size: '' },
    { broadcast_batch_size: 201 },
    { chat_cleanup_delay_seconds: 169201 },
    { checkin_reward_decimals: 1.5 },
    { jackpot_period: 'year' },
    { telegram_bot_token: 'fixture' },
  ])
    expect(() => suitePayload(before, changes)).toThrow()
})
it('POST saves only changed keys and rejects skipped acknowledgement, stale readback and real API failure', async () => {
  const after = config({ notify_staff: true }),
    calls: unknown[][] = []
  expect(
    await saveSuiteConfig(
      api(
        [json(before), json({ saved: ['notify_staff'], values: after.values }), json(after)],
        calls,
      ),
      before,
      { notify_staff: true },
    ),
  ).toEqual(after)
  expect(calls).toEqual([
    [prefix + 'config', 'GET', undefined],
    [prefix + 'config', 'POST', { values: { notify_staff: true } }],
    [prefix + 'config', 'GET', undefined],
  ])
  await expect(
    saveSuiteConfig(
      api([json(before), json({ saved: [], values: before.values }), json(before)]),
      before,
      { notify_staff: true },
    ),
  ).rejects.toThrow('未确认')
  await expect(
    saveSuiteConfig(
      api([json(before), json({ saved: ['notify_staff'], values: after.values }), json(before)]),
      before,
      { notify_staff: true },
    ),
  ).rejects.toThrow('notify_staff')
  await expect(saveSuiteConfig(api([json(after)]), before, { notify_staff: true })).rejects.toThrow(
    '配置已变化',
  )
  await expect(
    saveSuiteConfig(api([json(before), failed()]), before, { notify_staff: true }),
  ).rejects.toThrow('后端操作失败')
})
it('retains exact backend empty-string default semantics', async () => {
  const changed = config({ security_mail_subject: 'custom' })
  expect(
    await saveSuiteConfig(
      api([
        json(changed),
        json({ saved: ['security_mail_subject'], values: before.values }),
        json(before),
      ]),
      changed,
      { security_mail_subject: '' },
    ),
  ).toEqual(before)
})
it('only exports whitelisted backup data and applies checked preview without silent partial restore', async () => {
  const backup = { format: 'telegram_suite_config_v1', values: before.values }
  expect(await suiteBackup(api([json(backup)]), before)).toEqual(backup)
  await expect(
    suiteBackup(
      api([json({ ...backup, values: { ...before.values, telegram_bot_token: 'hidden' } })]),
      before,
    ),
  ).rejects.toThrow('备份格式')
  const input = { format: 'telegram_suite_config_v1', values: { notify_staff: true } },
    after = config({ notify_staff: true }),
    changes = ['notify_staff：false → true'],
    calls: unknown[][] = []
  const preview = await previewSuiteRestore(
    api([json(before), json({ applied: false, changes })], calls),
    before,
    JSON.stringify(input),
  )
  expect(
    await restoreSuiteConfig(
      api([json(before), json({ applied: true, changes }), json(after)], calls),
      preview,
    ),
  ).toEqual(after)
  expect(calls.filter((c) => c[1] === 'POST')).toEqual([
    [prefix + 'restore', 'POST', { json: input, confirm: false }],
    [prefix + 'restore', 'POST', { json: input, confirm: true }],
  ])
  await expect(
    previewSuiteRestore(
      api([json(before), json({ applied: false, changes: [] })]),
      before,
      JSON.stringify(input),
    ),
  ).rejects.toThrow('缺少')
  await expect(
    restoreSuiteConfig(
      api([json(before), json({ applied: true, changes: [] }), json(after)]),
      preview,
    ),
  ).rejects.toThrow('预览不一致')
  await expect(
    previewSuiteRestore(
      api([]),
      before,
      JSON.stringify({ format: input.format, values: { admin_password_hash: 'hidden' } }),
    ),
  ).rejects.toThrow('未知')
})
it('uses all real GET list paths, scoped filters and strict pagination; rejects a backend error instead of empty', async () => {
  for (const tab of Object.keys(suiteLogTabs) as (keyof typeof suiteLogTabs)[]) {
    const calls: unknown[][] = []
    const row = { id: 1 }
    expect(
      await suiteLogs(
        api([json({ list: [row], total: 21, current: 2, page_size: 20 })], calls),
        tab,
        2,
        20,
      ),
    ).toEqual({ list: [row], total: 21, current: 2, size: 20 })
    expect(calls).toEqual([[prefix + tab + '?current=2&page_size=20', 'GET', undefined]])
  }
  const calls: unknown[][] = []
  await suiteLogs(
    api([json({ list: [], total: 0, current: 1, page_size: 20 })], calls),
    'audit',
    1,
    20,
    { action: 'bind', user_id: '15' },
  )
  expect(calls[0][0]).toBe(prefix + 'audit?current=1&page_size=20&action=bind&user_id=15')
  await expect(suiteLogs(api([]), 'reports', 1, 20, { status: 'sent' })).rejects.toThrow('筛选')
  await expect(suiteLogs(api([failed()]), 'delivery', 1, 20)).rejects.toThrow('后端操作失败')
  await expect(suiteDashboard(api([json({ bound_users: 0 })]))).rejects.toThrow('概览格式')
  expect(
    await suiteDashboard(
      api([
        json({
          bound_users: 0,
          checkins_today: 0,
          delivery_by_status: [],
          latest_jackpot: null,
          latest_report: null,
          latest_broadcast: null,
        }),
      ]),
    ),
  ).toHaveProperty('bound_users', 0)
})
it('preview cleanup fixes cutoff, rechecks count and validates actual deletion; sync requires explicit acknowledgement', async () => {
  const calls: unknown[][] = []
  const preview = await previewSuiteCleanup(
    api([json({ matched: 4, deleted: 0 })], calls),
    'checkins',
    '30d',
    null,
  )
  expect(preview.before).not.toBeNull()
  expect(
    await applySuiteCleanup(
      api([json({ matched: 4, deleted: 0 }), json({ matched: 4, deleted: 4 })], calls),
      preview,
    ),
  ).toBe(4)
  expect(calls.map((r) => r[2])).toEqual([
    { kind: 'checkin', range: '30d', before: preview.before, dry_run: true },
    { kind: 'checkin', range: '30d', before: preview.before, dry_run: true },
    { kind: 'checkin', range: '30d', before: preview.before, dry_run: false },
  ])
  await expect(applySuiteCleanup(api([json({ matched: 5, deleted: 0 })]), preview)).rejects.toThrow(
    '数量已变化',
  )
  await expect(
    applySuiteCleanup(
      api([json({ matched: 4, deleted: 0 }), json({ matched: 4, deleted: 1 })]),
      preview,
    ),
  ).rejects.toThrow('数量与预览不一致')
  await expect(syncSuiteCommands(api([json({ synced: false })]))).rejects.toThrow('同步未确认')
  await expect(syncSuiteCommands(api([json({ synced: true })]))).resolves.toBeUndefined()
})
