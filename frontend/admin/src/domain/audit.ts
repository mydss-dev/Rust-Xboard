import { isRecord, type XboardApi } from '@/api/client'

export const HIDDEN = '[已隐藏]'
const sensitive =
  /password|passwd|secret|token|(^|_)key($|_)|api[_-]?key|private[_-]?key|authorization|cookie|credential|uuid/i

function auditUri(value: unknown) {
  if (typeof value !== 'string') return '—'
  try {
    const url = new URL(value, 'https://audit.invalid')
    if (!['http:', 'https:'].includes(url.protocol)) return HIDDEN
    url.username = ''
    url.password = ''
    const path = url.pathname.replace(/^\/api\/v[12]\/[^/]+\//, '/api/…/')
    const query = [...url.searchParams]
      .map(
        ([key, val]) =>
          key + '=' + (sensitive.test(key) || /^(Bearer|Basic)\s/i.test(val) ? HIDDEN : val),
      )
      .join('&')
    return (/^https?:\/\//i.test(value) ? url.origin : '') + path + (query ? '?' + query : '')
  } catch {
    return HIDDEN
  }
}

// Preserve ordinary business fields; redact credentials recursively, including serialized JSON.
export function redactAudit(value: unknown, key = '', depth = 0): unknown {
  if (sensitive.test(key)) return HIDDEN
  if (depth > 8) return '[层级已省略]'
  if (value === null) return null
  if (Array.isArray(value))
    return value
      .slice(0, 30)
      .map((v) => redactAudit(v, key, depth + 1))
      .concat(value.length > 30 ? ['[其余项已省略]'] : [])
  if (isRecord(value)) {
    const entries = Object.entries(value)
    return Object.fromEntries(
      entries
        .slice(0, 60)
        .map(([k, v], i) => [
          /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k) ? k : `[字段${i + 1}]`,
          redactAudit(v, k, depth + 1),
        ])
        .concat(entries.length > 60 ? [['[省略]', true]] : []),
    )
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    if (/^(Bearer|Basic)\s+/i.test(value)) return HIDDEN
    if (value.length > 10000) return '[文本过长，已省略]'
    if (/^[\[{]/.test(value.trim())) {
      try {
        return redactAudit(JSON.parse(value), key, depth + 1)
      } catch {
        /* plain text */
      }
    }
    if (/^https?:\/\//i.test(value) || value.startsWith('/api/')) return auditUri(value)
    return value
  }
  return HIDDEN
}
function requestDetail(value: unknown) {
  if (typeof value === 'string') {
    if (value.length > 100_000) return '[数据过大，已隐藏]'
    try {
      value = JSON.parse(value)
    } catch {
      return '[非 JSON 请求数据，已隐藏]'
    }
  }
  return redactAudit(value)
}
function id(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null
}
function actionName(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.slice(0, 200) : '[未知操作]'
}
function auditIp(value: unknown) {
  if (typeof value !== 'string') return '—'
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(value)) return value
  if (/^[a-fA-F0-9:]+$/.test(value) && value.includes(':')) return value
  return HIDDEN
}
export function auditSummary(raw: unknown) {
  if (!isRecord(raw) || !id(raw.id)) throw Error('审计记录格式不匹配')
  const action = actionName(raw.action)
  return {
    id: id(raw.id)!,
    adminId: id(raw.admin_id),
    action,
    method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(
      String(raw.method),
    )
      ? String(raw.method)
      : '—',
    path: auditUri(raw.uri),
    admin: isRecord(raw.admin) && typeof raw.admin.email === 'string' ? raw.admin.email : '—',
    ip: auditIp(raw.ip),
    createdAt:
      typeof raw.created_at === 'number' && Number.isFinite(raw.created_at) ? raw.created_at : null,
    request: requestDetail(raw.request_data),
  }
}
export type AuditRow = ReturnType<typeof auditSummary>
export const auditActionOptions: [string, string][] = [
  ['user.update', '编辑用户'],
  ['user.generate', '新增用户'],
  ['user.destroy', '删除用户'],
  ['user.ban', '批量封禁用户'],
  ['user.resetSecret', '更换订阅凭据'],
  ['order.assign', '创建订单'],
  ['order.paid', '标记订单已支付'],
  ['order.cancel', '取消订单'],
  ['order.update', '处理佣金'],
  ['plan.save', '保存套餐'],
  ['coupon.generate', '生成或编辑优惠券'],
  ['coupon.drop', '删除优惠券'],
  ['config.save', '保存系统设置'],
  ['server_manage.save', '保存节点'],
  ['server_group.save', '保存权限组'],
  ['server_group.drop', '删除权限组'],
  ['server_route.save', '保存路由'],
  ['payment.save', '保存支付渠道'],
  ['notice.save', '保存公告'],
  ['knowledge.save', '保存知识文档'],
  ['ticket.reply', '回复工单'],
  ['ticket.close', '结束工单'],
]
export function auditActionLabel(action: string) {
  return auditActionOptions.find(([key]) => key === action)?.[1] ?? action
}
export type AuditFilters = {
  current: number
  pageSize: number
  action: string
  adminId: string
  keyword: string
}
export function auditQuery(filters: AuditFilters) {
  if (
    !Number.isSafeInteger(filters.current) ||
    filters.current < 1 ||
    ![10, 20, 50, 100].includes(filters.pageSize)
  )
    throw Error('分页参数无效')
  const action = filters.action.trim(),
    admin = filters.adminId.trim(),
    keyword = filters.keyword.trim()
  if (admin && (!/^[1-9]\d*$/.test(admin) || !Number.isSafeInteger(Number(admin))))
    throw Error('管理员 ID 必须是正整数')
  const query = new URLSearchParams({
    current: String(filters.current),
    page_size: String(filters.pageSize),
  })
  if (action) query.set('action', action)
  if (admin) query.set('admin_id', admin)
  if (keyword) query.set('keyword', keyword)
  return query.toString()
}
export async function auditList(api: XboardApi, filters: AuditFilters, signal?: AbortSignal) {
  const body = await api.admin('system/getAuditLog?' + auditQuery(filters), undefined, {
    signal,
  })
  if (
    !isRecord(body) ||
    !Array.isArray(body.data) ||
    typeof body.total !== 'number' ||
    !Number.isSafeInteger(body.total) ||
    body.total < 0
  )
    throw Error('审计分页响应格式不匹配')
  return {
    data: body.data.map(auditSummary),
    total: body.total,
    lastPage: Math.max(1, Math.ceil(body.total / filters.pageSize)),
  }
}
