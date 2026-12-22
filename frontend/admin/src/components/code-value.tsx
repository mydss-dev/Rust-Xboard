import { toast } from 'sonner'
import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function CodeValue({ value, label = '兑换码' }: { value: unknown; label?: string }) {
  const code = typeof value === 'string' ? value : ''
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    setCopied(false)
  }, [code])
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1_500)
    return () => clearTimeout(timer)
  }, [copied])
  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      toast.success('已复制')
    } catch {
      toast.error('复制失败，请选中完整码复制')
    }
  }
  if (!code) return <span className="text-muted-foreground">—</span>
  return (
    <Button
      type="button"
      variant="outline"
      aria-label={`复制${label}`}
      title={copied ? '已复制' : `点击复制：${code}`}
      onClick={copy}
      className="group h-auto min-h-9 w-max max-w-[280px] justify-between gap-3 bg-muted/30 px-3 py-2 text-left hover:bg-muted sm:max-w-sm"
    >
      <code className="min-w-0 whitespace-normal break-all font-mono text-xs font-normal">
        {code}
      </code>
      {copied ? (
        <Check
          aria-hidden="true"
          className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
        />
      ) : (
        <Copy
          aria-hidden="true"
          className="size-3.5 shrink-0 text-muted-foreground group-hover:text-foreground"
        />
      )}
    </Button>
  )
}
