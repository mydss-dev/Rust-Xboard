import { RowActions } from '@/components/row-actions'
import { confirmAction } from '@/components/confirm-action'
import { toast } from 'sonner'
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import {
  themeList,
  themeSummaries,
  themeConfig,
  themeSchema,
  findTheme,
  saveTheme,
  switchTheme,
  removeTheme,
  uploadTheme,
  assertThemeRemovable,
  type ThemeRow,
  type ThemeSummary,
  type ThemePackage,
} from '@/domain/theme'
import { inspectThemePackage } from '@/domain/theme-package'
import { dynamicDraft } from '@/domain/dynamic'
import { canonical } from '@/domain/records'
import { useOperation } from '@/hooks/use-operation'
import { PageTitle, Refresh, Loading, ErrorBox, Empty, SearchBox } from '@/components/common'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { DynamicFields } from '@/components/dynamic-fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
function ThemeEditor({
  summary,
  onClose,
  onSaved,
}: {
  summary: ThemeSummary
  onClose: () => void
  onSaved: () => void
}) {
  const { api } = useSession(),
    [row, setRow] = useState<ThemeRow | null>(null),
    [values, setValues] = useState<RecordData>({}),
    [draft, setDraft] = useState<RecordData>({}),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<unknown>(null),
    operation = useOperation()
  const accept = (theme: ThemeRow, config: RecordData) => {
    setRow(theme)
    setValues(config)
    setDraft(dynamicDraft(themeSchema(theme, config), config))
  }
  const load = async (signal?: AbortSignal, reload = false) => {
    setLoading(true)
    setError(null)
    try {
      const theme = reload
        ? (await themeList(api, signal)).rows.find((r) => r.id === summary.id)
        : (await findTheme(api, summary)).row
      if (!theme) throw Error('主题已不存在，请关闭后刷新列表')
      const config = await themeConfig(api, theme.id, signal)
      if (!signal?.aborted) {
        accept(theme, config)
        operation.reset()
        if (reload) onSaved()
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
  }, [api, summary.id])
  const dirty =
    row !== null && canonical(draft) !== canonical(dynamicDraft(themeSchema(row, values), values))
  return (
    <EditorDialog
      stableLayout
      title={(row?.name ?? summary.name) + ' · 配置'}
      description=""
      dirty={dirty}
      busy={loading || operation.busy}
      blocked={error !== null || !row || operation.reviewRequired}
      onClose={onClose}
      reloadNeeded={operation.reviewRequired || !!operation.error || error !== null}
      onReload={() => void load(undefined, true)}
      saveLabel="保存配置"
      onSave={async () => {
        if (row)
          operation.run(
            () => saveTheme(api, row, values, draft),
            (saved) => {
              accept(row, saved)
              onSaved()
              onClose()
              toast.success('已保存主题配置')
            },
          )
      }}
    >
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : (
        row && (
          <>
            <p className="mb-4 text-sm text-muted-foreground">版本 {row.version}</p>
            <fieldset disabled={operation.busy || operation.reviewRequired}>
              <DynamicFields
                schema={themeSchema(row, values)}
                draft={draft}
                onChange={(key, value) => setDraft((d) => ({ ...d, [key]: value }))}
                editSecrets={true}
                plainSecrets
              />
            </fieldset>
            {!Object.keys(row.schema).length && <p>此主题没有声明配置字段。</p>}
            <OperationFeedback operation={operation} />
          </>
        )
      )}
    </EditorDialog>
  )
}
function ThemeUpload({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { api } = useSession(),
    [file, setFile] = useState<File | null>(null),
    [pack, setPack] = useState<ThemePackage | null>(null),
    [checking, setChecking] = useState(false),
    [error, setError] = useState<unknown>(null),
    operation = useOperation()
  return (
    <EditorDialog
      title="上传主题"
      description=""
      dirty={!!file}
      busy={checking || operation.busy}
      blocked={!pack || !file || operation.reviewRequired}
      onClose={onClose}
      saveLabel="上传主题"
      onSave={async () => {
        if (file && pack)
          operation.run(
            () => uploadTheme(api, file, pack),
            () => {
              setFile(null)
              setPack(null)
              onSaved()
              onClose()
              toast.success('已上传主题')
            },
          )
      }}
    >
      <label htmlFor="theme-package" className="mb-2 block text-sm font-medium">
        ZIP 主题包
      </label>
      <Input
        id="theme-package"
        type="file"
        accept=".zip,application/zip"
        disabled={operation.reviewRequired || operation.busy || checking}
        onChange={async (e) => {
          const f = e.target.files?.[0] ?? null
          setFile(f)
          setPack(null)
          setError(null)
          if (!f) return
          setChecking(true)
          try {
            setPack(await inspectThemePackage(f))
          } catch (e) {
            setError(e)
          } finally {
            setChecking(false)
          }
        }}
      />
      <p className="my-4 text-sm text-muted-foreground">
        支持 ZIP，最大 10MiB。同名主题需上传更高版本，升级保留已有配置。
      </p>
      {checking && <Loading />}
      {error !== null && <ErrorBox error={error} />}{' '}
      {pack && (
        <dl className="detail-grid">
          <div>
            <dt>主题目录</dt>
            <dd>{pack.name}</dd>
          </div>
          <div>
            <dt>版本</dt>
            <dd>{pack.version}</dd>
          </div>
        </dl>
      )}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
export function Themes() {
  const { api } = useSession(),
    cache = useQueryClient(),
    [search, setSearch] = useState(''),
    [editing, setEditing] = useState<ThemeSummary | null>(null),
    [upload, setUpload] = useState(false),
    operation = useOperation(),
    q = useQuery({
      queryKey: ['themes'],
      queryFn: async ({ signal }) => themeSummaries(await themeList(api, signal)),
    }),
    refresh = () => void cache.invalidateQueries({ queryKey: ['themes'] }),
    blocked = operation.busy || operation.reviewRequired
  const rows =
    q.data?.rows.filter((r) =>
      (r.name + ' ' + r.id + ' ' + r.description).toLowerCase().includes(search.toLowerCase()),
    ) ?? []
  return (
    <>
      <PageTitle
        title="用户端主题"
        description="用于后端内置用户端，不影响独立部署的用户端。"
        actions={
          <>
            <Refresh
              errors={[q.error]}
              busy={q.isFetching || operation.busy}
              onClick={async () => {
                const r = await q.refetch()
                if (!r.error) operation.reset()
              }}
            />
            <Button disabled={blocked} onClick={() => setUpload(true)}>
              上传主题
            </Button>
          </>
        }
      />
      <OperationFeedback operation={operation} />
      {q.data && (
        <div className="mb-5 rounded-lg border p-4 text-sm">
          <p>
            当前主题：<strong>{q.data.active || '未设置'}</strong>
          </p>
          {q.data.active && !q.data.rows.some((r) => r.id === q.data.active) && (
            <p className="mt-2 text-muted-foreground">当前主题不在可管理列表中。</p>
          )}
        </div>
      )}
      <section className="data-panel">
        <div className="toolbar">
          <SearchBox value={search} onChange={setSearch} placeholder="搜索主题目录或描述" />
        </div>
        {q.isPending ? (
          <Loading />
        ) : q.isLoadingError ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !rows.length ? (
          <Empty />
        ) : (
          <Table columns={['text', 'text', 'status', 'text', 'text', 'metric', 'actions']}>
            <TableHeader>
              <TableRow>
                {['主题', '说明', '状态', '版本', '类型', '配置项', '操作'].map((s) => (
                  <TableHead key={s}>{s}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <span className="font-medium">{row.name}</span>
                  </TableCell>
                  <TableCell className="max-w-80 whitespace-normal">
                    {row.description || '—'}
                  </TableCell>
                  <TableCell>
                    {q.data?.active === row.id ? <Badge variant="outline">当前主题</Badge> : '—'}
                  </TableCell>
                  <TableCell>{row.version}</TableCell>
                  <TableCell>{row.isSystem ? '系统' : '用户安装'}</TableCell>
                  <TableCell>{row.fieldCount}</TableCell>
                  <TableCell className="row-actions-cell">
                    <RowActions
                      label={'配置主题 ' + row.id}
                      actions={[
                        { label: '编辑配置', run: () => setEditing(row), disabled: blocked },
                        {
                          label: '设为当前',
                          run: async () => {
                            if (
                              q.data &&
                              (await confirmAction({
                                title: '切换主题？',
                                description: `将用户端主题设置为 ${row.name}？`,
                                confirmLabel: '切换主题',
                                destructive: false,
                              }))
                            )
                              operation.run(async () => {
                                const fresh = await findTheme(api, row)
                                return switchTheme(api, fresh.row, q.data!.active)
                              }, refresh)
                          },
                          disabled: blocked || q.data?.active === row.id,
                        },
                        {
                          label: '删除主题',
                          run: async () => {
                            if (
                              q.data &&
                              (await confirmAction({
                                title: '删除主题？',
                                description: `删除主题 ${row.id}？安装文件、公开资源和该主题配置会被移除，无法撤回。`,
                                confirmLabel: '删除主题',
                                destructive: true,
                              }))
                            )
                              operation.run(async () => {
                                const fresh = await findTheme(api, row)
                                assertThemeRemovable(fresh.row, fresh.list.active)
                                return removeTheme(api, fresh.row)
                              }, refresh)
                          },
                          disabled:
                            blocked || row.isSystem || !row.canDelete || q.data?.active === row.id,
                        },
                      ]}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
      {editing && (
        <ThemeEditor
          key={editing.id}
          summary={editing}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}{' '}
      {upload && <ThemeUpload onClose={() => setUpload(false)} onSaved={refresh} />}
    </>
  )
}
