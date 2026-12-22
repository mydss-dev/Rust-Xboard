import { FormActions } from '@/components/form-actions'
import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, CircleAlert, Download } from 'lucide-react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import { newCoupon, couponView } from '@/domain/coupon'
import { couponGenerationSeeds, createCouponBatch, couponBatchCsv } from '@/domain/coupon-batch'
import { fieldsToDraft, parseDraft, type FieldSpec } from '@/domain/forms'
import { useOperation } from '@/hooks/use-operation'
import { requiresReview } from '@/domain/mutation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { EditorDialog } from '@/components/editor-dialog'
import { ContextHelp, Field, ErrorBox } from '@/components/common'
import { Button } from '@/components/ui/button'
import { confirmAction } from '@/components/confirm-action'
import { CouponScopeChoices } from '@/components/coupon-scope-choices'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
const basicFields: FieldSpec[] = [
  { key: 'name', label: '名称', required: true },
  { key: 'code', label: '优惠码', placeholder: '留空随机生成' },
  {
    key: 'type',
    label: '优惠类型',
    kind: 'number',
    options: [
      ['1', '固定减免金额'],
      ['2', '按比例减免'],
    ],
  },
  { key: 'discount_input', label: '减免数值', kind: 'number', min: 0, required: true },
  { key: 'started_at', label: '开始时间', kind: 'datetime', required: true },
  { key: 'ended_at', label: '结束时间', kind: 'datetime', required: true },
]
const limitFields: FieldSpec[] = [
  {
    key: 'limit_use',
    placeholder: '不限次数',
    label: '每券剩余总次数',
    kind: 'number',
    min: 0,
    integer: true,
  },
  {
    key: 'limit_use_with_user',
    placeholder: '不限次数',
    label: '每用户使用次数',
    kind: 'number',
    min: 0,
    integer: true,
  },
]
const fields = [...basicFields, ...limitFields]
export function CouponGenerateDialog({
  onClose,
  onChanged,
}: {
  onClose: () => void
  onChanged: () => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    running = useRef(false),
    [source] = useState(() => newCoupon()),
    [draft, setDraft] = useState(() => fieldsToDraft({ ...couponView(source), code: '' }, fields)),
    [planIds, setPlanIds] = useState<unknown[] | null>(null),
    [periods, setPeriods] = useState<unknown[] | null>([]),
    [count, setCount] = useState('1'),
    [tab, setTab] = useState('basic'),
    [seeds, setSeeds] = useState<RecordData[]>([]),
    [verified, setVerified] = useState<RecordData[]>([]),
    [error, setError] = useState<unknown>(null)
  const plans = useQuery({
    queryKey: ['coupon-plan-choices'],
    queryFn: ({ signal }) => api.list('plan/fetch', signal),
  })
  const frozen =
    operation.busy || operation.reviewRequired || operation.verified || seeds.length > 0
  const validCount = /^[1-9]\d{0,2}$/.test(count) && Number(count) <= 500
  function renderFields(specs: FieldSpec[]) {
    return specs.map((f) => (
      <Field
        key={f.key}
        spec={{
          ...f,
          ...(f.key === 'discount_input'
            ? {
                label: Number(draft.type) === 1 ? '减免金额（元）' : '减免比例（%）',
                max: Number(draft.type) === 2 ? 100 : undefined,
                step: Number(draft.type) === 1 ? '0.01' : '1',
              }
            : {}),
        }}
        value={draft[f.key]}
        onChange={(v) => {
          setDraft((d) => ({ ...d, [f.key]: v }))
        }}
      />
    ))
  }
  function download(recovery: boolean) {
    const url = URL.createObjectURL(couponBatchCsv(seeds, verified, recovery)),
      a = document.createElement('a')
    a.href = url
    a.download = recovery ? 'coupon-batch-review.csv' : 'coupon-batch-verified.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  if (seeds.length > 0 && !operation.busy && (operation.verified || operation.error != null))
    return (
      <CouponGenerationResult
        success={operation.verified}
        total={seeds.length}
        confirmed={verified.length}
        error={operation.error}
        onClose={onClose}
        onExport={() => download(!operation.verified)}
      />
    )
  return (
    <EditorDialog
      className="editor-dialog-fit"
      size="wide"
      title="生成优惠券"
      description=""
      dirty={!frozen && validCount}
      navigationDirty={!operation.verified}
      busy={operation.busy}
      blocked={frozen}
      onClose={onClose}
      onSave={async () => {
        if (running.current || frozen || !validCount) return
        let list: RecordData[]
        try {
          list = couponGenerationSeeds(
            {
              ...source,
              ...parseDraft(
                draft,
                Number(count) === 1 ? fields : fields.filter((f) => f.key !== 'code'),
              ),
              limit_plan_ids: planIds,
              limit_period: periods,
            },
            Number(count),
          )
          setError(null)
        } catch (e) {
          setError(e)
          if (e instanceof Error && basicFields.some((f) => e.message.startsWith(f.label)))
            setTab('basic')
          return
        }
        running.current = true
        setSeeds(list)
        await operation.run(
          async () => {
            try {
              await createCouponBatch(api, list, (row) => setVerified((old) => [...old, row]))
            } catch (e) {
              if (!requiresReview(e)) {
                setSeeds([])
                setVerified([])
                setError(e)
              }
              throw e
            }
          },
          () => {
            if (list.length === 1) {
              toast.success('优惠券已生成，请在列表查看')
              onClose()
            }
          },
        )
        running.current = false
        onChanged()
      }}
      saveLabel={validCount ? `生成${count}张优惠券` : '生成优惠券'}
      busyLabel={`正在生成（${verified.length} / ${seeds.length}）…`}
    >
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="editor-section-tabs">
          <TabsTrigger value="basic" disabled={operation.busy}>
            基本规则
          </TabsTrigger>
          <TabsTrigger value="limits" disabled={operation.busy}>
            使用限制
          </TabsTrigger>
        </TabsList>
        <TabsContent value="basic">
          <fieldset disabled={frozen} className="form-grid">
            {renderFields(basicFields.filter((f) => f.kind !== 'datetime' && f.key !== 'code'))}
            <Field
              spec={{
                key: 'count',
                label: '生成数量（1–500）',
                kind: 'number',
                min: 1,
                max: 500,
                integer: true,
              }}
              value={count}
              onChange={(value) => setCount(value == null ? '' : String(value))}
            />
            {Number(count) === 1 ? (
              <div className="col-span-full">
                {renderFields(basicFields.filter((f) => f.key === 'code'))}
              </div>
            ) : (
              <p className="col-span-full rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                多张优惠券由系统逐张生成不同的优惠码，可在完成后导出。
              </p>
            )}
            {renderFields(basicFields.filter((f) => f.kind === 'datetime'))}
          </fieldset>
        </TabsContent>
        <TabsContent value="limits">
          <section className="mb-4 rounded-xl border p-4" aria-label="批量使用次数限制">
            <div className="mb-4 flex items-center gap-1.5">
              <h3 className="text-sm font-medium">每张券的使用次数</h3>
              <ContextHelp label="次数如何计算">
                填 0 不可用。剩余总次数在下单时扣减；每用户次数按已支付订单计算。
              </ContextHelp>
            </div>
            <fieldset disabled={frozen} className="form-grid">
              {renderFields(limitFields)}
            </fieldset>
          </section>
          {plans.isPending && (
            <p role="status" className="col-span-full text-sm">
              正在读取可选套餐…
            </p>
          )}
          {plans.error && <ErrorBox error={plans.error} retry={() => void plans.refetch()} />}
          <CouponScopeChoices
            plans={plans.data ?? []}
            planIds={planIds}
            periods={periods}
            disabled={frozen || plans.isPending || !!plans.error}
            onPlans={(v) => {
              setPlanIds(v)
            }}
            onPeriods={(v) => {
              setPeriods(v)
            }}
          />
        </TabsContent>
      </Tabs>
      {error != null && <ErrorBox error={error} />}
    </EditorDialog>
  )
}

function CouponGenerationResult({
  success,
  total,
  confirmed,
  error,
  onClose,
  onExport,
}: {
  success: boolean
  total: number
  confirmed: number
  error: unknown
  onClose: () => void
  onExport: () => void
}) {
  useUnsaved(!success)
  async function close() {
    if (
      !success &&
      !(await confirmAction({
        title: '关闭未完成结果？',
        description: '请先导出核对清单，避免遗漏已生成的优惠券。',
        confirmLabel: '仍然关闭',
      }))
    )
      return
    onClose()
  }
  const Icon = success ? CheckCircle2 : CircleAlert
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        className="max-h-[calc(100dvh_-_2rem)] w-[calc(100vw_-_2rem)] gap-6 overflow-y-auto sm:w-full"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader className="items-center pt-2 text-center sm:text-center">
          <span className="mb-2 flex size-12 items-center justify-center rounded-full bg-muted">
            <Icon className="size-6" aria-hidden="true" />
          </span>
          <DialogTitle>{success ? `已生成 ${total} 张优惠券` : '优惠券生成未完成'}</DialogTitle>
          <DialogDescription>
            {success
              ? '优惠券已保存，可查看或导出。'
              : `已确认 ${confirmed} / ${total} 张，请核对剩余结果。`}
          </DialogDescription>
        </DialogHeader>
        {error != null && <ErrorBox error={error} />}
        <DialogFooter className="flex-row justify-end">
          <FormActions>
            <Button type="button" variant="outline" className="min-h-11 sm:min-h-9" onClick={close}>
              返回列表
            </Button>
            <Button type="button" className="min-h-11 sm:min-h-9" onClick={onExport}>
              <Download aria-hidden="true" />
              {success ? '导出优惠码' : '导出核对清单'}
            </Button>
          </FormActions>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
