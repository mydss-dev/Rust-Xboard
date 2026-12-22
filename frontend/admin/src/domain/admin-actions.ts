import { ApiError, isRecord, type RecordData, type XboardApi } from '@/api/client'
import { ReviewRequiredError } from '@/domain/mutation'
import { canonical, pick } from '@/domain/records'
import { positiveId } from '@/domain/statistics'
import { userDetail } from '@/domain/user'
import { userExportPayload } from '@/domain/user-operations'
import { parseResetHistory } from '@/domain/traffic-records'

export function actionFailure(error: unknown, message: string): never {
  const status = error instanceof ApiError ? error.status : 0
  if (error instanceof ReviewRequiredError) throw error
  if (status >= 400 && status < 500 && error instanceof ApiError && !error.uncertain)
    throw new ApiError('后端拒绝操作，请检查输入与权限', status)
  throw new ReviewRequiredError(Error(message))
}
const resetFields = [
  'id',
  'email',
  'u',
  'd',
  'transfer_enable',
  'plan_id',
  'banned',
  'expired_at',
  'reset_count',
  'last_reset_at',
  'next_reset_at',
]
const nonnegative = (v: unknown) => {
  if (
    !['number', 'string'].includes(typeof v) ||
    (typeof v === 'string' && !/^\d+$/.test(v)) ||
    v === '' ||
    !Number.isSafeInteger(Number(v)) ||
    Number(v) < 0
  )
    throw Error('用户流量或重置次数格式无效')
  return Number(v)
}
async function safeActionRead<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  } catch (error) {
    if (error instanceof ApiError)
      throw new ApiError('操作前查询失败，请检查连接与权限', error.status)
    throw error
  }
}
export function resetSnapshot(api: XboardApi, id: string) {
  return safeActionRead(async () => {
    const result = await loadResetContext(api, id)
    if (result.unavailable) throw Error(result.unavailable)
    return result.snapshot
  })
}
export function resetContext(api: XboardApi, id: string) {
  return safeActionRead(() => loadResetContext(api, id))
}
function resetHistoryIds(value: unknown) {
  if (!Array.isArray(value) || value.length > 50) throw Error('重置历史格式或范围不匹配')
  const ids = value.map((row) => {
    if (!isRecord(row)) throw Error('重置历史格式无效')
    return positiveId(String(row.id))
  })
  if (new Set(ids).size !== ids.length) throw Error('重置历史记录重复，请重新查询')
  return ids
}
async function loadResetContext(api: XboardApi, id: string) {
  positiveId(id)
  const user = pick(await userDetail(api, id), resetFields)
  for (const key of ['id', 'u', 'd', 'transfer_enable', 'reset_count'])
    user[key] = nonnegative(user[key])
  if (!Number.isSafeInteger(Number(user.u) + Number(user.d)) || typeof user.email !== 'string')
    throw Error('用户资料格式无效')
  if (![0, 1, false, true].includes(user.banned as never)) throw Error('账号状态格式无效')
  let unavailable: string | null = null
  if (
    user.banned ||
    user.plan_id == null ||
    !Number.isSafeInteger(Number(user.plan_id)) ||
    Number(user.plan_id) < 1 ||
    (user.expired_at !== null &&
      (!Number.isFinite(Number(user.expired_at)) || Number(user.expired_at) <= Date.now() / 1000))
  )
    unavailable = '仅未封禁、未到期且有套餐的用户可重置流量。'
  // Verify that the referenced plan still exists; a dangling plan_id is not eligibility.
  if (
    !unavailable &&
    !(await api.list('plan/fetch')).some((p) => Number(p.id) === Number(user.plan_id))
  )
    unavailable = '用户套餐不存在，不能重置'
  const history = await api.admin(`traffic-reset/user/${id}/history?limit=50`)
  if (
    !isRecord(history) ||
    !isRecord(history.user) ||
    Number(history.user.id) !== Number(id) ||
    Number(history.user.reset_count) !== user.reset_count ||
    !Array.isArray(history.history)
  )
    throw Error('用户重置历史不匹配')
  const ids = resetHistoryIds(history.history)
  return { snapshot: { user, ids }, history: parseResetHistory(history).rows, unavailable }
}
export type ResetSnapshot = Awaited<ReturnType<typeof resetSnapshot>>
export async function resetSingleUser(api: XboardApi, before: ResetSnapshot) {
  const id = String(before.user.id),
    fresh = await resetSnapshot(api, id)
  if (canonical(before) !== canonical(fresh))
    throw Error('用户流量或重置状态已变化，请重新查询并确认')
  let acknowledged = false
  try {
    const ack = await api.admin('traffic-reset/reset-user', { user_id: positiveId(id) })
    acknowledged = true
    if (!isRecord(ack) || Number(ack.user_id) !== Number(id) || ack.email !== before.user.email)
      throw Error('ack')
    const user = pick(await userDetail(api, id), resetFields)
    const raw = await api.admin(`traffic-reset/user/${id}/history?limit=50`)
    if (
      !isRecord(raw) ||
      !isRecord(raw.user) ||
      Number(raw.user.id) !== Number(id) ||
      !Array.isArray(raw.history)
    )
      throw Error('history')
    resetHistoryIds(raw.history)
    const matching = raw.history.filter(
      (r) =>
        isRecord(r) &&
        !before.ids.includes(Number(r.id)) &&
        Number.isSafeInteger(Number(r.id)) &&
        Number(r.id) > 0 &&
        r.trigger_source === 'manual' &&
        isRecord(r.old_traffic) &&
        Number(r.old_traffic.upload) === Number(before.user.u) &&
        Number(r.old_traffic.download) === Number(before.user.d),
    )
    if (
      nonnegative(user.u) !== 0 ||
      nonnegative(user.d) !== 0 ||
      nonnegative(user.reset_count) !== Number(before.user.reset_count) + 1 ||
      Number(raw.user.reset_count) !== Number(user.reset_count) ||
      canonical(raw.user.next_reset_at) !== canonical(user.next_reset_at) ||
      canonical(raw.user.last_reset_at) !== canonical(user.last_reset_at) ||
      matching.length !== 1 ||
      !user.last_reset_at ||
      !Object.hasOwn(user, 'next_reset_at') ||
      canonical(user.next_reset_at) !== canonical(ack.next_reset_at)
    )
      throw Error('readback')
    for (const key of ['email', 'plan_id', 'banned', 'expired_at', 'transfer_enable'])
      if (canonical(user[key]) !== canonical(before.user[key])) throw Error('changed')
    return user
  } catch (error) {
    // Once acknowledged, every readback failure is uncertain, even a 4xx on the read.
    if (acknowledged) {
      throw new ReviewRequiredError(
        Error('重置结果未完整核对，请检查用户流量及重置日志，不要重复重置'),
      )
    }
    actionFailure(error, '重置结果未完整核对，请检查用户流量及重置日志，不要重复重置')
  }
}

