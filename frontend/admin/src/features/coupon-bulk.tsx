import { FormActions } from '@/components/form-actions'
import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import {
  previewCouponBulk,
  applyCouponBulk,
  couponBulkLabels,
  type CouponBulkAction,
} from '@/domain/coupon-selection'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { ErrorBox, Loading } from '@/components/common'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'

export function CouponBulkDialog({
  ids,
  action,
  onClose,
  onChanged,
}: {
  ids: number[]
  action: CouponBulkAction
  onClose: () => void
  onChanged: (confirmed: number[]) => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    running = useRef(false)
  const [attempted, setAttempted] = useState(false),
    [confirmed, setConfirmed] = useState<number[]>([])
  const q = useQuery({
    queryKey: ['coupon-bulk-preview', action, ids],
    queryFn: ({ signal }) => previewCouponBulk(api, ids, action, signal),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  useUnsaved(false, operation.busy)
  const label = couponBulkLabels[action],
    preview = q.data
  const skipped = preview ? preview.rows.length - preview.eligible.length : 0
  function close() {
    if (!operation.busy) onClose()
  }
  async function apply() {
    if (!preview?.eligible.length || attempted || running.current) return
    running.current = true
    setAttempted(true)
    const done: number[] = []
    const success = await operation.run(async () => {
      await applyCouponBulk(api, preview, (id) => {
        done.push(id)
        setConfirmed([...done])
      })
      return true
    })
    running.current = false
    onChanged(success ? ids : done)
    if (success) {
      toast.success(`已${label} ${done.length} 张优惠券${skipped ? `，跳过 ${skipped} 张` : ''}`)
      onClose()
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        className="flex h-[min(32rem,calc(100dvh_-_2rem))] max-h-[calc(100dvh_-_2rem)] w-[calc(100vw_-_2rem)] flex-col gap-5 overflow-hidden sm:w-full"
        animate={false}
        closeButtonDisabled={operation.busy}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle>
            {attempted && operation.error ? '批量操作未完成' : `批量${label}`}
          </DialogTitle>
          <DialogDescription>
            {action === 'delete'
              ? '删除所选优惠券，此操作无法恢复。'
              : action === 'enable'
                ? '开启优惠券后，符合有效期、次数和适用范围的用户可使用。'
                : '关闭优惠券后，这些优惠券将无法用于新的订单。'}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {q.isPending ? (
            <Loading />
          ) : q.error ? (
            <ErrorBox error={q.error} retry={() => void q.refetch()} />
          ) : (
            preview && (
              <div className="space-y-3 text-sm">
                {attempted ? (
                  <p role="status">
                    已{label} {confirmed.length} / {preview.eligible.length} 张
                    {skipped ? `，另跳过 ${skipped} 张` : ''}。
                  </p>
                ) : (
                  <>
                    <p>
                      已选择 {ids.length} 张，将{label} <strong>{preview.eligible.length}</strong>{' '}
                      张{skipped ? `，跳过 ${skipped} 张` : ''}。
                    </p>
                    {!!preview.skipped.unchanged && (
                      <p className="text-muted-foreground">
                        {preview.skipped.unchanged} 张已处于目标状态，无需重复操作。
                      </p>
                    )}
                    <ul
                      className="max-h-40 space-y-2 overflow-y-auto rounded-md border p-3"
                      aria-label="本次操作的优惠券"
                    >
                      {preview.eligible.slice(0, 8).map((row) => (
                        <li
                          key={String(row.id)}
                          className="flex min-w-0 items-center justify-between gap-3"
                        >
                          <span className="truncate">{String(row.name)}</span>
                          <span className="shrink-0 text-xs text-muted-foreground">
                            #{String(row.id)}
                          </span>
                        </li>
                      ))}
                      {preview.eligible.length > 8 && (
                        <li className="text-xs text-muted-foreground">
                          另有 {preview.eligible.length - 8} 张
                        </li>
                      )}
                      {!preview.eligible.length && (
                        <li className="text-muted-foreground">没有需要{label}的优惠券。</li>
                      )}
                    </ul>
                  </>
                )}
              </div>
            )
          )}
          {operation.error != null && (
            <>
              <ErrorBox error={operation.error} />
              <p className="text-xs text-muted-foreground">
                已停止后续操作；已完成的记录已从选择中移除。请刷新核对剩余优惠券后再操作。
              </p>
            </>
          )}
        </div>
        <DialogFooter className="shrink-0 flex-row justify-end">
          <FormActions>
            <Button type="button" variant="outline" disabled={operation.busy} onClick={close}>
              {attempted ? '返回列表' : '取消'}
            </Button>
            {!attempted && (
              <Button
                type="button"
                variant={action === 'delete' ? 'destructive' : 'default'}
                disabled={q.isFetching || !!q.error || !preview?.eligible.length}
                onClick={apply}
              >
                确认{label}
                {preview?.eligible.length ? ` ${preview.eligible.length} 张` : ''}
              </Button>
            )}
          </FormActions>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
