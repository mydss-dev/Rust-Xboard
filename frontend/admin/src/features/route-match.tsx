import { useEffect, useRef, useState } from 'react'
import { routeMatches } from '@/domain/route-match'
export function RouteMatchEditor({
  value,
  onChange,
}: {
  value: unknown
  onChange: (value: string) => void
}) {
  let rows: string[] | null = null
  try {
    rows = routeMatches(JSON.parse(String(value)))
  } catch {}
  const [text, setText] = useState(() => rows?.join('\n') ?? '')
  const emitted = useRef(String(value))
  useEffect(() => {
    if (String(value) === emitted.current) return
    try {
      setText(routeMatches(JSON.parse(String(value))).join('\n'))
    } catch {}
    emitted.current = String(value)
  }, [value])
  return (
    <div className="col-span-full min-w-0 rounded-md border p-4">
      {rows ? (
        <label className="field">
          匹配规则（每行一条） <span aria-hidden="true">*</span>
          <textarea
            aria-label="匹配规则（每行一条）"
            aria-required="true"
            className="text-area min-h-64 font-mono text-sm"
            value={text}
            onChange={(event) => {
              const next = event.target.value
              setText(next)
              emitted.current = JSON.stringify(
                next.split(/\r?\n/).filter((line) => line.trim() !== ''),
                null,
                2,
              )
              onChange(emitted.current)
            }}
          />
        </label>
      ) : (
        <p role="alert" className="text-sm text-destructive">
          当前规则格式无法逐行编辑，原值已保留。
        </p>
      )}
    </div>
  )
}
