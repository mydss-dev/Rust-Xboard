import { useEditorRead, EditorReadFeedback } from '@/hooks/use-editor-read'
import { RowActions } from '@/components/row-actions'
import { ToolbarFilters } from '@/components/toolbar-filters'
import { confirmAction } from '@/components/confirm-action'
import { navigationLabel } from '@/app/navigation'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import {
  contentList,
  contentSummary,
  contentDefaults,
  contentDetail,
  removeContent,
  sortContent,
  toggleContent,
  shown,
  readLoginPopupNotice,
  saveLoginPopupNotice,
  type ContentKind,
} from '@/domain/content'
import { upsertRecord } from '@/domain/records'
import { date, text } from '@/domain/format'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { ContentEditor } from '@/features/content-editor'
import {
  PageTitle,
  Refresh,
  SearchBox,
  NativeSelect,
  Pager,
  Loading,
  ErrorBox,
  Empty,
} from '@/components/common'
import { ListOrderDialog } from '@/components/list-order-dialog'

import { OperationFeedback } from '@/components/editor-dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { useRecordSelection } from '@/hooks/use-record-selection'
import { ListSelectionActions } from '@/components/list-selection-actions'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
export function ContentPage({ kind }: { kind: ContentKind }) {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation(() =>
      cache.cancelQueries({ queryKey: ['content', kind], exact: true }),
    ),
    [search, setSearch] = useState(''),
    [state, setState] = useState('all'),
    [category, setCategory] = useState('all'),
    [page, setPage] = useState(1),
    [size, setSize] = useState(20),
    key = ['content', kind]
  const editor = useEditorRead((id, signal) =>
    id == null ? Promise.resolve(contentDefaults(kind)) : contentDetail(api, kind, id, signal),
  )
  useUnsaved(false, operation.busy)
  const q = useQuery({ queryKey: key, queryFn: () => contentList(api, kind) }),
    all = q.data ?? [],
    rows = all.filter(
      (r) =>
        (!search ||
          `${r.id} ${r.title} ${r.category ?? ''}`.toLowerCase().includes(search.toLowerCase())) &&
        (state === 'all' || shown(r.show) === (state === 'shown')) &&
        (category === 'all' || r.category === category),
    ),
    current = Math.min(page, Math.max(1, Math.ceil(rows.length / size))),
    blocked = operation.busy || operation.reviewRequired,
    filtered = !!search || state !== 'all' || category !== 'all',
    title = navigationLabel(kind === 'notice' ? '/notices' : '/knowledge'),
    noun = kind === 'notice' ? '公告' : '文档'
  const popupKey = ['login-popup-notice']
  const popup = useQuery({
    queryKey: popupKey,
    queryFn: ({ signal }) => readLoginPopupNotice(api, signal),
    enabled: kind === 'notice',
  })
  const popupOptions: [string, string, boolean?][] = [
    ['-1', '最新公告'],
    ['0', '关闭'],
    ...all.map(
      (row) =>
        [
          String(row.id),
          String(row.title) +
            (shown(row.show)
              ? ''
              : row.id === popup.data
                ? '（未发布，使用最新公告）'
                : '（未发布）'),
          !shown(row.show),
        ] as [string, string, boolean],
    ),
  ]
  if (popup.data != null && !popupOptions.some(([id]) => id === String(popup.data))) {
    popupOptions.push([String(popup.data), '公告已移除（使用最新公告）', true])
  }
  async function selectPopup(value: string) {
    if (popup.data == null) return
    const original = popup.data
    await operation.run(
      async () => {
        await cache.cancelQueries({ queryKey: popupKey, exact: true })
        return saveLoginPopupNotice(api, original, Number(value))
      },
      (saved) => {
        cache.setQueryData(popupKey, saved)
        toast.success('登录公告已保存')
      },
    )
  }
  const [sorting, setSorting] = useState(false)
  const [selectionAnchor, setSelectionAnchor] = useState<HTMLDivElement | null>(null)
  const selection = useRecordSelection(
    JSON.stringify([kind, search, state, category]),
    rows.slice((current - 1) * size, current * size),
    kind === 'notice' ? '公告' : '文档',
    blocked,
  )
  async function refresh() {
    const r = await q.refetch()
    if (r.error) throw r.error
    if (kind === 'notice') {
      const result = await popup.refetch()
      if (result.error) throw result.error
    }
    operation.reset()
    selection.clear()
  }
  const accept = (row: RecordData) => {
    cache.setQueryData<RecordData[]>(key, (old) => upsertRecord(old, contentSummary(row)))
    void q.refetch()
  }
  const acceptRows = (data: RecordData[]) => {
    cache.setQueryData(key, data)
  }
  async function toggle(row: RecordData) {
    operation.run(() => toggleContent(api, kind, row), acceptRows)
  }
  async function drop(row: RecordData) {
    if (
      await confirmAction({
        title: '删除' + noun + '？',
        description: `永久删除「${row.title}」？${shown(row.show) ? '该内容正在用户端展示，删除后会立即撤下。' : ''}此操作不可撤回。`,
        confirmLabel: '删除' + noun,
        destructive: true,
      })
    )
      operation.run(
        () => removeContent(api, kind, row),
        (data) => {
          acceptRows(data)
          toast.success('已删除内容')
        },
      )
  }
  return (
    <>
      <PageTitle
        title={title}
        description=""
        actions={
          <>
            <Refresh
              errors={[q.error, popup.error]}
              busy={q.isFetching || popup.isFetching || operation.busy}
              onClick={() => refresh().catch((e) => toast.error(e.message))}
            />
            {kind === 'notice' && (
              <div className="flex min-w-0 items-center gap-2 text-sm [&_select]:max-w-44">
                <span className="shrink-0">登录公告弹窗</span>
                <NativeSelect
                  label="登录公告弹窗"
                  value={popup.data == null ? '' : String(popup.data)}
                  options={
                    popup.data == null
                      ? [['', popup.isError ? '加载失败' : '加载中', true]]
                      : popupOptions
                  }
                  disabled={blocked || popup.isError || popup.isPending || q.isError || q.isPending}
                  onChange={(v) => void selectPopup(v)}
                />
              </div>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={blocked || q.isFetching || filtered || all.length < 2}
              onClick={() => setSorting(true)}
            >
              调整顺序
            </Button>
            <Button disabled={blocked || editor.pending} onClick={() => void editor.open(null)}>
              <Plus size={16} />
              新增{kind === 'notice' ? '公告' : '文档'}
            </Button>
          </>
        }
      />
      <OperationFeedback operation={operation} />
      <EditorReadFeedback {...editor} />
      <section className="data-panel">
        <div className="toolbar toolbar-filters-first">
          <ToolbarFilters
            active={Number(state !== 'all') + Number(kind === 'knowledge' && category !== 'all')}
          >
            <NativeSelect
              label="内容状态"
              value={state}
              onChange={(v) => {
                setState(v)
                setPage(1)
              }}
              options={[
                ['all', '全部状态'],
                ['shown', '已发布'],
                ['hidden', '未发布'],
              ]}
            />
            {kind === 'knowledge' && (
              <NativeSelect
                label="文档分类"
                value={category}
                onChange={(v) => {
                  setCategory(v)
                  setPage(1)
                }}
                options={[
                  ['all', '全部分类'],
                  ...[...new Set(all.map((r) => String(r.category ?? '')))]
                    .filter(Boolean)
                    .map((c) => [c, c] as [string, string]),
                ]}
              />
            )}
          </ToolbarFilters>
          <SearchBox
            placeholder="搜索标题、分类或 ID"
            value={search}
            onChange={(v) => {
              setSearch(v)
              setPage(1)
            }}
          />
          <div
            ref={setSelectionAnchor}
            className="selection-anchor ml-auto flex w-72 max-w-full shrink-0 items-center justify-end"
          />
        </div>
        <ListSelectionActions
          anchor={selectionAnchor}
          selection={selection}
          noun={kind === 'notice' ? '公告' : '文档'}
          disabled={blocked}
          columns={[
            ['id', 'ID'],
            ['title', '标题'],
            ['category', '分类'],
            ['tags', '标签'],
            ['show', '发布状态'],
          ]}
          load={() => contentList(api, kind)}
          onChanged={() => q.refetch()}
          actions={[
            {
              label: '发布' + noun,
              eligible: (r) => !shown(r.show),
              run: (r) => toggleContent(api, kind, r),
              warning: '将发布所选内容，用户端可见。请先确认正文和发布范围。',
            },
            {
              label: '撤下' + noun,
              eligible: (r) => shown(r.show),
              run: (r) => toggleContent(api, kind, r),
            },
            {
              label: '删除' + noun,
              run: (r) => removeContent(api, kind, r),
              warning: '永久删除所选内容，用户端将不再显示，删除无法恢复。',
            },
          ]}
        />
        {q.isPending ? (
          <Loading />
        ) : q.isLoadingError ? (
          <ErrorBox error={q.error} />
        ) : !rows.length ? (
          <Empty filtered={!!search || state !== 'all' || category !== 'all'} />
        ) : (
          <Table
            columns={['text', 'status', 'text', 'text', 'text', 'actions']}
            selection={selection.table}
          >
            <TableHeader>
              <TableRow>
                {[
                  'ID',
                  '发布状态',
                  '标题',
                  kind === 'notice' ? '标签' : '分类',
                  '更新于',
                  '操作',
                ].map((t) => (
                  <TableHead key={t}>{t}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice((current - 1) * size, current * size).map((r) => (
                <TableRow key={String(r.id)} selectionKey={String(r.id)}>
                  <TableCell className="w-20 text-muted-foreground">{text(r.id)}</TableCell>
                  <TableCell>
                    <Switch
                      aria-label={r.title + ' 发布状态'}
                      checked={shown(r.show)}
                      disabled={blocked || q.isRefetchError}
                      onCheckedChange={() => void toggle(r)}
                    />
                  </TableCell>
                  <TableCell className="max-w-sm whitespace-normal">
                    <strong className="font-medium">{text(r.title)}</strong>
                  </TableCell>
                  <TableCell className="max-w-48 whitespace-normal">
                    {kind === 'notice' ? (
                      Array.isArray(r.tags) && r.tags.length ? (
                        <div
                          className="flex flex-wrap items-center gap-1"
                          title={r.tags.map(String).join('、')}
                        >
                          {r.tags.slice(0, 2).map((tag, index) => (
                            <Badge
                              variant="outline"
                              className="min-w-0 max-w-full rounded-full bg-muted/40 px-2"
                              key={index}
                            >
                              <span className="min-w-0 truncate">{String(tag)}</span>
                            </Badge>
                          ))}
                          {r.tags.length > 2 && (
                            <Badge variant="secondary" className="rounded-full">
                              +{r.tags.length - 2}
                            </Badge>
                          )}
                        </div>
                      ) : (
                        '—'
                      )
                    ) : (
                      text(r.category)
                    )}
                  </TableCell>
                  <TableCell>{date(r.updated_at)}</TableCell>
                  <TableCell className="row-actions-cell">
                    <RowActions
                      label={'内容 ' + r.title + ' 更多操作'}
                      disabled={blocked}
                      actions={[
                        {
                          label: '编辑信息',
                          run: () => void editor.open(r.id),
                          disabled: blocked || editor.pending,
                        },
                        { label: '删除' + noun, run: () => drop(r) },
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
      {sorting && (
        <ListOrderDialog
          title="调整显示顺序"
          items={all}
          load={() => contentList(api, kind)}
          save={(original, ids) => sortContent(api, kind, original, ids)}
          onSaved={(rows) => {
            acceptRows(rows)
            selection.updateRows(rows)
          }}
          onClose={() => setSorting(false)}
        />
      )}
      {editor.record && (
        <ContentEditor
          kind={kind}
          record={editor.record}
          onClose={editor.close}
          onSaved={accept}
          onRefresh={refresh}
        />
      )}
    </>
  )
}
