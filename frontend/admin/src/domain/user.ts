import { isRecord, type RecordData, XboardApi } from '@/api/client'
import { canonical, equivalent, pick, ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
import { requestValue } from '@/domain/request-text'
export const userKeys = [
  'email',
  'transfer_enable',
  'expired_at',
  'banned',
  'plan_id',
  'commission_rate',
  'discount',
  'is_admin',
  'is_staff',
  'u',
  'd',
  'balance',
  'commission_type',
  'commission_balance',
  'remarks',
  'speed_limit',
  'device_limit',
] as const
const moneyKeys = ['balance', 'commission_balance']
export function canonicalEmail(input: unknown): string {
  const value = String(input ?? '')
      .trim()
      .normalize('NFC')
      .toLowerCase(),
    at = value.lastIndexOf('@')
  if (at < 1 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw Error('邮箱格式错误')
  const result = value.slice(0, at + 1) + new URL('https://' + value.slice(at + 1)).hostname
  if (result.length > 64) throw Error('邮箱不能超过 64 个字符')
  return result
}
export function toCents(value: unknown): number {
  const text = String(value ?? '').trim()
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(text)) throw Error('金额最多保留两位小数')
  const number = Math.round(Number(text) * 100)
  if (!Number.isSafeInteger(number)) throw Error('金额超出可处理范围')
  return number
}
export function userView(raw: RecordData): RecordData {
  const view: RecordData = { ...raw, transfer_gib: Number(raw.transfer_enable ?? 0) / 1073741824 }
  view.invite_user_email = isRecord(raw.invite_user) ? (raw.invite_user.email ?? '') : ''
  // Keep the form readable. Unedited usage is omitted from the payload, preserving exact bytes.
  view.upload_gib = Number((Number(raw.u ?? 0) / 1073741824).toFixed(6))
  view.download_gib = Number((Number(raw.d ?? 0) / 1073741824).toFixed(6))
  for (const key of moneyKeys) view[key] = raw[key] == null ? 0 : Number(raw[key]) / 100
  return view
}
export function userPayload(original: RecordData, changes: RecordData): RecordData {
  if (!Number.isSafeInteger(Number(original.id))) throw Error('用户 ID 无效')
  if (!Object.hasOwn(original, 'invite_user_id')) throw Error('接口未返回邀请关系，已停止保存')
  const payload: RecordData = { id: original.id, ...pick(changes, userKeys) }
  for (const [field, key] of [
    ['transfer_gib', 'transfer_enable'],
    ['upload_gib', 'u'],
    ['download_gib', 'd'],
  ])
    if (Object.hasOwn(changes, field)) {
      const gib = changes[field]
      if (typeof gib !== 'number' || !Number.isFinite(gib) || gib < 0)
        throw Error('流量需要非负的有效数字')
      const bytes = Math.round(gib * 1073741824)
      if (!Number.isSafeInteger(bytes)) throw Error('流量超出可处理范围')
      payload[key] = bytes
    }
  for (const key of moneyKeys)
    if (Object.hasOwn(payload, key)) {
      toCents(payload[key])
      payload[key] = Number(payload[key])
    }
  if (Object.hasOwn(payload, 'email')) payload.email = canonicalEmail(payload.email)
  // The original update form accepts an inviter email. Omission would clear the
  // relationship, so unchanged edits must continue carrying its current email.
  if (Object.hasOwn(changes, 'invite_user_email')) {
    payload.invite_user_email = String(changes.invite_user_email ?? '').trim()
      ? canonicalEmail(changes.invite_user_email)
      : null
  } else if (original.invite_user_id != null) {
    if (!isRecord(original.invite_user) || typeof original.invite_user.email !== 'string')
      throw Error('无法确认现有邀请关系，已停止保存')
    payload.invite_user_email = original.invite_user.email
  } else payload.invite_user_email = null
  return payload
}
export async function userDetail(
  api: XboardApi,
  id: unknown,
  signal?: AbortSignal,
): Promise<RecordData> {
  const data = await api.admin('user/getUserInfoById?id=' + encodeURIComponent(String(id)), undefined, {
    signal,
  })
  if (!isRecord(data) || Number(data.id) !== Number(id)) throw Error('用户详情响应不匹配')
  return data
}
export async function findUser(api: XboardApi, email: string) {
  const result = await api.paged('user', {
    current: 1,
    pageSize: 10,
    filter: [{ id: 'email', value: 'eq:' + canonicalEmail(email) }],
  })
  return result.data.find((row) => row.email === canonicalEmail(email))
}
export async function saveUser(api: XboardApi, original: RecordData, changes: RecordData) {
  const payload = userPayload(original, changes),
    latest = await userDetail(api, original.id)
  const detachingPlan = original.plan_id != null && payload.plan_id === null
  const clearedEntitlement = {
    group_id: null,
    transfer_enable: 0,
    speed_limit: null,
    device_limit: null,
  }
  const checked = [
    ...Object.keys(pick(payload, userKeys)),
    'invite_user_id',
    ...(detachingPlan ? Object.keys(clearedEntitlement) : []),
  ]
  const before = pick(original, checked),
    fresh = pick(latest, checked)
  if (equivalent(before, fresh).length) throw Error('用户资料已被其他操作更新，请重新加载后编辑')
  const expected: RecordData = {
    ...pick(payload, userKeys),
    ...(detachingPlan ? clearedEntitlement : {}),
    invite_user_id: original.invite_user_id,
  }
  if (!Object.hasOwn(changes, 'invite_user_email') && latest.invite_user_id != null) {
    if (!isRecord(latest.invite_user) || typeof latest.invite_user.email !== 'string')
      throw Error('无法确认当前邀请人，请重新设置邀请关系后保存')
    // The same parent may have renamed their email since this editor opened.
    // Carry the freshly read email so an unrelated edit cannot clear that link.
    payload.invite_user_email = latest.invite_user.email
  }
  if (Object.hasOwn(changes, 'invite_user_email')) {
    const inviter = payload.invite_user_email
      ? await findUser(api, String(payload.invite_user_email))
      : null
    if (payload.invite_user_email && !inviter) throw Error('未找到该邮箱对应的邀请人')
    // Keep the dedicated setInviteUser endpoint's self/cycle rule when using the
    // original single-save update form, which does not enforce that rule itself.
    const visited = new Set([Number(original.id)])
    let cursor = inviter
    while (cursor) {
      const cursorId = Number(cursor.id)
      if (!Number.isSafeInteger(cursorId) || cursorId < 1) throw Error('邀请人资料无效')
      if (visited.has(cursorId)) throw Error('邀请关系不能形成循环，不能选择自己或自己的下级')
      visited.add(cursorId)
      cursor = cursor.invite_user_id == null ? null : await userDetail(api, cursor.invite_user_id)
    }
    expected.invite_user_id = inviter ? Number(inviter.id) : null
  }
  for (const key of moneyKeys)
    if (Object.hasOwn(payload, key)) expected[key] = toCents(payload[key])
  return verifiedMutation({
    write: () => api.admin('user/update', payload),
    read: () => userDetail(api, original.id),
    verify: (saved) => {
      const checked = { ...expected }
      if (
        Object.hasOwn(payload, 'remarks') &&
        canonical(saved.remarks) === canonical(requestValue(payload.remarks))
      )
        checked.remarks = saved.remarks
      const diff = equivalent(checked, saved)
      if (diff.length) throw new ReadbackError(diff)
    },
  })
}
export async function createUser(api: XboardApi, input: RecordData) {
  const email = canonicalEmail(input.email),
    at = email.lastIndexOf('@')
  if (input.password != null && typeof input.password !== 'string') throw Error('密码格式无效')
  if (await findUser(api, email)) throw Error('邮箱已存在')
  const payload: RecordData = {
    email_prefix: email.slice(0, at),
    email_suffix: email.slice(at + 1),
    password: input.password || null,
    ...pick(input, ['plan_id', 'expired_at']),
  }
  return verifiedMutation({
    write: () => api.admin('user/generate', payload),
    read: async () => {
      const row = await findUser(api, email)
      if (!row) throw new ReadbackError(['未找到新增用户'])
      return userDetail(api, row.id)
    },
    verify: (saved) => {
      if (saved.email !== email) throw new ReadbackError(['邮箱'])
      if (payload.plan_id != null && Number(saved.plan_id) !== Number(payload.plan_id))
        throw new ReadbackError(['套餐'])
      if (!generatedExpiryMatches(payload, saved)) throw new ReadbackError(['到期时间'])
    },
  })
}
export async function generateUsers(api: XboardApi, input: RecordData) {
  const count = Number(input.generate_count),
    prefix = String(input.email_prefix ?? '').trim(),
    suffix = canonicalEmail('xxxxxx@' + String(input.email_suffix ?? '').trim()).split('@')[1]
  if (!Number.isSafeInteger(count) || count < 1 || count > 500) throw Error('生成数量须为1–500')
  if (input.password != null && typeof input.password !== 'string') throw Error('密码格式无效')
  canonicalEmail((prefix ? prefix + (count > 1 ? '_' + count : '') : 'xxxxxx') + '@' + suffix)
  if (count === 1 && prefix)
    return [await createUser(api, { ...input, email: prefix + '@' + suffix })]
  const payload: RecordData = {
    ...pick(input, ['plan_id', 'expired_at']),
    email_prefix: prefix || null,
    email_suffix: suffix,
    password: input.password || null,
    generate_count: count,
  }
  let emails: string[] = []
  return verifiedMutation({
    write: async () => {
      const result = await api.admin('user/generate', payload)
      if (
        !Array.isArray(result) ||
        result.length !== count ||
        result.some((r) => !r || typeof r !== 'object' || typeof r.email !== 'string')
      )
        throw new ReadbackError(['生成用户清单不完整，请在用户列表核对'])
      emails = result.map((r) => canonicalEmail(r.email))
      if (
        new Set(emails).size !== count ||
        emails.some((email, index) =>
          prefix
            ? email !== canonicalEmail(prefix + '_' + (index + 1) + '@' + suffix)
            : !email.endsWith('@' + suffix),
        )
      )
        throw new ReadbackError(['生成邮箱范围与本次请求不一致'])
      // Discard returned passwords, subscription URLs and UUIDs after extracting identities.
      return true
    },
    read: async () => {
      const rows: RecordData[] = []
      for (let start = 0; start < emails.length; start += 100) {
        const chunk = emails.slice(start, start + 100),
          page = await api.paged('user', {
            current: 1,
            pageSize: 100,
            filter: [{ id: 'email', value: chunk }],
          })
        if (page.total !== chunk.length || page.data.length !== chunk.length)
          throw new ReadbackError(['生成用户回读不完整'])
        rows.push(...page.data.map((r) => pick(r, ['id', 'email', 'plan_id', 'expired_at'])))
      }
      return rows
    },
    verify: (rows) => {
      if (
        new Set(rows.map((r) => r.email)).size !== count ||
        new Set(rows.map((r) => Number(r.id))).size !== count ||
        rows.some(
          (r) =>
            !Number.isSafeInteger(Number(r.id)) ||
            Number(r.id) <= 0 ||
            !emails.includes(String(r.email)) ||
            (payload.plan_id != null && Number(r.plan_id) !== Number(payload.plan_id)) ||
            !generatedExpiryMatches(payload, r),
        )
      )
        throw new ReadbackError(['生成用户身份、套餐或有效期'])
    },
  })
}
function generatedExpiryMatches(payload: RecordData, saved: RecordData) {
  // With no explicit plan or date, the server can assign a trial expiration.
  if (payload.plan_id == null && payload.expired_at == null) return true
  return (
    (saved.expired_at == null ? null : Number(saved.expired_at)) ===
    (payload.expired_at == null ? null : Number(payload.expired_at))
  )
}
export async function removeUser(api: XboardApi, original: RecordData) {
  const fresh = await userDetail(api, original.id)
  if (fresh.email !== original.email) throw Error('用户身份已变化，请重新查询')
  return verifiedMutation({
    write: () => api.admin('user/destroy', { id: original.id }),
    read: () =>
      api.paged('user', {
        current: 1,
        pageSize: 1,
        filter: [{ id: 'id', value: 'eq:' + original.id }],
      }),
    verify: (saved) => {
      if (saved.total !== 0) throw new ReadbackError(['用户仍然存在'])
    },
  })
}
export async function resetUserSecret(api: XboardApi, id: unknown) {
  const before = await userDetail(api, id)
  if (typeof before.uuid !== 'string' || typeof before.token !== 'string')
    throw Error('接口未提供可核对的凭据标识')
  return verifiedMutation({
    write: () => api.admin('user/resetSecret', { id }),
    read: () => userDetail(api, id),
    verify: (saved) => {
      if (saved.uuid === before.uuid || saved.token === before.token)
        throw new ReadbackError(['凭据未更新'])
    },
  })
}
export async function setUserInviter(api: XboardApi, id: unknown, inviterId: unknown) {
  const expected = inviterId === '' || inviterId == null ? null : Number(inviterId)
  if (expected !== null && (!Number.isSafeInteger(expected) || expected === Number(id)))
    throw Error('邀请人 ID 无效，不能选择自己')
  return verifiedMutation({
    write: () => api.admin('user/setInviteUser', { id, invite_user_id: expected }),
    read: () => userDetail(api, id),
    verify: (saved) => {
      if ((saved.invite_user_id ?? null) !== expected) throw new ReadbackError(['邀请关系'])
    },
  })
}
