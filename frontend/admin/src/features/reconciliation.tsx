import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { confirmAction } from '@/components/confirm-action'
import { PageLayout, PageActions } from '@/components/page-layout'
import { Empty, ErrorBox, Loading, NativeSelect, Pager, Refresh } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { date, money } from '@/domain/format'
import { orderStatuses } from '@/domain/order'
import {
  fetchReconciliation,
  updateReconciliation,
  reconciliationStatuses,
  type ReconciliationRow,
  type ReconciliationStatus,
  type ReconciliationTarget,
} from '@/domain/reconciliation'
import { toast } from 'sonner'

export function Reconciliation() {
  const { api } = useSession()
  const cache = useQueryClient()
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const [status, setStatus] = useState<ReconciliationStatus | ''>('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const locked = useRef(false)
  const q = useQuery({
    queryKey: ['payment-reconciliation', page, size, status],
    queryFn: ({ signal }) => fetchReconciliation(api, page, size, status, signal),
  })
  useEffect(() => {
    if (q.data && page > q.data.last_page) setPage(q.data.last_page)
  }, [q.data, page])

  async function handle(row: ReconciliationRow, target: ReconciliationTarget) {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    let attempted = false
    try {
      const refund = target === 'refunded'
      if (
        !(await confirmAction({
          title: refund ? '标记已退款' : '确认收款',
          description:
            '订单 ' +
            row.trade_no +
            '，实付 ' +
            money(row.paid_amount, 'cent') +
            '。\n' +
            (refund
              ? '请先核实款项已通过原支付渠道实际退回。本操作仅记录退款状态，不会发起退款。'
              : '请先核实该笔款项合法、应予保留。本操作仅记录对账状态，不会改变订单状态或开通套餐。') +
            '\n确认后不可再次修改该记录。',
          confirmLabel: refund ? '确认标记已退款' : '确认收款',
          destructive: refund,
        }))
      )
        return
      setError(null)
      attempted = true
      await updateReconciliation(api, row, target)
      toast.success(refund ? '对账记录已标记退款' : '对账记录已确认收款')
    } catch (e) {
      setError(e)
    } finally {
      // Refresh after an uncertain response or a concurrent operator's change.
      if (attempted) await cache.invalidateQueries({ queryKey: ['payment-reconciliation'] })
      locked.current = false
      setBusy(false)
    }
  }

  return (
    <PageLayout title="支付对账" description="">
      <PageActions>
        <Refresh busy={q.isFetching || busy} errors={[q.error]} onClick={() => void q.refetch()} />
      </PageActions>
      <section className="data-panel">
        <div className="toolbar">
          <NativeSelect
            label="对账状态"
            value={status}
            disabled={busy}
            options={[
              ['', '全部状态'],
              ...Object.entries(reconciliationStatuses).map(([k, v]): [string, string] => [k, v]),
            ]}
            onChange={(v) => {
              setStatus(v as ReconciliationStatus | '')
              setPage(1)
            }}
          />
        </div>
        {error !== null && <ErrorBox error={error} />}
        {q.isPending ? (
          <Loading />
        ) : q.isError ? (
          <ErrorBox error={q.error} retry={() => void q.refetch()} />
        ) : !q.data.data.length ? (
          <Empty filtered={Boolean(status)} />
        ) : (
          <Table
            columns={['text', 'text', 'metric', 'status', 'text', 'status', 'text', 'actions']}
          >
            <TableHeader>
              <TableRow>
                {[
                  '订单 / 回调号',
                  '用户 / 支付渠道',
                  '实付金额',
                  '订单状态',
                  '异常原因 / 备注',
                  '对账状态',
                  '时间',
                  '操作',
                ].map((v) => (
                  <TableHead key={v}>{v}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.data.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <div className="font-mono break-all whitespace-normal">{row.trade_no}</div>
                    <div className="text-xs text-muted-foreground break-all whitespace-normal">
                      回调：{row.callback_no || '—'}
                    </div>
                  </TableCell>
                  <TableCell>
                    #{row.user_id}
                    <div className="text-xs text-muted-foreground">渠道 #{row.payment_id}</div>
                  </TableCell>
                  <TableCell className="tabular-nums">{money(row.paid_amount, 'cent')}</TableCell>
                  <TableCell>{orderStatuses[row.order_status] ?? row.order_status}</TableCell>
                  <TableCell>
                    <div className="max-w-xs whitespace-normal break-words">{row.reason}</div>
                    {row.notes && (
                      <div className="max-w-xs whitespace-normal break-words text-xs text-muted-foreground">
                        {row.notes}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={row.status === 'pending_refund' ? 'outline' : 'secondary'}>
                      {reconciliationStatuses[row.status]}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div>{date(row.created_at)}</div>
                    <div className="text-xs text-muted-foreground">更新 {date(row.updated_at)}</div>
                  </TableCell>
                  <TableCell>
                    {row.status === 'pending_refund' ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy || q.isFetching}
                          onClick={() => void handle(row, 'confirmed')}
                        >
                          确认收款
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-destructive"
                          disabled={busy || q.isFetching}
                          onClick={() => void handle(row, 'refunded')}
                        >
                          标记已退款
                        </Button>
                      </div>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {q.data && !q.isError && (
          <Pager
            page={page}
            size={size}
            total={q.data.total}
            onPage={(n) => {
              if (!busy) setPage(n)
            }}
            onSize={(n) => {
              if (!busy) {
                setSize(n)
                setPage(1)
              }
            }}
          />
        )}
      </section>
    </PageLayout>
  )
}
