import { ApiError, isRecord, records, type RecordData, type XboardApi } from '@/api/client'

export type SecurityArea = 'guard' | 'risk'
export type SecurityTab = 'logs' | 'user-stats' | 'abuse' | 'events' | 'burns'
const route = (area: SecurityArea, endpoint: string) => 'system/subscribe-' + area + '/' + endpoint
type Kind = 'number' | 'string' | 'boolean' | 'number?' | 'string?' | 'array' | 'any'
type Schema = Record<string, Kind>
function checked(value: unknown, schema: Schema): RecordData {
  if (!isRecord(value)) throw new ApiError('订阅安全接口响应格式异常')
  for (const [key, kind] of Object.entries(schema)) {
    const v = value[key]
    if (kind === 'any' && Object.hasOwn(value, key)) continue
    if (kind.endsWith('?') && v === null) continue
    if (
      kind.startsWith('number')
        ? typeof v !== 'number' || !Number.isSafeInteger(v)
        : kind === 'array'
          ? !Array.isArray(v)
          : typeof v !== kind.replace('?', '')
    )
      throw new ApiError('订阅安全接口字段格式异常：' + key)
  }
  return value
}
export const dashboardLabels = {
  guard: {
    today_pulls: '今日拉取',
    today_users: '今日用户',
    suspicious_users: '可疑用户（24 小时 ≥ 3 IP）',
    total_abuse: '违规记录',
    total_logs: '拉取日志',
  },
  risk: {
    today_allowed: '今日放行',
    today_blocked: '今日拦截',
    pending_burns: '待轮换订阅',
    total_events: '风控事件',
  },
}
export async function securityDashboard(api: XboardApi, area: SecurityArea, signal?: AbortSignal) {
  return checked(
    await api.admin(route(area, 'dashboard'), undefined, { signal }),
    Object.fromEntries(Object.keys(dashboardLabels[area]).map((k) => [k, 'number'])),
  )
}
const fields = {
  logs: {
    id: 'number',
    user_id: 'number?',
    email: 'string?',
    ip: 'string',
    ip_region: 'string?',
    client: 'string',
    user_agent: 'string?',
    token_prefix: 'string?',
    success: 'boolean',
    failure_reason: 'string?',
    created_at: 'number',
    user_banned: 'boolean',
  },
  'user-stats': {
    user_id: 'number',
    email: 'string?',
    unique_ips: 'number',
    total_pulls: 'number',
    last_pull: 'number',
    user_banned: 'boolean',
  },
  abuse: {
    id: 'number',
    user_id: 'number',
    email: 'string?',
    unique_ip_count: 'number',
    ip_list: 'array',
    action_taken: 'string',
    details: 'any',
    created_at: 'number',
    user_banned: 'boolean',
  },
  events: {
    id: 'number',
    user_id: 'number',
    email: 'string?',
    ip: 'string?',
    ip_region: 'string?',
    user_agent: 'string?',
    decision: 'string',
    reason: 'string',
    response_status: 'number?',
    blocked_until: 'number?',
    created_at: 'number',
  },
  burns: {
    user_id: 'number',
    email: 'string?',
    first_success_at: 'number',
    expires_at: 'number',
    rotated_at: 'number?',
    cancelled_at: 'number?',
    status: 'string',
  },
} satisfies Record<SecurityTab, Schema>
export async function securityList(
  api: XboardApi,
  area: SecurityArea,
  tab: SecurityTab,
  query: RecordData,
  signal?: AbortSignal,
) {
  if ((area === 'guard') !== ['logs', 'user-stats', 'abuse'].includes(tab))
    throw new ApiError('无效的订阅安全列表')
  const response = checked(await api.admin(route(area, tab), query, { signal, mutating: false }), {
    data: 'array',
    total: 'number',
  })
  if (Number(response.total) < 0) throw new ApiError('分页总数无效')
  const data = records(response.data).map((row) => checked(row, fields[tab]))
  return { data, total: Number(response.total) }
}
export async function securityIpDetail(
  api: XboardApi,
  user_id: number,
  hours: number,
  signal?: AbortSignal,
) {
  const value = checked(
    await api.admin(
      route('guard', 'user-ip-detail'),
      { user_id, hours },
      { signal, mutating: false },
    ),
    {
      user_id: 'number',
      email: 'string?',
      hours: 'number',
      unique_ips: 'number',
      total_pulls: 'number',
      ips: 'array',
    },
  )
  return {
    ...value,
    unique_ips: Number(value.unique_ips),
    total_pulls: Number(value.total_pulls),
    ips: records(value.ips).map((ip) =>
      checked(ip, { ip: 'string', region: 'string?', pull_count: 'number', last_pull: 'string' }),
    ),
  }
}
export type ConfigField = {
  key: string
  label: string
  type: 'number' | 'boolean' | 'text' | 'textarea' | 'select'
  min?: number
  max?: number
  options?: [string, string][]
  placeholder?: string
}
const numberField = (key: string, label: string, min: number, max?: number): ConfigField => ({
  key,
  label,
  type: 'number',
  min,
  max,
})
const toggle = (key: string, label: string): ConfigField => ({ key, label, type: 'boolean' })
const select = (key: string, label: string, options: [string, string][]): ConfigField => ({
  key,
  label,
  type: 'select',
  options,
})
const actionOptions: [string, string][] = [
  ['alert_only', '仅告警'],
  ['deny', '拒绝请求'],
]
export const configGroups: Record<SecurityArea, { title: string; fields: ConfigField[] }[]> = {
  guard: [
    {
      title: '检测参数',
      fields: [
        numberField('max_unique_ips', '独立 IP 阈值', 1),
        numberField('time_window_hours', '检测窗口（小时）', 1),
        select('action_mode', '处理方式', [
          ['alert_only', '仅告警'],
          ['reset_only', '重置订阅凭据'],
          ['auto_ban', '封禁用户并重置凭据'],
        ]),
        toggle('enable_subnet_grouping', 'IPv4 同 /24 网段合并'),
        {
          key: 'ip_whitelist',
          label: 'IP 白名单（每行一个 IP 或 CIDR）',
          type: 'textarea',
          placeholder: '192.0.2.0/24',
        },
      ],
    },
    {
      title: '通知与日志',
      fields: [
        toggle('enable_telegram_notify', 'Telegram 告警'),
        numberField('rate_limit_seconds', '同用户同 IP 记录间隔（秒）', 0),
        numberField('log_retention_days', '日志保留天数', 0),
        toggle('exclude_admin', '排除管理员及员工'),
        { key: 'ban_reason', label: '封禁原因', type: 'text' },
      ],
    },
  ],
  risk: [
    {
      title: 'IP 限制',
      fields: [
        toggle('ip_limit_enabled', '启用 IP 限制'),
        numberField('max_unique_ips', '独立 IP 上限', 1, 100),
        numberField('ip_window_seconds', '统计窗口（秒）', 60, 604800),
        numberField('ip_block_seconds', '拦截时长（秒）', 0, 2592000),
        select('ip_action', 'IP 超限处理', actionOptions),
      ],
    },
    {
      title: '频率限制',
      fields: [
        toggle('rate_enabled', '启用频率限制'),
        numberField('max_pulls', '拉取次数上限', 1, 10000),
        numberField('rate_window_seconds', '统计窗口（秒）', 60, 2592000),
        numberField('rate_block_seconds', '拦截时长（秒）', 0, 2592000),
        select('rate_action', '频率超限处理', actionOptions),
      ],
    },
    {
      title: 'UA 黑名单',
      fields: [
        toggle('ua_blacklist_enabled', '启用 UA 黑名单'),
        {
          key: 'ua_blacklist',
          label: 'UA 黑名单（每行一个关键词）',
          type: 'textarea',
          placeholder: 'BadBot',
        },
        select('ua_action', '命中处理', actionOptions),
      ],
    },
    {
      title: '阅后即焚',
      fields: [
        toggle('burn_enabled', '首次成功拉取后定时轮换凭据'),
        numberField('burn_delay_seconds', '轮换延迟（秒）', 1, 2592000),
      ],
    },
    { title: '适用范围', fields: [toggle('exclude_admin', '排除管理员及员工')] },
  ],
}
function configFields(area: SecurityArea) {
  return configGroups[area].flatMap((g) => g.fields)
}
export function validateSecurityConfig(area: SecurityArea, value: unknown) {
  const fs = configFields(area)
  const row = checked(
    value,
    Object.fromEntries(
      fs.map((f) => [
        f.key,
        f.type === 'number' ? 'number' : f.type === 'boolean' ? 'boolean' : 'string',
      ]),
    ),
  )
  for (const f of fs) {
    const v = row[f.key]
    if (f.type === 'number' && (Number(v) < f.min! || (f.max !== undefined && Number(v) > f.max)))
      throw new ApiError(f.label + '超出允许范围')
    if (f.options && !f.options.some(([k]) => k === v)) throw new ApiError(f.label + '不受支持')
  }
  if (area === 'guard' && !String(row.ban_reason).trim()) throw new ApiError('封禁原因不能为空')
  return Object.fromEntries(fs.map((f) => [f.key, row[f.key]]))
}
export async function securityConfig(api: XboardApi, area: SecurityArea, signal?: AbortSignal) {
  return validateSecurityConfig(area, await api.admin(route(area, 'config'), undefined, { signal }))
}
async function requireTrue(response: unknown) {
  if (response !== true) throw new ApiError('操作未确认，请重新查询后核对', 0, {}, true)
}
export async function saveSecurityConfig(api: XboardApi, area: SecurityArea, value: RecordData) {
  await requireTrue(await api.admin(route(area, 'config'), validateSecurityConfig(area, value)))
}
export async function setGuardBan(api: XboardApi, user_id: number, ban: boolean) {
  if (!Number.isSafeInteger(user_id) || user_id <= 0) throw new ApiError('用户不存在')
  await requireTrue(await api.admin(route('guard', ban ? 'ban' : 'unban'), { user_id }))
}
export async function cancelRiskBurn(api: XboardApi, row: RecordData) {
  if (row.status !== 'pending' || !Number.isSafeInteger(row.user_id) || Number(row.user_id) <= 0)
    throw new ApiError('轮换记录不可取消')
  const result = await api.admin(route('risk', 'cancel-burn'), { user_id: row.user_id })
  await requireTrue(isRecord(result) && result.cancelled)
}
export async function cleanSecurityLogs(
  api: XboardApi,
  area: SecurityArea,
  days: number,
  now = Math.floor(Date.now() / 1000),
) {
  if (!Number.isSafeInteger(days) || days < 1 || days > Math.floor(now / 86400))
    throw new ApiError('请输入有效的保留天数（至少 1 天）')
  const result = checked(
    await api.admin(
      route(area, area === 'guard' ? 'clean-logs' : 'clean-events'),
      area === 'guard' ? { days } : { start_at: 0, end_at: now - days * 86400 },
    ),
    { deleted: 'number' },
  )
  if (Number(result.deleted) < 0) throw new ApiError('删除数量异常，请核对')
  return Number(result.deleted)
}
