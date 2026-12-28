import { isRecord, type RecordData, XboardApi } from '@/api/client'
import { canonical, equivalent, pick, ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
import { configObject } from '@/domain/dynamic'
import { toCents } from '@/domain/user'
import { money } from '@/domain/format'
import { requestValue } from '@/domain/request-text'
import { maskedSecret } from '@/domain/config-fields'
export const paymentKeys = [
  'name',
  'payment',
  'icon',
  'notify_domain',
  'handling_fee_fixed',
  'handling_fee_percent',
  'config',
] as const
const summaryKeys = [
  'id',
  'uuid',
  'name',
  'payment',
  'icon',
  'notify_domain',
  'notify_url',
  'handling_fee_fixed',
  'handling_fee_percent',
  'enable',
  'sort',
  'created_at',
  'updated_at',
]
export const flag = (v: unknown) => v === true || v === 1 || v === '1'
function feeAmount(value: unknown) {
  if (value == null || value === '') return 0
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return NaN
  return Number(value)
}
export function paymentFeeLabel(fixed: unknown, percent: unknown): string {
  const cents = feeAmount(fixed),
    rate = feeAmount(percent)
  if (!Number.isSafeInteger(cents) || cents < 0 || !Number.isFinite(rate) || rate < 0 || rate > 100)
    return '手续费数据异常'
  const parts: string[] = []
  if (cents) parts.push(money(cents, 'cent') + ' 元')
  if (rate) parts.push(rate + '%')
  return parts.length ? parts.join(' + ') : '免手续费'
}
export function paymentSummary(row: RecordData) {
  return pick(row, summaryKeys)
}
export async function paymentList(api: XboardApi) {
  return (await api.list('payment/fetch')).map(paymentSummary)
}
export async function paymentDetail(
  api: XboardApi,
  id: unknown,
  signal?: AbortSignal,
): Promise<RecordData> {
  const row = (await api.list('payment/fetch', signal)).find((p) => p.id === id)
  if (!row) throw Error('支付渠道已不存在')
  return { ...row, config: configObject(row.config) }
}
export async function paymentMethods(api: XboardApi, signal?: AbortSignal) {
  const result = await api.admin('payment/getPaymentMethods', undefined, { signal }),
    values = Array.isArray(result) ? result : isRecord(result) ? Object.values(result) : null
  if (!values || values.some((v) => typeof v !== 'string' || !v))
    throw Error('支付网关列表格式不匹配')
  return [...new Set(values as string[])]
}
export async function paymentForm(
  api: XboardApi,
  method: string,
  id?: unknown,
  signal?: AbortSignal,
) {
  return configObject(
    await api.admin(
      'payment/getPaymentForm',
      { payment: method, ...(id != null ? { id } : {}) },
      { mutating: false, signal },
    ),
  )
}
const builtInRequired: Record<string, Record<string, string>> = {
  EPay: { url: '易支付网关地址', pid: '易支付商户 ID', key: '易支付通信密钥' },
  BTCPay: {
    btcpay_url: 'BTCPay 服务地址',
    btcpay_storeId: 'BTCPay 商店 ID',
    btcpay_api_key: 'BTCPay API 密钥',
    btcpay_webhook_key: 'BTCPay Webhook 通知密钥',
  },
}
export function isRequiredGatewayField(method: string, key: string) {
  return Object.hasOwn(builtInRequired, method) && Object.hasOwn(builtInRequired[method], key)
}
function validateGatewayConfig(method: string, submitted: RecordData) {
  if (!Object.hasOwn(builtInRequired, method)) return
  // Validate the version Laravel will persist (blank strings become null).
  const config = requestValue(submitted) as RecordData
  for (const [field, label] of Object.entries(builtInRequired[method]))
    if (typeof config[field] !== 'string' || !config[field]) throw Error(label + '不能为空')

  const isBTCPay = method === 'BTCPay'
  const raw = String(config[isBTCPay ? 'btcpay_url' : 'url'])
  let url: URL
  try {
    url = new URL(raw)
    if (!/^https?:\/\//i.test(raw)) throw Error()
  } catch {
    throw Error((isBTCPay ? 'BTCPay 服务地址' : '易支付网关地址') + '需要完整 HTTP/HTTPS 地址')
  }
  if (isBTCPay && (!raw.endsWith('/') || url.username || url.password || url.search || url.hash))
    throw Error('BTCPay 服务地址须以 / 结尾，且不能包含账号、查询参数或片段')
}
// Match Rust canonical_payment_method / payment_secret_keys, not the broad UI sensitivity heuristic.
const paymentSecrets: Record<string, readonly string[]> = {
  AlipayF2F: ['private_key'],
  EPay: ['key'],
  Stripe: ['stripe_sk_live', 'stripe_webhook_key'],
  BTCPay: ['btcpay_api_key', 'btcpay_webhook_key'],
  Coinbase: ['coinbase_api_key', 'coinbase_webhook_key'],
  CoinPayments: ['coinpayments_ipn_secret'],
  MGate: ['mgate_app_secret'],
}
function canonicalPaymentMethod(method: unknown) {
  const s = String(method ?? '')
    .trim()
    .toLowerCase()
  if (
    [
      'stripe',
      'stripecheckout',
      'stripecredit',
      'stripealipay',
      'stripewepay',
      'stripeall',
    ].includes(s)
  )
    return 'Stripe'
  if (s === 'alipay_f2f') return 'AlipayF2F'
  return Object.keys(paymentSecrets).find((key) => key.toLowerCase() === s) ?? method
}
function paymentSecretKeys(method: unknown): readonly string[] {
  const name = canonicalPaymentMethod(method)
  return typeof name === 'string' && Object.hasOwn(paymentSecrets, name) ? paymentSecrets[name] : []
}
export function paymentPayload(original: RecordData, changes: RecordData, config: RecordData) {
  const payload = pick({ ...original, ...changes }, paymentKeys)
  payload.config = configObject(config)
  if (typeof payload.name !== 'string' || !payload.name.trim()) throw Error('显示名称不能为空')
  payload.name = payload.name.trim()
  if (typeof payload.payment !== 'string' || !payload.payment) throw Error('请选择支付网关')
  // A literal placeholder on a new channel (or a changed driver) cannot restore a secret.
  for (const key of paymentSecretKeys(payload.payment)) {
    if ((payload.config as RecordData)[key] !== maskedSecret) continue
    const prior = isRecord(original.config) ? original.config[key] : undefined
    if (
      original.id == null ||
      canonicalPaymentMethod(original.payment) !== canonicalPaymentMethod(payload.payment) ||
      typeof prior !== 'string' ||
      !prior.trim()
    )
      throw Error(key + ' 未配置')
  }
  validateGatewayConfig(payload.payment, payload.config as RecordData)
  if (!Object.keys(payload.config as RecordData).length) throw Error('网关配置不能为空')
  if (Object.hasOwn(changes, 'fixed_yuan'))
    payload.handling_fee_fixed =
      changes.fixed_yuan == null || changes.fixed_yuan === '' ? null : toCents(changes.fixed_yuan)
  if (
    payload.handling_fee_fixed != null &&
    (!Number.isSafeInteger(Number(payload.handling_fee_fixed)) ||
      Number(payload.handling_fee_fixed) < 0)
  )
    throw Error('固定手续费需要非负整数分')
  if (
    payload.handling_fee_percent != null &&
    (!Number.isFinite(Number(payload.handling_fee_percent)) ||
      Number(payload.handling_fee_percent) < 0 ||
      Number(payload.handling_fee_percent) > 100)
  )
    throw Error('手续费百分比须在 0 至 100 之间')
  if (payload.notify_domain) {
    let url: URL
    try {
      url = new URL(String(payload.notify_domain))
    } catch {
      throw Error('通知域名需要完整 HTTP/HTTPS 地址')
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
      throw Error('通知地址需要完整 HTTP/HTTPS 地址且不含账号')
  }
  return payload
}
function normalize(row: RecordData) {
  const r = { ...row }
  if (Object.hasOwn(row, 'config')) r.config = configObject(row.config)
  for (const key of ['handling_fee_fixed', 'handling_fee_percent'])
    if (r[key] != null) r[key] = Number(r[key])
  if (Object.hasOwn(row, 'enable')) r.enable = flag(r.enable)
  return r
}
function verify(expected: RecordData, row: RecordData) {
  // Rust stores config JSON verbatim; the existing Laravel contract trims nested strings
  // and converts blanks to null. Either complete representation must match, not a subset.
  const rust = normalize(expected)
  if (typeof rust.notify_domain === 'string' && !rust.notify_domain.trim())
    rust.notify_domain = null
  const legacy = normalize(requestValue(expected) as RecordData)
  function differences(candidate: RecordData) {
    const normalized: RecordData = {
      ...candidate,
      payment: canonicalPaymentMethod(expected.payment),
    }
    const actual = normalize(row)
    const expectedConfig = { ...configObject(normalized.config) }
    const actualConfig = { ...configObject(actual.config) }
    normalized.config = expectedConfig
    actual.config = actualConfig
    // Successful acknowledgement + masked readback confirms presence, never exact credential content.
    // Missing/unconfigured, unexpected public fields, and other config changes still fail verification.
    for (const key of paymentSecretKeys(expected.payment)) {
      const submitted = expectedConfig[key]
      if (typeof submitted === 'string' && submitted.trim() && actualConfig[key] === maskedSecret)
        expectedConfig[key] = maskedSecret
      if (expectedConfig[key] === null && actualConfig[key] === '') actualConfig[key] = null
      if (expectedConfig[key] === '' && actualConfig[key] === null) actualConfig[key] = ''
    }
    return equivalent(normalized, actual)
  }
  const diff = differences(rust)
  if (!diff.length) return
  const legacyDiff = differences(legacy)
  if (legacyDiff.length)
    throw new ReadbackError(legacyDiff.length < diff.length ? legacyDiff : diff)
}
export async function savePayment(
  api: XboardApi,
  original: RecordData,
  changes: RecordData,
  config: RecordData,
) {
  const payload = paymentPayload(original, changes, config),
    before = await api.list('payment/fetch')
  if (original.id != null) {
    const latest = before.find((r) => r.id === original.id)
    if (
      !latest ||
      equivalent(normalize(pick(original, [...paymentKeys, 'uuid', 'enable'])), normalize(latest))
        .length
    )
      throw Error('支付配置已变化，请重新加载')
  }
  return verifiedMutation({
    // Only the real boolean save acknowledgement may authorize masked readback.
    write: async () =>
      (await api.admin('payment/save', {
        ...payload,
        ...(original.id != null ? { id: original.id } : {}),
      })) === true,
    read: async (): Promise<RecordData> => {
      const rows = await api.list('payment/fetch'),
        matches =
          original.id != null
            ? rows.filter((r) => r.id === original.id)
            : rows.filter(
                (r) =>
                  !before.some((p) => p.id === r.id) &&
                  r.name === requestValue(payload.name) &&
                  r.payment === canonicalPaymentMethod(payload.payment),
              )
      if (matches.length !== 1) throw new ReadbackError(['无法唯一确认支付渠道'])
      return { ...matches[0], config: configObject(matches[0].config) }
    },
    verify: (row) => {
      verify(payload, row)
    },
  })
}
export async function togglePayment(api: XboardApi, original: RecordData) {
  const fresh = (await paymentList(api)).find((r) => r.id === original.id)
  if (!fresh || fresh.uuid !== original.uuid || flag(fresh.enable) !== flag(original.enable))
    throw Error('渠道身份或收款状态已变化，请刷新')
  const expected = !flag(original.enable)
  return verifiedMutation({
    write: () => api.admin('payment/show', { id: original.id }),
    read: async () => {
      const row = (await paymentList(api)).find((r) => r.id === original.id)
      if (!row) throw new ReadbackError(['渠道不存在'])
      return row
    },
    verify: (r) => {
      if (r.uuid !== original.uuid) throw new ReadbackError(['渠道身份'])
      if (flag(r.enable) !== expected) throw new ReadbackError(['渠道收款状态'])
    },
  })
}
export async function sortPayments(api: XboardApi, original: RecordData[], ids: unknown[]) {
  if (
    ids.length !== original.length ||
    new Set(ids).size !== original.length ||
    ids.some((id) => !original.some((p) => p.id === id))
  )
    throw Error('排序需要完整渠道集合')
  const fresh = await paymentList(api)
  if (
    canonical(fresh.map((p) => [p.id, p.sort])) !== canonical(original.map((p) => [p.id, p.sort]))
  )
    throw Error('渠道排序已变化，请刷新')
  return verifiedMutation({
    write: () => api.admin('payment/sort', { ids }),
    read: () => paymentList(api),
    verify: (rows) => {
      if (canonical(rows.map((r) => r.id)) !== canonical(ids)) throw new ReadbackError(['渠道顺序'])
    },
  })
}
export async function removePayment(api: XboardApi, original: RecordData) {
  const fresh = (await paymentList(api)).find((p) => p.id === original.id)
  if (!fresh || fresh.uuid !== original.uuid) throw Error('渠道身份已变化，请刷新')
  return verifiedMutation({
    write: () => api.admin('payment/drop', { id: original.id }),
    read: () => paymentList(api),
    verify: (rows) => {
      if (rows.some((p) => p.id === original.id)) throw new ReadbackError(['支付渠道仍然存在'])
    },
  })
}
