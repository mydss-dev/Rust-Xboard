import { RowActions } from '@/components/row-actions'
import { confirmAction } from '@/components/confirm-action'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { saveResource, removeResource } from '@/domain/resource'
import { removeGroup, sortGroups } from '@/domain/group'
import { fieldsToDraft, parseDraft } from '@/domain/forms'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Plus } from 'lucide-react'

import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { isRecord, type RecordData } from '@/api/client'
import { type ResourceSpec, resourceSpecs } from '@/features/resource-specs'
import { canonical, upsertRecord } from '@/domain/records'
import { text } from '@/domain/format'
import { RouteMatchEditor } from '@/features/route-match'
import { editableRouteActions, eligibleRouteExits, identityExitOptions, isRouteExitDisabled, routePayload } from '@/domain/route-match'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  PageTitle,
  Refresh,
  SearchBox,
  ErrorBox,
  Loading,
  Empty,
  Pager,
  Field,
  NativeSelect,
  ContextHelp,
} from '@/components/common'
function ResourceEditor({
  spec,
  record,
  onClose,
  onSaved,
  onReloadList,
}: {
  spec: ResourceSpec
  record: RecordData
  onClose: () => void
  onSaved: (saved: RecordData) => void
  onReloadList: () => Promise<unknown>
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record)
  const fields = spec.fields ?? [],
    [draft, setDraft] = useState(() => fieldsToDraft(record, fields))
  const routes = spec.path === 'server/route/fetch'
  const identityExit = routes && draft.action === 'proxy_relay'
  const legacyExit = routes && draft.action === 'proxy_node'
  const managedExit = identityExit || legacyExit
  const tagForward = routes && draft.action === 'proxy'
  const actionOptions = editableRouteActions(source)
  const unsupportedAction = routes && !actionOptions.some(([action]) => action === draft.action)
  const exitNodes = useQuery({
    queryKey: identityExit ? ['relay-exits'] : ['nodes'],
    queryFn: ({ signal }) => api.list(identityExit ? 'server/route/relayExits' : 'server/manage/getNodes', signal),
    enabled: managedExit,
  })
  const allRelayNodes = useQuery({
    queryKey: ['nodes'],
    queryFn: ({ signal }) => api.list('server/manage/getNodes', signal),
    enabled: identityExit,
  })
  const exitPending = exitNodes.isPending || (identityExit && allRelayNodes.isPending)
  const exitError = exitNodes.error ?? (identityExit ? allRelayNodes.error : null)
  const availableOptions: [string, string, boolean?][] = identityExit
    ? identityExitOptions(exitNodes.data ?? [], allRelayNodes.data ?? [])
    : eligibleRouteExits(exitNodes.data ?? [])
  const hasSelectableExit = availableOptions.some(([, , unavailable]) => !unavailable)
  const exitOptions: [string, string, boolean?][] = [
    ['', identityExit && !hasSelectableExit ? '暂无可用出口' : '请选择出口节点'],
    ...availableOptions,
  ]
  const currentExitDisabled = identityExit && (allRelayNodes.data ?? []).some(
    (node) => String(node.id) === String(draft.exit_node_id) && isRouteExitDisabled(node),
  )
  if (draft.exit_node_id && !currentExitDisabled && !exitOptions.some(([id]) => id === String(draft.exit_node_id)))
    exitOptions.push([String(draft.exit_node_id), `当前出口 #${draft.exit_node_id}（不可选）`, true])
  const exitAvailable = exitOptions.some(([id, , unavailable]) =>
    id !== '' && id === String(draft.exit_node_id) && !unavailable,
  )
  const needsRelayPort = identityExit && !exitPending && !exitError &&
    availableOptions.some(([, label, unavailable]) => unavailable && label.endsWith('未设置转发端口'))
  const dirty = canonical(draft) !== canonical(fieldsToDraft(source, fields))
  async function save() {
    await operation.run(
      async () => {
        let values = parseDraft(draft, fields)
        if (spec.path === 'server/route/fetch') values = routePayload(values, source)
        if (!spec.save) throw Error('缺少保存接口')
        return saveResource(
          api,
          { path: spec.path, save: spec.save, detail: spec.detail },
          source,
          values,
        )
      },
      (saved) => {
        setSource(saved)
        setDraft(fieldsToDraft(saved, fields))
        onSaved(saved)
        onClose()
        toast.success('已保存')
      },
    )
  }
  async function reload() {
    try {
      if (source.id == null) {
        await onReloadList()
        onClose()
        return
      }
      const rows = await api.list(spec.path)
      let row = rows.find((r) => r.id === source.id)
      if (!row) throw Error('记录已不存在')
      if (spec.detail) {
        const data = await api.admin(spec.detail + '?id=' + source.id)
        if (!isRecord(data)) throw Error('详情格式不匹配')
        row = data
      }
      setSource(row)
      setDraft(fieldsToDraft(row, fields))
      operation.reset()
      onSaved(row)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '重新加载失败')
    }
  }
  function renderField(field: (typeof fields)[number]) {
    return (
      <Field
        key={field.key}
        spec={field}
        value={draft[field.key]}
        onChange={(value) => changeField(field.key, value)}
      />
    )
  }
  function changeField(key: string, value: unknown) {
    setDraft((current) => ({ ...current, [key]: value }))
    operation.clearVerified()
  }
  const routeNameField = fields.find((field) => field.key === 'remarks')
  const dnsField = fields.find((field) => field.key === 'action_value')
  const exitUserField = fields.find((field) => field.key === 'exit_user_id')
  return (
    <EditorDialog
      size={routes ? 'default' : 'compact'}
      animate={!routes}
      title={
        routes
          ? source.id != null
            ? '编辑规则'
            : '新增规则'
          : (source.id != null ? '编辑' : '新增') + ' · ' + spec.title
      }
      description=""
      dirty={dirty || source.id == null}
      busy={operation.busy}
      blocked={
        operation.reviewRequired ||
        unsupportedAction ||
        (managedExit && (!exitAvailable || exitPending || !!exitError))
      }
      onClose={onClose}
      onSave={save}
      saveLabel={
        source.id == null
          ? '创建' + (spec.path.includes('/group/') ? '权限组' : '路由')
          : '保存更改'
      }
      reloadNeeded={operation.reviewRequired || !!operation.error}
      onReload={reload}
    >
      {routes ? (
        <div className="grid min-w-0 gap-5">
          {routeNameField && renderField(routeNameField)}
          <RouteMatchEditor value={draft.match} onChange={(value) => changeField('match', value)} />
          <div className={`grid min-w-0 items-start gap-x-4 gap-y-3 ${managedExit || ((draft.action === 'dns' || tagForward) && dnsField) ? 'sm:grid-cols-2' : ''}`}>
            <div className="field min-w-0 [&_select]:w-full [&_select]:min-w-0">
              <span>动作</span>
              <NativeSelect
                label="动作"
                options={unsupportedAction ? [['', '请选择动作'], ...actionOptions] : actionOptions}
                value={unsupportedAction ? '' : String(draft.action)}
                onChange={(value) => changeField('action', value)}
                disabled={operation.busy}
              />
              {unsupportedAction && (
                <p role="alert" className="text-sm text-destructive">
                  这条规则使用了不再提供的动作。请选择上方的新动作后再保存。
                </p>
              )}
            </div>
            {managedExit && (
              <div className="field min-w-0 [&_select]:w-full [&_select]:min-w-0">
                <span className="flex items-center gap-1">
                  出口节点 <span aria-hidden="true">*</span>
                  {needsRelayPort && (
                    <ContextHelp label="未设置转发端口" icon={AlertCircle}>
                      未设置转发端口，需要去节点管理编辑对应节点填写转发端口。
                    </ContextHelp>
                  )}
                </span>
                <NativeSelect
                  label="出口节点"
                  required
                  options={
                    exitPending
                      ? [['', '正在加载出口节点…']]
                      : exitError
                        ? [['', '无法读取出口节点']]
                        : exitOptions
                  }
                  value={exitPending || exitError || currentExitDisabled ? '' : String(draft.exit_node_id ?? '')}
                  disabled={exitPending || !!exitError || operation.busy}
                  onChange={(value) => changeField('exit_node_id', value ? Number(value) : null)}
                />
                {!exitPending && exitError && <ErrorBox error={exitError} />}
                {legacyExit && !exitPending && !exitError && !hasSelectableExit && (
                  <p className="text-sm text-muted-foreground">没有可用的 VLESS TCP 出口节点。</p>
                )}
              </div>
            )}
            {(draft.action === 'dns' || tagForward) && dnsField && renderField({
              ...dnsField,
              label: tagForward ? '出站标签' : dnsField.label,
              required: true,
            })}
            {legacyExit && exitUserField && (
              <div className="min-w-0 sm:col-span-2">
                {renderField({ ...exitUserField, required: true })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid gap-5">{fields.map(renderField)}</div>
      )}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
export function ResourcePage({ name }: { name: string }) {
  const spec = resourceSpecs[name]
  const { api } = useSession()
  const cache = useQueryClient()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const [editing, setEditing] = useState<RecordData | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const operation = useOperation()
  useUnsaved(false, operation.busy)
  const q = useQuery({
    queryKey: ['resource', name],
    queryFn: ({ signal }) => api.list(spec.path, signal),
  })
  const exitNodes = useQuery({
    queryKey: ['nodes'],
    queryFn: ({ signal }) => api.list('server/manage/getNodes', signal),
    enabled: name === 'routes' && !!q.data?.length,
  })
  const exitLabels = new Map(
    (exitNodes.data ?? []).flatMap((node): [string, string][] =>
      node.id != null && typeof node.name === 'string' && node.name.trim()
        ? [[String(node.id), node.name + ' (#' + node.id + ')']]
        : [],
    ),
  )
  const rows = (name === 'groups' ? sortGroups(q.data ?? []) : (q.data ?? [])).filter((r) =>
    [r.id, r.name, r.title, r.code, r.remarks].some((v) =>
      String(v ?? '')
        .toLowerCase()
        .includes(search.toLowerCase()),
    ),
  )
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / size)))
  async function edit(r: RecordData) {
    setError(null)
    try {
      setBusy(true)
      const rows = await api.list(spec.path)
      const fresh = rows.find((row) => row.id === r.id)
      if (!fresh) throw Error('记录已不存在，请刷新')
      const detail = spec.detail ? await api.admin(spec.detail + '?id=' + r.id) : fresh
      if (!isRecord(detail)) throw Error('详情返回格式不匹配')
      setEditing(detail)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  async function drop(r: RecordData) {
    if (
      !spec.drop ||
      !(await confirmAction({
        title: '删除记录？',
        description: `确定删除「${r.name ?? r.title ?? r.remarks ?? r.id}」？此操作不可撤回。`,
        confirmLabel: '删除记录',
        destructive: true,
      }))
    )
      return
    await operation.run(
      () =>
        name === 'groups'
          ? removeGroup(api, r)
          : removeResource(api, { list: spec.path, drop: spec.drop! }, r.id),
      async () => {
        await q.refetch()
        toast.success('删除已确认')
      },
    )
  }
  return (
    <>
      <PageTitle
        title={spec.title}
        description=""
        actions={
          <>
            <Refresh
              errors={name === 'routes' ? [q.error, exitNodes.error] : [q.error]}
              onClick={async () => {
                const result = await q.refetch()
                if (name === 'routes' && result.data?.length) await exitNodes.refetch()
                if (!result.error) operation.reset()
              }}
              busy={q.isFetching || operation.busy}
            />
            {spec.create && (
              <Button
                disabled={busy || operation.busy || operation.reviewRequired}
                onClick={() => setEditing(spec.defaults ?? {})}
              >
                <Plus size={16} />
                新增{name === 'groups' ? '权限组' : name === 'routes' ? '规则' : spec.title}
              </Button>
            )}
          </>
        }
      />
      {error != null && <ErrorBox error={error} />}
      <OperationFeedback operation={operation} />
      <section className="data-panel">
        <div className="toolbar">
          <SearchBox
            value={search}
            onChange={(v) => {
              setSearch(v)
              setPage(1)
            }}
            placeholder={name === 'groups' ? '搜索权限组名称或 ID' : '搜索规则名称或 ID'}
          />
        </div>
        {q.isPending ? (
          <Loading />
        ) : q.isLoadingError ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !rows.length ? (
          <Empty filtered={!!search} />
        ) : (
          <Table
            columns={[
              ...spec.columns.map((c) => c.kind ?? 'text'),
              ...(spec.save ? ['actions' as const] : []),
            ]}
          >
            <TableHeader>
              <TableRow>
                {spec.columns.map((c) => (
                  <TableHead key={c.label}>{c.label}</TableHead>
                ))}
                {spec.save && <TableHead>操作</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice((current - 1) * size, current * size).map((r) => (
                <TableRow key={text(r.id ?? r.code)}>
                  {spec.columns.map((c) => (
                    <TableCell className="max-w-sm whitespace-normal" key={c.label}>
                      {c.render(r, exitLabels, {
                        rows: exitNodes.data ?? [],
                        state: exitNodes.isError ? 'error' : exitNodes.isPending ? 'loading' : 'ready',
                      })}
                    </TableCell>
                  ))}
                  {spec.save && (
                    <TableCell className="row-actions-cell">
                      <RowActions
                        label={`${r.name ?? r.remarks ?? r.id} 更多操作`}
                        disabled={busy || operation.busy || operation.reviewRequired}
                        actions={[
                          {
                            label: '编辑信息',
                            run: () => edit(r),
                            disabled: busy || operation.busy || operation.reviewRequired,
                          },
                          ...(spec.drop
                            ? [
                                ...[
                                  {
                                    label: name === 'groups' ? '删除权限组' : '删除规则',
                                    run: () => drop(r),
                                  },
                                ],
                              ]
                            : []),
                        ]}
                      />
                    </TableCell>
                  )}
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
      {editing && (
        <ResourceEditor
          spec={spec}
          record={editing}
          onReloadList={async () => {
            const result = await q.refetch()
            if (result.error) throw result.error
          }}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            cache.setQueryData<RecordData[]>(['resource', name], (old) => upsertRecord(old, saved))
            q.refetch()
          }}
        />
      )}
    </>
  )
}
