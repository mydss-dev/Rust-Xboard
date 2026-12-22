import { isRecord } from '@/api/client'
import { type FieldSpec } from '@/domain/forms'
import { toCents } from '@/domain/user'

export function readStructured(value: unknown): unknown {
  return typeof value === 'string' ? JSON.parse(value) : (value ?? null)
}
export function changeStructuredKey(value: unknown, key: string, next: unknown) {
  const entries = Object.entries(isRecord(value) ? value : {})
  return Object.fromEntries([
    ...entries.filter(([k]) => k !== key),
    ...(next === undefined ? [] : [[key, next]]),
  ])
}
export function moveStructuredItem<T>(value: T[], index: number, direction: -1 | 1) {
  const target = index + direction
  if (target < 0 || target >= value.length) return value
  const next = [...value]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}
export function structuredDefault(spec?: FieldSpec): unknown {
  if (spec?.defaultValue !== undefined) return structuredClone(spec.defaultValue)
  if (spec?.jsonShape === 'array') return []
  if (spec?.jsonShape === 'object') return {}
  if (spec?.kind === 'boolean') return false
  if (spec?.kind === 'number') return 0
  return ''
}
function decimalShift(value: number, shift: number) {
  const [mantissa, exponent = '0'] = String(value).split('e')
  return Number(mantissa + 'e' + (Number(exponent) + shift))
}
export function storedStructuredNumber(raw: string, spec?: FieldSpec) {
  if (raw === '') return null
  const number = Number(raw)
  if (!Number.isFinite(number)) throw Error('请填写有效数字')
  const value =
    spec?.storageScale === 100
      ? toCents(raw)
      : spec?.storageScale
        ? spec.storageScale < 1
          ? Number.isInteger(Math.log10(spec.storageScale))
            ? decimalShift(number, Math.log10(spec.storageScale))
            : number * spec.storageScale
          : Math.round(number * spec.storageScale)
        : number
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)
    throw Error('数值超出可准确保存的范围')
  return value
}
export function displayedStructuredNumber(value: unknown, spec: FieldSpec) {
  const scale = spec.storageScale ?? 1
  const shift = -Math.log10(scale)
  if (scale < 1 && Number.isInteger(shift)) {
    return decimalShift(Number(value), shift)
  }
  return Number(value) / scale
}
