import { confirmAction } from '@/components/confirm-action'
import {
  settingsSections,
  settingVisible,
  settingsGroupChanges,
  settingsPairedSwitches,
  effectiveSettingValue,
} from '@/domain/settings-layout'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import {
  configGroups as names,
  configField,
  configValue,
  configDraftEqual,
  configKnown,
} from '@/domain/config-fields'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { Link } from '@tanstack/react-router'
import { isRecord, type RecordData } from '@/api/client'
import { saveConfig } from '@/domain/config'
import {
  revealServerToken,
  rotateServerToken,
  setNodeAuthRequireMachineToken,
} from '@/domain/node-auth-settings'
import { Input } from '@/components/ui/input'
import { Copy, Eye, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { PageTitle, ErrorBox, Loading, Refresh, Field } from '@/components/common'
import { MailTestDialog } from '@/features/mail-test'
import { TelegramWebhookDialog } from '@/features/telegram-webhook'
import { FormActions } from '@/components/form-actions'
import { useQuery } from '@tanstack/react-query'
import { RedisCacheSettings } from '@/features/redis-cache'

const examples: Record<string, string> = {
  logo: 'https://example.com/logo.svg',
  tos_url: 'https://example.com/terms',
  frontend_background_url: 'https://example.com/background.webp',
  telegram_discuss_link: 'https://t.me/example',
  windows_download_url: 'https://example.com/download/windows.exe',
  macos_download_url: 'https://example.com/download/macos.dmg',
  android_download_url: 'https://example.com/download/android.apk',
  app_url: 'https://example.com',
  subscribe_url: 'https://subscribe.example.com',
  email_host: 'smtp.example.com',
  email_from_address: 'notify@example.com',
  server_ws_url: 'wss://nodes.example.com',
}

function SettingsForm({
  data,
  onDirtyChange,
  onBusyChange,
  onErrorChange,
}: {
  data: RecordData
  onDirtyChange: (dirty: boolean) => void
  onBusyChange: (busy: boolean) => void
  onErrorChange: (error: unknown) => void
}) {
  const { api, acceptSecurePath } = useSession()
  const [source, setSource] = useState(data)
  const [activeGroup, setActiveGroup] = useState(
    data.site
      ? 'site'
      : Object.entries(data).find(
          ([key, value]) => key !== 'subscribe_template' && isRecord(value),
        )?.[0],
  )
  const [changes, setChanges] = useState<RecordData>({})
  const [testing, setTesting] = useState(false),
    [registeringTelegram, setRegisteringTelegram] = useState(false),
    [testBusy, setTestBusy] = useState(false)
  const operation = useOperation(),
    busy = operation.busy || testBusy
  const [nodeAction, setNodeAction] = useState<'reveal' | 'rotate' | 'require' | null>(null)
  const [revealedToken, setRevealedToken] = useState<string | null | undefined>(undefined)
  const [nodePassword, setNodePassword] = useState('')
  const [nodeRequire, setNodeRequire] = useState(false)
  const groups = Object.entries(source).filter(
    (entry): entry is [string, RecordData] =>
      entry[0] !== 'subscribe_template' && isRecord(entry[1]),
  )
  if (groups[0]?.[0] !== 'site') {
    const index = groups.findIndex(([key]) => key === 'site')
    if (index > 0) groups.unshift(...groups.splice(index, 1))
  }
  const trialPlans = useQuery({
    queryKey: ['resource', 'plans'],
    queryFn: ({ signal }) => api.list('plan/fetch', signal),
    enabled: groups.some(([, values]) => Object.hasOwn(values, 'try_out_plan_id')),
  })
  useEffect(() => {
    onErrorChange(operation.error)
    return () => onErrorChange(null)
  }, [operation.error, onErrorChange])
  const dirty = Object.keys(changes).length > 0
  const activeValues = groups.find(([group]) => group === activeGroup)?.[1] ?? {}
  const groupChanges = settingsGroupChanges(activeValues, changes)
  const currentChanges = Object.fromEntries(
    Object.entries(groupChanges).filter(([key]) => settingVisible(key, activeValues, changes)),
  )
  const savableCount = Object.keys(currentChanges).length
  const hiddenCount = Object.keys(groupChanges).length - savableCount
  const currentDirty = savableCount > 0
  const trialBlocked =
    Object.hasOwn(currentChanges, 'try_out_plan_id') && (trialPlans.isPending || !!trialPlans.error)
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const list = tabs.current
    const active = list?.querySelector<HTMLElement>('[role="tab"][data-state="active"]')
    if (!list || !active || list.scrollWidth <= list.clientWidth) return
    // Move only the category strip, preserving page scroll and the active draft.
    list.scrollTo({
      left: active.offsetLeft - list.offsetLeft - (list.clientWidth - active.offsetWidth) / 2,
    })
  }, [activeGroup])
  useEffect(() => {
    onDirtyChange(dirty)
    return () => onDirtyChange(false)
  }, [dirty, onDirtyChange])
  useUnsaved(dirty && !testing && !registeringTelegram, operation.busy)
  useEffect(() => {
    onBusyChange(busy)
    return () => onBusyChange(false)
  }, [busy, onBusyChange])
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!currentDirty || busy || operation.reviewRequired || trialBlocked) return
    if (
      Object.hasOwn(currentChanges, 'server_token') &&
      !(await confirmAction({
        title: '修改节点通信密钥？',
        description: '原密钥将立即失效，未使用独立机器令牌的节点必须更新密钥。',
        confirmLabel: '确认修改',
        destructive: true,
      }))
    )
      return
    await operation.run(
      () => saveConfig(api, source, currentChanges),
      (saved) => {
        setSource(saved)
        if (typeof currentChanges.secure_path === 'string')
          acceptSecurePath(currentChanges.secure_path)
        setChanges((previous) =>
          Object.fromEntries(
            Object.entries(previous).filter(([key]) => !Object.hasOwn(currentChanges, key)),
          ),
        )
        toast.success('已保存' + (names[activeGroup ?? ''] ?? '设置'))
      },
    )
  }
  function openNodeAction(action: 'reveal' | 'rotate' | 'require', enabled = false) {
    if (busy || operation.reviewRequired) return
    operation.reset()
    setRevealedToken(undefined)
    setNodePassword('')
    setNodeRequire(enabled)
    setNodeAction(action)
    if (action === 'reveal') void operation.run(() => revealServerToken(api), setRevealedToken)
  }
  function closeNodeAction() {
    setNodeAction(null)
    setRevealedToken(undefined)
    setNodePassword('')
  }
  async function submitNodeAction() {
    if (nodeAction === 'rotate') {
      await operation.run(
        () => rotateServerToken(api, source),
        ({ saved, token }) => {
          setSource(saved)
          setRevealedToken(token)
          setNodeAction('reveal')
          toast.success('已重置节点通信密钥')
        },
      )
    } else if (nodeAction === 'require') {
      await operation.run(
        () => setNodeAuthRequireMachineToken(api, source, nodeRequire, nodePassword),
        (saved) => {
          setSource(saved)
          closeNodeAction()
          toast.success(nodeRequire ? '已启用强制机器令牌认证' : '已关闭强制机器令牌认证')
        },
      )
      setNodePassword('')
    }
  }
  async function copyNodeToken() {
    if (!revealedToken) return
    try {
      await navigator.clipboard.writeText(revealedToken)
      toast.success('已复制')
    } catch {
      toast.error('复制失败，请手动选择复制')
    }
  }
  function fieldFullWidth(key: string, kind: string | undefined, addressPair: boolean) {
    return (
      key === 'server_token' ||
      kind === 'textarea' ||
      kind === 'json' ||
      (key.endsWith('_url') &&
        !key.endsWith('_download_url') &&
        !(addressPair && key === 'app_url')) ||
      key === 'logo'
    )
  }
  function renderField(
    key: string,
    value: unknown,
    fullWidth: boolean,
    pairedSwitch: boolean,
    values: RecordData,
  ) {
    const withoutField = { ...changes }
    delete withoutField[key]
    const baseline =
      key === 'admin_captcha_enable' ? effectiveSettingValue(key, values, withoutField) : value
    const spec = configField(key, value),
      current = Object.hasOwn(changes, key) ? changes[key] : configValue(key, baseline)
    const trial = key === 'try_out_plan_id'
    const trialOptions: [string, string][] = [
      ['0', '关闭试用'],
      ...(trialPlans.data ?? []).map((p) => [String(p.id), String(p.name)] as [string, string]),
    ]
    if (trial && !trialOptions.some(([id]) => id === String(current)))
      trialOptions.push([String(current), '当前套餐 #' + String(current)])
    return (
      <div
        key={key}
        className={
          fullWidth ? 'col-span-full' : pairedSwitch ? 'settings-paired-switch' : undefined
        }
      >
        <Field
          spec={{
            ...spec,
            placeholder: examples[key] ?? spec.placeholder,
            ...(trial ? { label: '试用套餐', options: trialOptions, hint: undefined } : {}),
            disabled:
              (spec.disabled && key !== 'node_auth_require_machine_token') ||
              busy ||
              operation.reviewRequired ||
              (trial && (trialPlans.isPending || !!trialPlans.error)),
          }}
          value={current}
          onChange={(v) => {
            if (key === 'node_auth_require_machine_token') {
              if (typeof v === 'boolean') openNodeAction('require', v)
              return
            }
            const next = { ...changes }
            if (configDraftEqual(key, v, baseline)) delete next[key]
            else next[key] = v
            setChanges(next)
          }}
        />
        {key === 'server_token' && (
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy || operation.reviewRequired || Object.hasOwn(changes, key)}
              onClick={() => openNodeAction('reveal')}
            >
              <Eye aria-hidden="true" className="size-4" /> 查看 / 复制
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy || operation.reviewRequired || Object.hasOwn(changes, key)}
              onClick={() => openNodeAction('rotate')}
            >
              <RotateCcw aria-hidden="true" className="size-4" /> 重置密钥
            </Button>
          </div>
        )}
      </div>
    )
  }
  if (registeringTelegram)
    return (
      <TelegramWebhookDialog
        pendingDraft={dirty}
        onClose={() => setRegisteringTelegram(false)}
        onBusyChange={setTestBusy}
      />
    )
  if (testing)
    return (
      <MailTestDialog
        kind="smtp"
        returnLabel="返回系统设置"
        pendingDraft={dirty}
        onClose={() => setTesting(false)}
        onBusyChange={setTestBusy}
      />
    )
  return (
    <>
      <form onSubmit={save}>
        <Tabs value={activeGroup} onValueChange={setActiveGroup}>
          <TabsList ref={tabs} className="settings-tabs" aria-label="设置分类">
            {groups.map(([key, values]) => {
              const hasDraft = Object.keys(settingsGroupChanges(values, changes)).length > 0
              return (
                <TabsTrigger key={key} value={key}>
                  {names[key] ?? key}
                  {hasDraft && (
                    <>
                      <span className="settings-draft-dot" aria-hidden="true" />
                      <span className="sr-only">（有未保存更改）</span>
                    </>
                  )}
                </TabsTrigger>
              )
            })}
            <TabsTrigger value="redis-cache">缓存</TabsTrigger>
          </TabsList>
          {groups.map(([group, values]) => {
            const entries = Object.entries(values).filter(
              ([key]) =>
                configKnown(key) &&
                settingVisible(key, values, changes) &&
                !['device_limit_mode', 'recaptcha_enable', 'frontend_admin_path'].includes(key),
            )
            const sections = settingsSections(group, entries)
            return (
              <TabsContent key={group} value={group}>
                <div className="settings-panel">
                  {Object.hasOwn(values, 'try_out_plan_id') && trialPlans.error && (
                    <ErrorBox error={trialPlans.error} retry={() => void trialPlans.refetch()} />
                  )}
                  {sections.map(({ title, fields }, index) => {
                    const addressPair =
                      group === 'site' &&
                      fields.some(([key]) => key === 'app_url') &&
                      fields.some(([key]) => key === 'force_https')
                    const grid = fields.map(([key, value]) => {
                      const kind = configField(key, value).kind
                      return {
                        key,
                        value,
                        fullWidth: fieldFullWidth(key, kind, addressPair),
                        toggle: kind === 'boolean',
                      }
                    })
                    const pairedSwitches = settingsPairedSwitches(grid)
                    const action =
                      index === 0 &&
                      (group === 'email' ? (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy || operation.reviewRequired}
                          onClick={() => setTesting(true)}
                        >
                          测试发送
                        </Button>
                      ) : group === 'telegram' ? (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy || operation.reviewRequired}
                          onClick={() => setRegisteringTelegram(true)}
                        >
                          注册 Webhook
                        </Button>
                      ) : group === 'frontend' ? (
                        <Button variant="outline" asChild>
                          <Link to="/themes">管理一体部署主题</Link>
                        </Button>
                      ) : null)
                    return (
                      <section key={title} className="settings-section">
                        <div className="settings-section-heading">
                          <h2 className="text-sm font-semibold">{title}</h2>
                          {action}
                        </div>
                        <div
                          className={
                            addressPair
                              ? 'settings-fields settings-fields-address'
                              : 'settings-fields'
                          }
                        >
                          {grid.map(({ key, value, fullWidth }) =>
                            renderField(key, value, fullWidth, pairedSwitches.has(key), values),
                          )}
                        </div>
                      </section>
                    )
                  })}
                </div>
              </TabsContent>
            )
          })}
          <TabsContent
            value="redis-cache"
            forceMount
            className={activeGroup === 'redis-cache' ? undefined : 'hidden'}
          >
            <RedisCacheSettings formBusy={busy} />
          </TabsContent>
        </Tabs>
        {!nodeAction && <OperationFeedback operation={operation} />}
        {activeGroup !== 'redis-cache' && (
          <div className="sticky-save">
            <FormActions
              auxiliary={
                (currentDirty || hiddenCount > 0) && (
                  <span className="text-sm text-muted-foreground">
                    {currentDirty && `${savableCount} 项未保存`}
                    {hiddenCount > 0 &&
                      `${currentDirty ? '，' : ''}${hiddenCount} 项已收起，不会提交`}
                  </span>
                )
              }
            >
              <Button
                type="button"
                variant="outline"
                disabled={(!currentDirty && !hiddenCount) || busy || operation.reviewRequired}
                onClick={() => {
                  setChanges((previous) =>
                    Object.fromEntries(
                      Object.entries(previous).filter(([key]) => !Object.hasOwn(groupChanges, key)),
                    ),
                  )
                }}
              >
                取消更改
              </Button>
              <Button
                type="submit"
                disabled={!currentDirty || busy || operation.reviewRequired || trialBlocked}
              >
                {busy ? '保存中…' : '保存当前分类'}
              </Button>
            </FormActions>
          </div>
        )}
      </form>
      {nodeAction && (
        <EditorDialog
          title={
            nodeAction === 'require'
              ? '强制机器令牌认证'
              : nodeAction === 'rotate'
                ? '重置节点通信密钥'
                : '节点通信密钥'
          }
          description={
            nodeAction === 'rotate'
              ? '旧密钥立即失效，请更新所有依赖全局密钥的节点。'
              : nodeAction === 'require'
                ? nodeRequire
                  ? '开启后，未绑定机器的节点将立即被拒绝；请确认所有节点已绑定机器。'
                  : '关闭后，将允许未绑定机器的节点使用全局通信密钥。'
                : ''
          }
          size="compact"
          stableLayout
          dirty={nodeAction === 'rotate' || (nodeAction === 'require' && !!nodePassword)}
          busy={operation.busy}
          blocked={operation.reviewRequired}
          onClose={closeNodeAction}
          onSave={nodeAction === 'reveal' ? undefined : () => void submitNodeAction()}
          saveLabel={nodeAction === 'rotate' ? '确认重置' : '确认修改'}
        >
          {nodeAction === 'require' && (
            <label className="field">
              当前管理员密码
              <Input
                type="password"
                autoComplete="current-password"
                value={nodePassword}
                onChange={(e) => setNodePassword(e.target.value)}
              />
            </label>
          )}
          {nodeAction === 'reveal' &&
            (revealedToken === null ? (
              <p>未配置</p>
            ) : revealedToken !== undefined ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => void copyNodeToken()}
                className="h-auto min-h-10 w-full justify-between gap-2 px-3 py-2 text-left"
              >
                <code className="min-w-0 whitespace-normal break-all select-all font-mono text-xs">
                  {revealedToken}
                </code>
                <Copy aria-hidden="true" className="size-4 shrink-0" />
              </Button>
            ) : operation.busy ? (
              <Loading />
            ) : null)}
          <OperationFeedback operation={operation} />
        </EditorDialog>
      )}
    </>
  )
}
export function Settings() {
  const { api } = useSession()
  const [dirty, setDirty] = useState(false)
  const [operationError, setOperationError] = useState<unknown>(null)
  const [saving, setSaving] = useState(false)
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState<RecordData | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<unknown>(null)
  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true)
      setError(null)
      try {
        const result = await api.admin('config/fetch', undefined, { signal })
        if (!isRecord(result)) throw Error('配置格式不匹配')
        if (signal?.aborted) return
        setData(result)
        setRevision((v) => v + 1)
      } catch (e) {
        if (!signal?.aborted) setError(e)
      } finally {
        if (!signal?.aborted) setLoading(false)
      }
    },
    [api],
  )
  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])
  return (
    <>
      <PageTitle
        title="系统设置"
        description=""
        actions={
          operationError ? (
            <Refresh
              manual
              onClick={async () => {
                if (
                  dirty &&
                  !(await confirmAction({
                    title: '重新加载？',
                    description: '重新加载将丢弃未保存的修改，继续？',
                    confirmLabel: '重新加载',
                    destructive: false,
                  }))
                )
                  return
                await load()
              }}
              busy={loading || saving}
            />
          ) : null
        }
      />
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} retry={() => void load()} />
      ) : data !== null ? (
        <SettingsForm
          key={revision}
          data={data}
          onDirtyChange={setDirty}
          onBusyChange={setSaving}
          onErrorChange={setOperationError}
        />
      ) : (
        <ErrorBox error={Error('配置格式不匹配')} />
      )}
    </>
  )
}
