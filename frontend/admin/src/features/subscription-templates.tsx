import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Plus } from 'lucide-react'
import { isRecord, records, type XboardApi } from '@/api/client'
import { useSession } from '@/app/session'
import { Empty, ErrorBox, Loading, NativeSelect, PageTitle, Refresh } from '@/components/common'
import { confirmAction } from '@/components/confirm-action'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { RowActions } from '@/components/row-actions'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
import { useOperation } from '@/hooks/use-operation'

const clients = {
  singbox: 'sing-box',
  clash: 'Clash',
  clashmeta: 'Clash Meta',
  stash: 'Stash',
  surge: 'Surge',
  surfboard: 'Surfboard',
}
type Client = keyof typeof clients
type Template = {
  client: Client
  id: number | null
  name: string
  active: boolean
  revision: string
}
type Draft = { client: Client; name: string; content: string; record?: Template }
const clientOptions = Object.entries(clients) as [Client, string][]
const root = 'subscription/template/'
const queryKey = ['subscription-templates'] as const

function displayName(row: Template) {
  return row.active && (row.id === null || row.name === '迁移模板') ? '默认模板' : row.name
}

function parseRow(value: unknown): Template {
  if (
    !isRecord(value) ||
    typeof value.client !== 'string' ||
    !Object.hasOwn(clients, value.client) ||
    (value.id !== null && (!Number.isSafeInteger(value.id) || Number(value.id) <= 0)) ||
    typeof value.name !== 'string' ||
    typeof value.active !== 'boolean' ||
    typeof value.revision !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value.revision)
  )
    throw Error('订阅模板格式不匹配')
  return {
    client: value.client as Client,
    id: value.id as number | null,
    name: value.name,
    active: value.active,
    revision: value.revision,
  }
}
async function list(api: XboardApi, signal?: AbortSignal) {
  const rows = records(await api.admin(root + 'list', undefined, { signal })).map(parseRow)
  for (const [client] of clientOptions) {
    const group = rows.filter((row) => row.client === client)
    const ids = new Set(group.map((row) => row.id))
    if (
      !ids.has(null) ||
      ids.size !== group.length ||
      group.filter((row) => row.active).length !== 1
    )
      throw Error('每种客户端应有一份内置模板和一个当前使用项')
  }
  return rows
}
async function detail(api: XboardApi, row: Template) {
  const params = new URLSearchParams({ client: row.client })
  if (row.id !== null) params.set('id', String(row.id))
  const value = await api.admin(root + 'get?' + params)
  const actual = parseRow(value)
  if (
    actual.id !== row.id ||
    actual.client !== row.client ||
    !isRecord(value) ||
    (value.content !== null && typeof value.content !== 'string')
  )
    throw Error('模板正文格式不匹配')
  return { record: actual, content: value.content ?? '' }
}

