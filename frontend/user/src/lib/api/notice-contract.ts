import type { Notice } from './types'

function parseNotice(value: unknown): Notice {
  if (!value || typeof value !== 'object') throw Error('公告响应格式错误')
  const item = value as Notice
  if (!Number.isSafeInteger(item.id) || item.id <= 0 || typeof item.title !== 'string' || typeof item.content !== 'string')
    throw Error('公告响应格式错误')
  return item
}

export function parsePopupNotice(envelope: unknown): Notice | null {
  if (!envelope || typeof envelope !== 'object' || !('data' in envelope)) throw Error('登录公告响应格式错误')
  return envelope.data === null ? null : parseNotice(envelope.data)
}

// Rust notice/fetch returns a fixed 5 rows plus the total, with no server-side search.
export async function collectNotices(fetchPage: (page: number) => Promise<unknown>): Promise<Notice[]> {
  const notices: Notice[] = [], ids = new Set<number>()
  let total: number | undefined
  for (let page = 1; ; page++) {
    const response = await fetchPage(page)
    if (!response || typeof response !== 'object' || !('data' in response) || !('total' in response) ||
        !Array.isArray(response.data) || typeof response.total !== 'number' || !Number.isSafeInteger(response.total) || response.total < 0)
      throw Error('公告分页响应格式错误')
    if (total !== undefined && response.total !== total) throw Error('公告列表已变化，请重试')
    total = response.total
    if (response.data.length !== Math.min(5, total - notices.length)) throw Error('公告列表不完整，请重试')
    for (const raw of response.data) {
      const item = parseNotice(raw)
      if (ids.has(item.id)) throw Error('公告列表已变化，请重试')
      ids.add(item.id)
      notices.push(item)
    }
    if (notices.length === total) return notices
  }
}
