export const MAX_TICKET_IMAGES = 5
export const MAX_TICKET_IMAGE_BYTES = 5 * 1024 * 1024
export const TICKET_IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp'
export function ticketImagePath(value: unknown): value is string {
  return typeof value === 'string' && /^\/uploads\/ticket\/[a-f0-9]{32}\.(?:png|jpe?g|gif|webp)$/i.test(value)
}
export function ticketImageUrls(value: unknown): string[] {
  return Array.isArray(value) ? value.filter(ticketImagePath).slice(0, MAX_TICKET_IMAGES) : []
}
export function ticketLinkedUrls(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => {
    if (ticketImagePath(item)) return true
    if (typeof item !== 'string') return false
    try { const url = new URL(item); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password }
    catch { return false }
  }).slice(0, 10)
}
export function validateTicketImage(file: Pick<File, 'size' | 'type'>) {
  if (!TICKET_IMAGE_ACCEPT.split(',').includes(file.type)) throw Error('仅支持 PNG、JPEG、GIF、WebP 图片')
  if (file.size <= 0 || file.size > MAX_TICKET_IMAGE_BYTES) throw Error('图片大小不能超过 5 MB，且不能为空')
}
export function validateUploadedImage(raw: unknown): string {
  if (typeof raw !== 'object' || raw === null || !('url' in raw) || !ticketImagePath(raw.url)) throw Error('图片上传响应异常')
  return raw.url
}
export function ticketImageUploadEnabled(raw: unknown): boolean {
  if (typeof raw !== 'object' || raw === null || !('ticket_image_upload_enable' in raw)) throw Error('工单图片设置未返回')
  if (typeof raw.ticket_image_upload_enable !== 'boolean') throw Error('工单图片设置格式异常')
  return raw.ticket_image_upload_enable
}

// Rust ticket.rs: WAITING=0, REPLIED=1; closure is a separate status.
export function isWaitingTicket(ticket: {status: number; reply_status: number}) {
  return ticket.status === 0 && ticket.reply_status === 0
}
