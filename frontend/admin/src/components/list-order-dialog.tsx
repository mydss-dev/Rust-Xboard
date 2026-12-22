import { useRef, useState, useEffect } from 'react'
import { GripVertical } from 'lucide-react'
import { toast } from 'sonner'
import type { RecordData } from '@/api/client'
import { canonical } from '@/domain/records'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Input } from '@/components/ui/input'

function Position({
  index,
  total,
  onMove,
  disabled,
}: {
  index: number
  total: number
  onMove: (to: number) => void
  disabled: boolean
}) {
  const [value, setValue] = useState(String(index + 1))
  useEffect(() => setValue(String(index + 1)), [index])
  const commit = () => {
    const next = Number(value)
    if (Number.isInteger(next) && next >= 1 && next <= total) onMove(next - 1)
    else {
      setValue(String(index + 1))
      toast.error(`请输入1至${total}的位置`)
    }
  }
  return (
    <Input
      aria-label={`第${index + 1}项位置`}
      className="w-20 text-center"
      inputMode="numeric"
      value={value}
      disabled={disabled}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          commit()
        }
      }}
    />
  )
}
export function ListOrderDialog({
  title,
  items,
  load,
  save,
  onSaved,
  onClose,
}: {
  title: string
  items: RecordData[]
  load: () => Promise<RecordData[]>
  save: (original: RecordData[], ids: unknown[]) => Promise<RecordData[]>
  onSaved: (rows: RecordData[]) => void
  onClose: () => void
}) {
  const [source, setSource] = useState(items),
    [rows, setRows] = useState(items),
    [loading, setLoading] = useState(false),
    drag = useRef<number | null>(null),
    operation = useOperation()
  const dirty = canonical(rows.map((r) => r.id)) !== canonical(source.map((r) => r.id)),
    busy = operation.busy || loading
  function move(from: number, to: number) {
    if (busy || operation.reviewRequired || from === to || to < 0 || to >= rows.length) return
    setRows((old) => {
      const next = [...old]
      const [item] = next.splice(from, 1)
      next.splice(to, 0, item)
      return next
    })
  }
  return (
    <EditorDialog
      title={title}
      description=""
      dirty={dirty}
      busy={busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      saveLabel="保存顺序"
      onSave={() =>
        operation.run(
          () =>
            save(
              source,
              rows.map((r) => r.id),
            ),
          (saved) => {
            onSaved(saved)
            onClose()
            toast.success('已保存顺序')
          },
        )
      }
      reloadNeeded={operation.reviewRequired}
      onReload={async () => {
        setLoading(true)
        try {
          const fresh = await load()
          setSource(fresh)
          setRows(fresh)
          operation.reset()
        } catch (e) {
          toast.error(e instanceof Error ? e.message : '读取失败')
        } finally {
          setLoading(false)
        }
      }}
    >
      <p className="mb-4 text-sm text-muted-foreground">拖动调整，或输入目标位置。</p>
      <ol className="divide-y rounded-md border">
        {rows.map((row, index) => (
          <li
            key={String(row.id)}
            className="flex items-center gap-3 p-3"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              if (drag.current !== null) move(drag.current, index)
              drag.current = null
            }}
          >
            <button
              type="button"
              aria-label={`移动 ${row.name ?? row.title ?? row.id}`}
              className="cursor-grab rounded p-1 text-muted-foreground focus-visible:ring-2"
              draggable={!busy && !operation.reviewRequired}
              disabled={busy || operation.reviewRequired}
              onDragStart={(e) => {
                drag.current = index
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('text/plain', String(row.id))
              }}
              onDragEnd={() => {
                drag.current = null
              }}
              onKeyDown={(e) => {
                if (e.altKey && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
                  e.preventDefault()
                  move(index, index + (e.key === 'ArrowUp' ? -1 : 1))
                }
              }}
            >
              <GripVertical size={18} />
            </button>
            <span className="min-w-0 flex-1 break-words">
              {String(row.name ?? row.title ?? row.id)}
            </span>
            <Position
              index={index}
              total={rows.length}
              disabled={busy || operation.reviewRequired}
              onMove={(to) => move(index, to)}
            />
          </li>
        ))}
      </ol>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
