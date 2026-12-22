import { useEffect, useRef, useState } from 'react'
import { onlineManager, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { isRecord, type RecordData } from '@/api/client'
import { type FieldSpec, parseDraft } from '@/domain/forms'
import {
  orderDetail,
  orderPeriods,
  orderStatuses,
  assignOrder,
  defaultOrderAmount,
  orderPeriodLabel,
  orderCommissionLabel,
} from '@/domain/order'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Loading, ErrorBox, Field } from '@/components/common'
import { startVisiblePolling } from '@/app/visible-polling'
import { canonical } from '@/domain/records'
import { Badge } from '@/components/ui/badge'
import { date, money, text } from '@/domain/format'
export function OrderDetail({
  id,
  onClose,
  onChanged,
}: {
  id: unknown
  onClose: () => void
  onChanged: () => void | Promise<unknown>
}) {
  const { api } = useSession()
  const q = useQuery({
    queryKey: ['order-detail', id],
    queryFn: ({ signal }) => orderDetail(api, id, signal),
    staleTime: 0,
  })
  return (
    <OrderContent
      key={String(id)}
      id={id}
      record={q.data}
      detailPending={q.isFetching}
      detailError={q.error}
      retry={() => void q.refetch()}
      onClose={onClose}
      onChanged={onChanged}
    />
  )
}
function OrderContent({
  id,
  record,
  detailPending,
  detailError,
  retry,
  onClose,
  onChanged,
}: {
  id: unknown
  record: RecordData | undefined
  detailPending: boolean
  detailError: unknown
  retry: () => void
  onClose: () => void
  onChanged: () => void | Promise<unknown>
}) {
  const { api } = useSession(),
    [stored, setSource] = useState(record),
    [readError, setReadError] = useState<unknown>(null),
    [loading, setLoading] = useState(false)
  const source = stored ?? record
  useEffect(() => {
    if (record) setSource(record)
  }, [record])
  const current = useRef(source),
    changed = useRef(onChanged)
  current.current = source
  changed.current = onChanged
  useEffect(() => {
    if (loading || !source || detailPending || detailError) return
    return startVisiblePolling({
      visible: () => document.visibilityState === 'visible' && onlineManager.isOnline(),
      read: async (signal) => {
        const fresh = await orderDetail(api, id, signal)
        if (signal.aborted) return
        setReadError(null)
        if (canonical(fresh) !== canonical(current.current)) {
          current.current = fresh
          setSource(fresh)
          void changed.current()
        }
      },
      onError: () => setReadError(Error('订单状态更新失败，请重新加载核对')),
      subscribe: (wake) => {
        window.addEventListener('focus', wake)
        document.addEventListener('visibilitychange', wake)
        const unsubscribe = onlineManager.subscribe(wake)
        return () => {
          window.removeEventListener('focus', wake)
          document.removeEventListener('visibilitychange', wake)
          unsubscribe()
        }
      },
    })
  }, [api, id, loading, !!source, detailPending, detailError])
  async function reload() {
    setLoading(true)
    try {
      setSource(await orderDetail(api, id))
      setReadError(null)
      await onChanged()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '重新加载失败')
    } finally {
      setLoading(false)
    }
  }
  if (!source || detailPending || detailError)
    return (
      <EditorDialog
        size="wide"
        scrollClassName="order-detail-scroll"
        title="订单详情"
        description=""
        dirty={false}
        busy={false}
        onClose={onClose}
      >
        {detailError ? <ErrorBox error={detailError} retry={retry} /> : <Loading />}
      </EditorDialog>
    )
  const summary: [string, string][] = [
    ['订单号', text(source.trade_no)],
    ['用户', isRecord(source.user) ? text(source.user.email) : text(source.user_id)],
    [
      '套餐',
      source.period === 'topup'
        ? '余额充值'
        : isRecord(source.plan)
          ? text(source.plan.name)
          : text(source.plan_id),
    ],
    ['周期', orderPeriodLabel(source.period)],
    ['订单金额（元）', money(source.total_amount, 'cent')],
    ['余额支付（元）', money(source.balance_amount, 'cent')],
    ['折扣（元）', money(source.discount_amount, 'cent')],
    ['折抵金额（元）', money(source.surplus_amount, 'cent')],
    ['退款金额（元）', money(source.refund_amount, 'cent')],
    ['手续费（元）', money(source.handling_amount, 'cent')],
    ['创建时间', date(source.created_at)],
    ['支付时间', date(source.paid_at)],
    ['支付渠道', text(source.payment_id)],
    ['佣金（元）', money(source.commission_balance, 'cent')],
    ['佣金状态', orderCommissionLabel(source)],
  ]
  return (
    <EditorDialog
      size="wide"
      scrollClassName="order-detail-scroll"
      title="订单详情"
      description=""
      dirty={false}
      navigationDirty={false}
      confirmDiscard={false}
      busy={loading}
      onClose={onClose}
      reloadNeeded={readError != null}
      reloadPreservesDraft
      onReload={reload}
      backLabel="关闭"
    >
      <Badge variant="secondary">{orderStatuses[Number(source.status)] ?? '未知状态'}</Badge>
      <dl className="detail-grid mt-5">
        {summary.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {Number(source.status) === 1 && (
        <p className="mt-4 text-sm text-muted-foreground">支付已确认，套餐仍在开通处理中。</p>
      )}
      {readError != null && <ErrorBox error={readError} />}
    </EditorDialog>
  )
}
export function OrderCreateDialog({
  onClose,
  onCreated,
  initialEmail = '',
}: {
  onClose: () => void
  onCreated: () => void | Promise<unknown>
  initialEmail?: string
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [draft, setDraft] = useState<RecordData>({
      email: initialEmail,
      plan_id: null,
      period: 'month_price',
      amount: null,
    })
  const plans = useQuery({
    queryKey: ['resource', 'plans'],
    queryFn: ({ signal }) => api.list('plan/fetch', signal),
  })
  const specs: FieldSpec[] = [
    { key: 'email', label: '用户邮箱', kind: 'email', required: true },
    {
      key: 'plan_id',
      label: '套餐',
      kind: 'number',
      required: true,
      options: [
        ['', '请选择'],
        ...(plans.data ?? []).map((p) => [String(p.id), String(p.name)] as [string, string]),
      ],
    },
    { key: 'period', label: '订阅周期', required: true, options: orderPeriods },
    {
      key: 'amount',
      label: '订单金额（元）',
      kind: 'number',
      required: true,
      min: 0,
      step: '0.01',
    },
  ]
  return (
    <EditorDialog
      size="compact"
      title="创建订单"
      description=""
      dirty={Object.values(draft).some(Boolean)}
      busy={operation.busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      reloadNeeded={operation.reviewRequired}
      onReload={
        operation.reviewRequired
          ? async () => {
              await onCreated()
              onClose()
            }
          : undefined
      }
      onSave={() =>
        operation.run(
          () => assignOrder(api, parseDraft(draft, specs)),
          async () => {
            await onCreated()
            onClose()
            toast.success('已创建待支付订单')
          },
        )
      }
      saveLabel="创建订单"
    >
      <div className="grid gap-5">
        {specs.map((spec) => (
          <Field
            key={spec.key}
            spec={spec}
            value={draft[spec.key]}
            onChange={(value) => {
              const next = { ...draft, [spec.key]: value }
              if (['plan_id', 'period'].includes(spec.key)) {
                const plan = plans.data?.find((p) => Number(p.id) === Number(next.plan_id))
                next.amount = defaultOrderAmount(plan, next.period)
              }
              setDraft(next)
            }}
          />
        ))}
      </div>
      {plans.error && <ErrorBox error={plans.error} />}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