export type MailScope = 'filtered' | 'all' | 'selected'
export function bulkMailScope(scope: MailScope, filters: RecordData[], ids: string): RecordData {
  if (scope !== 'selected') return userExportPayload(scope, filters)
  const parts = ids
    .trim()
    .split(/[\s,，]+/)
    .filter(Boolean)
  if (!parts.length || parts.length > 500) throw Error('请选择1–500个用户')
  const user_ids = parts.map(positiveId)
  if (new Set(user_ids).size !== user_ids.length) throw Error('用户ID不能重复')
  return { scope: 'selected', user_ids }
}
export function bulkMailPreview(api: XboardApi, payload: RecordData) {
  return safeActionRead(() => loadBulkMailPreview(api, payload))
}
async function loadBulkMailPreview(api: XboardApi, payload: RecordData) {
  const scope = payload.scope
  if (scope !== 'filtered' && scope !== 'all' && scope !== 'selected') throw Error('邮件范围无效')
  const ids = scope === 'selected' ? payload.user_ids : undefined
  if (
    scope === 'selected' &&
    (!Array.isArray(ids) || !ids.length || ids.length > 500 || new Set(ids).size !== ids.length)
  )
    throw Error('用户ID范围无效')
  if (Array.isArray(ids)) ids.forEach((id) => positiveId(String(id)))
  const response = await api.admin(
    'user/sendMail',
    { ...payload, preview: true },
    { mutating: false },
  )
  if (
    !isRecord(response) ||
    !Number.isSafeInteger(response.count) ||
    Number(response.count) < 0 ||
    !Array.isArray(response.rows) ||
    typeof response.signature !== 'string' ||
    !/^[a-f0-9]{64}$/.test(response.signature)
  )
    throw Error('收件范围返回不完整，请重新读取')
  const count = Number(response.count)
  const rows = response.rows.map((row: unknown) => {
    if (!isRecord(row) || typeof row.email !== 'string' || !row.email.trim())
      throw Error('用户邮箱格式无效')
    return { id: positiveId(String(row.id)), email: row.email }
  })
  if (
    rows.length !== (scope === 'selected' ? count : Math.min(count, 20)) ||
    rows.some((r, index) => index > 0 && r.id <= rows[index - 1].id)
  )
    throw Error('收件范围返回不完整或顺序不匹配，请重新读取')
  if (
    Array.isArray(ids) &&
    (ids.length !== count || ids.some((id) => !rows.some((r) => r.id === id)))
  )
    throw Error('选中用户已不存在或读取不完整，请重新选择')
  return { count, rows, signature: response.signature }
}
export async function queueBulkMail(
  api: XboardApi,
  scope: RecordData,
  expected: Awaited<ReturnType<typeof bulkMailPreview>>,
  subject: string,
  content: string,
) {
  if (!subject.trim() || !content.trim()) throw Error('请填写邮件主题和正文')
  const fresh = await bulkMailPreview(api, scope)
  if (expected.count < 1 || canonical(fresh) !== canonical(expected))
    throw Error('收件范围已变化，请核对最新人数后再次发送')
  try {
    const result = await api.admin('user/sendMail', {
      ...scope,
      recipient_signature: expected.signature,
      subject,
      content,
    })
    if (!isRecord(result) || result.sent !== expected.count) throw Error('ack')
  } catch (error) {
    if (error instanceof ApiError && error.status === 409)
      throw Error('收件范围已变化，请核对最新名单后再次发送')
    actionFailure(error, '邮件可能仅部分发送成功，请先检查邮件日志，不要重复提交')
  }
}

export function telegramSettings(config: unknown) {
  if (!isRecord(config) || !isRecord(config.telegram)) throw Error('Telegram配置格式无效')
  return pick(config.telegram, ['telegram_bot_token', 'telegram_webhook_url'])
}
export async function registerTelegramWebhook(api: XboardApi, expected: RecordData) {
  if (typeof expected.telegram_bot_token !== 'string' || !expected.telegram_bot_token.trim())
    throw Error('请先保存Telegram机器人Token')
  const current = telegramSettings(await safeActionRead(() => api.admin('config/fetch')))
  if (canonical(current) !== canonical(expected))
    throw Error('Telegram配置已变化，请关闭窗口重新加载')
  try {
    const ack = await api.admin('config/setTelegramWebhook', {})
    if (!isRecord(ack) || ack.success !== true) throw Error('ack')
  } catch {
    // getMe -> setWebhook -> commands can partially succeed; never blindly retry.
    throw new ReviewRequiredError(Error('Webhook注册结果未确认，请先到Telegram核对，避免重复注册'))
  }
}
