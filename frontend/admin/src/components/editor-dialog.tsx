import { type ReactNode, useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { ErrorBox } from '@/components/common'
import { useUnsaved } from '@/hooks/use-unsaved'
import { confirmAction } from '@/components/confirm-action'
import { FormActions } from '@/components/form-actions'
export function OperationFeedback({
  operation,
  reviewHint = '操作可能已经生效。请重新加载核对后再继续，避免重复提交。新增记录请先在列表中查找，勿再次创建。',
}: {
  operation: { error: unknown; reviewRequired: boolean; verified: boolean }
  reviewHint?: string
}) {
  const feedback = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!operation.error && !operation.reviewRequired) return
    // Keep feedback visible inside long editors without moving list pages or focus.
    const node = feedback.current
    if (!node?.closest('.editor-scroll')) return
    const frame = requestAnimationFrame(() => node.scrollIntoView({ block: 'nearest' }))
    return () => cancelAnimationFrame(frame)
  }, [operation.error, operation.reviewRequired, operation.verified])
  return (
    <div ref={feedback}>
      {operation.error != null && <ErrorBox error={operation.error} />}{' '}
      {operation.reviewRequired && (
        <p className="mt-3 text-sm text-muted-foreground">{reviewHint}</p>
      )}
    </div>
  )
}
export function EditorDialog({
  title,
  description,
  dirty,
  busy,
  blocked,
  onClose,
  onSave,
  onReload,
  reloadNeeded = false,
  reloadPreservesDraft = false,
  children,
  saveLabel = '保存更改',
  busyLabel = '处理中…',
  confirmDiscard = false,
  navigationDirty,
  auxiliaryActions,
  scrollClassName = '',
  stableLayout = false,
  animate = !stableLayout,
  className = '',
  backLabel,
  size = 'default',
}: {
  title: string
  description: string
  dirty: boolean
  busy: boolean
  blocked?: boolean
  onClose: () => void
  onSave?: () => void
  onReload?: () => void
  reloadNeeded?: boolean
  reloadPreservesDraft?: boolean
  children: ReactNode
  saveLabel?: string
  busyLabel?: string
  confirmDiscard?: boolean
  navigationDirty?: boolean
  auxiliaryActions?: ReactNode
  scrollClassName?: string
  stableLayout?: boolean
  animate?: boolean
  className?: string
  backLabel?: string
  size?: 'compact' | 'default' | 'wide'
}) {
  useUnsaved(navigationDirty ?? dirty, busy)
  async function close() {
    if (busy) return
    if (
      dirty &&
      confirmDiscard &&
      !(await confirmAction({
        title: '放弃更改？',
        description: '未保存的更改将丢失。',
        confirmLabel: '放弃更改',
        destructive: true,
      }))
    )
      return
    onClose()
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <DialogContent
        className={`editor-dialog editor-dialog-${size}${stableLayout ? ' editor-dialog-stable' : ''} ${className}`}
        animate={animate}
        closeButtonDisabled={busy}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <form
          className="min-w-0"
          onSubmit={(e) => {
            e.preventDefault()
            if (dirty && !busy && !blocked) onSave?.()
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className={description ? undefined : 'sr-only'}>
              {description || title}
            </DialogDescription>
          </DialogHeader>
          <div className={`editor-scroll ${scrollClassName}`}>
            <fieldset disabled={busy} className="min-w-0">
              {children}
            </fieldset>
          </div>
          <DialogFooter>
            <FormActions auxiliary={auxiliaryActions}>
              {onReload && reloadNeeded && (
                <Button
                  type="button"
                  variant="outline"
                  className="editor-reload"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      !dirty ||
                      reloadPreservesDraft ||
                      (await confirmAction({
                        title: '重新加载？',
                        description: '未保存的更改将丢失。',
                        confirmLabel: '重新加载',
                      }))
                    )
                      onReload()
                  }}
                >
                  重新加载核对
                </Button>
              )}
              <Button type="button" variant="outline" onClick={close} disabled={busy}>
                {backLabel ?? (onSave ? '取消' : '关闭')}
              </Button>
              {onSave && (
                <Button type="submit" disabled={busy || blocked || !dirty}>
                  {busy ? busyLabel : saveLabel}
                </Button>
              )}
            </FormActions>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
