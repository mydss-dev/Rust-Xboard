import { useRef } from 'react'
import { toast } from 'sonner'
import { ImagePlus, X } from 'lucide-react'
import { MAX_TICKET_IMAGES, TICKET_IMAGE_ACCEPT, ticketImageUrls, ticketLinkedUrls, validateTicketImage } from '@/lib/api/ticket-images'
import { Button } from '@/components/ui/button'

function imageSource(value: string, origin: string) {
  return value.startsWith('/') ? new URL(value, origin).href : value
}
export function TicketMessageImages({images, linkedImages, origin}: {images?: unknown; linkedImages?: unknown; origin: string}) {
  const urls = [...new Set([...ticketImageUrls(images), ...ticketLinkedUrls(linkedImages)])]
  if (!urls.length) return null
  return <div className="mt-2 flex flex-wrap gap-2">
    {urls.map(url => <a key={url} href={imageSource(url, origin)} target="_blank" rel="noopener noreferrer" className="block rounded-md border overflow-hidden">
      <img src={imageSource(url, origin)} alt="工单图片" className="size-20 object-cover" loading="lazy" referrerPolicy="no-referrer"/>
    </a>)}
  </div>
}
export function TicketImageUploader({value, onChange, onBusy, upload, origin, disabled, busy, enabled}: {
  value: string[]; onChange: (value: string[]) => void; onBusy: (busy: boolean) => void; upload: (file: File) => Promise<string>; origin: string; disabled?: boolean; busy: boolean; enabled: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const running = useRef(false)
  async function select(files: File[]) {
    if (running.current || disabled || !enabled || !files.length) return
    if (files.length + value.length > MAX_TICKET_IMAGES) { toast.error('每条消息最多上传 5 张图片'); return }
    try { files.forEach(validateTicketImage) } catch (error) { toast.error(error instanceof Error ? error.message : '图片格式无效'); return }
    running.current = true
    onBusy(true)
    const next = [...value]
    try {
      for (const file of files) {
        next.push(await upload(file))
        onChange([...next])
      }
    } catch (error) {
      const message = error && typeof error === 'object' && 'response' in error ? (error as {response?: {data?: {message?: string}}}).response?.data?.message : undefined
      toast.error(message || (error instanceof Error ? error.message : '上传失败'))
    } finally {
      running.current = false
      onBusy(false)
    }
  }
  if (!enabled && !value.length && !busy) return null
  return <div className="flex flex-wrap items-center gap-2">
    {value.map((url, i) => <div className="relative" key={url + i}>
      <img alt="待发送图片" src={imageSource(url, origin)} className="size-14 rounded-md border object-cover" referrerPolicy="no-referrer"/>
      <Button type="button" variant="outline" size="icon" aria-label="移除图片" className="absolute -right-1 -top-1 size-6" disabled={disabled || busy} onClick={() => onChange(value.filter((_, index) => index !== i))}><X className="size-3"/></Button>
    </div>)}
    {enabled && value.length < MAX_TICKET_IMAGES && <>
      <input type="file" multiple accept={TICKET_IMAGE_ACCEPT} aria-label="添加图片" className="sr-only" ref={input} disabled={disabled || busy} onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ''; void select(files) }}/>
      <Button type="button" variant="outline" size="icon" aria-label="上传图片" disabled={disabled || busy} onClick={() => input.current?.click()}><ImagePlus className="size-4"/></Button>
    </>}
    {busy && <span role="status" className="text-xs text-muted-foreground">上传中…</span>}
  </div>
}
