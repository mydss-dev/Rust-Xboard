import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Copy, Link as LinkIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { copyText } from '@/lib/clipboard'
import { formatDateTime } from '@/lib/format'
import { toast } from 'sonner'

type InviteCode = { code: string; created_at: number; pv: number | null }

export function InviteCodeCarousel({ codes, initialCode, onCopyLink }: {
  codes: InviteCode[]
  initialCode: string | null
  onCopyLink: (code: string) => Promise<void>
}) {
  const track = useRef<HTMLDivElement>(null)
  const currentCode = useRef<string | null>(initialCode ?? codes[0]?.code ?? null)
  const [visibleCode, setVisibleCode] = useState<string | null>(initialCode ?? codes[0]?.code ?? null)
  const foundIndex = codes.findIndex(item => item.code === visibleCode)
  const index = foundIndex < 0 ? 0 : foundIndex

  useEffect(() => {
    const element = track.current
    if (!element) return
    const align = () => {
      const target = Math.max(0, codes.findIndex(item => item.code === currentCode.current))
      currentCode.current = codes[target]?.code ?? null
      element.scrollTo({ left: target * element.clientWidth, behavior: 'instant' })
      setVisibleCode(currentCode.current)
    }
    // Observation runs once initially, even when the scroll offset stays zero.
    // Keep the visible card and its accessible state synchronized in that case.
    const observer = new ResizeObserver(align)
    observer.observe(element)
    return () => observer.disconnect()
  }, [codes])

  function select(next: number) {
    const element = track.current
    if (!element || !codes[next]) return
    currentCode.current = codes[next].code
    setVisibleCode(codes[next].code)
    element.scrollTo({ left: next * element.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }

  async function copyCode(code: string) {
    try { await copyText(code); toast.success('邀请码已复制') }
    catch { toast.error('复制失败，请稍后再试') }
  }

  return <div className='ios-group invite-code-carousel' role='region' aria-roledescription='轮播' aria-label='邀请码'>
    <div ref={track} className='invite-code-track' tabIndex={0} aria-label='左右滑动切换邀请码'
      onScroll={event => {
        const element = event.currentTarget
        const next = Math.max(0, Math.min(codes.length - 1, Math.round(element.scrollLeft / element.clientWidth)))
        if (codes[next]) { currentCode.current = codes[next].code; setVisibleCode(codes[next].code) }
      }}
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return
        const next = event.key === 'ArrowLeft' ? Math.max(0, index - 1) : event.key === 'ArrowRight' ? Math.min(codes.length - 1, index + 1) : event.key === 'Home' ? 0 : event.key === 'End' ? codes.length - 1 : null
        if (next !== null) { event.preventDefault(); select(next) }
      }}>
      {codes.map((item, position) => <article key={item.code} className='invite-code-slide' role='group' aria-roledescription='幻灯片' aria-label={`邀请码 ${position + 1}，共 ${codes.length} 个`} aria-hidden={position !== index}>
        <p className='invite-code-value'>{item.code}</p>
        <p className='invite-code-created'>{item.created_at > 0 ? '创建于 ' + formatDateTime(item.created_at) : '创建时间暂未提供'}<span className='ml-3'>点击量 {item.pv ?? '—'}</span></p>
        <div className='invite-code-actions'>
          <Button variant='outline' tabIndex={position === index ? 0 : -1} aria-label={'复制邀请码 ' + item.code} onClick={() => void copyCode(item.code)}><Copy className='size-4'/>复制邀请码</Button>
          <Button variant='secondary' tabIndex={position === index ? 0 : -1} aria-label={'复制邀请码 ' + item.code + ' 的链接'} onClick={() => void onCopyLink(item.code)}><LinkIcon className='size-4'/>复制链接</Button>
        </div>
      </article>)}
    </div>
    <div className='invite-code-navigation'>
      <Button variant='ghost' size='icon' aria-label='上一个邀请码' disabled={index === 0} onClick={() => select(index - 1)}><ChevronLeft className='size-4'/></Button>
      <span role='status' aria-live='polite' aria-atomic='true'>{index + 1} / {codes.length}</span>
      <Button variant='ghost' size='icon' aria-label='下一个邀请码' disabled={index >= codes.length - 1} onClick={() => select(index + 1)}><ChevronRight className='size-4'/></Button>
    </div>
  </div>
}
