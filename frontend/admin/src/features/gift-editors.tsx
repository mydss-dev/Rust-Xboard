import { FormSection } from '@/components/form-section'
import { CodeValue } from '@/components/code-value'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import {
  giftTemplate,
  giftAll,
  giftCode,
  giftFlag,
  saveGiftTemplate,
  saveGiftCode,
  generateGiftCodes,
  type GenerateGift,
} from '@/domain/gift'
import { fieldsToDraft, changedFields, type FieldSpec } from '@/domain/forms'
import { canonical } from '@/domain/records'
import { giftConfigFields } from '@/domain/gift-form-fields'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Field, Loading, ErrorBox } from '@/components/common'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
const basic: FieldSpec[] = [
    { key: 'name', label: '模板名称', required: true },
    {
      key: 'type',
      label: '类型',
      options: [
        ['1', '通用礼品卡'],
        ['2', '套餐礼品卡'],
        ['3', '盲盒礼品卡'],
      ],
    },
    { key: 'theme_color', label: '主题色', kind: 'color' },
    { key: 'icon', label: '图标标识', placeholder: 'https://example.com/icon.png' },
    { key: 'background_image', label: '背景图片地址', placeholder: 'https://example.com/gift.png' },
    { key: 'description', label: '描述', kind: 'textarea' },
  ],
  configs: FieldSpec[] = [
    {
      key: 'rewards',
      label: '奖励设置',
      kind: 'json',
      jsonShape: 'object',
      required: true,
    },
    {
      key: 'conditions',
      label: '使用条件',
      kind: 'json',
      jsonShape: 'object',
    },
    {
      key: 'limits',
      label: '使用限制',
      kind: 'json',
      jsonShape: 'object',
    },
    {
      key: 'special_config',
      label: '活动设置',
      kind: 'json',
      jsonShape: 'object',
    },
  ],
  all = [...basic, ...configs]
