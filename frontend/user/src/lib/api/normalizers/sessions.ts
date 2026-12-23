export type AccountSession = { id: string; name: string; createdAt: number | null; lastUsedAt: number | null; current: boolean }
function timestamp(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}
function sessionName(device: unknown, current: boolean, ua: string) {
  const label = typeof device === 'string' ? device.trim() : ''
  if (label && label !== '未知设备') return label.slice(0, 160)
  if (!current) return '设备信息未记录'
  const system = /iPhone|iPad|Android|Windows|Macintosh|Linux/.exec(ua)?.[0]?.replace('Macintosh', 'macOS')
  const browser = /Edg(?:A|iOS)?\//.test(ua) ? 'Edge'
    : /Firefox|FxiOS/.test(ua) ? 'Firefox'
    : /Chrome|CriOS/.test(ua) ? 'Chrome'
    : /Safari/.test(ua) ? 'Safari' : '浏览器'
  return [system, browser].filter(Boolean).join(' · ')
}
export function normalizeSessions(input: unknown, ua = globalThis.navigator?.userAgent ?? ''): AccountSession[] {
  if (!Array.isArray(input)) throw new Error('会话列表暂不可用')
  return input.filter(item => item && typeof item === 'object' && (typeof item.id === 'number' || typeof item.id === 'string')).map(item => ({
    id: String(item.id),
    name: sessionName(item.device, item.is_current === true, ua),
    createdAt: timestamp(item.created_at),
    lastUsedAt: timestamp(item.last_used_at),
    current: item.is_current === true,
  })).sort((a, b) => Number(b.current) - Number(a.current) || (b.lastUsedAt ?? b.createdAt ?? 0) - (a.lastUsedAt ?? a.createdAt ?? 0))
}
