import { type RecordData } from '@/api/client'
export interface FieldSpec {
  key: string
  label: string
  kind?:
    | 'text'
    | 'number'
    | 'boolean'
    | 'json'
    | 'textarea'
    | 'password'
    | 'email'
    | 'datetime'
    | 'time'
    | 'color'
  hint?: string
  help?: string
  placeholder?: string
  autoComplete?: string
  dateClearLabel?: string
  required?: boolean
  options?: [string, string][]
  min?: number
  max?: number
  step?: string
  disabled?: boolean
  jsonShape?: 'array' | 'object'
  integer?: boolean
  jsonEditor?: 'raw'
  hideRaw?: boolean
  jsonFields?: FieldSpec[]
  itemFields?: FieldSpec[]
  itemLabel?: string
  itemKind?: 'text' | 'number' | 'object'
  orderedTextItems?: boolean
  jsonFullWidth?: boolean
  jsonOptions?: [string, string][]
  jsonNumberValues?: boolean
  storageScale?: number
  defaultValue?: unknown
  emptyAsNull?: boolean
}
export function localDateTime(value: unknown): string {
  if (!value) return ''
  const d = new Date(Number(value) * 1000)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
export function fieldsToDraft(original: RecordData, fields: FieldSpec[]): RecordData {
  return Object.fromEntries(
    fields.map((f) => [
      f.key,
      f.kind === 'json'
        ? JSON.stringify(original[f.key] ?? null, null, 2)
        : f.kind === 'datetime'
          ? localDateTime(original[f.key])
          : (original[f.key] ?? (f.kind === 'boolean' ? false : f.kind === 'number' ? null : '')),
    ]),
  )
}
export function parseDraft(draft: RecordData, fields: FieldSpec[]): RecordData {
  return Object.fromEntries(
    fields.map((f) => {
      let value = draft[f.key]
      if (f.kind === 'json') {
        try {
          value = JSON.parse(String(value))
        } catch {
          throw Error(`${f.label}：JSON 格式错误`)
        }
        if (f.jsonShape === 'array' && value !== null && !Array.isArray(value))
          throw Error(`${f.label}必须是 JSON 数组`)
        if (
          f.jsonShape === 'object' &&
          value !== null &&
          (typeof value !== 'object' || Array.isArray(value))
        )
          throw Error(`${f.label}必须是 JSON 对象`)
      }
      if (f.kind === 'number') {
        if (value === '' || value == null) value = null
        else {
          value = Number(value)
          if (!Number.isFinite(value)) throw Error(`${f.label}需要有效数字`)
          if (f.integer && !Number.isSafeInteger(value)) throw Error(`${f.label}需要有效整数`)
          if (f.min != null && Number(value) < f.min) throw Error(`${f.label}不能小于 ${f.min}`)
          if (f.max != null && Number(value) > f.max) throw Error(`${f.label}不能大于 ${f.max}`)
        }
      }
      if (f.kind === 'datetime') {
        if (!value) value = null
        else {
          const ms = new Date(String(value)).getTime()
          if (!Number.isFinite(ms)) throw Error(`${f.label}日期格式错误`)
          value = Math.floor(ms / 1000)
        }
      }
      if (f.kind === 'boolean') value = value === true || value === 1 || value === '1'
      if (f.required && (value == null || value === '')) throw Error(`${f.label}不能为空`)
      if (f.kind === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value)))
        throw Error(`${f.label}格式错误`)
      return [f.key, value]
    }),
  )
}
export function changedFields(
  original: RecordData,
  draft: RecordData,
  fields: FieldSpec[],
): RecordData {
  const before = fieldsToDraft(original, fields),
    parsed = parseDraft(draft, fields)
  return Object.fromEntries(
    fields
      .filter((f) => JSON.stringify(before[f.key]) !== JSON.stringify(draft[f.key]))
      .map((f) => [f.key, parsed[f.key]]),
  )
}
