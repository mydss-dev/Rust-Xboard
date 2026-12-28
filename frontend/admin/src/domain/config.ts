import { isRecord, type RecordData, XboardApi } from '@/api/client'
import { verifiedMutation } from '@/domain/mutation'
import { canonical, ReadbackError } from '@/domain/records'
import {
  configKnown,
  validateConfigValue,
  configField,
  maskedConfigKeys,
  maskedSecret,
} from '@/domain/config-fields'
import { matchesRequestText, requestValue } from '@/domain/request-text'
export function flattenConfig(data: RecordData): RecordData {
  return Object.fromEntries(
    Object.values(data)
      .filter(isRecord)
      .flatMap((group) => Object.entries(group)),
  )
}
export async function saveConfig(api: XboardApi, source: RecordData, changes: RecordData) {
  const payload = configPayload(source, changes),
    fresh = await api.admin('config/fetch')
  if (!isRecord(fresh)) throw Error('配置响应格式错误')
  assertConfigFresh(source, fresh, Object.keys(payload))
  const readApi =
    typeof payload.secure_path === 'string'
      ? api.withConnection({ ...api.config, securePath: payload.secure_path })
      : api
  return verifiedMutation({
    // Rust config/save is a boolean acknowledgement, not just an HTTP success.
    write: async () => (await api.admin('config/save', payload)) === true,
    read: async () => {
      const saved = await readApi.admin('config/fetch')
      if (!isRecord(saved)) throw new ReadbackError(['配置格式'])
      return saved
    },
    verify: (saved) => {
      verifyConfig(payload, saved)
      verifyConfigPreserved(fresh, saved, Object.keys(payload))
    },
  })
}
export function configPayload(original: RecordData, changes: RecordData): RecordData {
  const flat = flattenConfig(original),
    payload: RecordData = {}
  for (const [key, value] of Object.entries(changes)) {
    if (!Object.hasOwn(flat, key)) throw Error(`未知配置项：${key}`)
    if (configKnown(key)) {
      payload[key] = validateConfigValue(key, value, flat[key])
      continue
    }
    throw Error(`未知配置项：${key}，只能读取`)
  }
  return payload
}
export function verifyConfigPreserved(before: RecordData, saved: RecordData, changed: string[]) {
  const a = flattenConfig(before),
    b = flattenConfig(saved),
    allowed = new Set(changed)
  const isTrue = (v: unknown) => v === true || v === 1 || v === '1'
  const isBoolean = (v: unknown) => [true, false, 0, 1, '0', '1'].includes(v as never)
  const lost = [] as string[]
  if (changed.includes('captcha_enable')) {
    if (Object.hasOwn(a, 'recaptcha_enable')) {
      allowed.add('recaptcha_enable')
      if (!isBoolean(b.recaptcha_enable) || isTrue(b.recaptcha_enable) !== isTrue(b.captcha_enable))
        lost.push('recaptcha_enable')
    }
    if (
      Object.hasOwn(a, 'admin_captcha_enable_explicit') &&
      isBoolean(a.admin_captcha_enable_explicit) &&
      !isTrue(a.admin_captcha_enable_explicit) &&
      !changed.includes('admin_captcha_enable')
    ) {
      allowed.add('admin_captcha_enable')
      if (
        !isBoolean(b.admin_captcha_enable) ||
        isTrue(b.admin_captcha_enable) !== isTrue(b.captcha_enable)
      )
        lost.push('admin_captcha_enable')
    }
  }
  if (
    changed.includes('admin_captcha_enable') &&
    Object.hasOwn(a, 'admin_captcha_enable_explicit')
  ) {
    allowed.add('admin_captcha_enable_explicit')
    if (!isTrue(b.admin_captcha_enable_explicit)) lost.push('admin_captcha_enable_explicit')
  }
  lost.push(...Object.keys(a).filter((k) => !allowed.has(k) && canonical(a[k]) !== canonical(b[k])))
  if (lost.length) throw new ReadbackError(lost)
}
export function assertConfigFresh(original: RecordData, latest: RecordData, keys: string[]) {
  const a = flattenConfig(original),
    b = flattenConfig(latest)
  if (keys.some((k) => canonical(a[k]) !== canonical(b[k])))
    throw Error('配置已被其他操作更新，请重新加载')
}
export function verifyConfig(expected: RecordData, saved: RecordData) {
  const after = flattenConfig(saved)
  const mismatch = Object.keys(expected).filter((k) => {
    if (!Object.hasOwn(after, k)) return true
    const a = expected[k],
      b = after[k]
    // Rust returns a write acknowledgement plus only configured/unconfigured state
    // for stored secrets. Never fetch or compare the persisted plaintext.
    if (maskedConfigKeys.has(k) && typeof a === 'string' && a.trim() && b === maskedSecret)
      return false
    if (maskedConfigKeys.has(k) && (a === null || a === '') && (b === null || b === ''))
      return false
    // Original Laravel TrimStrings trims template boundaries, and fetch pretty-prints
    // singbox JSON. Accept only these known server normalizations; keep the returned
    // text as the next editor source and reject any content changes.
    if (k.startsWith('subscribe_template_') && typeof a === 'string') {
      if (k === 'subscribe_template_singbox' && a.trim() && typeof b === 'string') {
        try {
          return canonical(JSON.parse(a)) !== canonical(JSON.parse(b))
        } catch {
          return true
        }
      }
      return a.trim() !== (b == null ? '' : String(b))
    }
    if (a === '' && b === null) return false
    if (configField(k, b).kind === 'boolean') {
      if (![true, false, 1, 0, '1', '0'].some((value) => value === b)) return true
      return (a === true || a === 1 || a === '1') !== (b === true || b === 1 || b === '1')
    }
    if (typeof a === 'string' && matchesRequestText(a, b)) return false
    if (canonical(requestValue(a)) === canonical(b)) return false
    return a == null || b == null || typeof a === 'object' || typeof b === 'object'
      ? canonical(a) !== canonical(b)
      : String(a) !== String(b)
  })
  if (mismatch.length) throw new ReadbackError(mismatch)
}
