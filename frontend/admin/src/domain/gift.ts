import { isRecord, pagination, type RecordData, type PageData, XboardApi } from '@/api/client'
import { equivalent, pick, ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
import { requestValue } from '@/domain/request-text'
export const templateKeys = [
  'name',
  'description',
  'type',
  'conditions',
  'rewards',
  'limits',
  'special_config',
  'icon',
  'background_image',
  'theme_color',
  'sort',
  'status',
]
export const giftFlag = (v: unknown) => v === true || v === 1 || v === '1'
export const giftCodeStates = ['未使用', '已使用或用完', '已过期', '已关闭']
export type GiftResource = 'templates' | 'codes' | 'usages'
export function giftObject(v: unknown, label = '配置'): RecordData {
  if (Array.isArray(v) && v.length === 0) return {}
  if (!isRecord(v)) throw Error(label + '需要 JSON 对象')
  return v
}
export function giftRedemptionSearch(input: string): RecordData {
  const term = input.trim()
  if (!term) return {}
  if (term.includes('@')) return { user_email: term }
  // Generated codes have at least 12 characters and may be entirely numeric.
  // An explicit # keeps long numeric user IDs unambiguous.
  if (/^#\d+$/.test(term) || /^\d{1,11}$/.test(term)) {
    return { user_id: term.replace(/^#/, '') }
  }
  return { code: term }
}
export function giftQuery(
  resource: GiftResource,
  page: number,
  size: number,
  filters: RecordData = {},
) {
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > 1000 ||
    (resource !== 'templates' && size > 500)
  )
    throw Error('礼品卡分页参数无效')
  const allowed =
      resource === 'templates'
        ? ['type', 'status', 'keyword']
        : resource === 'codes'
          ? ['template_id', 'batch_id', 'status', 'keyword']
          : ['template_id', 'user_id', 'user_email', 'code'],
    query: RecordData = { page, per_page: size }
  for (const k of allowed) {
    const v = filters[k]
    if (v == null || v === '' || (v === 'all' && k !== 'keyword' && k !== 'code')) continue
    if (k === 'keyword') {
      if (typeof v !== 'string' || v.trim().length > 254) throw Error('搜索关键词最多 254 个字符')
      if (v.trim()) query[k] = v.trim()
    } else if (k === 'code') {
      if (typeof v !== 'string' || v.trim().length > 32) throw Error('兑换码格式无效')
      if (v.trim()) query[k] = v.trim()
    } else if (k === 'user_email') {
      if (typeof v !== 'string' || v.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))
        throw Error('请输入完整邮箱或用户 ID')
      query[k] = v
    } else if (k === 'batch_id') {
      if (typeof v !== 'string' || v.length > 64) throw Error('批次格式无效')
      query[k] = v
    } else {
      const n = Number(v),
        max = k === 'status' ? (resource === 'templates' ? 1 : 3) : k === 'type' ? 3 : undefined
      if (!Number.isSafeInteger(n) || n < (k === 'status' ? 0 : 1) || (max != null && n > max))
        throw Error('礼品卡筛选无效')
      query[k] = n
    }
  }
  return query
}
export function templateSummary(row: RecordData) {
  return pick(row, [
    'id',
    'name',
    'description',
    'type',
    'status',
    'sort',
    'created_at',
    'updated_at',
  ])
}
export function codeSummary(row: RecordData) {
  return {
    ...pick(row, [
      'id',
      'code',
      'template_id',
      'batch_id',
      'status',
      'user_id',
      'used_at',
      'expires_at',
      'usage_count',
      'max_usage',
      'created_at',
      'updated_at',
    ]),
    template_name: isRecord(row.template)
      ? String(row.template.name ?? '')
      : String(row.template_name ?? ''),
  }
}
export function usageSummary(row: RecordData) {
  return {
    ...pick(row, [
      'id',
      'template_id',
      'user_id',
      'template_name',
      'user_email',
      'invite_user_email',
      'rewards_given',
      'invite_rewards',
      'multiplier_applied',
      'created_at',
    ]),
    code: String((isRecord(row.code) ? row.code.code : row.code) ?? ''),
  }
}
export async function giftPage(
  api: XboardApi,
  resource: GiftResource,
  page = 1,
  size = 20,
  filters: RecordData = {},
  signal?: AbortSignal,
): Promise<PageData> {
  const q = giftQuery(resource, page, size, filters),
    qs = new URLSearchParams(Object.entries(q).map(([k, v]) => [k, String(v)]))
  if (q.keyword || (resource === 'usages' && (q.code || q.user_email)))
    return pagination(
      await api.admin('gift-card/' + resource, q, { signal, mutating: false }),
    )
  return pagination(
    await api.admin('gift-card/' + resource + '?' + qs, undefined, { signal }),
  )
}
export async function giftList(
  api: XboardApi,
  resource: GiftResource,
  page = 1,
  size = 20,
  filters: RecordData = {},
  signal?: AbortSignal,
) {
  const r = await giftPage(api, resource, page, size, filters, signal)
  if (resource === 'usages') {
    const code = String(filters.code ?? '')
      .trim()
      .toLowerCase()
    const email = String(filters.user_email ?? '')
      .trim()
      .toLowerCase()
    const id = Number(filters.user_id)
    if (
      r.data.some(
        (row) =>
          (code && usageSummary(row).code.toLowerCase() !== code) ||
          (email && String(row.user_email ?? '').toLowerCase() !== email) ||
          (id && row.user_id != null && Number(row.user_id) !== id),
      )
    )
      throw Error('返回的记录与查询条件不符')
  }
  return {
    ...r,
    data: r.data.map(
      resource === 'templates'
        ? templateSummary
        : resource === 'codes'
          ? codeSummary
          : usageSummary,
    ),
  }
}
export async function giftAll(
  api: XboardApi,
  resource: GiftResource,
  filters: RecordData = {},
  signal?: AbortSignal,
) {
  const first = await giftPage(
      api,
      resource,
      1,
      resource === 'templates' ? 1000 : 500,
      filters,
      signal,
    ),
    rows = [...first.data]
  if (first.total > 10000) throw Error('数据超过本次核对上限，请缩小模板或批次范围')
  for (let p = 2; p <= first.last_page; p++) {
    const next = await giftPage(api, resource, p, first.per_page, filters, signal)
    if (next.total !== first.total) throw Error('列表范围已变化，请重新读取')
    rows.push(...next.data)
  }
  if (rows.length !== first.total || new Set(rows.map((r) => r.id)).size !== rows.length)
    throw Error('分页记录不完整或重复，请重新读取')
  return rows
}
export async function giftTemplate(api: XboardApi, id: unknown, signal?: AbortSignal) {
  const row = (await giftAll(api, 'templates', {}, signal)).find((r) => r.id === id)
  if (!row) throw Error('模板已不存在')
  return row
}
export async function giftCode(api: XboardApi, original: RecordData) {
  const row = (
    await giftAll(
      api,
      'codes',
      original.batch_id ? { batch_id: original.batch_id } : { template_id: original.template_id },
    )
  ).find((r) => r.id === original.id)
  if (!row || row.template_id !== original.template_id) throw Error('兑换码已不存在或归属变化')
  return row
}
export function newGiftTemplate(): RecordData {
  return {
    name: '',
    description: null,
    type: 1,
    status: true,
    conditions: null,
    rewards: {},
    limits: {},
    special_config: null,
    icon: null,
    background_image: null,
    theme_color: '#6b7280',
    sort: 0,
  }
}
function rewardCheck(raw: unknown, type: number) {
  const r = giftObject(raw, '奖励')
  if (type === 2 && r.plan_id == null) throw Error('请选择奖励套餐')
  if (!Object.keys(r).length) throw Error('奖励配置不能为空')
  for (const k of [
    'balance',
    'transfer_enable',
    'expire_days',
    'device_limit',
    'plan_validity_days',
  ])
    if (r[k] != null && (!Number.isSafeInteger(r[k]) || Number(r[k]) < 0))
      throw Error('奖励 ' + k + ' 需要非负整数；余额为分，流量为字节')
  if (r.reset_package != null && typeof r.reset_package !== 'boolean')
    throw Error('重置流量奖励须为布尔值')
  if (
    r.invite_reward_rate != null &&
    (!Number.isFinite(r.invite_reward_rate) ||
      Number(r.invite_reward_rate) < 0 ||
      Number(r.invite_reward_rate) > 1)
  )
    throw Error('邀请比例为 0 至 1')
  if (r.plan_id != null && (!Number.isSafeInteger(r.plan_id) || Number(r.plan_id) < 1))
    throw Error('套餐奖励需要有效套餐 ID')
  if (type === 3) {
    if (!Array.isArray(r.random_rewards) || !r.random_rewards.length)
      throw Error('盲盒必须配置 random_rewards')
    let total = 0
    for (const v of r.random_rewards) {
      const item = giftObject(v, '随机奖励')
      if (!Number.isSafeInteger(item.weight) || Number(item.weight) <= 0)
        throw Error('随机权重必须为正整数')
      total += Number(item.weight)
      rewardCheck(item, 1)
    }
    if (!Number.isSafeInteger(total)) throw Error('随机权重超出范围')
  }
  return r
}
export function giftTemplatePayload(original: RecordData, changes: RecordData) {
  const p = pick({ ...original, ...changes }, templateKeys)
  p.type = Number(p.type)
  if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 255)
    throw Error('名称需要 1 至 255 个字符')
  p.name = p.name.trim()
  if (![1, 2, 3].includes(Number(p.type))) throw Error('礼品卡类型无效')
  p.status = giftFlag(p.status)
  if (!Number.isSafeInteger(p.sort) || Number(p.sort) < 0 || Number(p.sort) > 2147483647)
    throw Error('排序值需要非负整数')
  rewardCheck(p.rewards, Number(p.type))
  for (const k of ['conditions', 'limits', 'special_config']) if (p[k] != null) giftObject(p[k], k)
  if (p.theme_color != null && !/^#[0-9a-f]{6}$/i.test(String(p.theme_color)))
    throw Error('主题色需要 #RRGGBB')
  for (const k of ['background_image'])
    if (p[k]) {
      let u: URL
      try {
        u = new URL(String(p[k]))
      } catch {
        throw Error('背景图片需要完整 HTTPS/HTTP 地址')
      }
      if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password)
        throw Error('背景图片地址无效')
    }
  const limits = p.limits == null ? {} : giftObject(p.limits)
  for (const k of ['max_use_per_user', 'cooldown_hours'])
    if (limits[k] != null && (!Number.isSafeInteger(limits[k]) || Number(limits[k]) < 0))
      throw Error('使用限制需要非负整数')
  const conditions = p.conditions == null ? {} : giftObject(p.conditions)
  if (
    conditions.allowed_plans != null &&
    (!Array.isArray(conditions.allowed_plans) ||
      conditions.allowed_plans.some((v) => !Number.isSafeInteger(Number(v)) || Number(v) < 1))
  )
    throw Error('允许套餐需要有效 ID 数组')
  if (
    conditions.new_user_max_days != null &&
    (!Number.isSafeInteger(conditions.new_user_max_days) ||
      Number(conditions.new_user_max_days) < 0)
  )
    throw Error('新用户天数需要非负整数')
  return p
}
function planRefs(row: RecordData) {
  const ids: number[] = []
  const visit = (raw: unknown) => {
    if (!isRecord(raw)) return
    if (raw.plan_id != null) ids.push(Number(raw.plan_id))
    if (Array.isArray(raw.random_rewards)) raw.random_rewards.forEach(visit)
  }
  visit(row.rewards)
  if (isRecord(row.conditions) && Array.isArray(row.conditions.allowed_plans))
    ids.push(...row.conditions.allowed_plans.map(Number))
  return [...new Set(ids)]
}
const templateSnapshot = (r: RecordData) => pick(r, [...templateKeys, 'status', 'id', 'updated_at'])
async function freshTemplate(api: XboardApi, original: RecordData) {
  const row = await giftTemplate(api, original.id)
  if (equivalent(templateSnapshot(original), row).length)
    throw Error('模板配置或状态已变化，请重新加载')
  return row
}
export async function saveGiftTemplate(api: XboardApi, original: RecordData, changes: RecordData) {
  const p = giftTemplatePayload(original, changes)
  if (original.id != null) await freshTemplate(api, original)
  const addedPlans = planRefs(p).filter(
    (id) => !planRefs(original.id == null ? {} : original).includes(id),
  )
  if (addedPlans.length) {
    const plans = await api.list('plan/fetch')
    if (addedPlans.some((id) => !plans.some((p) => p.id === id)))
      throw Error('新增引用的套餐不存在，请核对奖励和条件')
  }
  let id = original.id
  return verifiedMutation({
    write: async () => {
      const r = await api.admin(
        'gift-card/' + (id == null ? 'create-template' : 'update-template'),
        { ...p, ...(id == null ? {} : { id }) },
      )
      if (
        !isRecord(r) ||
        !Number.isSafeInteger(r.id) ||
        (original.id != null && r.id !== original.id)
      )
        throw new ReadbackError(['返回缺少有效模板 ID，请在列表核对，勿重复创建'])
      id = r.id
      return r
    },
    read: () => giftTemplate(api, id),
    verify: (r) => {
      const diff = equivalent(p, r)
      if (diff.length) {
        const normalizedDiff = equivalent(requestValue(p) as RecordData, r)
        if (normalizedDiff.length) throw new ReadbackError(normalizedDiff)
      }
    },
  })
}
export async function setGiftTemplateStatus(api: XboardApi, original: RecordData) {
  const fresh = await freshTemplate(api, original),
    expected = !giftFlag(fresh.status)
  return verifiedMutation({
    write: () => api.admin('gift-card/update-template', { id: fresh.id, status: expected }),
    read: () => giftTemplate(api, fresh.id),
    verify: (r) => {
      const diff = equivalent({ ...pick(fresh, templateKeys), status: expected }, r)
      if (diff.length) throw new ReadbackError(diff)
    },
  })
}
export async function deleteGiftTemplate(api: XboardApi, original: RecordData) {
  const fresh = await freshTemplate(api, original)
  if ((await giftPage(api, 'codes', 1, 10, { template_id: fresh.id })).total)
    throw Error('模板存在兑换码，不能删除')
  return verifiedMutation({
    write: () => api.admin('gift-card/delete-template', { id: fresh.id }),
    read: () => giftAll(api, 'templates'),
    verify: (rows) => {
      if (rows.some((r) => r.id === fresh.id)) throw new ReadbackError(['模板仍存在'])
    },
  })
}
export interface GenerateGift {
  count: number
  prefix: string
  expires_hours: number | null
  max_usage: number
}
export function giftGeneratePayload(id: unknown, input: GenerateGift) {
  if (!Number.isSafeInteger(input.count) || input.count < 1 || input.count > 10000)
    throw Error('生成数量须为 1 至 10000')
  if (!/^[A-Z0-9]{0,10}$/.test(input.prefix)) throw Error('前缀仅可包含最多 10 位大写字母/数字')
  if (!Number.isSafeInteger(input.max_usage) || input.max_usage < 1 || input.max_usage > 1000)
    throw Error('最大使用次数须为 1 至 1000')
  if (
    input.expires_hours != null &&
    (!Number.isSafeInteger(input.expires_hours) ||
      input.expires_hours < 1 ||
      Math.floor(Date.now() / 1000) + input.expires_hours * 3600 > 2147483647)
  )
    throw Error('有效小时数无效或超出时间范围')
  return {
    template_id: id,
    count: input.count,
    prefix: input.prefix,
    max_usage: input.max_usage,
    ...(input.expires_hours == null ? {} : { expires_hours: input.expires_hours }),
  }
}
export async function generateGiftCodes(api: XboardApi, original: RecordData, input: GenerateGift) {
  const payload = giftGeneratePayload(original.id, input),
    fresh = await freshTemplate(api, original)
  if (!giftFlag(fresh.status)) throw Error('模板已关闭，不能生成兑换码')
  let batch = '',
    start = 0
  return verifiedMutation({
    write: async () => {
      start = Math.floor(Date.now() / 1000)
      const result = await api.admin('gift-card/generate-codes', payload)
      if (
        !isRecord(result) ||
        typeof result.batch_id !== 'string' ||
        Number(result.count) !== input.count
      )
        throw new ReadbackError(['生成返回不完整，请按模板查询最新批次，勿重复生成'])
      batch = result.batch_id
      return result
    },
    read: () => giftAll(api, 'codes', { batch_id: batch }),
    verify: (rows) => {
      if (
        rows.length !== input.count ||
        new Set(rows.map((r) => r.code)).size !== rows.length ||
        rows.some(
          (r) =>
            r.batch_id !== batch ||
            r.template_id !== original.id ||
            r.status !== 0 ||
            Number(r.usage_count) !== 0 ||
            r.max_usage !== input.max_usage ||
            !String(r.code).startsWith(input.prefix) ||
            (input.expires_hours == null
              ? r.expires_at != null
              : Math.abs(Number(r.expires_at) - (start + input.expires_hours * 3600)) > 60),
        )
      )
        throw new ReadbackError(['新批次数量或兑换码规则'])
    },
  })
}
const codeKeys = [
  'id',
  'template_id',
  'code',
  'batch_id',
  'status',
  'user_id',
  'used_at',
  'expires_at',
  'usage_count',
  'max_usage',
  'actual_rewards',
  'metadata',
  'updated_at',
]
async function freshCode(api: XboardApi, original: RecordData) {
  const fresh = await giftCode(api, original)
  if (equivalent(pick(original, codeKeys), fresh).length)
    throw Error('兑换码配置或使用状态已变化，请重新读取')
  return fresh
}
export function unusedCode(r: RecordData) {
  return Number(r.usage_count) === 0 && r.user_id == null && r.used_at == null
}
export function giftCodeUsageStatus(r: RecordData, now = Math.floor(Date.now() / 1000)) {
  const used = Number(r.usage_count)
  const limit = Number(r.max_usage)
  const status = Number(r.status)
  if (
    r.status == null ||
    ![0, 1, 2, 3].includes(status) ||
    r.usage_count == null ||
    !Number.isSafeInteger(used) ||
    used < 0 ||
    r.max_usage == null ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    (r.expires_at != null && (!Number.isFinite(Number(r.expires_at)) || Number(r.expires_at) <= 0))
  )
    return '未知'
  if (used >= limit) return '已用完'
  if (status === 2 || (r.expires_at != null && Number(r.expires_at) < now)) return '已过期'
  return used > 0 || status === 1 ? '已使用' : '未使用'
}

