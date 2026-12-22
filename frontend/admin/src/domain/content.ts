import { isRecord, type RecordData, XboardApi } from '@/api/client'
import { canonical, equivalent, pick, ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
import { matchesRequestText, requestValue } from '@/domain/request-text'
export type ContentKind = 'notice' | 'knowledge'
export const contentKeys = (kind: ContentKind) =>
  kind === 'notice'
    ? ['title', 'content', 'img_url', 'tags', 'show', 'popup']
    : ['title', 'category', 'language', 'body', 'show']
export const shown = (value: unknown) => value === true || value === 1 || value === '1'
export function contentSummary(row: RecordData) {
  return pick(
    row,
    Object.hasOwn(row, 'category')
      ? ['id', 'title', 'category', 'show', 'updated_at']
      : ['id', 'title', 'show', 'popup', 'img_url', 'tags', 'sort', 'created_at', 'updated_at'],
  )
}
export async function contentList(api: XboardApi, kind: ContentKind) {
  return (await api.list(kind + '/fetch')).map(contentSummary)
}
async function fromRow(api: XboardApi, kind: ContentKind, row: RecordData, signal?: AbortSignal) {
  if (kind === 'notice') return row
  const detail = await api.admin(
    'knowledge/fetch?id=' + encodeURIComponent(String(row.id)),
    undefined,
    { signal },
  )
  if (!isRecord(detail) || detail.id !== row.id) throw Error('文章详情格式或身份不匹配')
  return detail
}
export async function contentDetail(
  api: XboardApi,
  kind: ContentKind,
  id: unknown,
  signal?: AbortSignal,
) {
  const row = (await api.list(kind + '/fetch', signal)).find((r) => r.id === id)
  if (!row) throw Error('内容已不存在，请刷新列表')
  return fromRow(api, kind, row, signal)
}
export function contentDefaults(kind: ContentKind, popupSupported = false): RecordData {
  return kind === 'notice'
    ? {
        title: '',
        content: '',
        img_url: null,
        tags: [],
        show: false,
        ...(popupSupported ? { popup: false } : {}),
      }
    : { title: '', category: '', language: 'zh-CN', body: '', show: false }
}
export function contentPayload(kind: ContentKind, original: RecordData, changes: RecordData) {
  const keys = contentKeys(kind).filter((k) => k !== 'popup' || Object.hasOwn(original, 'popup'))
  const values = pick({ ...original, ...changes }, keys)
  for (const k of kind === 'notice'
    ? ['title', 'content']
    : ['title', 'category', 'language', 'body'])
    if (typeof values[k] !== 'string' || !(values[k] as string).trim())
      throw Error('标题、正文及文章分类/语言不能为空')
  if (String(values.title).length > 255) throw Error('标题最多 255 个字符')
  if (
    kind === 'knowledge' &&
    (String(values.language).length > 5 || String(values.category).length > 255)
  )
    throw Error('语言标识最多 5 个字符，分类最多 255 个字符')
  for (const key of ['show', 'popup']) {
    if (!Object.hasOwn(values, key)) continue
    if (![true, false, 0, 1, '0', '1'].includes(values[key] as never)) throw Error('显示状态无效')
    values[key] = shown(values[key])
  }
  if (kind === 'notice') {
    if (
      values.tags != null &&
      (!Array.isArray(values.tags) || values.tags.some((v) => typeof v !== 'string'))
    )
      throw Error('标签需要字符串数组或 null')
    if (values.img_url) {
      let url: URL
      try {
        url = new URL(String(values.img_url))
      } catch {
        throw Error('图片需要完整 HTTP/HTTPS 地址')
      }
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
        throw Error('图片需要完整 HTTP/HTTPS 地址')
    }
  }
  return values
}
export async function saveContent(
  api: XboardApi,
  kind: ContentKind,
  original: RecordData,
  changes: RecordData,
) {
  const payload = contentPayload(kind, original, changes),
    before = await api.list(kind + '/fetch')
  if (original.id != null) {
    const row = before.find((r) => r.id === original.id)
    if (!row) throw Error('内容已不存在')
    const fresh = await fromRow(api, kind, row)
    if (equivalent(pick(original, contentKeys(kind)), fresh).length)
      throw Error('内容已被其他操作更新，请重新加载')
  }
  return verifiedMutation({
    write: () =>
      api.admin(kind + '/save', {
        ...payload,
        ...(original.id != null ? { id: original.id } : {}),
      }),
    read: async () => {
      const rows = await api.list(kind + '/fetch'),
        candidates =
          original.id != null
            ? rows.filter((r) => r.id === original.id)
            : rows.filter(
                (r) =>
                  !before.some((b) => b.id === r.id) &&
                  matchesRequestText(String(payload.title), r.title) &&
                  (kind === 'notice' || matchesRequestText(String(payload.category), r.category)),
              )
      if (candidates.length !== 1) throw new ReadbackError(['无法唯一确认内容记录'])
      return fromRow(api, kind, candidates[0])
    },
    verify: (saved) => {
      const diff = equivalent(payload, saved).filter(
        (key) => canonical(requestValue(payload[key])) !== canonical(saved[key]),
      )
      if (diff.length) throw new ReadbackError(diff)
    },
  })
}
function unchangedSummary(original: RecordData, fresh?: RecordData) {
  if (!fresh || equivalent(contentSummary(original), fresh).length)
    throw Error('内容或状态已变化，请刷新列表')
}
export async function toggleContent(api: XboardApi, kind: ContentKind, original: RecordData) {
  const fresh = (await contentList(api, kind)).find((r) => r.id === original.id)
  unchangedSummary(original, fresh)
  return verifiedMutation({
    write: () => api.admin(kind + '/show', { id: original.id }),
    read: () => contentList(api, kind),
    verify: (rows) => {
      const row = rows.find((r) => r.id === original.id)
      if (!row || row.title !== original.title || shown(row.show) === shown(original.show))
        throw new ReadbackError(['显示状态'])
    },
  })
}
export async function removeContent(api: XboardApi, kind: ContentKind, original: RecordData) {
  const fresh = (await contentList(api, kind)).find((r) => r.id === original.id)
  unchangedSummary(original, fresh)
  return verifiedMutation({
    write: () => api.admin(kind + '/drop', { id: original.id }),
    read: () => contentList(api, kind),
    verify: (rows) => {
      if (rows.some((r) => r.id === original.id)) throw new ReadbackError(['内容仍然存在'])
    },
  })
}
export async function sortContent(
  api: XboardApi,
  kind: ContentKind,
  original: RecordData[],
  ids: unknown[],
) {
  if (
    ids.length !== original.length ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !original.some((r) => r.id === id))
  )
    throw Error('排序需要完整内容集合')
  const fresh = await contentList(api, kind)
  if (canonical(fresh) !== canonical(original.map(contentSummary)))
    throw Error('内容或排序已变化，请刷新列表')
  return verifiedMutation({
    write: () => api.admin(kind + '/sort', { ids }),
    read: () => contentList(api, kind),
    verify: (rows) => {
      if (canonical(rows.map((r) => r.id)) !== canonical(ids)) throw new ReadbackError(['内容顺序'])
    },
  })
}
