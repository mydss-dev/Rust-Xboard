import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import { type FieldSpec, fieldsToDraft, parseDraft } from '@/domain/forms'
import { canonical } from '@/domain/records'
import {
  planList,
  planPeriods,
  resetMethods,
  priceDraft,
  changedPrices,
  savePlan,
} from '@/domain/plan'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Field, ErrorBox, ContextHelp } from '@/components/common'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { FormSection } from '@/components/form-section'
import { Checkbox } from '@/components/ui/checkbox'
const basic: FieldSpec[] = [
  { key: 'name', label: '套餐名称', required: true },
  { key: 'group_id', label: '权限组', kind: 'number', integer: true },
  {
    key: 'transfer_enable',
    label: '流量配额（GiB）',
    kind: 'number',
    integer: true,
    min: 1,
    required: true,
  },
  {
    key: 'speed_limit',
    label: '限速（Mbps）',
    kind: 'number',
    min: 0,
    integer: true,
    placeholder: '不限速',
  },
  {
    key: 'device_limit',
    label: '设备数量限制',
    kind: 'number',
    min: 0,
    integer: true,
    placeholder: '不限设备数',
  },
  {
    key: 'capacity_limit',
    label: '购买人数限制',
    kind: 'number',
    integer: true,
    min: 0,
    placeholder: '不限购买人数',
    help: '填 0 禁止新购。不会移除已有用户。',
  },
  {
    key: 'reset_traffic_method',
    label: '流量重置方式',
    kind: 'number',
    integer: true,
    options: resetMethods,
  },
]
const content: FieldSpec[] = [
  {
    key: 'content',
    label: '套餐说明（HTML）',
    kind: 'textarea',
  },
  {
    key: 'tags',
    hideRaw: true,
    label: '标签',
    kind: 'json',
    jsonShape: 'array',
    itemLabel: '标签',
    itemKind: 'text',
  },
]
const all = [...basic, ...content]
export function PlanEditor({
  record,
  onClose,
  onSaved,
  onReloadList,
}: {
  record: RecordData
  onClose: () => void
  onSaved: (p: RecordData) => void
  onReloadList: () => Promise<unknown>
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [draft, setDraft] = useState(() => fieldsToDraft(record, all)),
    [prices, setPrices] = useState(() => priceDraft(record)),
    [forceUpdate, setForceUpdate] = useState(false)
  const groups = useQuery({
    queryKey: ['resource', 'groups'],
    queryFn: ({ signal }) => api.list('server/group/fetch', signal),
  })
  const creating = source.id == null,
    dirty =
      creating ||
      forceUpdate ||
      canonical(draft) !== canonical(fieldsToDraft(source, all)) ||
      canonical(prices) !== canonical(priceDraft(source))
  function accept(saved: RecordData) {
    setSource(saved)
    setDraft(fieldsToDraft(saved, all))
    setPrices(priceDraft(saved))
    setForceUpdate(false)
    onSaved(saved)
  }
  const render = (fields: FieldSpec[], className = 'form-grid') => (
    <div className={className}>
      {fields.map((field) => {
        if (creating && ['show', 'sell', 'renew'].includes(field.key)) return null
        const spec = { ...field }
        if (field.key === 'group_id')
          spec.options = [
            ['', '不指定权限组'],
            ...(groups.data ?? []).map((g) => [String(g.id), String(g.name)] as [string, string]),
          ]
        return (
          <Field
            key={spec.key}
            spec={spec}
            keepRequiredMark={spec.key === 'transfer_enable'}
            value={draft[spec.key]}
            onChange={(value) => {
              setDraft({ ...draft, [spec.key]: value })
              operation.clearVerified()
            }}
          />
        )
      })}
    </div>
  )
  return (
    <EditorDialog
      size="wide"
      className="editor-dialog-fit"
      title={creating ? '新增套餐' : '编辑套餐 · ' + source.name}
      description=""
      dirty={dirty}
      busy={operation.busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      auxiliaryActions={
        !creating && (
          <label
            className="flex min-h-9 cursor-pointer items-center gap-2 text-sm max-sm:min-h-11"
            title="同步权限组、流量额度、限速和设备限制"
          >
            <Checkbox
              aria-label="同步更新已有用户"
              checked={forceUpdate}
              disabled={operation.busy || operation.reviewRequired}
              onCheckedChange={(value) => setForceUpdate(value === true)}
            />
            同步更新已有用户
          </label>
        )
      }
      onSave={() =>
        operation.run(
          () =>
            savePlan(api, source, {
              ...parseDraft(draft, all),
              prices: changedPrices(source, prices),
              force_update: forceUpdate,
            }),
          (saved) => {
            accept(saved)
            onClose()
            toast.success('已保存套餐')
          },
        )
      }
      reloadNeeded={operation.reviewRequired}
      onReload={async () => {
        try {
          if (creating) {
            await onReloadList()
            onClose()
            return
          }
          const saved = (await planList(api)).find((p) => p.id === source.id)
          if (!saved) throw Error('套餐已不存在')
          accept(saved)
          operation.reset()
        } catch (e) {
          toast.error(e instanceof Error ? e.message : '加载失败')
        }
      }}
      saveLabel={creating ? '创建套餐' : '保存更改'}
    >
      <Tabs defaultValue="basic">
        <TabsList className="editor-section-tabs">
          <TabsTrigger value="basic">基本与额度</TabsTrigger>
          <TabsTrigger value="prices">周期价格</TabsTrigger>
          <TabsTrigger value="content">说明与标签</TabsTrigger>
        </TabsList>
        <TabsContent value="basic">
          {groups.error && <ErrorBox error={groups.error} />}
          <FormSection title="基本信息">
            {render(basic.filter((f) => ['name', 'group_id'].includes(f.key)))}
          </FormSection>
          <FormSection title="额度与限制">
            {render(
              basic.filter((f) => !['name', 'group_id'].includes(f.key) && f.kind !== 'boolean'),
            )}
          </FormSection>
        </TabsContent>
        <TabsContent value="prices">
          <div className="mb-3 flex items-center gap-1.5">
            <span className="text-sm font-medium">价格设置</span>
            <ContextHelp label="价格设置说明">留空表示不提供该周期，填 0 表示免费。</ContextHelp>
          </div>
          <div className="form-grid">
            {planPeriods.map(([key, label]) => (
              <Field
                key={key}
                spec={{ key, label: label + '（元）', kind: 'number', min: 0, step: '0.01' }}
                value={prices[key]}
                onChange={(value) => {
                  setPrices({ ...prices, [key]: value })
                  operation.clearVerified()
                }}
              />
            ))}
          </div>
        </TabsContent>
        <TabsContent value="content">{render(content)}</TabsContent>
      </Tabs>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
