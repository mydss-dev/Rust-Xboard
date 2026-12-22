import { useEditorRead, EditorReadFeedback } from '@/hooks/use-editor-read'
import * as Popover from '@radix-ui/react-popover'
import { isNodeDisabled, nodeRuntime, nodeRuntimeStatus } from '@/domain/node-runtime'
import { nodeCopy } from '@/domain/business-copy'
import { RowActions } from '@/components/row-actions'
import { confirmAction } from '@/components/confirm-action'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Server, Wifi, Users, Settings2 } from 'lucide-react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { records, type RecordData } from '@/api/client'
import {
  newNode,
  duplicateNode,
  updateNodes,
  deleteNodes,
  resetNodeTraffic,
  sortNodes,
  nodeProtocolLabel,
} from '@/domain/node-operations'
import { upsertRecord } from '@/domain/records'
import { date, text, traffic } from '@/domain/format'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { NodeEditor } from '@/features/node-editor'
import {
  PageTitle,
  ErrorBox,
  Loading,
  Empty,
  Refresh,
  SearchBox,
  NativeSelect,
  Pager,
} from '@/components/common'
import { OperationFeedback } from '@/components/editor-dialog'

import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import { SelectionToolbar } from '@/components/selection-toolbar'
import { ToolbarFilters } from '@/components/toolbar-filters'
import { pageSelection, updateSelection } from '@/domain/selection'
import { ListOrderDialog } from '@/components/list-order-dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
function NodeStatusDot({
  node,
  status,
}: {
  node: RecordData
  status: keyof typeof nodeRuntimeStatus
}) {
  const { label, dot } = nodeRuntimeStatus[status]
  const detail = {
    running: '节点端已上报内核运行。',
    connected: '面板已收到节点联络，尚不能确认内核是否运行。',
    pending: '还没收到本次配置后的运行确认，不代表启动失败。',
    offline: '面板最近 5 分钟未收到节点联络。',
    disabled: '此节点已停用。',
    unknown: '暂时无法确认当前节点状态。',
  }[status]
  return (
    <Popover.Root>
      <Popover.Trigger
        type="button"
        aria-label={String(node.name) + '：' + label}
        title={label}
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-full hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span aria-hidden="true" className={'size-2 rounded-full ' + dot} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={String(node.name) + '运行状态'}
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="z-[80] w-60 max-w-[calc(100vw-24px)] rounded-md border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md"
        >
          <p className="font-medium">{label}</p>
          <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
          <p className="mt-2 text-xs text-muted-foreground">最近联络：{date(node.last_check_at)}</p>
          <p className="text-xs text-muted-foreground">最近流量上报：{date(node.last_push_at)}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
export function Nodes() {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation(() => {
      editor.close()
      return cache.cancelQueries({ queryKey: ['nodes'], exact: true })
    })
  useUnsaved(false, operation.busy)
  const [search, setSearch] = useState(''),
    [type, setType] = useState('all'),
    [status, setStatus] = useState('all'),
    [page, setPage] = useState(1),
    [size, setSize] = useState(20)
  const editor = useEditorRead(async (id, signal) => {
    if (id == null) return newNode()
    const fresh = (await api.list('server/manage/getNodes', signal)).find((row) => row.id === id)
    if (!fresh) throw Error('节点已不存在')
    return fresh
  })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [sorting, setSorting] = useState(false)
  const [selectionAnchor, setSelectionAnchor] = useState<HTMLDivElement | null>(null)
  const [serverNow, setServerNow] = useState(Number.NaN)
  const q = useQuery({
    queryKey: ['nodes'],
    queryFn: async ({ signal }) => {
      let now = Number.NaN
      const rows = records(
        await api.admin('server/manage/getNodes', undefined, {
          signal,
          onResponseHeaders: (headers) => {
            now = Date.parse(headers.get('date') ?? '') / 1000
          },
        }),
      )
      setServerNow(now)
      return rows
    },
  })
  const runtime = (node: RecordData) => nodeRuntime(node, serverNow, q.isRefetchError)
  const nodes = q.data ?? [],
    filtered = nodes.filter(
      (n) =>
        (type === 'all' || n.type === type) &&
        (status === 'all' || runtime(n) === status) &&
        (!search || `${n.name} ${n.host} ${n.id}`.toLowerCase().includes(search.toLowerCase())),
    )
  const current = Math.min(page, Math.max(1, Math.ceil(filtered.length / size))),
    visible = filtered.slice((current - 1) * size, current * size),
    chosen = nodes.filter((n) => selected.has(String(n.id))),
    chosenDisabled = chosen.filter(isNodeDisabled),
    busy = operation.busy,
    blocked = busy || operation.reviewRequired
  function accept(rows: RecordData[]) {
    cache.setQueryData(['nodes'], rows)
    setSelected(new Set())
  }
  async function refresh() {
    const result = await q.refetch()
    if (!result.error) {
      operation.reset()
      setSelected(new Set())
    }
  }
  async function update(rows: RecordData[], changes: RecordData, label: string) {
    if (rows.length === 1) {
      operation.run(() => updateNodes(api, rows, changes), accept)
      return
    }
    if (
      await confirmAction({
        title: label + '？',
        description: `将对 ${rows.length} 个节点执行“${label}”。\n${rows.map((n) => n.name).join('、')}`,
        confirmLabel: label,
        destructive: false,
      })
    )
      operation.run(() => updateNodes(api, rows, changes), accept)
  }
  async function remove(rows: RecordData[]) {
    if (
      await confirmAction({
        title: '删除节点？',
        description: `确定删除 ${rows.length} 个节点？此操作不可撤回。\n${rows.map((n) => n.name).join('、')}`,
        confirmLabel: '删除节点',
        destructive: true,
      })
    )
      operation.run(() => deleteNodes(api, rows), accept)
  }
  async function reset(rows: RecordData[]) {
    if (
      await confirmAction({
        title: '清空流量？',
        description: `确定清空 ${rows.length} 个节点的已用流量计数？计数无法恢复。`,
        confirmLabel: '清空流量',
        destructive: true,
      })
    )
      operation.run(
        () =>
          resetNodeTraffic(
            api,
            rows.map((n) => n.id),
          ),
        accept,
      )
  }
  function clearSelection() {
    setSelected(new Set())
    setPage(1)
  }
  return (
    <>
      <PageTitle
        title="节点管理"
        description=""
        actions={
          <>
            <Refresh errors={[q.error]} busy={q.isFetching || busy} onClick={refresh} />
            <Button
              type="button"
              variant="outline"
              disabled={
                blocked ||
                q.isFetching ||
                !!search ||
                type !== 'all' ||
                status !== 'all' ||
                nodes.length < 2
              }
              onClick={() => { editor.close(); setSorting(true) }}
            >
              调整顺序
            </Button>
            <Button disabled={blocked || editor.pending} onClick={() => void editor.open(null)}>
              <Plus size={16} />
              新增节点
            </Button>
          </>
        }
      />
      <EditorReadFeedback failure={editor.failure} retry={editor.retry} />
      <div className="node-summary">
        {[
          [Server, '全部节点', nodes.length],
          [Wifi, '运行中', nodes.filter((n) => runtime(n) === 'running').length],
          [Users, '在线用户', nodes.reduce((a, n) => a + Number(n.online ?? 0), 0)],
          [Settings2, '协议类型', new Set(nodes.map((n) => n.type)).size],
        ].map(([Icon, label, value]) => {
          const SummaryIcon = Icon as typeof Server
          return (
            <div key={String(label)}>
              <SummaryIcon size={17} />
              <span>{String(label)}</span>
              <strong>{String(value)}</strong>
            </div>
          )
        })}
      </div>
      <OperationFeedback operation={operation} />
      <section className="data-panel">
        <div className="toolbar toolbar-filters-first">
          <ToolbarFilters active={Number(type !== 'all') + Number(status !== 'all')}>
            <NativeSelect
              label="协议"
              value={type}
              onChange={(value) => {
                setType(value)
                clearSelection()
              }}
              options={[
                ['all', '全部协议'],
                ...[...new Set(nodes.map((n) => String(n.type)))].map(
                  (t) => [t, nodeProtocolLabel(t)] as [string, string],
                ),
              ]}
            />
            <NativeSelect
              label="状态"
              value={status}
              onChange={(value) => {
                setStatus(value)
                clearSelection()
              }}
              options={[
                ['all', '全部状态'],
                ...Object.entries(nodeRuntimeStatus).map(
                  ([key, { label }]) => [key, label] as [string, string],
                ),
              ]}
            />
          </ToolbarFilters>
          <SearchBox
            value={search}
            onChange={(value) => {
              setSearch(value)
              clearSelection()
            }}
            placeholder="搜索节点、地址或 ID"
          />
          <div
            ref={setSelectionAnchor}
            className="selection-anchor ml-auto flex w-72 max-w-full shrink-0 items-center justify-end"
          />
        </div>
        <SelectionToolbar
          anchor={selectionAnchor}
          count={chosen.length}
          noun="节点"
          disabled={blocked}
          onClear={() => setSelected(new Set())}
          actions={[
            ...(chosenDisabled.length ? [{
              label: nodeCopy.allowExecution,
              disabled: q.isRefetchError,
              run: () => update(chosenDisabled, { enabled: true }, nodeCopy.allowExecution),
            }] : []),
            { label: '清零已用流量', run: () => reset(chosen) },
            { label: '删除节点', run: () => remove(chosen) },
          ]}
        />
        {q.isPending ? (
          <Loading />
        ) : q.isLoadingError ? (
          <ErrorBox error={q.error} retry={refresh} />
        ) : !filtered.length ? (
          <Empty filtered={!!search || type !== 'all' || status !== 'all'} />
        ) : (
          <Table
            columns={[
              'selection',
              'text',
              'status',
              'text',
              'status',
              'text',
              'text',
              'metric',
              'metric',
              'metric',
              'actions',
            ]}
          >
            <TableHeader>
              <TableRow>
                <TableHead className="w-12 px-4">
                  <Checkbox
                    aria-label="选择当前页节点"
                    checked={pageSelection(
                      visible.map((n) => String(n.id)),
                      selected,
                    )}
                    disabled={blocked}
                    onCheckedChange={(checked) =>
                      setSelected((old) =>
                        updateSelection(
                          old,
                          visible.map((n) => String(n.id)),
                          checked === true,
                          500,
                        ),
                      )
                    }
                  />
                </TableHead>
                {[
                  'ID',
                  nodeCopy.visibility,
                  '名称',
                  '协议',
                  '连接地址',
                  '端口',
                  '在线用户',
                  '倍率',
                  '已用流量',
                  '操作',
                ].map((h) => (
                  <TableHead key={h}>
                    {h === '名称' ? <span className="block ps-6.5">{h}</span> : h}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((n) => (
                <TableRow
                  key={text(n.id)}
                  data-state={selected.has(String(n.id)) ? 'selected' : undefined}
                >
                  <TableCell className="w-12 px-4">
                    <Checkbox
                      aria-label={`选择节点 ${n.name}`}
                      checked={selected.has(String(n.id))}
                      disabled={
                        blocked ||
                        (!selected.has(String(n.id)) && selected.size >= 500)
                      }
                      onCheckedChange={(checked) =>
                        setSelected((old) =>
                          updateSelection(old, [String(n.id)], checked === true, 500),
                        )
                      }
                    />
                  </TableCell>
                  <TableCell className="w-20 text-muted-foreground">{text(n.id)}</TableCell>
                  <TableCell>
                    <Switch
                      aria-label={String(n.name) + ' ' + nodeCopy.visibility}
                      checked={n.show === true || n.show === 1 || n.show === '1'}
                      disabled={blocked}
                      onCheckedChange={(show) =>
                        operation.run(
                          () => updateNodes(api, [n], { show }),
                          (rows) => {
                            cache.setQueryData(['nodes'], rows)
                          },
                        )
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-0.5">
                      <NodeStatusDot node={n} status={runtime(n)} />
                      <strong className="font-medium">{text(n.name)}</strong>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{nodeProtocolLabel(text(n.type))}</Badge>
                  </TableCell>
                  <TableCell>
                    <span className="font-mono text-xs">{text(n.host)}</span>
                  </TableCell>
                  <TableCell>{text(n.port)}</TableCell>
                  <TableCell>{text(n.online)}</TableCell>
                  <TableCell>{text(n.rate)}×</TableCell>
                  <TableCell>{traffic(Number(n.u) + Number(n.d))}</TableCell>
                  <TableCell className="row-actions-cell">
                    <RowActions
                      label={`节点 ${n.name} 更多操作`}
                      disabled={blocked}
                      actions={[
                        { label: '编辑信息', run: () => editor.open(n.id), disabled: editor.pending },
                        ...[
                          {
                            label: '复制节点',
                            run: () =>
                              operation.run(
                                () => duplicateNode(api, n),
                                (rows) => {
                                  cache.setQueryData(['nodes'], rows)
                                  toast.success('已复制，副本未启用')
                                },
                              ),
                          },
                          ...(isNodeDisabled(n) ? [{
                            label: nodeCopy.allowExecution,
                            disabled: q.isRefetchError,
                            run: () => update([n], { enabled: true }, nodeCopy.allowExecution),
                          }] : []),
                          { label: '清零已用流量', run: () => reset([n]) },
                          { label: '删除节点', run: () => remove([n]) },
                        ],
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
            total={filtered.length}
            onPage={setPage}
            onSize={(value) => {
              setSize(value)
              setPage(1)
            }}
          />
        )}
      </section>
      {sorting && (
        <ListOrderDialog
          title="调整节点顺序"
          items={nodes}
          load={() => api.list('server/manage/getNodes')}
          save={(original, ids) => sortNodes(api, original, ids)}
          onSaved={(rows) => cache.setQueryData(['nodes'], rows)}
          onClose={() => setSorting(false)}
        />
      )}
      {editor.record && (
        <NodeEditor
          key={String(editor.record.id ?? 'new')}
          node={editor.record}
          nodes={nodes}
          onClose={editor.close}
          onSaved={(saved) => {
            cache.setQueryData<RecordData[]>(['nodes'], (old) => upsertRecord(old, saved))
            void q.refetch()
          }}
        />
      )}
    </>
  )
}
