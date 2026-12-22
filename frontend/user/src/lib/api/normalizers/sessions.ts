export type AccountSession = { id: string; name: string; createdAt: number | null; lastUsedAt: number | null; current: boolean }
function timestamp(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}
export function normalizeSessions(input: unknown): AccountSession[] {
  if (!Array.isArray(input)) throw new Error('会话列表暂不可用')
  return input.filter(item => item && typeof item === 'object' && (typeof item.id === 'number' || typeof item.id === 'string')).map(item => ({
    id: String(item.id),
    name: typeof item.device === 'string' && item.device.trim() ? item.device.trim().slice(0, 160) : '浏览器会话',
    createdAt: timestamp(item.created_at),
    lastUsedAt: timestamp(item.last_used_at),
    current: item.is_current === true,
  })).sort((a, b) => Number(b.current) - Number(a.current) || (b.lastUsedAt ?? b.createdAt ?? 0) - (a.lastUsedAt ?? a.createdAt ?? 0))
}
