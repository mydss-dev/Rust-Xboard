import { isRecord, type RecordData, type XboardApi } from '@/api/client'
import { canonical, ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
import type { FieldSpec } from '@/domain/forms'

const path = 'system/telegram-suite/'
export const suiteGroups = [
  [
    '基础配置',
    [
      'admin_enabled',
      'self_service',
      'ticket_notify',
      'ticket_image_hosts_enabled',
      'ticket_image_hosts',
      'group_join_url',
      'notify_staff',
      'self_reset_enabled',
      'bot_payment_enabled',
      'group_verify_enabled',
    ],
  ],
  [
    '通知',
    [
      'payment_notify',
      'order_notify',
      'reminder_enabled',
      'reminder_email',
      'security_tg',
      'security_email',
      'security_mail_subject',
      'security_mail_html',
    ],
  ],
  [
    '签到与排行',
    [
      'checkin_enabled',
      'checkin_reward_type',
      'checkin_reward_min',
      'checkin_reward_max',
      'checkin_reward_decimals',
      'engagement_group_whitelist',
      'checkin_group_cleanup_seconds',
      'engagement_enabled',
      'engagement_group_chats',
      'engagement_group_cleanup_seconds',
      'engagement_pin_rank',
      'engagement_summary_enabled',
    ],
  ],
  ['奖池', ['jackpot_enabled', 'jackpot_period', 'jackpot_reward_type', 'jackpot_reward_amount']],
  ['报表与告警', ['report_enabled', 'report_chats', 'alert_enabled', 'alert_traffic_gb']],
  ['广播', ['broadcast_enabled', 'broadcast_batch_size']],
  ['对话清理', ['chat_cleanup_enabled', 'chat_cleanup_delay_seconds']],
] as const
const suiteKeys = suiteGroups.flatMap(([, keys]) => [...keys]) as readonly string[]
export type SuiteItem = {
  key: string
  kind: 'boolean' | 'number' | 'string' | 'text'
  label: string
  description: string
  value: boolean | number | string
  default: boolean | number | string
}
export type SuiteConfig = { items: SuiteItem[]; values: RecordData }
const validType = (kind: string, value: unknown) =>
  kind === 'boolean'
    ? typeof value === 'boolean'
    : kind === 'number'
      ? typeof value === 'number' && Number.isFinite(value)
      : ['string', 'text'].includes(kind) && typeof value === 'string'
export function decodeSuiteConfig(raw: unknown): SuiteConfig {
  if (!isRecord(raw) || !Array.isArray(raw.items) || !isRecord(raw.values))
    throw Error('Telegram 套件配置格式异常')
  const values = raw.values,
    keys = new Set<string>()
  for (const item of raw.items) {
    if (
      !isRecord(item) ||
      typeof item.key !== 'string' ||
      !suiteKeys.includes(item.key) ||
      keys.has(item.key) ||
      typeof item.kind !== 'string' ||
      typeof item.label !== 'string' ||
      typeof item.description !== 'string' ||
      !validType(item.kind, item.value) ||
      !validType(item.kind, item.default) ||
      canonical(item.value) !== canonical(values[item.key])
    )
      throw Error('Telegram 套件字段格式异常')
    keys.add(item.key)
  }
  if (keys.size !== suiteKeys.length || Object.keys(values).length !== suiteKeys.length)
    throw Error('Telegram 套件配置字段不完整')
  return { items: raw.items as SuiteItem[], values }
}
export async function suiteConfig(api: XboardApi, signal?: AbortSignal) {
  return decodeSuiteConfig(await api.admin(path + 'config', undefined, { signal }))
}
const rangeBounds: Record<string, [number, number, boolean?]> = {
  checkin_reward_min: [0, 10000],
  checkin_reward_max: [0, 10000],
  checkin_reward_decimals: [0, 2, true],
  checkin_group_cleanup_seconds: [0, 600, true],
  engagement_group_cleanup_seconds: [0, 600, true],
  chat_cleanup_delay_seconds: [0, 169200, true],
  jackpot_reward_amount: [0, 10000],
  alert_traffic_gb: [0, 100000],
  broadcast_batch_size: [1, 200, true],
}
const choices: Record<string, [string, string][]> = {
  checkin_reward_type: [
    ['traffic', '流量（MB）'],
    ['balance', '余额（元）'],
  ],
  jackpot_reward_type: [
    ['traffic', '流量（MB）'],
    ['balance', '余额（元）'],
  ],
  jackpot_period: [
    ['day', '每日'],
    ['week', '每周'],
    ['month', '每月'],
  ],
}
export function suiteField(item: SuiteItem): FieldSpec {
  const bounds = rangeBounds[item.key]
  return {
    key: item.key,
    label: item.label,
    kind: item.kind === 'text' ? 'textarea' : item.kind === 'string' ? 'text' : item.kind,
    help: item.description || undefined,
    ...(bounds ? { min: bounds[0], max: bounds[1], integer: bounds[2] } : {}),
    ...(choices[item.key] ? { options: choices[item.key] } : {}),
  }
}
function configValue(item: SuiteItem, value: unknown): boolean | string | number {
  const fail = () => {
    throw Error(item.label + '：值无效')
  }
  if (item.kind === 'boolean') {
    if (typeof value !== 'boolean') return fail()
    return value
  }
  if (item.kind === 'number') {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return fail()
    const n = Number(value),
      bounds = rangeBounds[item.key]
    if (
      !Number.isFinite(n) ||
      (bounds && (n < bounds[0] || n > bounds[1] || (bounds[2] && !Number.isInteger(n))))
    )
      return fail()
    return n
  }
  if (
    typeof value !== 'string' ||
    Array.from(value).length > (item.kind === 'text' ? 15000 : 1000) ||
    (choices[item.key] && !choices[item.key].some(([key]) => key === value))
  )
    return fail()
  return value
}
export function suitePayload(source: SuiteConfig, draft: RecordData): RecordData {
  const payload: RecordData = {}
  for (const [key, value] of Object.entries(draft)) {
    const item = source.items.find((item) => item.key === key)
    if (!item) throw Error('未知 Telegram 套件配置项：' + key)
    payload[key] = configValue(item, value)
  }
  return payload
}
function expectedValue(source: SuiteConfig, key: string, value: unknown) {
  // The Rust load_config falls back to the field's declared default for an empty string.
  return value === '' ? (source.items.find((item) => item.key === key)?.default ?? '') : value
}
function verifyValues(source: SuiteConfig, payload: RecordData, actual: unknown) {
  if (!isRecord(actual)) throw new ReadbackError(['配置格式'])
  const keys = Object.keys(source.values).filter(
    (key) =>
      canonical(actual[key]) !==
      canonical(
        Object.hasOwn(payload, key) ? expectedValue(source, key, payload[key]) : source.values[key],
      ),
  )
  if (keys.length) throw new ReadbackError(keys)
}
function verifyFresh(source: SuiteConfig, fresh: SuiteConfig) {
  if (canonical(source.values) !== canonical(fresh.values))
    throw Error('配置已变化，请重新加载核对')
}
export async function saveSuiteConfig(api: XboardApi, source: SuiteConfig, draft: RecordData) {
  const payload = suitePayload(source, draft),
    fresh = await suiteConfig(api)
  verifyFresh(source, fresh)
  if (!Object.keys(payload).length) throw Error('没有要保存的配置')
  let ack: unknown
  return verifiedMutation({
    write: async () => {
      ack = await api.admin(path + 'config', { values: payload })
      return true
    },
    read: () => suiteConfig(api),
    verify: (saved) => {
      if (
        !isRecord(ack) ||
        !Array.isArray(ack.saved) ||
        canonical([...ack.saved].sort()) !== canonical(Object.keys(payload).sort())
      )
        throw new ReadbackError(['未确认全部配置项'])
      verifyValues(fresh, payload, ack.values)
      verifyValues(fresh, payload, saved.values)
    },
  })
}
export async function suiteBackup(api: XboardApi, source: SuiteConfig) {
  const raw = await api.admin(path + 'backup')
  if (
    !isRecord(raw) ||
    raw.format !== 'telegram_suite_config_v1' ||
    !isRecord(raw.values) ||
    canonical(Object.keys(raw.values).sort()) !== canonical([...suiteKeys].sort())
  )
    throw Error('备份格式异常')
  suitePayload(source, raw.values)
  return raw
}
export type RestorePreview = {
  json: RecordData
  changes: string[]
  source: SuiteConfig
  payload: RecordData
}
export async function previewSuiteRestore(
  api: XboardApi,
  source: SuiteConfig,
  raw: string,
): Promise<RestorePreview> {
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    throw Error('备份必须是有效 JSON')
  }
  if (
    !isRecord(json) ||
    json.format !== 'telegram_suite_config_v1' ||
    !isRecord(json.values) ||
    !Object.keys(json.values).length
  )
    throw Error('备份格式无效')
  const payload = suitePayload(source, json.values)
  // Preview and apply exactly the same validated values, not differently typed input.
  const sanitized = { ...json, values: payload }
  const fresh = await suiteConfig(api)
  verifyFresh(source, fresh)
  const ack = await api.admin(path + 'restore', { json: sanitized, confirm: false })
  if (
    !isRecord(ack) ||
    ack.applied !== false ||
    !Array.isArray(ack.changes) ||
    !ack.changes.every((x) => typeof x === 'string')
  )
    throw Error('恢复预览结果无效')
  const expectedChanges = Object.keys(payload)
    .filter((key) => canonical(fresh.values[key]) !== canonical(payload[key]))
    .sort()
  if (
    canonical(ack.changes.map((line) => line.split('：', 1)[0]).sort()) !==
    canonical(expectedChanges)
  )
    throw Error('恢复预览缺少配置变更')
  return { json: sanitized, changes: ack.changes, source: fresh, payload }
}
export async function restoreSuiteConfig(api: XboardApi, preview: RestorePreview) {
  if (!preview.changes.length) throw Error('没有需要恢复的配置')
  const fresh = await suiteConfig(api)
  verifyFresh(preview.source, fresh)
  let ack: unknown
  return verifiedMutation({
    write: async () => {
      ack = await api.admin(path + 'restore', { json: preview.json, confirm: true })
      return true
    },
    read: () => suiteConfig(api),
    verify: (saved) => {
      if (
        !isRecord(ack) ||
        ack.applied !== true ||
        !Array.isArray(ack.changes) ||
        canonical([...ack.changes].sort()) !== canonical([...preview.changes].sort())
      )
        throw new ReadbackError(['恢复内容与预览不一致'])
      verifyValues(fresh, preview.payload, saved.values)
    },
  })
}
export const suiteLogTabs = {
  delivery: '投递',
  audit: '审计',
  checkins: '签到',
  jackpots: '奖池',
  broadcasts: '广播',
  reports: '报表',
} as const
export type SuiteLogTab = keyof typeof suiteLogTabs
export const suiteLogKind = {
  delivery: 'delivery',
  audit: 'audit',
  checkins: 'checkin',
  jackpots: 'jackpot',
  broadcasts: 'broadcast',
  reports: 'report',
} as const
export type SuiteLogFilter = { status?: string; kind?: string; action?: string; user_id?: string }
const count = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
export async function suiteLogs(
  api: XboardApi,
  tab: SuiteLogTab,
  current: number,
  size: number,
  filter: SuiteLogFilter = {},
  signal?: AbortSignal,
) {
  if (
    !Number.isInteger(current) ||
    current < 1 ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > 100
  )
    throw Error('分页参数无效')
  const params = new URLSearchParams({ current: String(current), page_size: String(size) })
  const permitted =
    tab === 'delivery'
      ? ['status', 'kind']
      : tab === 'audit'
        ? ['action', 'user_id']
        : tab === 'checkins'
          ? ['user_id']
          : []
  for (const [key, raw] of Object.entries(filter)) {
    const value = raw?.trim()
    if (!value) continue
    if (
      !permitted.includes(key) ||
      (key === 'user_id' &&
        (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1))
    )
      throw Error('筛选参数无效')
    params.set(key, value)
  }
  const raw = await api.admin(path + tab + '?' + params.toString(), undefined, { signal })
  if (
    !isRecord(raw) ||
    !Array.isArray(raw.list) ||
    !raw.list.every((row) => isRecord(row) && count(row.id) && row.id > 0) ||
    !count(raw.total) ||
    raw.current !== current ||
    raw.page_size !== size
  )
    throw Error('Telegram 套件列表格式异常')
  return { list: raw.list as RecordData[], total: raw.total, current, size }
}
export async function suiteDashboard(api: XboardApi, signal?: AbortSignal) {
  const raw = await api.admin(path + 'dashboard', undefined, { signal })
  if (
    !isRecord(raw) ||
    !count(raw.bound_users) ||
    !count(raw.checkins_today) ||
    !Array.isArray(raw.delivery_by_status) ||
    !raw.delivery_by_status.every(
      (row) => isRecord(row) && typeof row.status === 'string' && count(row.count),
    ) ||
    !['latest_jackpot', 'latest_report', 'latest_broadcast'].every(
      (key) => raw[key] === null || isRecord(raw[key]),
    )
  )
    throw Error('Telegram 套件概览格式异常')
  return {
    bound_users: raw.bound_users,
    checkins_today: raw.checkins_today,
    delivery_by_status: raw.delivery_by_status as { status: string; count: number }[],
    latest_jackpot: raw.latest_jackpot as RecordData | null,
    latest_report: raw.latest_report as RecordData | null,
    latest_broadcast: raw.latest_broadcast as RecordData | null,
  }
}
export async function syncSuiteCommands(api: XboardApi) {
  const raw = await api.admin(path + 'sync-commands', {})
  if (!isRecord(raw) || raw.synced !== true) throw new ReadbackError(['命令同步未确认'])
}
export type CleanupRange = '7d' | '30d' | '90d' | 'all'
export type CleanupPreview = {
  tab: SuiteLogTab
  range: CleanupRange
  before: string | null
  matched: number
}
async function cleanupRequest(
  api: XboardApi,
  tab: SuiteLogTab,
  range: CleanupRange,
  before: string | null,
  dry_run: boolean,
) {
  if (
    !Object.hasOwn(suiteLogKind, tab) ||
    !['7d', '30d', '90d', 'all'].includes(range) ||
    (before !== null && (!Number.isFinite(Date.parse(before)) || Date.parse(before) > Date.now()))
  )
    throw Error('清理范围无效')
  const raw = await api.admin(
    path + 'cleanup',
    { kind: suiteLogKind[tab], range, before, dry_run },
    { mutating: !dry_run },
  )
  if (
    !isRecord(raw) ||
    !count(raw.matched) ||
    !count(raw.deleted) ||
    (dry_run && raw.deleted !== 0)
  )
    throw new ReadbackError(['清理结果无效'])
  return { matched: raw.matched, deleted: raw.deleted }
}
export async function previewSuiteCleanup(
  api: XboardApi,
  tab: SuiteLogTab,
  range: CleanupRange,
  before: string | null,
): Promise<CleanupPreview> {
  const cutoff =
    before ??
    (range === 'all'
      ? null
      : new Date(Date.now() - Number.parseInt(range) * 86400000).toISOString())
  const result = await cleanupRequest(api, tab, range, cutoff, true)
  return { tab, range, before: cutoff, matched: result.matched }
}
export async function applySuiteCleanup(api: XboardApi, preview: CleanupPreview) {
  if (!preview.matched) throw Error('没有可清理的记录')
  const fresh = await previewSuiteCleanup(api, preview.tab, preview.range, preview.before)
  if (fresh.matched !== preview.matched) throw Error('待清理数量已变化，请重新预览')
  const result = await cleanupRequest(api, preview.tab, preview.range, preview.before, false)
  if (result.matched !== preview.matched || result.deleted !== preview.matched)
    throw new ReadbackError(['清理数量与预览不一致'])
  return result.deleted
}
