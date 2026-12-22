import { FormActions } from '@/components/form-actions'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { type RecordData } from '@/api/client'
import { readSelectedRows, runSelectedRows, selectionCsv } from '@/domain/list-selection'
import { type useRecordSelection } from '@/hooks/use-record-selection'
import { useUnsaved } from '@/hooks/use-unsaved'
import { SelectionToolbar } from '@/components/selection-toolbar'
import { type MenuAction } from '@/components/action-select'
import { ErrorBox } from '@/components/common'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'

export interface SelectedAction {
  label: string
  run: (row: RecordData) => Promise<unknown>
  eligible?: (row: RecordData) => boolean
  warning?: string
}
export function ListSelectionActions({
  selection,
  noun,
  columns,
  load,
  actions = [],
  disabled,
  onChanged,
  resolveExportRows,
  anchor,
  scopeActions,
  allowExport = false,
}: {
  selection: ReturnType<typeof useRecordSelection>
  noun: string
  columns: [string, string][]
  load: () => Promise<RecordData[]>
  actions?: SelectedAction[]
  disabled: boolean
  onChanged: () => void | Promise<unknown>
  resolveExportRows?: (rows: RecordData[]) => Promise<RecordData[]>
  anchor: HTMLElement | null
  allowExport?: boolean
  scopeActions?: MenuAction[]
}) {
  const [batch, setBatch] = useState<{
    action: SelectedAction
    rows: RecordData[]
    skipped: number
  } | null>(null)
  const [busy, setBusy] = useState(false),
    [attempted, setAttempted] = useState(false),
    [confirmed, setConfirmed] = useState<string[]>([]),
    [error, setError] = useState<unknown>(null)
  const running = useRef(false)
  const alive = useRef(true),
    exporting = useRef(false)
  const [exportBusy, setExportBusy] = useState(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  useUnsaved(false, busy)
  function close() {
    if (!busy) setBatch(null)
  }
  async function exportRows() {
    if (exporting.current) return
    exporting.current = true
    setExportBusy(true)
    try {
      const fresh = await readSelectedRows(selection.rows, load)
      const rows = resolveExportRows ? await resolveExportRows(fresh) : fresh
      if (!alive.current) return
      const url = URL.createObjectURL(selectionCsv(rows, columns)),
        link = document.createElement('a')
      link.href = url
      link.download = 'selected-records.csv'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) {
      if (alive.current) toast.error(e instanceof Error ? e.message : '导出失败')
    } finally {
      exporting.current = false
      if (alive.current) setExportBusy(false)
    }
  }
  async function apply() {
    if (!batch || running.current || attempted) return
    running.current = true
    setBusy(true)
    setAttempted(true)
    const completed: string[] = []
    let failed = false
    try {
      await runSelectedRows({
        rows: batch.rows,
        load,
        execute: batch.action.run,
        onConfirmed: (id) => {
          completed.push(id)
          setConfirmed([...completed])
        },
      })
    } catch (e) {
      failed = true
      setError(e)
    } finally {
      selection.remove(completed)
      try {
        await onChanged()
      } catch (e) {
        failed = true
        setError(e)
      }
      running.current = false
      setBusy(false)
      if (!failed) {
        setBatch(null)
        toast.success(`已处理 ${completed.length} 条记录`)
      }
    }
  }
  return (
    <>
      <SelectionToolbar
        anchor={anchor}
        count={selection.rows.length}
        noun={noun}
        disabled={disabled || busy || exportBusy}
        onClear={selection.clear}
        scopeActions={scopeActions}
        actions={[
          ...(allowExport
            ? [{ label: exportBusy ? '正在导出…' : '导出所选', run: exportRows }]
            : []),
          ...actions.map((action) => ({
            label: action.label,
            run: () => {
              const rows = selection.rows.filter((row) => !action.eligible || action.eligible(row))
              setBatch({ action, rows, skipped: selection.rows.length - rows.length })
              setError(null)
              setConfirmed([])
              setAttempted(false)
            },
          })),
        ]}
      />
      {batch && (
        <Dialog open onOpenChange={(open) => !open && close()}>
          <DialogContent closeButtonDisabled={busy} onInteractOutside={(e) => e.preventDefault()}>
            <DialogHeader>
              <DialogTitle>{batch.action.label}</DialogTitle>
              <DialogDescription>
                将处理 {batch.rows.length} 条已选记录
                {batch.skipped ? `，跳过 ${batch.skipped} 条不符合条件或已是目标状态的记录` : ''}。
              </DialogDescription>
            </DialogHeader>
            {!attempted && (
              <p className="text-sm text-muted-foreground">
                {batch.action.warning ||
                  '逐条保存并确认结果；遇到异常立即停止，已完成的记录不会自动回滚。'}
              </p>
            )}
            {attempted && (
              <p role="status" className="text-sm">
                {busy ? '正在处理' : error ? '本批已停止' : '处理完成'} · 已确认 {confirmed.length}{' '}
                / {batch.rows.length} 条
              </p>
            )}
            {error != null && (
              <>
                <ErrorBox error={error} />
                <p className="text-sm text-muted-foreground">
                  剩余记录保留选中，请刷新核对；不会自动重试或重复处理已确认记录。
                </p>
              </>
            )}
            <DialogFooter>
              <FormActions>
                <Button type="button" variant="outline" disabled={busy} onClick={close}>
                  {attempted ? '关闭' : '取消'}
                </Button>
                {!attempted && (
                  <Button type="button" disabled={!batch.rows.length || busy} onClick={apply}>
                    确认处理 {batch.rows.length} 条
                  </Button>
                )}
              </FormActions>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
