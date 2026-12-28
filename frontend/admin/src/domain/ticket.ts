import { ticketImagePath, ticketImageUrls, ticketLinkedUrls, ticketImageUploadEnabled, validateTicketImage, validateUploadedImage } from '@/domain/ticket-images'
import { isRecord, records, type RecordData, type PageData, XboardApi } from '@/api/client'
import { canonical, pick, ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
import { matchesRequestText, requestText } from '@/domain/request-text'
export interface TicketFilters {
  current: number
  pageSize: number
  status: 'all' | '0' | '1'
  reply: 'all' | '0' | '1'
  level?: 'all' | '0' | '1' | '2'
  keyword: string
}
const idNumber = (v: unknown) => {
  const n = Number(v)
  if (!Number.isSafeInteger(n) || n <= 0) throw Error('工单或消息身份格式不匹配')
  return n
}
export function ticketQuery(f: TicketFilters): RecordData {
  if (!Number.isSafeInteger(f.current) || f.current < 1 || ![10, 20, 50, 100].includes(f.pageSize))
    throw Error('分页参数无效')
  if (!['all', '0', '1'].includes(f.status) || !['all', '0', '1'].includes(f.reply))
    throw Error('工单筛选状态无效')
  if (f.level != null && !['all', '0', '1', '2'].includes(f.level)) throw Error('工单优先级无效')
  const keyword = f.keyword.trim()
  if (keyword.length > 254) throw Error('搜索关键词最多 254 个字符')
  const filter =
    f.level != null && f.level !== 'all' ? [{ id: 'level', value: [Number(f.level)] }] : []
  return {
    current: f.current,
    pageSize: f.pageSize,
    ...(f.status !== 'all' ? { status: Number(f.status) } : {}),
    ...(f.reply !== 'all' ? { reply_status: [Number(f.reply)] } : {}),
    ...(keyword ? { keyword } : {}),
    ...(filter.length ? { filter } : {}),
  }
}
export function ticketSummary(raw: RecordData): RecordData {
  const row = pick(raw, [
    'id',
    'user_id',
    'subject',
    'level',
    'status',
    'reply_status',
    'last_reply_user_id',
    'created_at',
    'updated_at',
  ])
  row.id = idNumber(raw.id)
  row.user_id = idNumber(raw.user_id)
  if (typeof raw.subject !== 'string' || ![0, 1, '0', '1'].includes(raw.status as never))
    throw Error('工单状态或主题格式不匹配')
  row.status = Number(raw.status)
  if (raw.reply_status != null && ![0, 1, '0', '1'].includes(raw.reply_status as never))
    throw Error('工单回复状态格式不匹配')
  row.reply_status = raw.reply_status == null ? null : Number(raw.reply_status)
  if (isRecord(raw.user)) row.user = pick(raw.user, ['id', 'email'])
  return row
}
export async function ticketList(
  api: XboardApi,
  filters: TicketFilters,
  signal?: AbortSignal,
): Promise<PageData> {
  const result = await api.admin('ticket/fetch', ticketQuery(filters), {
    mutating: false,
    signal,
  })
  if (!isRecord(result) || !Number.isSafeInteger(result.total) || Number(result.total) < 0)
    throw Error('工单分页响应缺少有效总数')
  return {
    data: records(result.data).map(ticketSummary),
    total: Number(result.total),
    current_page: filters.current,
    per_page: filters.pageSize,
    last_page: Math.max(1, Math.ceil(Number(result.total) / filters.pageSize)),
  }
}
export function ticketRecord(raw: unknown): RecordData {
  if (!isRecord(raw)) throw Error('工单详情格式不匹配')
  const summary = ticketSummary(raw),
    messages = records(raw.messages)
      .map((m) => {
        if (typeof m.message !== 'string' || idNumber(m.ticket_id) !== summary.id)
          throw Error('工单消息格式或归属不匹配')
        return {
          ...pick(m, ['created_at', 'updated_at']),
          id: idNumber(m.id),
          ticket_id: idNumber(m.ticket_id),
          user_id: idNumber(m.user_id),
          message: m.message,
          images: ticketImageUrls(m.images),
          linked_images: ticketLinkedUrls(m.linked_images),
        }
      })
      .sort((a, b) => a.id - b.id)
  if (new Set(messages.map((m) => m.id)).size !== messages.length) throw Error('消息 ID 重复')
  return { ...summary, messages }
}
export async function ticketDetail(api: XboardApi, id: unknown, signal?: AbortSignal) {
  const result = ticketRecord(
    await api.admin('ticket/fetch', { id: idNumber(id) }, { mutating: false, signal }),
  )
  if (result.id !== Number(id)) throw Error('工单详情身份不匹配')
  return result
}
export async function ticketActor(api: XboardApi, signal?: AbortSignal) {
  const user = await api.request('/api/v2/user/info', undefined, { signal })
  if (!isRecord(user) || typeof user.email !== 'string') throw Error('当前账号身份读取失败')
  const result = await api.paged(
    'user',
    {
      current: 1,
      pageSize: 10,
      filter: [{ id: 'email', value: 'eq:' + user.email }],
    },
    signal,
  )
  const row = result.data[0]
  if (
    result.total !== 1 ||
    result.data.length !== 1 ||
    String(row.email).toLowerCase() !== user.email.toLowerCase() ||
    (user.uuid != null && row.uuid !== user.uuid)
  )
    throw Error('无法唯一确认当前回复账号')
  return idNumber(row.id)
}
const messages = (r: RecordData) => r.messages as RecordData[]
const snapshot = (r: RecordData) =>
  canonical(
    pick(r, [
      'id',
      'user_id',
      'subject',
      'level',
      'status',
      'reply_status',
      'last_reply_user_id',
      'updated_at',
      'user',
      'messages',
    ]),
  )
export function matchingReply(
  original: RecordData,
  fresh: RecordData,
  actor: number,
  message: string,
  images: string[] = [],
) {
  return messages(fresh).filter(
    (m) =>
      !messages(original).some((old) => old.id === m.id) &&
      m.user_id === actor &&
      matchesRequestText(message, m.message) && canonical(m.images ?? []) === canonical(images),
  )
}
async function freshTicket(api: XboardApi, original: RecordData, requireOpen = false) {
  const fresh = await ticketDetail(api, original.id)
  if (snapshot(original) !== snapshot(fresh)) throw Error('工单或对话已变化，请重新加载后核对')
  if (requireOpen && fresh.status !== 0) throw Error('工单已关闭')
  return fresh
}
function sameIdentity(original: RecordData, fresh: RecordData) {
  return (
    fresh.id === original.id &&
    fresh.user_id === original.user_id &&
    fresh.subject === original.subject &&
    canonical(fresh.user) === canonical(original.user)
  )
}
export async function replyTicket(
  api: XboardApi,
  original: RecordData,
  actor: number,
  message: string,
  images: string[] = [],
) {
  if (images.length > 5 || !images.every(ticketImagePath)) throw Error('图片附件无效')
  if (!requestText(message)) throw Error('回复不能为空')
  const actorId = idNumber(actor)
  await freshTicket(api, original)
  let mailSent: boolean | null = null
  const record = await verifiedMutation({
    write: async () => {
      const result = await api.admin('ticket/reply', { id: original.id, message, ...(images.length ? { images } : {}) })
      if (isRecord(result) && typeof result.mail_sent === 'boolean') mailSent = result.mail_sent
      return result
    },
    read: () => ticketDetail(api, original.id),
    verify: (fresh) => {
      if (!sameIdentity(original, fresh) || fresh.status !== original.status)
        throw new ReadbackError(['工单身份或状态'])
      const added = matchingReply(original, fresh, actorId, message, images)
      if (
        added.length !== 1 ||
        messages(fresh).length !== messages(original).length + 1 ||
        messages(original).some(
          (old) => !messages(fresh).some((m) => canonical(m) === canonical(old)),
        )
      )
        throw new ReadbackError(['回复消息或原始对话'])
      if (
        fresh.reply_status !== (actorId === original.user_id ? 0 : 1) ||
        Number(fresh.last_reply_user_id) !== actorId
      )
        throw new ReadbackError(['回复状态或最后回复人'])
    },
  })
  return { ...record, mail_sent: mailSent }
}
export async function closeTicket(api: XboardApi, original: RecordData) {
  await freshTicket(api, original, true)
  return verifiedMutation({
    write: () => api.admin('ticket/close', { id: original.id }),
    read: () => ticketDetail(api, original.id),
    verify: (fresh) => {
      if (
        !sameIdentity(original, fresh) ||
        fresh.status !== 1 ||
        canonical(messages(original)) !== canonical(messages(fresh)) ||
        fresh.reply_status !== original.reply_status ||
        fresh.last_reply_user_id !== original.last_reply_user_id
      )
        throw new ReadbackError(['关闭状态或对话'])
    },
  })
}

export async function getTicketImageEnabled(api: XboardApi, signal?: AbortSignal) {
  const data = await api.admin('config/fetch', undefined, {signal})
  if (!isRecord(data)) throw Error('工单图片设置格式异常')
  return ticketImageUploadEnabled(data.site)
}
export async function uploadTicketImage(api: XboardApi, file: File) {
  validateTicketImage(file)
  const form = new FormData()
  form.append('file', file)
  return validateUploadedImage(await api.admin('ticket/upload', form, {deferForbidden:true}))
}
