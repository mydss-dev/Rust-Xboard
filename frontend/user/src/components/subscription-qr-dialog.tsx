import { useEffect, useRef, useState } from 'react'
import { Check, Copy, RotateCw } from 'lucide-react'
import { toast } from 'sonner'
import { copyText } from '@/lib/clipboard'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export function SubscriptionQrDialog({ open, onOpenChange, url, clientName }: {
  open: boolean; onOpenChange: (open: boolean) => void; url?: string; clientName?: string | null
}) {
  const [image, setImage] = useState('')
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const titleRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLElement | null>(null)

  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current) }, [])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setImage(''); setState('loading'); setCopied(false)
    if (!url) { setState('error'); return }
    import('qrcode').then(qr => qr.toDataURL(url, {
      width: 640, margin: 4, errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    })).then(data => {
      if (!cancelled) { setImage(data); setState('ready') }
    }).catch(() => { if (!cancelled) setState('error') })
    return () => { cancelled = true }
  }, [open, url, attempt])

  async function copy() {
    if (!url) return
    try {
      await copyText(url); setCopied(true)
      if (copyTimer.current) clearTimeout(copyTimer.current)
      copyTimer.current = setTimeout(() => setCopied(false), 1500)
    }
    catch { toast.error('复制失败，请展开订阅地址手动复制') }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className='ios-qr-dialog' onOpenAutoFocus={event => {
      triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      event.preventDefault(); titleRef.current?.focus({ preventScroll: true })
    }} onCloseAutoFocus={event => {
      if (triggerRef.current?.isConnected) {
        event.preventDefault(); triggerRef.current.focus({ preventScroll: true })
      }
    }}>
      <div ref={titleRef} tabIndex={-1} className='ios-qr-header outline-none'>
        <DialogHeader><DialogTitle>{clientName ? `${clientName} 订阅二维码` : '订阅二维码'}</DialogTitle><DialogDescription>使用客户端扫码导入，也可以复制订阅地址。</DialogDescription></DialogHeader>
      </div>
      <div className='ios-qr-body'>
        <div className='ios-qr-code'>
          {state === 'ready' ? <img src={image} alt='订阅二维码' width={640} height={640}/> : <div className='ios-qr-placeholder' role='status'>
            <p>{state === 'loading' ? '正在生成二维码…' : '二维码暂时无法生成'}</p>
            {state === 'error' && url && <Button variant='secondary' onClick={() => setAttempt(value => value + 1)}><RotateCw className='size-4'/>重新生成</Button>}
          </div>}
        </div>
        <div className='ios-qr-info'><p className='ios-qr-privacy'>订阅地址包含访问凭证，请勿分享给他人。</p>
          {url && <details className='ios-qr-address' key={url + String(open)}><summary>查看订阅地址</summary><code>{url}</code></details>}
        </div>
      </div>
      <div className='ios-qr-footer'><Button className='w-full' disabled={!url} onClick={copy} aria-live='polite'>{copied ? <Check className='size-4'/> : <Copy className='size-4'/>}{copied ? '已复制' : '复制订阅地址'}</Button></div>
    </DialogContent>
  </Dialog>
}
