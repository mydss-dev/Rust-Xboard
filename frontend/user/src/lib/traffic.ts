import type { SubscribeInfo, TrafficLog, UserInfo } from '@/lib/api/types'

export type TrafficDay = {
  date: string
  upload: number | null
  download: number | null
  total: number | null
}

function nonNegative(value: unknown) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(0, number) : 0
}

export function accountUsage(subscribe?: SubscribeInfo | null, user?: UserInfo | null) {
  const total = nonNegative(subscribe?.transfer_enable ?? user?.transfer_enable)
  const used = nonNegative(subscribe?.u ?? user?.u) + nonNegative(subscribe?.d ?? user?.d)
  return { total, used, remaining: Math.max(0, total - used), rate: total > 0 ? Math.min(100, Math.round(used / total * 100)) : 0 }
}

export function localDayKey(day: Date) {
  return [day.getFullYear(), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0')].join('-')
}

// A missing report remains null. A reported zero is still a real measurement.
export function trafficWindow(logs: TrafficLog[], count: number, now = new Date()): TrafficDay[] {
  const dates = Array.from({ length: count }, (_, index) => {
    const day = new Date(now)
    day.setHours(0, 0, 0, 0)
    day.setDate(day.getDate() - (count - 1 - index))
    return localDayKey(day)
  })
  const reported = new Map<string, TrafficDay>()
  for (const log of logs) {
    if (!Number.isFinite(log.record_at) || log.record_at <= 0) continue
    const key = localDayKey(new Date(log.record_at * 1000))
    if (!dates.includes(key)) continue
    const previous = reported.get(key)
    const upload = (previous?.upload ?? 0) + nonNegative(log.upload)
    const download = (previous?.download ?? 0) + nonNegative(log.download)
    reported.set(key, { date: key, upload, download, total: upload + download })
  }
  return dates.map(date => reported.get(date) ?? { date, upload: null, download: null, total: null })
}
