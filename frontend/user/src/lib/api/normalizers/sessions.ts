export type AccountSession = { id: string; name: string; createdAt: number | null; lastUsedAt: number | null; current: boolean }
function timestamp(value: unknown) {
  if (typeof value !== 'string') return null
  const time = Date.parse(value)
  return Number.isFinite(time) ? time / 1000 : null
}
export function normalizeSessions(input: unknown, currentToken: string | null): AccountSession[] {
  if (!Array.isArray(input)) throw new Error('会话列表暂不可用')
  const currentId = currentToken?.replace(/^Bearer\s+/i, '').match(/^(\d+)\|/)?.[1]
  return input.filter(item => item && typeof item === 'object' && (typeof item.id === 'number' || typeof item.id === 'string')).map(item => ({
    id: String(item.id),
    name: typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 160) : '浏览器会话',
    createdAt: timestamp(item.created_at),
    lastUsedAt: timestamp(item.last_used_at),
    current: currentId != null && String(item.id) === currentId,
  })).sort((a, b) => Number(b.current) - Number(a.current) || (b.lastUsedAt ?? b.createdAt ?? 0) - (a.lastUsedAt ?? a.createdAt ?? 0))
}
