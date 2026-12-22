import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import { couponDetail, couponView, saveCoupon } from '@/domain/coupon'
import { CouponScopeChoices } from '@/components/coupon-scope-choices'
import { canonical } from '@/domain/records'
import { fieldsToDraft, changedFields, type FieldSpec } from '@/domain/forms'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { ErrorBox, Field, ContextHelp } from '@/components/common'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
const basics: FieldSpec[] = [
    { key: 'name', label: '名称', required: true },
    {
      key: 'code',
      label: '优惠码',
      required: true,
    },
    {
      key: 'type',
      label: '优惠类型',
      options: [
        ['1', '固定减免金额'],
        ['2', '按比例减免'],
      ],
    },
    { key: 'discount_input', label: '减免数值', kind: 'number', min: 0, required: true },
    { key: 'started_at', label: '开始时间', kind: 'datetime', required: true },
    { key: 'ended_at', label: '结束时间', kind: 'datetime', required: true },
  ],
  counts: FieldSpec[] = [
    {
      key: 'limit_use',
      placeholder: '不限次数',
      label: '剩余总次数',
      kind: 'number',
      integer: true,
      min: 0,
    },
    {
      key: 'limit_use_with_user',
      placeholder: '不限次数',
      label: '每用户次数上限',
      kind: 'number',
      integer: true,
      min: 0,
    },
  ],
  allFields = [...basics, ...counts]
export function CouponEditor({
  record,
  onClose,
  onSaved,
  onRefresh,
}: {
  record: RecordData
  onClose: () => void
  onSaved: (row: RecordData) => void
  onRefresh: () => Promise<unknown>
}) {
  const { api } = useSession()
  const [tab, setTab] = useState('basic')
  const plans = useQuery({
    queryKey: ['coupon-editor-plans'],
    queryFn: ({ signal }) => api.list('plan/fetch', signal),
    enabled: tab === 'limits',
  })
  const operation = useOperation(),
    [source, setSource] = useState(record),
    [draft, setDraft] = useState(() => fieldsToDraft(couponView(record), allFields)),
    [planIds, setPlanIds] = useState<unknown[] | null>(() =>
      Array.isArray(record.limit_plan_ids) ? record.limit_plan_ids : null,
    ),
    [periods, setPeriods] = useState<unknown[] | null>(() =>
      Array.isArray(record.limit_period) ? record.limit_period : null,
    ),
    [loading, setLoading] = useState(false),
    busy = loading || operation.busy,
    disabled = busy,
    dirty =
      canonical(draft) !== canonical(fieldsToDraft(couponView(source), allFields)) ||
      canonical(planIds) !== canonical(source.limit_plan_ids ?? null) ||
      canonical(periods) !== canonical(source.limit_period ?? null),
    type = Number(draft.type),
    amount = Number(draft.discount_input)
  function accept(row: RecordData) {
    setSource(row)
    setDraft(fieldsToDraft(couponView(row), allFields))
    setPlanIds(Array.isArray(row.limit_plan_ids) ? row.limit_plan_ids : null)
    setPeriods(Array.isArray(row.limit_period) ? row.limit_period : null)
    onSaved(row)
  }
  async function reload() {
    setLoading(true)
    try {
      if (source.id == null) {
        await onRefresh()
        onClose()
        return
      }
      accept(await couponDetail(api, source.id))
      operation.reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '重新加载失败')
    } finally {
      setLoading(false)
    }
  }
  function change(key: string, value: unknown) {
    if (key === 'type' && Number(value) !== type) {
      setDraft((d) => ({ ...d, type: value, discount_input: null }))
    } else setDraft((d) => ({ ...d, [key]: value }))
    operation.clearVerified()
  }
  function save() {
    operation.run(
      () => {
        const delta = changedFields(couponView(source), draft, allFields)
        if (Object.hasOwn(delta, 'type')) delta.discount_input = draft.discount_input
        if (canonical(planIds) !== canonical(source.limit_plan_ids ?? null))
          delta.limit_plan_ids = planIds
        if (canonical(periods) !== canonical(source.limit_period ?? null))
          delta.limit_period = periods
        return saveCoupon(api, source, delta)
      },
      (r) => {
        accept(r)
        onClose()
        toast.success('已保存优惠规则')
      },
    )
  }
  return (
    <EditorDialog
      className="editor-dialog-fit"
      size="wide"
      title={source.id == null ? '新增优惠券' : '优惠券 · ' + source.name}
      description=""
      dirty={dirty || source.id == null}
      busy={busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      reloadNeeded={operation.reviewRequired}
      onReload={reload}
      onSave={save}
      saveLabel="保存更改"
    >
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="editor-section-tabs">
          <TabsTrigger value="basic">基本规则</TabsTrigger>
          <TabsTrigger value="limits">使用限制</TabsTrigger>
        </TabsList>
        <TabsContent value="basic">
          <div className="form-grid">
            {basics.map((f) => (
              <Field
                key={f.key}
                spec={{
                  ...f,
                  disabled,
                  ...(f.key === 'discount_input'
                    ? {
                        label: type === 1 ? '减免金额（元）' : '减免比例（%）',
                        step: type === 1 ? '0.01' : '1',
                        max: type === 2 ? 100 : undefined,
                        hint: type === 1 ? undefined : '整数百分比；20 表示减免 20%，相当于八折。',
                      }
                    : {}),
                }}
                value={draft[f.key]}
                onChange={(v) => change(f.key, v)}
              />
            ))}
          </div>
          <p className="mt-5 rounded-md border p-3 text-sm text-muted-foreground">
            以 100 元订单为例：
            {Number.isFinite(amount) && amount >= 0
              ? `减免 ${Math.min(100, amount).toFixed(2)} 元，应付 ${(100 - Math.min(100, amount)).toFixed(2)} 元。`
              : '请填写有效数值。'}
          </p>
        </TabsContent>
        <TabsContent value="limits">
          <section className="mb-4 rounded-xl border p-4" aria-label="使用次数限制">
            <div className="mb-4 flex items-center gap-1.5">
              <h3 className="text-sm font-medium">使用次数</h3>
              <ContextHelp label="次数如何计算">
                填 0 不可用。剩余总次数在下单时扣减；每用户次数按已支付订单计算。
              </ContextHelp>
            </div>
            <div className="form-grid">
              {counts.map((f) => (
                <Field
                  key={f.key}
                  spec={{ ...f, disabled }}
                  value={draft[f.key]}
                  onChange={(v) => change(f.key, v)}
                />
              ))}
            </div>
          </section>
          <CouponScopeChoices
            plans={plans.data ?? []}
            planStatus={
              plans.isPending ? (
                <p className="text-sm text-muted-foreground" role="status">
                  正在读取套餐…
                </p>
              ) : plans.error ? (
                <ErrorBox error={plans.error} retry={() => void plans.refetch()} />
              ) : undefined
            }
            planIds={planIds}
            periods={periods}
            disabled={disabled}
            onPlans={(v) => {
              setPlanIds(v)
              operation.clearVerified()
            }}
            onPeriods={(v) => {
              setPeriods(v)
              operation.clearVerified()
            }}
          />
        </TabsContent>
      </Tabs>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
