import { isRecord } from '@/api/client'
import { money, traffic } from '@/domain/format'

// These two fields have known units. All other reward fields stay in the detail.
export function giftRewardSummary(value: unknown) {
  const raw = typeof value === 'string' ? value : (JSON.stringify(value) ?? '—')
  if (!isRecord(value)) return raw
  const parts: string[] = []
  const rendered = new Set<string>()
  for (const key of ['balance', 'transfer_enable']) {
    const v = value[key]
    if (
      (typeof v !== 'number' && (typeof v !== 'string' || !/^-?\d+$/.test(v))) ||
      !Number.isSafeInteger(Number(v))
    )
      continue
    parts.push(key === 'balance' ? '余额 ¥' + money(v, 'cent') : '流量 ' + traffic(v))
    rendered.add(key)
  }
  if (!parts.length) return raw
  if (Object.keys(value).some((key) => !rendered.has(key))) parts.push('含其他项')
  return parts.join(' · ')
}
