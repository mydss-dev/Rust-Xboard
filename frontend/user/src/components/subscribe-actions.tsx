import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Copy, QrCode } from 'lucide-react'
import { toast } from 'sonner'
import { copyText } from '@/lib/clipboard'
import { Button } from '@/components/ui/button'
import { SubscriptionQrDialog } from '@/components/subscription-qr-dialog'

export function SubscribeActions({ url, hasPlan }: { url?: string; hasPlan: boolean }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current) }, [])
  async function copy() {
    if (!url) return
    try {
      await copyText(url); setCopied(true)
      if (copyTimer.current) clearTimeout(copyTimer.current)
      copyTimer.current = setTimeout(() => setCopied(false), 1500)
    }
    catch { toast.error('复制失败，请到订阅中心手动复制') }
  }
  if (!url) return <Button asChild className='h-11 w-full ios-subscribe-actions'><Link to={hasPlan ? '/clients' : '/plans'}>{hasPlan ? '获取订阅' : '查看套餐'}</Link></Button>
  return <><div className='ios-subscribe-actions flex gap-2'><Button onClick={copy} className='h-11 min-w-0 flex-1' aria-live='polite'>{copied ? <Check className='size-4'/> : <Copy className='size-4'/>}{copied ? '已复制' : '复制订阅'}</Button><Button variant='secondary' size='icon' onClick={() => setOpen(true)} aria-label='显示订阅二维码'><QrCode className='size-5'/></Button></div>
    <SubscriptionQrDialog open={open} onOpenChange={setOpen} url={url}/>
  </>
}
