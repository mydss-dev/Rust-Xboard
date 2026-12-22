import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { previewHtml } from '@/domain/html'
import { insertMarkdown, markdownHtml, type MarkdownFormat } from '@/domain/markdown'

export function ContentBody({
  value,
  onChange,
  disabled,
}: {
  value: string
  onChange: (v: string) => void
  disabled: boolean
}) {
  const [preview, setPreview] = useState(false),
    area = useRef<HTMLTextAreaElement>(null)
  function format(kind: MarkdownFormat) {
    const node = area.current
    if (!node) return
    const next = insertMarkdown(value, node.selectionStart, node.selectionEnd, kind)
    onChange(next.value)
    requestAnimationFrame(() => {
      node.focus()
      node.setSelectionRange(next.start, next.end)
    })
  }
  return (
    <div className="min-w-0 space-y-3">
      <div role="group" aria-label="正文编辑模式" className="flex gap-2">
        <Button
          type="button"
          size="sm"
          variant={!preview ? 'secondary' : 'outline'}
          onClick={() => setPreview(false)}
        >
          编辑正文
        </Button>
        <Button
          type="button"
          size="sm"
          variant={preview ? 'secondary' : 'outline'}
          onClick={() => setPreview(true)}
        >
          预览正文
        </Button>
      </div>
      {!preview ? (
        <>
          <div role="toolbar" aria-label="正文格式" className="flex flex-wrap gap-1">
            {(
              [
                ['粗体', 'bold'],
                ['斜体', 'italic'],
                ['标题', 'heading'],
                ['引用', 'quote'],
                ['无序列表', 'bullet'],
                ['有序列表', 'ordered'],
                ['代码', 'code'],
                ['表格', 'table'],
                ['链接', 'link'],
                ['图片', 'image'],
              ] as [string, MarkdownFormat][]
            ).map(([label, kind]) => (
              <Button
                key={kind}
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => format(kind)}
              >
                {label}
              </Button>
            ))}
          </div>
          <textarea
            ref={area}
            aria-label="正文内容"
            className="text-area font-mono text-sm"
            style={{ minHeight: 'clamp(16rem, 38dvh, 24rem)' }}
            spellCheck={false}
            disabled={disabled}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        </>
      ) : (
        <iframe
          title="正文预览"
          sandbox=""
          referrerPolicy="no-referrer"
          className="content-preview"
          srcDoc={previewHtml(markdownHtml(value))}
        />
      )}
    </div>
  )
}
