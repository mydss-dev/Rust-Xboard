import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { type RecordData, type XboardApi } from '@/api/client'
import {
  isRequiredGatewayField,
  paymentDetail,
  paymentMethods,
  paymentForm,
  savePayment,
  paymentSummary,
} from '@/domain/payment'
import {
  configObject,
  schemaValues,
  dynamicDraft,
  dynamicChanges,
  type DynamicSpec,
} from '@/domain/dynamic'
import { fieldsToDraft, parseDraft, type FieldSpec } from '@/domain/forms'
import { canonical } from '@/domain/records'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { ErrorBox, Field } from '@/components/common'
import { Button } from '@/components/ui/button'
import { DynamicFields } from '@/components/dynamic-fields'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
const gatewayCopy: Record<string, Partial<Pick<FieldSpec, 'label' | 'placeholder' | 'help'>>> = {
  coinpayments_merchant_id: { label: '商户 ID', placeholder: '取自 Account Settings' },
  coinpayments_ipn_secret: { label: 'IPN 通知密钥', placeholder: '取自 Merchant Settings' },
  coinpayments_currency: {
    placeholder: '例如 USD',
    help: '使用大写货币代码，建议和 Merchant Settings 一致。',
  },
  coinbase_url: {
    label: 'Coinbase Commerce API 地址',
    placeholder: '例如：https://api.example.com/charges',
  },
  coinbase_api_key: { label: 'API 密钥', placeholder: '粘贴 Commerce 后台的 API 密钥' },
  coinbase_webhook_key: { label: 'Webhook 签名密钥', placeholder: '粘贴 Webhook 的签名密钥' },
  btcpay_url: {
    label: 'BTCPay 服务地址',
    placeholder: 'https://btcpay.example.com/',
    help: '地址末尾必须有斜杠（/）。',
  },
  btcpay_storeId: { label: '商店 ID', placeholder: 'BTCPay 商店标识，不是登录邮箱' },
  btcpay_api_key: { label: 'API 密钥', placeholder: '取自个人设置，不是商店设置' },
  btcpay_webhook_key: { label: 'Webhook 通知密钥', placeholder: '粘贴 BTCPay Webhook 的签名密钥' },
  mgate_url: { label: 'MGate 网关地址', placeholder: '例如：https://pay.example.com' },
  mgate_app_id: { label: '应用 ID（APP ID）', placeholder: '粘贴 MGate 后台的 APP ID' },
  mgate_app_secret: { label: '应用密钥（App Secret）', placeholder: '粘贴该应用的 App Secret' },
  mgate_source_currency: { placeholder: '留空使用 CNY' },
}
const epayExamples: Record<string, string> = {
  url: 'https://pay.example.com',
  pid: '例如：10001',
  key: '粘贴商户后台的通信密钥',
  type: '例如：wxpay 或 alipay',
}
function gatewayDisplay(method: string, spec: DynamicSpec): DynamicSpec {
  if (!spec.supported) return spec
  const field: DynamicSpec = {
    ...spec,
    required: spec.required || isRequiredGatewayField(method, spec.key),
    autoComplete: spec.sensitive ? 'new-password' : 'off',
  }
  if (method.toLowerCase() === 'epay' && Object.hasOwn(epayExamples, spec.key))
    return { ...field, placeholder: epayExamples[spec.key], hint: undefined }
  const copy = gatewayCopy[spec.key]
  if (copy) return { ...field, ...copy, hint: undefined }
  if (!spec.hint) return field
  const normalize = (value: string) => value.replace(/[\s。！.!]/g, '').toLowerCase()
  const hint = normalize(spec.hint)
  const label = normalize(spec.label)
  return {
    ...field,
    hint: undefined,
    help:
      hint === label || hint === '请填写' + label || hint === '填写' + label
        ? undefined
        : spec.hint,
  }
}
const basic: FieldSpec[] = [
  { key: 'name', label: '名称', required: true, placeholder: '例如：微信支付' },
  { key: 'icon', label: '图标地址', placeholder: '选填，图片链接' },
  {
    key: 'notify_domain',
    label: '自定义通知域名',
    placeholder: '留空使用默认通知域名',
  },
  {
    key: 'fixed_yuan',
    label: '固定手续费（元）',
    kind: 'number',
    min: 0,
    step: '0.01',
    placeholder: '留空不收固定手续费',
  },
  {
    key: 'handling_fee_percent',
    label: '手续费比例（%）',
    placeholder: '留空不收比例手续费',
    kind: 'number',
    min: 0,
    max: 100,
    step: '0.01',
  },
]
const view = (row: RecordData) => ({
  ...row,
  fixed_yuan: row.handling_fee_fixed == null ? null : Number(row.handling_fee_fixed) / 100,
})
interface Loaded {
  record: RecordData
  schema: RecordData
  methods: string[]
  schemaError: unknown
}
export async function readPaymentEditor(
  api: XboardApi,
  id: unknown | null,
  signal: AbortSignal,
): Promise<Loaded> {
  const [record, methods] = await Promise.all([
    id == null
      ? {
          name: '',
          payment: '',
          config: {},
          icon: null,
          notify_domain: null,
          handling_fee_fixed: 0,
          handling_fee_percent: 0,
        }
      : paymentDetail(api, id, signal),
    paymentMethods(api, signal),
  ])
  let schema: RecordData = {}
  let schemaError: unknown = null
  if (record.payment) {
    try {
      schema = await paymentForm(api, String(record.payment), id ?? undefined, signal)
    } catch (error) {
      if (signal.aborted) throw error
      schemaError = error
    }
  }
  return { record, methods, schema, schemaError }
}
export function PaymentEditor({
  loaded,
  onClose,
  onSaved,
  onRefresh,
}: {
  loaded: Loaded
  onClose: () => void
  onSaved: (r: RecordData) => void
  onRefresh: () => Promise<unknown>
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(loaded.record),
    [schema, setSchema] = useState(loaded.schema),
    [schemaError, setSchemaError] = useState<unknown>(loaded.schemaError),
    [switchFailure, setSwitchFailure] = useState<{ method: string; error: unknown } | null>(null),
    [draft, setDraft] = useState(() => fieldsToDraft(view(loaded.record), basic)),
    [method, setMethod] = useState(String(loaded.record.payment ?? '')),
    [configBase, setConfigBase] = useState(() => configObject(loaded.record.config)),
    [configDraft, setConfigDraft] = useState(() =>
      dynamicDraft(loaded.schema, configObject(loaded.record.config)),
    ),
    [advanced, setAdvanced] = useState(!Object.keys(loaded.schema).length),
    [raw, setRaw] = useState(() => JSON.stringify(configObject(loaded.record.config), null, 2)),
    [loading, setLoading] = useState(false)
  const gatewayDrafts = useRef(
    new Map<
      string,
      {
        schema: RecordData
        schemaError: unknown
        base: RecordData
        draft: RecordData
        advanced: boolean
        raw: string
      }
    >(),
  )
  const creating = source.id == null,
    busy = operation.busy || loading,
    dirty =
      creating ||
      method !== source.payment ||
      canonical(draft) !== canonical(fieldsToDraft(view(source), basic)) ||
      canonical(configBase) !== canonical(configObject(source.config)) ||
      canonical(configDraft) !== canonical(dynamicDraft(schema, configBase)) ||
      (advanced && raw !== JSON.stringify(configBase, null, 2))
  function finalConfig() {
    return advanced
      ? configObject(JSON.parse(raw))
      : { ...configBase, ...dynamicChanges(schema, configBase, configDraft) }
  }
  async function changeMethod(next: string) {
    if (busy || next === method) return
    gatewayDrafts.current.set(method, {
      schema,
      schemaError,
      base: configBase,
      draft: configDraft,
      advanced,
      raw,
    })
    setLoading(true)
    setSwitchFailure(null)
    try {
      const cached = gatewayDrafts.current.get(next)
      const form =
          cached && cached.schemaError == null
            ? cached.schema
            : next
              ? await paymentForm(api, next, next === source.payment ? source.id : undefined)
              : {},
        values = cached?.base ?? schemaValues(form)
      setMethod(next)
      setSchema(form)
      setSchemaError(null)
      setConfigBase(values)
      setConfigDraft(cached?.draft ?? dynamicDraft(form, values))
      setAdvanced(cached?.advanced ?? !Object.keys(form).length)
      setRaw(cached?.raw ?? JSON.stringify(values, null, 2))
      operation.clearVerified()
    } catch (e) {
      setSwitchFailure({ method: next, error: e })
    } finally {
      setLoading(false)
    }
  }
  function accept(saved: RecordData, form = schema) {
    gatewayDrafts.current.clear()
    setSwitchFailure(null)
    setSource(saved)
    setDraft(fieldsToDraft(view(saved), basic))
    setMethod(String(saved.payment))
    setConfigBase(configObject(saved.config))
    setConfigDraft(dynamicDraft(form, configObject(saved.config)))
    setAdvanced(!Object.keys(form).length)
    setRaw(JSON.stringify(configObject(saved.config), null, 2))
    onSaved(paymentSummary(saved))
  }
  async function reload() {
    setLoading(true)
    try {
      if (creating) {
        await onRefresh()
        onClose()
        return
      }
      const saved = await paymentDetail(api, source.id)
      let form = {}
      try {
        form = await paymentForm(api, String(saved.payment), saved.id)
        setSchemaError(null)
      } catch (e) {
        setSchemaError(e)
      }
      setSchema(form)
      accept(saved, form)
      operation.reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '重新读取失败')
    } finally {
      setLoading(false)
    }
  }
  async function save() {
    if (switchFailure) return
    operation.run(
      () =>
        savePayment(api, source, { ...parseDraft(draft, basic), payment: method }, finalConfig()),
      (saved) => {
        accept(saved)
        onClose()
        toast.success('已保存支付渠道')
      },
    )
  }
  async function retrySchema() {
    if (busy || !method) return
    setLoading(true)
    try {
      const form = await paymentForm(api, method, method === source.payment ? source.id : undefined)
      const values = finalConfig()
      setSchema(form)
      setConfigBase(values)
      setAdvanced(!Object.keys(form).length)
      setRaw(JSON.stringify(values, null, 2))
      // Loading definitions is read-only and must not erase any entered values.
      setConfigDraft((current) => ({ ...dynamicDraft(form, values), ...current }))
      setSchemaError(null)
    } catch (e) {
      setSchemaError(e)
    } finally {
      setLoading(false)
    }
  }
  return (
    <EditorDialog
      className="editor-dialog-fit payment-editor"
      size="wide"
      title={creating ? '新增支付渠道' : '编辑支付渠道 · ' + source.name}
      description=""
      dirty={dirty}
      busy={busy}
      blocked={
        operation.reviewRequired || !!switchFailure || (creating && (!method || !!schemaError))
      }
      onClose={onClose}
      onSave={save}
      reloadNeeded={operation.reviewRequired}
      onReload={reload}
      saveLabel={creating ? '创建渠道' : '保存更改'}
    >
      <Tabs defaultValue="basic">
        <TabsList className="editor-section-tabs">
          <TabsTrigger value="basic">渠道信息</TabsTrigger>
          <TabsTrigger value="config">{method ? method + ' 配置' : '网关配置'}</TabsTrigger>
        </TabsList>
        <TabsContent value="basic">
          {switchFailure && (
            <div className="mb-4 space-y-2">
              <p className="text-sm font-medium">未能切换到 {switchFailure.method}</p>
              <ErrorBox
                error={switchFailure.error}
                retry={() => void changeMethod(switchFailure.method)}
              />
              {method && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSwitchFailure(null)}
                >
                  保留 {method}
                </Button>
              )}
            </div>
          )}
          <div className="form-grid">
            <Field
              spec={{
                key: 'payment',
                label: '支付网关',
                required: true,
                disabled: busy,
                options: [
                  ['', '请选择网关'],
                  ...[...new Set([...loaded.methods, ...(method ? [method] : [])])].map(
                    (m) => [m, m] as [string, string],
                  ),
                ],
              }}
              value={method}
              onChange={(v) => changeMethod(String(v))}
            />
            {basic.map((f) => (
              <Field
                key={f.key}
                spec={f}
                value={draft[f.key]}
                onChange={(v) => {
                  setDraft({ ...draft, [f.key]: v })
                  operation.clearVerified()
                }}
              />
            ))}
          </div>
        </TabsContent>
        <TabsContent value="config">
          {schemaError != null && (
            <ErrorBox error={schemaError} retry={method ? () => void retrySchema() : undefined} />
          )}{' '}
          {!method ? (
            <p className="text-sm text-muted-foreground">请先在渠道信息中选择网关。</p>
          ) : (
            <>
              {advanced ? (
                <Field
                  spec={{
                    key: 'rawConfig',
                    label: '网关参数',
                    kind: 'json',
                    jsonShape: 'object',
                  }}
                  value={raw}
                  onChange={(v) => {
                    setRaw(String(v))
                    operation.clearVerified()
                  }}
                />
              ) : (
                <>
                  <DynamicFields
                    key={method}
                    schema={schema}
                    draft={configDraft}
                    editSecrets={true}
                    displaySpec={(spec) => gatewayDisplay(method, spec)}
                    onChange={(key, value) => {
                      setConfigDraft({ ...configDraft, [key]: value })
                      operation.clearVerified()
                    }}
                  />
                </>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
