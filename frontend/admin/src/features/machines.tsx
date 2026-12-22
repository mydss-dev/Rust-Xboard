import * as Popover from '@radix-ui/react-popover'
import { nodeCopy } from '@/domain/business-copy'
import { NodeEditor } from '@/features/node-editor'
import { newNode, updateNodes } from '@/domain/node-operations'
import { isNodeDisabled } from '@/domain/node-runtime'
import { RowActions } from '@/components/row-actions'
import { confirmAction } from '@/components/confirm-action'
import { navigationLabel } from '@/app/navigation'
import { useCallback, useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Plus, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { isRecord, records, type RecordData } from '@/api/client'
import { Switch } from '@/components/ui/switch'
import {
  machines,
  saveMachine,
  machineCredentials,
  resetMachineToken,
  machineNodes,
  machineHistory,
  machineHeartbeatOnline,
  changeMachineNodes,
  removeMachine,
  machineToken,
  machineVersion,
  machineCanUpgrade,
  machineUpgrade,
  machineUpgradeInProgress,
  compareMachineVersions,
  latestMachineRelease,
  requestMachineUpgrade,
} from '@/domain/machine'
import { canonical, ReadbackError, upsertRecord } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
import { fieldsToDraft, parseDraft, type FieldSpec } from '@/domain/forms'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import {
  PageTitle,
  Refresh,
  SearchBox,
  NativeSelect,
  Pager,
  Field,
  Loading,
  ErrorBox,
  Empty,
} from '@/components/common'
import { IdChoices } from '@/components/id-choices'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
} from '@/components/ui/table'
import { date, text, traffic } from '@/domain/format'
const cpuPercent = (v: unknown) =>
  v != null && Number.isFinite(Number(v)) ? Number(v).toFixed(2) + '%' : '—'
