import { isRecord, type RecordData, type XboardApi } from '@/api/client'
import { verifiedMutation } from '@/domain/mutation'
import { canonical, ReadbackError } from '@/domain/records'
export type BanEntry = {
  ip: string
  reason: string
  count: number
  window_minutes: number
  note: string
  banned_at: number
  expires_at: number
}
const integer = (n: unknown, min = 0) =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= min
export async function bans(api: XboardApi, signal?: AbortSignal): Promise<BanEntry[]> {
  const result = await api.admin('system/ip-ban/list', undefined, { signal })
  if (!isRecord(result) || !Array.isArray(result.list)) throw Error('IP 封禁列表格式错误')
  return result.list.map((row) => {
    if (
      !isRecord(row) ||
      typeof row.ip !== 'string' ||
      !row.ip ||
      typeof row.reason !== 'string' ||
      typeof row.note !== 'string' ||
      ['count', 'window_minutes', 'banned_at', 'expires_at'].some((k) => !integer(row[k]))
    )
      throw Error('IP 封禁记录格式错误')
    return row as unknown as BanEntry
  })
}
export function banPayload(ip: string, note: string, minutes: string): RecordData {
  const target = ip.trim()
  if (!target || /[\s/]/.test(target)) throw Error('请输入单个 IPv4 或 IPv6 地址')
  if (Array.from(note.trim()).length > 200 || /[\x00-\x1f\x7f]/.test(note))
    throw Error('备注最多 200 个字符，不包含控制字符')
  const result: RecordData = { ip: target, note: note.trim() }
  if (minutes.trim()) {
    const value = Number(minutes)
    if (!/^\d+$/.test(minutes.trim()) || !integer(value, 1) || value > 43200)
      throw Error('封禁时长必须为 1–43200 分钟')
    result.minutes = value
  }
  return result
}
export async function banIp(api: XboardApi, ip: string, note: string, minutes: string) {
  const payload = banPayload(ip, note, minutes)
  let normalized = '',
    duration = 0
  return verifiedMutation({
    write: async () => {
      const result = await api.admin('system/ip-ban/ban', payload)
      if (
        !isRecord(result) ||
        typeof result.ip !== 'string' ||
        !integer(result.minutes, 1) ||
        (typeof payload.minutes === 'number' && result.minutes !== payload.minutes)
      )
        throw new ReadbackError(['封禁结果'])
      normalized = result.ip
      duration = Number(result.minutes)
      return true
    },
    read: () => bans(api),
    verify: (rows) => {
      if (
        !rows.some(
          (row) =>
            row.ip === normalized &&
            row.reason === 'manual' &&
            row.note === payload.note &&
            Math.abs(row.expires_at - row.banned_at - duration * 60) <= 5,
        )
      )
        throw new ReadbackError(['IP 封禁'])
    },
  })
}
export async function unbanIp(api: XboardApi, row: BanEntry) {
  const fresh = await bans(api)
  if (!fresh.some((r) => canonical(r) === canonical(row))) throw Error('封禁记录已经变化，请刷新')
  return verifiedMutation({
    write: async () => {
      const result = await api.admin('system/ip-ban/unban', { ip: row.ip })
      if (!isRecord(result) || result.ip !== row.ip || result.existed !== true)
        throw new ReadbackError(['解除结果'])
      return true
    },
    read: () => bans(api),
    verify: (rows) => {
      if (rows.some((r) => r.ip === row.ip)) throw new ReadbackError(['IP 仍被封禁'])
    },
  })
}
export const policyNumbers = [
  ['ip_ban_probe_threshold', '探测阈值', 10000],
  ['ip_ban_login_threshold', '登录失败阈值', 10000],
  ['ip_ban_node_key_threshold', '节点密钥错误阈值', 10000],
  ['ip_ban_window_minutes', '统计窗口（分钟）', 1440],
  ['ip_ban_minutes', '封禁时长（分钟）', 43200],
] as const
export type Policy = RecordData & { ip_ban_enable: boolean; ip_ban_whitelist: string }
export async function ipPolicy(api: XboardApi, signal?: AbortSignal): Promise<Policy> {
  const cfg = await api.admin('config/fetch', undefined, { signal })
  if (!isRecord(cfg) || !isRecord(cfg.safe)) throw Error('IP 防爆破配置格式错误')
  const source = cfg.safe
  if (
    typeof source.ip_ban_enable !== 'boolean' ||
    typeof source.ip_ban_whitelist !== 'string' ||
    policyNumbers.some(([k, , max]) => !integer(source[k], 1) || Number(source[k]) > max)
  )
    throw Error('IP 防爆破配置格式错误')
  return Object.fromEntries(
    ['ip_ban_enable', 'ip_ban_whitelist', ...policyNumbers.map(([k]) => k)].map((k) => [
      k,
      source[k],
    ]),
  ) as Policy
}
export function policyPayload(original: Policy, draft: RecordData): RecordData {
  if (typeof draft.ip_ban_enable !== 'boolean' || typeof draft.ip_ban_whitelist !== 'string')
    throw Error('IP 防爆破配置无效')
  const fields: RecordData = {
    ip_ban_enable: draft.ip_ban_enable,
    ip_ban_whitelist: draft.ip_ban_whitelist.trim(),
  }
  for (const [k, label, max] of policyNumbers) {
    const v = draft[k],
      n = Number(v)
    if (!/^\d+$/.test(String(v)) || !integer(n, 1) || n > max)
      throw Error(label + '必须为 1–' + max + ' 的整数')
    fields[k] = n
  }
  return Object.fromEntries(
    Object.entries(fields).filter(([k, v]) => canonical(v) !== canonical(original[k])),
  )
}
export async function saveIpPolicy(api: XboardApi, original: Policy, draft: RecordData) {
  const payload = policyPayload(original, draft),
    fresh = await ipPolicy(api)
  if (canonical(original) !== canonical(fresh)) throw Error('IP 防爆破配置已变化，请刷新')
  if (!Object.keys(payload).length) return fresh
  return verifiedMutation({
    write: async () => (await api.admin('config/save', payload)) === true,
    read: () => ipPolicy(api),
    verify: (saved) => {
      if (canonical(saved) !== canonical({ ...fresh, ...payload }))
        throw new ReadbackError(['IP 防爆破配置'])
    },
  })
}
