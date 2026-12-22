import { isRecord, type RecordData } from '@/api/client'

export function pick(source: RecordData, keys: readonly string[]): RecordData {
  return Object.fromEntries(keys.filter((k) => Object.hasOwn(source, k)).map((k) => [k, source[k]]))
}
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (isRecord(value))
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(',')}}`
  return JSON.stringify(value) ?? 'undefined'
}
export function differences(expected: RecordData, actual: RecordData): string[] {
  return Object.keys(expected).filter((k) => canonical(expected[k]) !== canonical(actual[k]))
}
export function equivalent(expected: RecordData, actual: RecordData): string[] {
  const normalized = { ...actual }
  for (const key of Object.keys(expected)) {
    if (typeof expected[key] === 'number' && actual[key] != null && actual[key] !== '')
      normalized[key] = Number(actual[key])
    if (
      typeof expected[key] === 'boolean' &&
      [true, false, 0, 1, '0', '1'].includes(actual[key] as never)
    )
      normalized[key] = actual[key] === true || actual[key] === 1 || actual[key] === '1'
    if (expected[key] === '' && actual[key] === null) normalized[key] = ''
  }
  return differences(expected, normalized)
}
export class ReadbackError extends Error {
  constructor(public keys: string[]) {
    super(`保存请求已返回，但回读存在差异：${keys.join('、')}。请重新加载核对。`)
    this.name = 'ReadbackError'
  }
}
export function assertFresh(original: RecordData, latest: RecordData, keys: readonly string[]) {
  if (canonical(pick(original, keys)) !== canonical(pick(latest, keys)))
    throw Error('配置已被其他操作更新，请重新加载后再编辑')
}
export function upsertRecord(rows: RecordData[] | undefined, saved: RecordData): RecordData[] {
  return rows?.some((row) => row.id === saved.id)
    ? rows.map((row) => (row.id === saved.id ? saved : row))
    : [...(rows ?? []), saved]
}