export function giftCodeControl(r: RecordData, now = Math.floor(Date.now() / 1000)) {
  const usage = giftCodeUsageStatus(r, now)
  const status = r.status == null ? NaN : Number(r.status)
  const enabled = status === 0 || status === 1 ? true : status === 3 ? false : null
  return {
    usage,
    enabled,
    canToggle: enabled !== null && (usage === '未使用' || usage === '已使用'),
  }
}

export async function setGiftCodeStatus(api: XboardApi, original: RecordData) {
  const fresh = await freshCode(api, original),
    enable = fresh.status === 3
  if (!enable && ![0, 1, 2].includes(Number(fresh.status))) throw Error('码状态不支持此操作')
  return verifiedMutation({
    write: () =>
      api.admin('gift-card/toggle-code', { id: fresh.id, action: enable ? 'enable' : 'disable' }),
    read: () => giftCode(api, fresh),
    verify: (r) => {
      const diff = equivalent(
        {
          ...pick(
            fresh,
            codeKeys.filter((k) => k !== 'updated_at'),
          ),
          status: enable ? 0 : 3,
        },
        r,
      )
      if (diff.length) throw new ReadbackError(diff)
    },
  })
}
export async function saveGiftCode(api: XboardApi, original: RecordData, changes: RecordData) {
  const fresh = await freshCode(api, original)
  const p = pick(changes, ['expires_at', 'max_usage'])
  if (
    p.expires_at != null &&
    (!Number.isSafeInteger(p.expires_at) ||
      Number(p.expires_at) < 1 ||
      Number(p.expires_at) > 2147483647)
  )
    throw Error('到期时间无效')
  if (
    p.max_usage != null &&
    (!Number.isSafeInteger(p.max_usage) || Number(p.max_usage) < 1 || Number(p.max_usage) > 1000)
  )
    throw Error('次数须为1至1000')
  return verifiedMutation({
    write: () => api.admin('gift-card/update-code', { id: fresh.id, ...p }),
    read: () => giftCode(api, fresh),
    verify: (r) => {
      const diff = equivalent(
        {
          ...pick(
            fresh,
            codeKeys.filter((k) => k !== 'updated_at'),
          ),
          ...p,
        },
        r,
      )
      if (diff.length) throw new ReadbackError(diff)
    },
  })
}
export async function deleteGiftCode(api: XboardApi, original: RecordData) {
  const fresh = await freshCode(api, original)
  if (Number(fresh.status) === 1) throw Error('兑换码已使用，不能删除')
  return verifiedMutation({
    write: () => api.admin('gift-card/delete-code', { id: fresh.id }),
    read: () => giftAll(api, 'codes', { batch_id: fresh.batch_id }),
    verify: (rows) => {
      if (rows.some((r) => r.id === fresh.id)) throw new ReadbackError(['兑换码仍存在'])
    },
  })
}
export async function exportGiftBatch(api: XboardApi, batch: string) {
  if (!batch) throw Error('请先填写批次')
  const rows = await giftAll(api, 'codes', { batch_id: batch })
  if (
    !rows.length ||
    rows.some((r) => r.batch_id !== batch || !/^([A-Z0-9]{8,32})$/.test(String(r.code))) ||
    new Set(rows.map((r) => r.code)).size !== rows.length
  )
    throw Error('批次为空或兑换码格式不匹配')
  return {
    batch,
    ids: rows.map((r) => r.id),
    text: rows.map((r) => String(r.code)).join('\n'),
    count: rows.length,
  }
}
export async function giftTemplateCodeCounts(
  api: XboardApi,
  templateId: unknown,
  signal?: AbortSignal,
) {
  const id = String(templateId)
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) throw Error('模板编号无效')
  const codes = await giftAll(api, 'codes', { template_id: id }, signal)
  let redeemed = 0
  const ids = new Set<string>()
  for (const code of codes) {
    const count = code.usage_count
    if (
      String(code.template_id) !== id ||
      !/^[1-9]\d*$/.test(String(code.id)) ||
      !/^\d+$/.test(String(count)) ||
      !Number.isSafeInteger(Number(count))
    )
      throw Error('兑换码归属或已用次数无效')
    if (ids.has(String(code.id))) throw Error('兑换码记录重复')
    ids.add(String(code.id))
    if (Number(count) > 0) redeemed++
  }
  return { redeemed, generated: codes.length }
}
