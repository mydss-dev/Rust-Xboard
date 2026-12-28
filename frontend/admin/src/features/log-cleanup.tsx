import { useState } from 'react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { cleanupLogs, type CleanupKind, type CleanupRange } from '@/domain/system-logs'
import { useOperation } from '@/hooks/use-operation'
import { OperationFeedback } from '@/components/editor-dialog'
import { NativeSelect } from '@/components/common'
import { Button } from '@/components/ui/button'
import { DateTimeField } from '@/components/date-time-field'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
export function LogCleanup({
  kind,
  title,
  onClose,
  onDeleted,
}: {
  kind: CleanupKind
  title: string
  onClose: () => void
  onDeleted: () => Promise<void>
}) {
  const { api } = useSession(),
    operation = useOperation()
  const [range, setRange] = useState<CleanupRange>('30d'),
    [before, setBefore] = useState(''),
    [matched, setMatched] = useState<number | null>(null)
  const blocked = operation.busy || operation.reviewRequired
  function reset() {
    setMatched(null)
    operation.reset()
  }
  async function preview() {
    setMatched(null)
    await operation.run(
      () => cleanupLogs(api, kind, range, true, before),
      (result) => setMatched(result.matched),
    )
  }
  async function remove() {
    if (matched == null || matched === 0 || blocked) return
    await operation.run(
      () => cleanupLogs(api, kind, range, false, before),
      async (result) => {
        toast.success('已清理 ' + result.deleted + ' 条日志')
        await onDeleted()
        onClose()
      },
    )
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !operation.busy) onClose()
      }}
    >
      <DialogContent
        closeButtonDisabled={operation.busy}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>清理{title}</DialogTitle>
          <DialogDescription>
            清理范围适用于全部日志，不受当前筛选影响。删除不可撤回。
          </DialogDescription>
        </DialogHeader>
        <div className="field">
          <label>清理范围</label>
          <NativeSelect
            label="清理范围"
            value={range}
            disabled={blocked || !!before}
            onChange={(value) => {
              setRange(value as CleanupRange)
              reset()
            }}
            options={[
              ['7d', '保留最近 7 天'],
              ['30d', '保留最近 30 天'],
              ['90d', '保留最近 90 天'],
              ['all', '删除全部'],
            ]}
          />
        </div>
        {kind === 'mail' && (
          <div className="field">
            <label htmlFor="cleanup-before">自定义截止时间</label>
            <DateTimeField
              id="cleanup-before"
              label="自定义截止时间"
              value={before}
              disabled={blocked}
              onChange={(value) => {
                setBefore(value)
                reset()
              }}
            />
          </div>
        )}
        {matched !== null && (
          <p role="status" className="text-sm">
            {matched === 0 ? '没有符合条件的日志' : '将清理 ' + matched + ' 条日志'}
          </p>
        )}
        <OperationFeedback
          operation={operation}
          reviewHint="清理结果未确认。请关闭弹窗重新加载日志后核对。"
        />
        <DialogFooter>
          <Button variant="outline" disabled={operation.busy} onClick={onClose}>
            取消
          </Button>
          {matched === null ? (
            <Button disabled={blocked} onClick={() => void preview()}>
              预览清理
            </Button>
          ) : (
            <Button
              variant="destructive"
              disabled={blocked || matched === 0}
              onClick={() => void remove()}
            >
              确认清理
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