function MachineOnlineStatus({
  online,
  name,
  lastSeen,
}: {
  online: boolean | null
  name: unknown
  lastSeen: unknown
}) {
  const label = online === null ? '未获取' : online ? '在线' : '离线'
  const color =
    online === null ? 'bg-muted-foreground/55' : online ? 'bg-emerald-500' : 'bg-rose-500'
  return (
    <Popover.Root>
      <Popover.Trigger
        type="button"
        aria-label={text(name) + '：' + label}
        title={label}
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-full hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span aria-hidden="true" className={'size-2 rounded-full ' + color} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={text(name) + '在线状态'}
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="z-[80] w-60 max-w-[calc(100vw-24px)] rounded-md border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md"
        >
          <p className="font-medium">{label}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {online === null
              ? '暂时无法确认主机心跳状态。'
              : online
                ? '最近 5 分钟内收到主机心跳。'
                : '最近 5 分钟内没有收到主机心跳。'}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">最近心跳：{date(lastSeen)}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
const fields: FieldSpec[] = [
  { key: 'name', label: '主机名称', required: true },
  { key: 'notes', label: '备注', kind: 'textarea' },
]
function MachineFields({
  draft,
  onChange,
}: {
  draft: RecordData
  onChange: (key: string, value: unknown) => void
}) {
  return (
    <div className="grid gap-4">
      {fields.map((f) => (
        <Field key={f.key} spec={f} value={draft[f.key]} onChange={(v) => onChange(f.key, v)} />
      ))}
    </div>
  )
}
function MachineCreateDialog({
  onClose,
  onSaved,
  onRefresh,
}: {
  onClose: () => void
  onSaved: (r: RecordData) => void
  onRefresh: () => Promise<unknown>
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source] = useState<RecordData>({ name: '', notes: null, is_active: true }),
    [draft, setDraft] = useState(() => fieldsToDraft(source, fields))
  return (
    <EditorDialog
      size="compact"
      title="新增主机"
      description=""
      dirty
      busy={operation.busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      saveLabel="创建主机"
      onSave={() =>
        operation.run(
          () => saveMachine(api, source, parseDraft(draft, fields)),
          (saved) => {
            onSaved(saved)
            onClose()
            toast.success('已保存主机')
          },
        )
      }
      reloadNeeded={operation.reviewRequired}
      onReload={async () => {
        try {
          await onRefresh()
          onClose()
        } catch (e) {
          toast.error(e instanceof Error ? e.message : '读取失败')
        }
      }}
    >
      <MachineFields
        draft={draft}
        onChange={(key, value) => setDraft({ ...draft, [key]: value })}
      />
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
function CpuChart({ rows }: { rows: RecordData[] }) {
  const points = rows.filter(
      (r) =>
        r.recorded_at != null &&
        Number.isFinite(Number(r.recorded_at)) &&
        r.cpu != null &&
        Number.isFinite(Number(r.cpu)),
    ),
    first = Number(points[0]?.recorded_at),
    last = Number(points.at(-1)?.recorded_at),
    span = last - first || 1
  return (
    <div className="rounded-lg border p-4">
      <p className="mb-3 text-sm font-medium">CPU 使用率 · 0–100%</p>
      {points.length ? (
        <>
          <svg
            viewBox="0 0 600 120"
            role="img"
            aria-label={'CPU 历史，' + points.length + ' 个真实采样点'}
            className="h-32 w-full"
          >
            <path d="M 0 110 H 600 M 0 10 H 600" fill="none" stroke="currentColor" opacity=".12" />
            {points.length === 1 ? (
              <circle
                cx="0"
                cy={110 - Math.min(100, Math.max(0, Number(points[0].cpu)))}
                r="3"
                fill="currentColor"
              />
            ) : (
              <polyline
                points={points
                  .map(
                    (p) =>
                      `${((Number(p.recorded_at) - first) / span) * 600},${110 - Math.min(100, Math.max(0, Number(p.cpu)))}`,
                  )
                  .join(' ')}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              />
            )}
          </svg>
          <div className="flex justify-between gap-3 text-xs text-muted-foreground">
            <span>{date(first)}</span>
            <span>{date(last)}</span>
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">暂无负载采样；主机上报后显示。</p>
      )}
    </div>
  )
}
function MachineDetail({
  record,
  onClose,
  onChanged,
}: {
  record: RecordData
  onClose: () => void
  onChanged: (r: RecordData) => void
}) {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [draft, setDraft] = useState(() => fieldsToDraft(record, fields)),
    [hours, setHours] = useState('1'),
    [activeTab, setActiveTab] = useState('profile'),
    [addingNode, setAddingNode] = useState<{ node: RecordData; nodes: RecordData[] } | null>(null),
    [reloading, setReloading] = useState(false),
    [selection, setSelection] = useState<unknown[]>([]),
    [linking, setLinking] = useState(false)
  const nodes = useQuery({
      queryKey: ['machine-nodes', source.id],
      queryFn: () => machineNodes(api, source.id),
      staleTime: 0,
    }),
    history = useQuery({
      queryKey: ['machine-history', source.id, hours],
      queryFn: () => machineHistory(api, source.id, Number(hours)),
      staleTime: 0,
    }),
    all = useQuery({
      queryKey: ['nodes'],
      queryFn: () => api.list('server/manage/getNodes'),
      enabled: linking,
    })
  async function reload() {
    setReloading(true)
    setSelection([])
    try {
      const rows = await machines(api),
        r = rows.find((m) => m.id === source.id)
      if (!r) {
        cache.setQueryData(['resource', 'machines'], rows)
        cache.setQueryData(['nodes'], await api.list('server/manage/getNodes'))
        onClose()
        toast.success('主机列表已确认该记录不存在，请核对节点列表')
        return
      }
      setSource(r)
      setDraft(fieldsToDraft(r, fields))
      onChanged(r)
      const [n, h] = await Promise.all([nodes.refetch(), history.refetch()])
      if (n.error) throw n.error
      if (h.error) throw h.error
      operation.reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '读取失败')
    } finally {
      setReloading(false)
    }
  }
  async function afterNodes(rows: RecordData[]) {
    cache.setQueryData(['nodes'], rows)
    setSelection([])
    await nodes.refetch()
    const r = (await machines(api)).find((m) => m.id === source.id)
    if (r) {
      setSource(r)
      onChanged(r)
    }
  }
  const selected = (all.data ?? []).filter((n) =>
      selection.some((id) => String(id) === String(n.id)),
    ),
    busy = operation.busy || reloading,
    blocked = busy || operation.reviewRequired
  async function attach() {
    if (!selected.length || all.isFetching || all.error) return
    operation.run(() => changeMachineNodes(api, source, selected), afterNodes)
  }
  async function addNode() {
    setReloading(true)
    try {
      const rows = await api.list('server/manage/getNodes')
      setAddingNode({ node: { ...newNode(), machine_id: source.id }, nodes: rows })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '无法读取节点')
    } finally {
      setReloading(false)
    }
  }
  async function editNode(row: RecordData) {
    setReloading(true)
    try {
      const rows = await api.list('server/manage/getNodes'),
        node = rows.find((n) => Number(n.id) === Number(row.id))
      if (!node) throw Error('节点已不存在，请重新读取')
      setAddingNode({ node, nodes: rows })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '无法读取节点')
    } finally {
      setReloading(false)
    }
  }
  async function detach(n: RecordData) {
    if (
      await confirmAction({
        title: '解除节点关联？',
        description:
          '解除节点「' + n.name + '」与此主机的关联？节点配置保留，原主机进程可能停止加载它。',
        confirmLabel: '解除节点关联',
        destructive: false,
      })
    )
      operation.run(
        () => changeMachineNodes(api, source, [{ ...n, machine_id: source.id }], true),
        afterNodes,
      )
  }
  const dirty = canonical(draft) !== canonical(fieldsToDraft(source, fields))
  if (addingNode)
    return (
      <NodeEditor
        node={addingNode.node}
        nodes={addingNode.nodes}
        onClose={() => {
          setAddingNode(null)
          void nodes.refetch()
        }}
        onSaved={(saved) => {
          cache.setQueryData<RecordData[]>(['nodes'], (old) => upsertRecord(old, saved))
          setAddingNode(null)
          void api
            .list('server/manage/getNodes')
            .then(afterNodes)
            .catch((error) =>
              toast.error(error instanceof Error ? error.message : '关联节点刷新失败'),
            )
        }}
      />
    )
  return (
    <EditorDialog
      size="wide"
      className="editor-dialog-fit"
      title={'编辑主机 · ' + source.name}
      description={
        'ID ' +
        text(source.id) +
        ' · 最近心跳 ' +
        date(source.last_seen_at) +
        ' · ' +
        (source.is_active ? '已开启' : '已关闭')
      }
      dirty={dirty}
      confirmDiscard
      busy={busy}
      blocked={blocked}
      onClose={onClose}
      backLabel="关闭"
      onSave={
        activeTab === 'profile'
          ? () =>
              operation.run(
                () => saveMachine(api, source, parseDraft(draft, fields)),
                (saved) => {
                  setSource(saved)
                  setDraft(fieldsToDraft(saved, fields))
                  onChanged(saved)
                  toast.success('已保存主机')
                },
              )
          : undefined
      }
      reloadNeeded={
        operation.reviewRequired || !!nodes.error || !!history.error || (linking && !!all.error)
      }
      onReload={reload}
    >
      <Tabs className="gap-4" value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="editor-section-tabs">
          <TabsTrigger value="profile">基本信息</TabsTrigger>
          <TabsTrigger value="nodes">关联节点</TabsTrigger>
          <TabsTrigger value="history">负载历史</TabsTrigger>
        </TabsList>
        <TabsContent value="profile">
          <MachineFields
            draft={draft}
            onChange={(key, value) => {
              setDraft({ ...draft, [key]: value })
              operation.clearVerified()
            }}
          />
        </TabsContent>
        <TabsContent value="nodes">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Button type="button" disabled={blocked} onClick={addNode}>
              新增节点
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={blocked}
              aria-expanded={linking}
              onClick={() => {
                setLinking(!linking)
                setSelection([])
              }}
            >
              {linking ? '收起节点选择' : '关联节点'}
            </Button>
          </div>
          {nodes.isPending ? (
            <Loading />
          ) : nodes.error ? (
            <ErrorBox error={nodes.error} retry={() => void nodes.refetch()} />
          ) : (
            <>
              {!(nodes.data ?? []).length ? (
                <p className="rounded-md border border-dashed px-4 py-5 text-center text-sm text-muted-foreground">
                  暂无关联节点
                </p>
              ) : (
                <Table columns={['text', 'text', 'text', 'text', 'status', 'actions']}>
                  <TableHeader>
                    <TableRow>
                      {['ID', '节点', '协议', '端口', '节点状态', '操作'].map((t) => (
                        <TableHead key={t}>{t}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {nodes.data!.map((n) => (
                      <TableRow key={String(n.id)}>
                        <TableCell className="w-20 text-muted-foreground">{text(n.id)}</TableCell>
                        <TableCell>{text(n.name)}</TableCell>
                        <TableCell>{text(n.type)}</TableCell>
                        <TableCell>{text(n.port)}</TableCell>
                        <TableCell>{n.enabled ? '已启用' : '已停用'}</TableCell>
                        <TableCell className="row-actions-cell">
                          <RowActions
                            label={'节点 ' + n.name + ' 更多操作'}
                            actions={[
                              { label: '编辑信息', run: () => editNode(n), disabled: blocked },
                              ...(isNodeDisabled(n) ? [{
                                label: nodeCopy.allowExecution,
                                run: () =>
                                  operation.run(
                                    () => updateNodes(api, [n], { enabled: true }),
                                    afterNodes,
                                  ),
                                disabled: blocked,
                              }] : []),
                              { label: '解除关联', run: () => detach(n), disabled: blocked },
                            ]}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </>
          )}
          {linking && (
            <div className="mt-5 space-y-4">
              {all.isPending ? (
                <Loading />
              ) : all.error ? (
                <ErrorBox error={all.error} retry={() => void all.refetch()} />
              ) : (
                <IdChoices
                  label="选择要关联的节点"
                  value={selection}
                  rows={(all.data ?? [])
                    .filter((n) => Number(n.machine_id) !== Number(source.id))
                    .map((n) => ({
                      ...n,
                      name:
                        String(n.name) +
                        (n.machine_id != null ? ' · 当前主机 #' + n.machine_id : ' · 未关联主机'),
                    }))}
                  onChange={setSelection}
                />
              )}
              <Button
                type="button"
                disabled={blocked || all.isFetching || !!all.error || !selected.length}
                onClick={attach}
              >
                关联所选节点
              </Button>
            </div>
          )}
        </TabsContent>
        <TabsContent value="history">
          <NativeSelect
            label="负载时间范围"
            value={hours}
            onChange={setHours}
            options={[
              ['1', '最近 1 小时'],
              ['6', '最近 6 小时'],
              ['12', '最近 12 小时'],
              ['24', '最近 24 小时'],
            ]}
          />
          {history.isPending ? (
            <Loading />
          ) : history.error ? (
            <ErrorBox error={history.error} retry={() => void history.refetch()} />
          ) : (
            <div className="mt-5 space-y-5">
              <CpuChart rows={history.data ?? []} />
              {!!history.data?.length && (
                <Table columns={['text', 'metric', 'metric', 'metric', 'metric']}>
                  <TableHeader>
                    <TableRow>
                      {['采样时间', 'CPU', '内存已用 / 总量', '磁盘已用 / 总量', '入站 / 出站'].map(
                        (t) => (
                          <TableHead key={t}>{t}</TableHead>
                        ),
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {history.data
                      .slice(-60)
                      .reverse()
                      .map((r, i) => (
                        <TableRow key={String(r.recorded_at) + '-' + i}>
                          <TableCell>{date(r.recorded_at)}</TableCell>
                          <TableCell>{cpuPercent(r.cpu)}</TableCell>
                          <TableCell>
                            {traffic(r.mem_used)} / {traffic(r.mem_total)}
                          </TableCell>
                          <TableCell>
                            {traffic(r.disk_used)} / {traffic(r.disk_total)}
                          </TableCell>
                          <TableCell>
                            {r.net_in_speed == null ? '—' : traffic(r.net_in_speed) + '/s'} /{' '}
                            {r.net_out_speed == null ? '—' : traffic(r.net_out_speed) + '/s'}
                          </TableCell>
                        </TableRow>
                      ))}
                  </TableBody>
                </Table>
              )}
              <p className="text-xs text-muted-foreground">
                最多读取 1440 点；表格显示最新 60 点。数据来自主机上报，离线不等于没有历史。
              </p>
            </div>
          )}
        </TabsContent>
      </Tabs>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
function MachineCredentialsDialog({
  record,
  onClose,
}: {
  record: RecordData
  onClose: () => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [secret, setSecret] = useState<{
      token: string
      command: string
    } | null>(null),
    [loadingSecret, setLoadingSecret] = useState(false),
    [resetPending, setResetPending] = useState(false),
    [reloading, setReloading] = useState(false),
    [secretError, setSecretError] = useState<unknown>(null)
  const readSecret = useCallback(async () => {
    setLoadingSecret(true)
    setSecretError(null)
    setSecret(null)
    try {
      setSecret(await machineCredentials(api, source.id))
    } catch (error) {
      setSecretError(error)
    } finally {
      setLoadingSecret(false)
    }
  }, [api, source.id])
  useEffect(() => {
    void readSecret()
  }, [readSecret])

  const busy = operation.busy || loadingSecret || reloading,
    blocked = busy || operation.reviewRequired || resetPending

  async function reload() {
    setReloading(true)
    try {
      const fresh = (await machines(api)).find((row) => row.id === source.id)
      if (!fresh) throw Error('主机已不存在')
      await machineToken(api, fresh.id)
      setSource(fresh)
      setResetPending(false)
      operation.reset()
      await readSecret()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '读取失败')
    } finally {
      setReloading(false)
    }
  }
  async function resetToken() {
    if (
      !(await confirmAction({
        title: '重置主机令牌？',
        description: '旧令牌将失效，请更新此主机的进程配置。',
        confirmLabel: '重置主机令牌',
        destructive: true,
      }))
    )
      return
    setSecret(null)
    setResetPending(true)
    operation.run(
      () => resetMachineToken(api, source),
      () => {
        setResetPending(false)
        toast.success('已重置令牌，请更新主机配置')
        void readSecret()
      },
    )
  }
  async function copySecret(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      toast.success('已复制')
    } catch {
      toast.error('复制失败，请手动选择复制')
    }
  }
  return (
    <EditorDialog
      size="wide"
      className="editor-dialog-fit"
      title={'令牌与安装 · ' + source.name}
      description={'ID ' + text(source.id)}
      dirty={false}
      busy={busy}
      blocked={blocked}
      onClose={onClose}
      reloadNeeded={resetPending || operation.reviewRequired}
      onReload={reload}
    >
      {loadingSecret ? (
        <Loading />
      ) : secretError ? (
        <ErrorBox error={secretError} retry={() => void readSecret()} />
      ) : (
        secret && (
          <div className="space-y-5">
            <div className="field">
              <span>主机令牌</span>
              <div className="flex min-w-0 items-start gap-2">
                <Button
                  type="button"
                  variant="outline"
                  aria-label="复制主机令牌"
                  title="点击复制主机令牌"
                  disabled={blocked}
                  onClick={() => copySecret(secret.token)}
                  className="group h-auto min-h-10 min-w-0 flex-1 justify-between gap-3 bg-muted/30 px-3 py-2 text-left hover:bg-muted max-sm:min-h-11"
                >
                  <code className="min-w-0 whitespace-normal break-all font-mono text-xs font-normal leading-5">
                    {secret.token}
                  </code>
                  <Copy
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground group-hover:text-foreground"
                  />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  aria-label="重置主机令牌"
                  disabled={blocked}
                  onClick={resetToken}
                  className="h-10 shrink-0 max-sm:min-h-11"
                >
                  <RotateCcw aria-hidden="true" className="size-3.5" />
                  重置
                </Button>
              </div>
            </div>
            <label className="field">
              安装命令
              <textarea
                aria-label="安装命令"
                className="text-area min-h-36 font-mono text-xs"
                value={secret.command}
                readOnly
              />
            </label>
            <Button type="button" variant="outline" onClick={() => copySecret(secret.command)}>
              复制安装命令
            </Button>
          </div>
        )
      )}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
function LinkedNodes({ row }: { row: RecordData }) {
  if (row.linked_nodes === undefined) {
    return <span className="text-muted-foreground">{text(row.servers_count)}</span>
  }
  if (!Array.isArray(row.linked_nodes) || !row.linked_nodes.every(isRecord)) {
    return <span className="text-muted-foreground">无法读取</span>
  }
  const nodes = row.linked_nodes
  if (!nodes.length) return <span className="text-muted-foreground">—</span>
  const first = text(nodes[0].name)
  if (nodes.length === 1) {
    return (
      <Badge variant="secondary" className="max-w-44 rounded-full" title={first}>
        <span className="min-w-0 truncate">{first}</span>
      </Badge>
    )
  }
  return (
    <Popover.Root>
      <Badge asChild variant="secondary" className="max-w-44 rounded-full hover:bg-accent">
        <Popover.Trigger
          type="button"
          aria-label={text(row.name) + '的关联节点，共 ' + nodes.length + ' 个'}
          className="min-h-(--control-height) cursor-pointer"
        >
          <span className="min-w-0 truncate">{first}</span>
          <span className="shrink-0 tabular-nums">+{nodes.length - 1}</span>
        </Popover.Trigger>
      </Badge>
      <Popover.Portal>
        <Popover.Content
          aria-label={text(row.name) + '的关联节点'}
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="z-[80] max-h-[min(16rem,var(--radix-popover-content-available-height))] w-60 max-w-[calc(100vw-24px)] overflow-y-auto rounded-md border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md"
        >
          <ul className="space-y-1">
            {nodes.map((node) => (
              <li key={text(node.id)} className="break-words">
                {text(node.name)}
              </li>
            ))}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

const upgradeLabels = {
  pending: '等待升级',
  running: '升级中',
  failed: '升级失败',
} as const

function MachineVersion({
  row,
  online,
  latest,
  disabled,
  onUpgrade,
}: {
  row: RecordData
  online: boolean | null
  latest: string | null
  disabled: boolean
  onUpgrade: () => void
}) {
  const version = machineVersion(row.version),
    upgrade = machineUpgrade(row)
  const state = upgrade?.state
  const busy = state === 'pending' || state === 'running'
  const failed = state === 'failed'
  const canUpgrade = latest !== null && machineCanUpgrade(row, online, latest)
  return (
    <div className="flex min-h-(--control-height) min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
      <span className={version ? 'break-all font-mono text-xs' : 'text-muted-foreground'}>
        {version ?? '未上报'}
      </span>
      {busy || failed ? (
        <span
          className={failed ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}
          title={upgrade?.version}
        >
          {upgradeLabels[state]}
        </span>
      ) : compareMachineVersions(version, latest) === 0 ? (
        <span className="text-xs text-muted-foreground">已是最新版</span>
      ) : null}
      {canUpgrade && (
        <Button
          type="button"
          variant="ghost"
          className="px-2 text-xs text-primary"
          aria-label={'升级 ' + text(row.name)}
          title={'升级到 ' + latest}
          disabled={disabled}
          onClick={onUpgrade}
        >
          升级
        </Button>
      )}
    </div>
  )
}

export function Machines() {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation(),
    [search, setSearch] = useState(''),
    [page, setPage] = useState(1),
    [size, setSize] = useState(20),
    [creating, setCreating] = useState(false),
    [detail, setDetail] = useState<RecordData | null>(null),
    [credentials, setCredentials] = useState<RecordData | null>(null),
    [opening, setOpening] = useState(false)
  useUnsaved(false, operation.busy)
  const release = useQuery({
    queryKey: ['resource', 'machine-latest-release'],
    queryFn: ({ signal }) => latestMachineRelease(api, signal),
    staleTime: 60_000,
    refetchOnMount: 'always',
    retry: 1,
  })
  const latest = release.isError ? null : (release.data ?? null)
  const [serverNow, setServerNow] = useState(Number.NaN)
  const q = useQuery({
      queryKey: ['resource', 'machines'],
      queryFn: async ({ signal }) => {
        let serverNow = Number.NaN
        const rows = records(
          await api.admin('server/machine/fetch', undefined, {
            signal,
            onResponseHeaders: (headers) => {
              serverNow = Date.parse(headers.get('date') ?? '')
            },
          }),
        )
        setServerNow(serverNow)
        return rows
      },
      refetchOnMount: 'always',
      refetchInterval: (query) => (query.state.data?.some(machineUpgradeInProgress) ? 5000 : false),
    }),
    rows = (q.data ?? []).filter((r) =>
      `${r.name} ${r.id} ${r.notes ?? ''}`.toLowerCase().includes(search.toLowerCase()),
    ),
    current = Math.min(page, Math.max(1, Math.ceil(rows.length / size)))
  const accept = (saved: RecordData) =>
    cache.setQueryData<RecordData[]>(['resource', 'machines'], (old) => upsertRecord(old, saved))
  const onlineStatus = (row: RecordData) =>
    q.isRefetchError ? null : machineHeartbeatOnline(row.last_seen_at, serverNow)

  async function upgrade(row: RecordData) {
    if (!latest || !machineCanUpgrade(row, onlineStatus(row), latest)) return
    const target = latest,
      previous = machineUpgrade(row)?.id
    if (
      !(await confirmAction({
        title: '升级到最新版？',
        description:
          '「' +
          row.name +
          '」：' +
          machineVersion(row.version) +
          ' → ' +
          target +
          '\n节点服务将短暂重启，现有连接可能中断。',
        confirmLabel: '确认升级',
      }))
    )
      return
    await operation.run(
      () =>
        verifiedMutation({
          write: () => requestMachineUpgrade(api, row.id, target),
          read: async () =>
            (await q.refetch({ throwOnError: true })).data?.find((item) => item.id === row.id),
          verify: (fresh) => {
            const job = fresh && machineUpgrade(fresh)
            if (!job || job.id === previous || job.version !== target)
              throw new ReadbackError(['未能核对主机的升级任务，请重新查询'])
          },
        }),
      (fresh) => {
        if (!fresh) return
        const status = machineUpgrade(fresh)?.state
        if (status === 'failed') toast.error('主机升级失败')
        else toast.success(status === 'succeeded' ? '主机升级成功' : '已提交升级任务')
      },
    )
  }

  async function open(row: RecordData) {
    setOpening(true)
    try {
      const all = await machines(api),
        fresh = all.find((m) => m.id === row.id)
      if (!fresh) throw Error('主机已不存在')
      cache.setQueryData(['resource', 'machines'], all)
      setDetail(fresh)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '读取失败')
    } finally {
      setOpening(false)
    }
  }
  async function changeAccess(row: RecordData, active: boolean) {
    const label = active ? '启用主机' : '停用主机'
    if (
      !(await confirmAction({
        title: label + '？',
        description: active
          ? '允许「' + row.name + '」重新接入后台。'
          : '将拒绝「' +
            row.name +
            '」重新接入面板。关联节点的配置同步和上报可能中断，用户连接可能受影响。不会关闭服务器，已有连接不一定立即断开。',
        confirmLabel: label,
        destructive: !active,
      }))
    )
      return
    await operation.run(
      () => saveMachine(api, row, { is_active: active }),
      (saved) => {
        accept(saved)
        toast.success(active ? '主机已启用' : '主机已停用')
      },
    )
  }
  async function drop(row: RecordData) {
    setOpening(true)
    try {
      const fresh = (await machines(api)).find((machine) => machine.id === row.id)
      if (!fresh) throw Error('主机已不存在')
      const linked = await machineNodes(api, fresh.id)
      if (
        !(await confirmAction({
          title: '删除主机？',
          description:
            '将删除「' +
            fresh.name +
            '」并解除 ' +
            linked.length +
            ' 个节点关联。节点配置保留，删除无法恢复。',
          confirmLabel: '删除主机',
          destructive: true,
        }))
      )
        return
      await operation.run(
        () =>
          removeMachine(
            api,
            fresh,
            linked.map((node) => node.id),
          ),
        (result) => {
          cache.setQueryData(['resource', 'machines'], result.machines)
          cache.setQueryData(['nodes'], result.nodes)
          toast.success('已删除主机')
        },
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '读取失败')
    } finally {
      setOpening(false)
    }
  }
  return (
    <>
      <PageTitle
        title={navigationLabel('/machines')}
        description=""
        actions={
          <>
            <Refresh
              errors={[q.error]}
              busy={q.isFetching || opening || operation.busy}
              onClick={async () => {
                const result = await q.refetch()
                if (!result.error) operation.reset()
              }}
            />
            <Button
              disabled={opening || operation.busy || operation.reviewRequired}
              onClick={() => setCreating(true)}
            >
              <Plus size={16} />
              新增主机
            </Button>
          </>
        }
      />
      <OperationFeedback operation={operation} />
      <section className="data-panel">
        <div className="toolbar">
          <SearchBox
            value={search}
            onChange={(v) => {
              setSearch(v)
              setPage(1)
            }}
            placeholder="搜索主机名称、备注或 ID"
          />
        </div>
        {q.isPending ? (
          <Loading />
        ) : q.isLoadingError ? (
          <ErrorBox error={q.error} />
        ) : !rows.length ? (
          <Empty filtered={!!search} />
        ) : (
          <Table
            columns={[
              'text',
              'status',
              'text',
              'text',
              'text',
              'metric',
              'text',
              'text',
              'text',
              'actions',
            ]}
          >
            <TableHeader>
              <TableRow>
                {[
                  'ID',
                  '是否启用',
                  '主机',
                  '运行版本',
                  '关联节点',
                  '负载摘要',
                  '最近心跳',
                  '上报时间',
                  '备注',
                  '操作',
                ].map((t) => (
                  <TableHead key={t}>
                    {t === '主机' ? (
                      <span className="flex items-center gap-0.5">
                        <span aria-hidden="true" className="w-6 shrink-0" />
                        <span>{t}</span>
                      </span>
                    ) : (
                      t
                    )}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice((current - 1) * size, current * size).map((r) => (
                <TableRow key={String(r.id)}>
                  <TableCell className="w-20 text-muted-foreground">{text(r.id)}</TableCell>
                  <TableCell>
                    <Switch
                      aria-label={r.name + ' 是否启用'}
                      checked={r.is_active === true}
                      disabled={
                        typeof r.is_active !== 'boolean' ||
                        opening ||
                        operation.busy ||
                        operation.reviewRequired
                      }
                      onCheckedChange={(active) => void changeAccess(r, active)}
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-0.5">
                      <MachineOnlineStatus
                        name={r.name}
                        lastSeen={r.last_seen_at}
                        online={onlineStatus(r)}
                      />
                      <strong className="font-medium">{text(r.name)}</strong>
                    </div>
                  </TableCell>
                  <TableCell>
                    <MachineVersion
                      row={r}
                      online={onlineStatus(r)}
                      latest={latest}
                      disabled={opening || operation.busy || operation.reviewRequired}
                      onUpgrade={() => void upgrade(r)}
                    />
                  </TableCell>
                  <TableCell>
                    <LinkedNodes row={r} />
                  </TableCell>
                  <TableCell>
                    {isRecord(r.load_status) && r.load_status.cpu != null
                      ? 'CPU ' + cpuPercent(r.load_status.cpu)
                      : '尚无上报'}
                  </TableCell>
                  <TableCell>{date(r.last_seen_at)}</TableCell>
                  <TableCell>
                    {isRecord(r.load_status) ? date(r.load_status.updated_at) : '—'}
                  </TableCell>
                  <TableCell className="max-w-56 whitespace-normal">{text(r.notes)}</TableCell>
                  <TableCell className="row-actions-cell">
                    <RowActions
                      label={'主机 ' + r.name + ' 更多操作'}
                      disabled={opening || operation.busy || operation.reviewRequired}
                      actions={[
                        {
                          label: '编辑信息',
                          run: () => open(r),
                          disabled: opening || operation.busy || operation.reviewRequired,
                        },
                        { label: '令牌与安装', run: () => setCredentials(r) },
                        { label: '删除主机', run: () => drop(r) },
                      ]}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {!q.isLoadingError && (
          <Pager
            page={current}
            size={size}
            total={rows.length}
            onPage={setPage}
            onSize={(v) => {
              setSize(v)
              setPage(1)
            }}
          />
        )}
      </section>
      {creating && (
        <MachineCreateDialog
          onClose={() => setCreating(false)}
          onSaved={(r) => {
            accept(r)
          }}
          onRefresh={async () => {
            const r = await q.refetch()
            if (r.error) throw r.error
          }}
        />
      )}
      {credentials && (
        <MachineCredentialsDialog record={credentials} onClose={() => setCredentials(null)} />
      )}
      {detail && (
        <MachineDetail
          record={detail}
          onClose={() => setDetail(null)}
          onChanged={(r) => {
            accept(r)
          }}
        />
      )}
    </>
  )
}