function TemplateEditor({
  initial,
  onClose,
  onSaved,
}: {
  initial: Draft
  onClose: () => void
  onSaved: (rows: Template[]) => void
}) {
  const { api } = useSession()
  const [draft, setDraft] = useState(initial)
  const operation = useOperation()
  const builtin = draft.record?.id === null
  const dirty =
    !builtin &&
    (draft.name !== initial.name ||
      draft.content !== initial.content ||
      draft.client !== initial.client)
  async function save() {
    const existing = initial.record
    const payload = {
      client: draft.client,
      name: draft.name.trim(),
      content: draft.content,
      id: existing?.id ?? null,
      ...(existing ? { revision: existing.revision } : {}),
      confirm_active: existing?.active ?? false,
    }
    if (!payload.name || !payload.content.trim()) return
    if (
      existing?.active &&
      !(await confirmAction({
        title: '保存正在使用的模板？',
        description: '该客户端下次刷新原订阅链接时会收到新配置。',
        confirmLabel: '保存模板',
      }))
    )
      return
    let saved: Template | undefined
    await operation.run(
      () =>
        verifiedMutation({
          write: async () => {
            const response = await api.admin(root + 'save', payload)
            return response
          },
          read: async () => {
            const rows = await list(api)
            saved = rows.find(
              (row) =>
                row.client === payload.client &&
                (existing ? row.id === existing.id : row.name === payload.name && row.id !== null),
            )
            if (!saved) throw new ReadbackError(['订阅模板'])
            const actual = await detail(api, saved)
            if (actual.record.name !== payload.name || actual.content !== payload.content.trim())
              throw new ReadbackError(['模板正文'])
            return rows
          },
          verify: () => undefined,
        }),
      (rows) => {
        onSaved(rows)
        onClose()
        toast.success('已保存订阅模板')
      },
    )
  }
  return (
    <EditorDialog
      title={builtin ? '查看内置模板' : initial.record ? '编辑模板' : '新增模板'}
      description={
        draft.client === 'singbox'
          ? '正文使用 JSON，保存前会试生成。'
          : '正文按原文本保存，保存前会试生成。'
      }
      size="wide"
      confirmDiscard
      dirty={dirty}
      busy={operation.busy}
      blocked={operation.reviewRequired || !draft.name.trim() || !draft.content.trim()}
      onClose={onClose}
      saveLabel="保存模板"
      onSave={builtin ? undefined : () => void save()}
    >
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        {!initial.record && (
          <label className="grid gap-1 text-sm">
            客户端
            <NativeSelect
              label="客户端"
              options={clientOptions}
              value={draft.client}
              onChange={(v) => setDraft({ ...draft, client: v as Client })}
            />
          </label>
        )}
        <label className="grid gap-1 text-sm">
          模板名称
          <Input
            aria-label="模板名称"
            readOnly={builtin}
            maxLength={80}
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </label>
      </div>
      <label className="grid gap-2 text-sm font-medium">
        模板内容
        <Textarea
          aria-label="模板内容"
          value={draft.content}
          readOnly={builtin}
          onChange={(e) => setDraft({ ...draft, content: e.target.value })}
          maxLength={500000}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          wrap="off"
          className="h-[43dvh] min-h-40 max-w-full resize-y overflow-auto font-mono text-sm leading-6"
        />
      </label>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}

export function SubscriptionTemplates() {
  const { api } = useSession()
  const cache = useQueryClient()
  const operation = useOperation()
  const [draft, setDraft] = useState<Draft | null>(null)
  const q = useQuery({ queryKey, queryFn: ({ signal }) => list(api, signal) })
  const accept = (rows: Template[]) => cache.setQueryData(queryKey, rows)
  const refresh = async () => {
    const result = await q.refetch()
    if (result.isSuccess) operation.reset()
  }
  const open = (row: Template, copy = false) =>
    void operation.run(
      () => detail(api, row),
      (current) =>
        setDraft({
          client: row.client,
          name: copy ? '' : current.record.name,
          content: current.content,
          ...(copy ? {} : { record: current.record }),
        }),
    )
  async function change(row: Template, active: Template, drop = false) {
    if (
      !(await confirmAction({
        title: drop ? '删除模板？' : '设为当前使用？',
        description: drop
          ? `删除「${row.name}」，此操作无法撤销。`
          : `${clients[row.client]} 用户下次刷新原订阅链接时会收到「${row.name}」。`,
        confirmLabel: drop ? '删除模板' : '设为当前使用',
        destructive: drop,
      }))
    )
      return
    await operation.run(
      () =>
        verifiedMutation({
          write: () =>
            api.admin(root + (drop ? 'drop' : 'activate'), {
              client: row.client,
              id: row.id,
              revision: row.revision,
              ...(drop ? {} : { expected_active_id: active.id }),
            }),
          read: () => list(api),
          verify: (rows) => {
            const current = rows.find(
              (candidate) => candidate.client === row.client && candidate.id === row.id,
            )
            if (drop ? !!current : !current?.active || current.revision !== row.revision)
              throw new ReadbackError(['当前订阅模板'])
          },
        }),
      (rows) => {
        accept(rows)
        toast.success(drop ? '已删除模板' : '已切换当前使用模板')
      },
    )
  }
  const disabled = operation.busy || operation.reviewRequired || q.isFetching || q.isError
  return (
    <>
      <PageTitle
        title="订阅模板"
        description=""
        actions={
          <>
            <Refresh
              {...(operation.reviewRequired
                ? { manual: true }
                : { errors: [q.error, operation.error] })}
              busy={q.isFetching || operation.busy}
              onClick={() => void refresh()}
            />
            <Button
              disabled={disabled || !q.data}
              onClick={() => setDraft({ client: 'singbox', name: '', content: '' })}
            >
              <Plus size={16} aria-hidden="true" />
              新增模板
            </Button>
          </>
        }
      />
      <OperationFeedback operation={operation} />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox error={q.error} retry={refresh} />
      ) : !q.data.length ? (
        <Empty />
      ) : (
        <div className="grid gap-4">
          {clientOptions.map(([client, label]) => {
            const rows = q.data.filter((row) => row.client === client)
            const active = rows.find((row) => row.active)!
            const builtin = rows.find((row) => row.id === null)!
            const shown = [active, ...rows.filter((row) => !row.active && row.id !== null)]
            return (
              <section
                className="data-panel"
                key={client}
                aria-labelledby={`subscription-${client}`}
              >
                <div className="toolbar">
                  <h2 id={`subscription-${client}`} className="font-semibold">
                    {label}
                  </h2>
                </div>
                <Table columns={['text', 'status', 'actions']} className="min-w-0 table-fixed">
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col">模板名称</TableHead>
                      <TableHead scope="col" className="w-[26%]">
                        状态
                      </TableHead>
                      <TableHead scope="col">操作</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shown.map((row) => (
                      <TableRow key={row.id ?? 'builtin'}>
                        <TableCell className="font-medium">
                          <span className="whitespace-normal [overflow-wrap:anywhere]">
                            {displayName(row)}
                          </span>
                        </TableCell>
                        <TableCell>
                          {row.active && <Badge variant="secondary">当前使用</Badge>}
                        </TableCell>
                        <TableCell className="row-actions-cell">
                          <RowActions
                            label={`${label} ${displayName(row)}操作`}
                            disabled={disabled}
                            actions={[
                              { label: row.id === null ? '查看' : '编辑', run: () => open(row) },
                              ...(row.id === null
                                ? [{ label: '复制为自定义', run: () => open(row, true) }]
                                : []),
                              ...(row.active && row.id !== null
                                ? [{ label: '恢复内置模板', run: () => change(builtin, active) }]
                                : []),
                              ...(!row.active
                                ? [{ label: '设为当前使用', run: () => change(row, active) }]
                                : []),
                              ...(!row.active && row.id !== null
                                ? [
                                    {
                                      label: '删除模板',
                                      destructive: true,
                                      run: () => change(row, active, true),
                                    },
                                  ]
                                : []),
                            ]}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </section>
            )
          })}
        </div>
      )}
      {draft && (
        <TemplateEditor
          key={draft.record ? draft.client + (draft.record.id ?? 'builtin') : 'new'}
          initial={draft}
          onClose={() => setDraft(null)}
          onSaved={accept}
        />
      )}
    </>
  )
}