export function GiftTemplateEditor({
  record,
  onClose,
  onSaved,
}: {
  record: RecordData
  onClose: () => void
  onSaved: () => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [draft, setDraft] = useState(() => fieldsToDraft(record, all)),
    [loading, setLoading] = useState(false),
    busy = loading || operation.busy,
    dirty = canonical(draft) !== canonical(fieldsToDraft(source, all))
  function accept(r: RecordData) {
    setSource(r)
    setDraft(fieldsToDraft(r, all))
    onSaved()
  }
  async function reload() {
    setLoading(true)
    try {
      if (source.id == null) {
        onClose()
        return
      }
      accept(await giftTemplate(api, source.id))
      operation.reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '重新加载失败')
    } finally {
      setLoading(false)
    }
  }
  function change(key: string, v: unknown) {
    setDraft((d) => ({ ...d, [key]: v }))
    operation.clearVerified()
  }
  const plans = useQuery({
    queryKey: ['gift-plan-choices'],
    queryFn: ({ signal }) => api.list('plan/fetch', signal),
  })
  const configFields = giftConfigFields(
    plans.data ?? [], plans.isPending || !!plans.error, Number(draft.type),
  )
  let giftRewards: unknown
  try {
    giftRewards = JSON.parse(String(draft.rewards))
  } catch {
    giftRewards = null
  }
  const showCandidates =
    Number(draft.type) === 3 ||
    (!!giftRewards &&
      typeof giftRewards === 'object' &&
      'random_rewards' in giftRewards &&
      Array.isArray(giftRewards.random_rewards) &&
      giftRewards.random_rewards.length > 0)
  function renderBasic(keys: string[]) {
    return basic
      .filter((f) => keys.includes(f.key))
      .map((f) => (
        <div
          key={f.key}
          className={['background_image', 'description'].includes(f.key) ? 'col-span-full' : 'min-w-0'}
        >
          <Field
            spec={{ ...f, disabled: busy }}
            value={draft[f.key]}
            onChange={(v) => change(f.key, v)}
          />
        </div>
      ))
  }
  function renderConfig(key: string) {
    const spec = configs.find((f) => f.key === key)!
    const jsonFields = configFields[key].filter((f) => f.key !== 'random_rewards' || showCandidates)
    return (
      <Field
        spec={{ ...spec, disabled: busy, jsonFields }}
        value={draft[key]}
        onChange={(v) => change(key, v)}
      />
    )
  }
  return (
    <EditorDialog
      className="editor-dialog-fit"
      size="wide"
      title={source.id == null ? '新增礼品卡模板' : '模板 · ' + source.name}
      description=""
      dirty={dirty || source.id == null}
      busy={busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      reloadNeeded={operation.reviewRequired || !!operation.error}
      onReload={reload}
      saveLabel={source.id == null ? '创建模板' : '保存更改'}
      onSave={() =>
        operation.run(
          () => saveGiftTemplate(api, source, changedFields(source, draft, all)),
          (r) => {
            accept(r)
            onClose()
            toast.success('已保存模板')
          },
        )
      }
    >
      <Tabs defaultValue="basic">
        <TabsList className="editor-section-tabs">
          <TabsTrigger value="basic">模板信息</TabsTrigger>
          <TabsTrigger value="rewards">奖励</TabsTrigger>
          <TabsTrigger value="conditions">使用条件</TabsTrigger>
          <TabsTrigger value="limits">限制与活动</TabsTrigger>
        </TabsList>
        <TabsContent value="basic">
          <FormSection title="基本信息">
            <div className="form-grid">
              {renderBasic(['name', 'type'])}
            </div>
          </FormSection>
          <FormSection title="外观">
            <div className="form-grid">
              {renderBasic(['theme_color', 'icon', 'background_image', 'description'])}
            </div>
          </FormSection>
        </TabsContent>
        <TabsContent value="rewards">
          {plans.error && <ErrorBox error={plans.error} retry={() => void plans.refetch()} />}
          {renderConfig('rewards')}
        </TabsContent>
        <TabsContent value="conditions">
          {plans.error && <ErrorBox error={plans.error} retry={() => void plans.refetch()} />}
          {renderConfig('conditions')}
        </TabsContent>
        <TabsContent value="limits" className="space-y-5">
          {renderConfig('limits')}
          {renderConfig('special_config')}
        </TabsContent>
      </Tabs>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
const codeFields: FieldSpec[] = [
  {
    key: 'expires_at',
    label: '到期时间',
    kind: 'datetime',
    dateClearLabel: '长期有效',
  },
  {
    key: 'max_usage',
    label: '最大使用次数',
    kind: 'number',
    required: true,
    integer: true,
    min: 1,
    max: 1000,
  },
]
export function GiftCodeEditor({
  row,
  onClose,
  onSaved,
}: {
  row: RecordData
  onClose: () => void
  onSaved: () => void
}) {
  const { api } = useSession(),
    [record, setRecord] = useState<RecordData | null>(null),
    [error, setError] = useState<unknown>(null),
    [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    setRecord(null)
    setError(null)
    giftCode(api, row)
      .then((r) => {
        if (active) setRecord(r)
      })
      .catch((e) => {
        if (active) setError(e)
      })
    return () => {
      active = false
    }
  }, [api, row, revision])
  if (!record)
    return (
      <EditorDialog
        stableLayout
        size="compact"
        title="兑换码详情"
        description=""
        dirty={false}
        busy={false}
        onClose={onClose}
      >
        {error ? <ErrorBox error={error} retry={() => setRevision((v) => v + 1)} /> : <Loading />}
      </EditorDialog>
    )
  return <CodeForm key={revision} record={record} onClose={onClose} onSaved={onSaved} />
}
function CodeForm({
  record,
  onClose,
  onSaved,
}: {
  record: RecordData
  onClose: () => void
  onSaved: () => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [draft, setDraft] = useState(() => fieldsToDraft(record, codeFields)),
    [loading, setLoading] = useState(false),
    busy = loading || operation.busy,
    dirty = canonical(draft) !== canonical(fieldsToDraft(source, codeFields))
  function accept(r: RecordData) {
    setSource(r)
    setDraft(fieldsToDraft(r, codeFields))
    onSaved()
  }
  async function reload() {
    setLoading(true)
    try {
      accept(await giftCode(api, source))
      operation.reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '读取失败')
    } finally {
      setLoading(false)
    }
  }
  return (
    <EditorDialog
      stableLayout
      size="compact"
      title={'兑换码 #' + source.id}
      description=""
      dirty={dirty}
      busy={busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      reloadNeeded={operation.reviewRequired || !!operation.error}
      onReload={reload}
      onSave={() =>
        operation.run(
          () => saveGiftCode(api, source, changedFields(source, draft, codeFields)),
          (r) => {
            accept(r)
            onClose()
            toast.success('已保存兑换码规则')
          },
        )
      }
    >
      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border p-3">
        <CodeValue value={source.code} label={'兑换码 #' + source.id} />
        <p className="min-w-0 break-all text-xs text-muted-foreground">
          批次 {String(source.batch_id)} · 已使用 {String(source.usage_count)} 次
        </p>
      </div>
      <div className="grid gap-4">
        {codeFields.map((f) => (
          <Field
            key={f.key}
            spec={{ ...f, disabled: busy }}
            value={draft[f.key]}
            onChange={(v) => {
              setDraft((current) => ({ ...current, [f.key]: v }))
              operation.clearVerified()
            }}
          />
        ))}
      </div>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
export function GiftGenerateDialog({
  template: initialTemplate,
  onClose,
  onGenerated,
}: {
  template?: RecordData
  onClose: () => void
  onGenerated: (batch: string) => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [templateId, setTemplateId] = useState(''),
    templates = useQuery({
      queryKey: ['gift', 'generation-templates'],
      queryFn: () => giftAll(api, 'templates'),
      enabled: !initialTemplate,
    }),
    detail = useQuery({
      queryKey: ['gift', 'generation-template', templateId],
      queryFn: () => giftTemplate(api, Number(templateId)),
      enabled: !initialTemplate && !!templateId,
    }),
    template = initialTemplate ?? detail.data,
    availableTemplates = (templates.data ?? []).filter((row) => giftFlag(row.status)),
    [draft, setDraft] = useState<RecordData>({
      count: 10,
      prefix: '',
      expires_hours: 720,
      max_usage: 1,
    }),
    [batch, setBatch] = useState(''),
    fields: FieldSpec[] = [
      {
        key: 'count',
        label: '生成数量',
        kind: 'number',
        required: true,
        integer: true,
        min: 1,
        max: 10000,
      },
      { key: 'prefix', label: '兑换码前缀', hint: '0–10 位大写字母和数字。' },
      {
        key: 'expires_hours',
        label: '有效小时数',
        kind: 'number',
        integer: true,
        min: 1,
        placeholder: '长期有效',
        hint: '生成后开始计时。',
      },
      {
        key: 'max_usage',
        label: '每码最大使用次数',
        kind: 'number',
        integer: true,
        required: true,
        min: 1,
        max: 1000,
      },
    ]
  return (
    <EditorDialog
      stableLayout
      size="compact"
      title={initialTemplate ? '生成兑换码 · ' + initialTemplate.name : '生成兑换码'}
      description=""
      dirty={!batch}
      busy={operation.busy}
      blocked={operation.reviewRequired || !!batch || !template || !giftFlag(template.status)}
      onClose={onClose}
      onSave={
        batch
          ? undefined
          : async () => {
              if (!template || !giftFlag(template.status)) return
              operation.run(
                () => generateGiftCodes(api, template, draft as unknown as GenerateGift),
                (rows) => {
                  const b = String(rows[0].batch_id)
                  setBatch(b)
                  onGenerated(b)
                  toast.success('已生成 ' + rows.length + ' 个兑换码')
                },
              )
            }
      }
      saveLabel="生成兑换码"
    >
      {!initialTemplate && (
        <div className="mb-6 space-y-3">
          {templates.isPending ? (
            <Loading />
          ) : templates.error ? (
            <ErrorBox error={templates.error} retry={() => void templates.refetch()} />
          ) : (
            <>
              <Field
                spec={{
                  key: 'template_id',
                  label: '礼品卡模板',
                  required: true,
                  disabled: operation.busy || !!batch,
                  options: [
                    ['', '请选择已开启的模板'],
                    ...availableTemplates.map(
                      (row) => [String(row.id), String(row.name)] as [string, string],
                    ),
                  ],
                }}
                value={templateId}
                onChange={(value) => setTemplateId(String(value))}
              />
              {!availableTemplates.length && (
                <p className="text-sm text-muted-foreground">
                  暂无可用模板，请先在“模板”页创建模板并开启。
                </p>
              )}
            </>
          )}
          {templateId && detail.isFetching && <Loading />}
          {templateId && detail.error && (
            <ErrorBox error={detail.error} retry={() => void detail.refetch()} />
          )}
          {template && (
            <p className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
              {['', '通用礼品卡', '套餐礼品卡', '盲盒礼品卡'][Number(template.type)] || '礼品卡'}
              {template.description
                ? ' · ' + String(template.description)
                : ' · 按模板的奖励与限制生成'}
              {!giftFlag(template.status) && ' · 模板已关闭，请重新选择。'}
            </p>
          )}
        </div>
      )}
      <div className="grid gap-5">
        {fields.map((f) => (
          <Field
            key={f.key}
            spec={{ ...f, disabled: operation.busy || !!batch }}
            value={draft[f.key]}
            onChange={(v) => setDraft({ ...draft, [f.key]: v })}
          />
        ))}
      </div>
      {batch && (
        <p role="status" className="mt-5 break-all rounded-md border p-3 text-sm">
          已生成批次 {batch}。请在兑换码页筛选该批次后查看或导出。
        </p>
      )}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
