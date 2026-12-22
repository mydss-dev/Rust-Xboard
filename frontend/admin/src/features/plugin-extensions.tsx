import { RowActions } from '@/components/row-actions'
import { confirmAction } from '@/components/confirm-action'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, useParams } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import {
  extensionCatalog,
  loadExtension,
  extensionPage,
  extensionRecord,
  extensionDraft,
  saveExtension,
  deleteExtension,
  type ExtensionContext,
  type ExtensionQuery,
  type ExtensionColumn,
} from '@/domain/plugin-extensions'
import { canonical } from '@/domain/records'
import { date, text } from '@/domain/format'
import { useOperation } from '@/hooks/use-operation'
import {
  PageTitle,
  Refresh,
  Loading,
  ErrorBox,
  Empty,
  Pager,
  SearchBox,
  NativeSelect,
} from '@/components/common'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { DynamicFields } from '@/components/dynamic-fields'
import { Button } from '@/components/ui/button'
import {
  Table,
  type TableColumnKind,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
export function PluginExtensions() {
  return <Navigate to="/plugins" replace />
}
function cellValue(c: ExtensionColumn, value: unknown) {
  if (c.sensitive) return '[已隐藏]'
  if (value == null) return '—'
  if (c.type === 'boolean')
    return value === true || value === 1 || value === '1'
      ? '是'
      : value === false || value === 0 || value === '0'
        ? '否'
        : '未知'
  if (c.type === 'datetime') {
    let v: unknown = value
    if (typeof v === 'string' && /^\d+$/.test(v)) v = Number(v)
    if (typeof v === 'number' && v >= 1e12) v = v / 1000
    return date(v)
  }
  if (c.type === 'tag')
    return c.options.find((o) => o.value === String(value))?.label ?? text(value)
  return text(value)
}
function ExtensionEditor({
  context,
  id,
  onClose,
  onSaved,
}: {
  context: ExtensionContext
  id: string | number | null
  onClose: () => void
  onSaved: () => void
}) {
  const { api } = useSession(),
    [editorContext, setEditorContext] = useState(context),
    [source, setSource] = useState<RecordData | null>(null),
    [draft, setDraft] = useState<RecordData>({}),
    [loaded, setLoaded] = useState(false),
    [error, setError] = useState<unknown>(null),
    [loading, setLoading] = useState(true),
    operation = useOperation()
  async function load(signal?: AbortSignal, refreshList = false) {
    setLoading(true)
    setError(null)
    try {
      const fresh = await loadExtension(api, context.entry.code, context.entry.path)
      const row = id === null ? null : await extensionRecord(api, fresh, id)
      if (!signal?.aborted) {
        setEditorContext(fresh)
        setSource(row)
        setDraft(extensionDraft(fresh.schema, row ?? undefined))
        setLoaded(true)
        operation.reset()
        if (refreshList) onSaved()
      }
    } catch (e) {
      if (!signal?.aborted) setError(e)
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }
  useEffect(() => {
    const c = new AbortController()
    void load(c.signal)
    return () => c.abort()
  }, [api, id])
  const dirty =
    loaded &&
    (id === null ||
      canonical(draft) !== canonical(extensionDraft(editorContext.schema, source ?? undefined)))
  return (
    <EditorDialog
      stableLayout
      title={id === null ? '新增插件记录' : '编辑插件记录 #' + id}
      description=""
      dirty={dirty}
      busy={loading || operation.busy}
      blocked={!loaded || error !== null || operation.reviewRequired}
      onClose={onClose}
      reloadNeeded={operation.reviewRequired || !!operation.error || error !== null}
      onReload={() => void load(undefined, true)}
      saveLabel={id === null ? '创建记录' : '保存更改'}
      onSave={async () => {
        operation.run(
          () => saveExtension(api, editorContext, source, draft),
          () => {
            onSaved()
            onClose()
          },
        )
      }}
    >
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : (
        loaded && (
          <>
            <fieldset disabled={operation.busy || operation.reviewRequired}>
              <DynamicFields
                schema={editorContext.schema.form}
                draft={draft}
                onChange={(k, v) => {
                  operation.clearVerified()
                  setDraft((d) => ({ ...d, [k]: v }))
                }}
                editSecrets={true}
              />
            </fieldset>
            <OperationFeedback operation={operation} />
          </>
        )
      )}
    </EditorDialog>
  )
}
function CrudPage({
  context,
  navigation,
  reloadContext,
}: {
  context: ExtensionContext
  navigation: ReactNode
  reloadContext: () => void
}) {
  const { api } = useSession(),
    cache = useQueryClient(),
    [query, setQuery] = useState<ExtensionQuery>({
      page: 1,
      size: 20,
      search: '',
      sort: '',
      order: 'asc',
    }),
    [search, setSearch] = useState(''),
    [editing, setEditing] = useState<{
      id: string | number | null
    } | null>(null),
    operation = useOperation(),
    q = useQuery({
      queryKey: [
        'plugin-extension-records',
        context.entry.code,
        context.entry.path,
        context.entry.version,
        query,
      ],
      queryFn: ({ signal }) => extensionPage(api, context, query, signal),
    }),
    schema = context.schema,
    blocked = operation.busy || operation.reviewRequired || q.isError
  useEffect(() => {
    if (q.data && query.page > q.data.lastPage) setQuery((v) => ({ ...v, page: q.data!.lastPage }))
  }, [q.data, query.page])
  const refresh = () =>
    void cache.invalidateQueries({
      queryKey: ['plugin-extension-records', context.entry.code, context.entry.path],
    })
  return (
    <>
      <PageTitle
        title={schema.title}
        description={
          schema.description || context.entry.pluginName + ' · v' + context.entry.version
        }
        actions={
          <>
            <Refresh
              errors={[q.error]}
              busy={q.isFetching || operation.busy}
              onClick={async () => {
                if (q.isError) {
                  reloadContext()
                  return
                }
                const r = await q.refetch()
                if (!r.error) operation.reset()
              }}
            />
            {navigation}
            {schema.actions.create && (
              <Button disabled={blocked || !!q.error} onClick={() => setEditing({ id: null })}>
                新增记录
              </Button>
            )}
          </>
        }
      />
      <OperationFeedback operation={operation} />
      <section className="data-panel">
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault()
            setQuery({ ...query, search, page: 1 })
          }}
        >
          {schema.columns.some((c) => c.searchable) && (
            <>
              <SearchBox value={search} onChange={setSearch} placeholder="搜索插件声明字段" />
              <Button variant="outline" type="submit" disabled={q.isFetching || blocked}>
                查询
              </Button>
            </>
          )}
          <NativeSelect
            label="扩展排序字段"
            value={query.sort}
            onChange={(v) => setQuery({ ...query, sort: v, page: 1 })}
            options={[
              ['', '默认顺序'],
              ...schema.columns
                .filter((c) => c.sortable)
                .map((c) => [c.key, c.title] as [string, string]),
            ]}
          />
          <NativeSelect
            label="扩展排序方向"
            value={query.order}
            onChange={(v) => setQuery({ ...query, order: v as 'asc' | 'desc', page: 1 })}
            options={[
              ['asc', '升序'],
              ['desc', '降序'],
            ]}
          />
        </form>
        {q.isPending ? (
          <Loading />
        ) : q.isError ? (
          <ErrorBox error={q.error} retry={reloadContext} />
        ) : !q.data.rows.length ? (
          <Empty filtered={!!query.search} />
        ) : (
          <Table
            columns={[
              ...schema.columns.map(
                (c): TableColumnKind =>
                  c.key === schema.idField || /(?:^|_)id$/.test(c.key)
                    ? 'text'
                    : c.type === 'number'
                      ? 'number'
                      : ['boolean', 'tag'].includes(c.type)
                        ? 'status'
                        : 'text',
              ),
              ...(schema.actions.edit || schema.actions.delete ? ['actions' as const] : []),
            ]}
            className="min-w-[720px]"
          >
            <TableHeader>
              <TableRow>
                {schema.columns.map((c) => (
                  <TableHead key={c.key}>{c.title}</TableHead>
                ))}
                {(schema.actions.edit || schema.actions.delete) && <TableHead>操作</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.rows.map((r) => (
                <TableRow key={r.id}>
                  {schema.columns.map((c) => (
                    <TableCell className="max-w-72 break-words whitespace-normal" key={c.key}>
                      {cellValue(c, r.values[c.key])}
                    </TableCell>
                  ))}
                  {(schema.actions.edit || schema.actions.delete) && (
                    <TableCell className="row-actions-cell">
                      <RowActions
                        label={'编辑扩展记录 ' + r.id}
                        actions={[
                          ...(schema.actions.edit
                            ? [
                                {
                                  label: '编辑信息',
                                  run: () => setEditing({ id: r.id }),
                                  disabled: blocked,
                                },
                              ]
                            : []),
                          ...(schema.actions.delete
                            ? [
                                {
                                  label: '删除',
                                  run: async () => {
                                    if (
                                      await confirmAction({
                                        title: '删除插件记录？',
                                        description:
                                          '删除插件记录 #' +
                                          r.id +
                                          '？插件可能执行关联逻辑，此操作不可撤回。',
                                        confirmLabel: '删除插件记录',
                                        destructive: true,
                                      })
                                    )
                                      operation.run(async () => {
                                        const source = await extensionRecord(api, context, r.id)
                                        return deleteExtension(api, context, source)
                                      }, refresh)
                                  },
                                  disabled: blocked,
                                },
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
        {q.data && !q.isError && (
          <Pager
            page={query.page}
            size={query.size}
            total={q.data.total}
            onPage={(page) => setQuery({ ...query, page })}
            onSize={(size) => setQuery({ ...query, size, page: 1 })}
          />
        )}
      </section>
      {editing && (
        <ExtensionEditor
          context={context}
          id={editing.id}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}
    </>
  )
}
export function PluginExtensionPage() {
  const params = useParams({ strict: false }) as {
      pluginCode?: string
      _splat?: string
    },
    code = params.pluginCode ?? '',
    path = params._splat ?? '',
    { api } = useSession(),
    [context, setContext] = useState<ExtensionContext | null>(null),
    [error, setError] = useState<unknown>(null),
    [loading, setLoading] = useState(true),
    [revision, setRevision] = useState(0),
    catalog = useQuery({
      queryKey: ['plugin-extension-catalog'],
      queryFn: () => extensionCatalog(api),
    }),
    entry = catalog.data?.find((e) => e.code === code && e.path === path)
  useEffect(() => {
    let active = true
    setContext(null)
    setError(null)
    setLoading(true)
    if (entry?.kind === 'menu') {
      setLoading(false)
      return
    }
    loadExtension(api, code, path)
      .then((c) => {
        if (active) setContext(c)
      })
      .catch((e) => {
        if (active) setError(e)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [api, code, path, revision, entry?.kind])
  const navigation = (
    <>
      <Button variant="outline" asChild>
        <Link to="/plugins">返回插件管理</Link>
      </Button>
    </>
  )
  if (entry?.kind === 'menu') return <Navigate to="/plugins" replace />
  return (
    <>
      {(loading || error || !context) && (
        <PageTitle
          title={entry?.title || '插件扩展'}
          description={entry?.description || '查看插件提供的管理页面。'}
          actions={navigation}
        />
      )}
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} retry={() => setRevision((v) => v + 1)} />
      ) : context ? (
        <CrudPage
          key={code + '/' + path + '/' + revision}
          context={context}
          navigation={navigation}
          reloadContext={() => setRevision((v) => v + 1)}
        />
      ) : null}
    </>
  )
}
