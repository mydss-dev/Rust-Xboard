import { isRecord, type RecordData } from '@/api/client'
import { type FieldSpec, fieldsToDraft, parseDraft } from '@/domain/forms'
import { canonical } from '@/domain/records'
export interface DynamicSpec extends FieldSpec {
  sensitive: boolean
  supported: boolean
  choiceValues?: unknown[]
}
export function configObject(value: unknown): RecordData {
  if (Array.isArray(value) && value.length === 0) return {}
  if (!isRecord(value)) throw Error('配置需要 JSON 对象')
  return value
}
export function schemaValues(schema: RecordData): RecordData {
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([, v]) => isRecord(v) && Object.hasOwn(v, 'value'))
      .map(([k, v]) => [k, (v as RecordData).value]),
  )
}
export function dynamicSpecs(schema: RecordData): DynamicSpec[] {
  return Object.entries(schema).map(([key, raw]) => {
    if (!isRecord(raw)) throw Error('字段定义无效：' + key)
    const type = String(raw.type ?? 'string'),
      value = raw.value,
      sensitive =
        /password|secret|token|private|key|credential|cert|密钥|私钥|密码|证书/i.test(
          key + ' ' + String(raw.label ?? ''),
        ) || type === 'password'
    const known = [
      'string',
      'input',
      'text',
      'textarea',
      'password',
      'number',
      'integer',
      'boolean',
      'switch',
      'select',
      'json',
      'object',
      'array',
    ].includes(type)
    const kind: FieldSpec['kind'] =
      type === 'boolean' || type === 'switch'
        ? 'boolean'
        : type === 'number' || type === 'integer'
          ? 'number'
          : ['json', 'object', 'array'].includes(type) || isRecord(value) || Array.isArray(value)
            ? 'json'
            : ['text', 'textarea'].includes(type)
              ? 'textarea'
              : type === 'password' || sensitive
                ? 'password'
                : 'text'
    let options: [string, string][] | undefined, choiceValues: unknown[] | undefined
    if (type === 'select') {
      const input = raw.options ?? raw.select_options ?? [],
        entries = Array.isArray(input)
          ? input.map((v) => (isRecord(v) ? [v.value, v.label ?? v.value] : [v, v]))
          : isRecord(input)
            ? Object.entries(input).map(([key, label]) => [
                typeof value === 'number' && key !== '' && Number.isFinite(Number(key))
                  ? Number(key)
                  : typeof value === 'boolean' && ['0', '1', 'true', 'false'].includes(key)
                    ? key === '1' || key === 'true'
                    : key,
                label,
              ])
            : []
      choiceValues = entries.map(([v]) => v)
      options = entries.map(([v, label]) => [String(v), String(label)])
      if (new Set(options.map(([v]) => v)).size !== options.length)
        throw Error('选项值有歧义：' + key)
    }
    return {
      key,
      label: String(raw.label || key),
      kind,
      hint: typeof raw.description === 'string' ? raw.description : undefined,
      required: raw.required === true,
      integer: type === 'integer',
      jsonShape: type === 'array' ? 'array' : type === 'object' ? 'object' : undefined,
      sensitive,
      supported: known,
      disabled: !known,
      options,
      choiceValues,
    }
  })
}
export function dynamicDraft(schema: RecordData, values: RecordData) {
  return fieldsToDraft(values, dynamicSpecs(schema))
}
export function dynamicChanges(
  schema: RecordData,
  values: RecordData,
  draft: RecordData,
): RecordData {
  const fields = dynamicSpecs(schema),
    before = fieldsToDraft(values, fields),
    changes: RecordData = {}
  for (const field of fields) {
    if (canonical(before[field.key]) === canonical(draft[field.key])) continue
    if (!field.supported) throw Error('不支持编辑字段：' + field.label)
    let value = parseDraft(draft, [field])[field.key]
    if (field.options) {
      const index = field.options.findIndex(([key]) => key === String(draft[field.key]))
      if (index < 0) throw Error('请选择有效的 ' + field.label)
      value = field.choiceValues![index]
    }
    changes[field.key] = value
  }
  return changes
}
export function schemaSignature(schema: RecordData) {
  return canonical(
    Object.fromEntries(
      Object.entries(schema).map(([key, meta]) => [
        key,
        isRecord(meta)
          ? Object.fromEntries(Object.entries(meta).filter(([k]) => k !== 'value'))
          : meta,
      ]),
    ),
  )
}
