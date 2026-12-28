import { RowActions } from '@/components/row-actions'
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import {
  auditList,
  auditQuery,
  auditActionOptions,
  auditActionLabel,
  type AuditFilters,
  type AuditRow,
} from '@/domain/audit'
import { date, text } from '@/domain/format'
import {
  PageTitle,
  Refresh,
  Pager,
  ErrorBox,
  Loading,
  Empty,
  NativeSelect,
} from '@/components/common'
import { EditorDialog } from '@/components/editor-dialog'
import { Input } from '@/components/ui/input'
import { SearchBox } from '@/components/common'
import { Button } from '@/components/ui/button'
import { LogCleanup } from './log-cleanup'
import { refreshLogPages } from '@/domain/system-logs'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
const initial: AuditFilters = { current: 1, pageSize: 20, action: '', adminId: '', keyword: '' }
export function Audit() {
  const { api } = useSession(),
    cache = useQueryClient(),
    [filters, setFilters] = useState(initial),
    [draft, setDraft] = useState(initial),
    [error, setError] = useState<unknown>(null),
    [detail, setDetail] = useState<AuditRow | null>(null),
    [cleanup, setCleanup] = useState(false)
  const q = useQuery({
    queryKey: ['audit', filters],
    queryFn: ({ signal }) => auditList(api, filters, signal),
  })
  useEffect(() => {
    if (q.data && filters.current > q.data.lastPage)
      setFilters((f) => ({ ...f, current: q.data.lastPage }))
  }, [q.data, filters.current])
  useEffect(() => {
    if (q.isError) setDetail(null)
  }, [q.isError])
  return (
    <>
      <PageTitle
        title="审计日志"
        description=""
        actions={
          <>
            <Refresh
              errors={[q.error]}
              busy={q.isFetching}
              onClick={() => {
                setDetail(null)
                void q.refetch()
              }}
            />
            <Button variant="outline" onClick={() => setCleanup(true)}>
              清理日志
            </Button>
          </>
        }
      />
      <section className="data-panel">
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault()
            try {
              auditQuery(draft)
              setError(null)
              setDetail(null)
              setFilters({ ...draft, current: 1, pageSize: filters.pageSize })
            } catch (e) {
              setError(e)
            }
          }}
        >
          <NativeSelect
            label="操作类型"
            value={draft.action}
            onChange={(action) => {
              setDraft((d) => ({ ...d, action }))
              setFilters((f) => ({ ...f, action, current: 1 }))
              setDetail(null)
              setError(null)
            }}
            options={[
              ['', '全部操作'],
              ...Array.from(
                new Map([
                  ...auditActionOptions,
                  ...(q.data?.data ?? []).map(
                    (r) => [r.action, auditActionLabel(r.action)] as [string, string],
                  ),
                  ...(draft.action
                    ? [[draft.action, auditActionLabel(draft.action)] as [string, string]]
                    : []),
                ]),
              ),
            ]}
          />
          <Input
            className="max-w-40"
            aria-label="管理员 ID"
            placeholder="管理员 ID"
            inputMode="numeric"
            value={draft.adminId}
            onChange={(e) => setDraft({ ...draft, adminId: e.target.value })}
          />
          <SearchBox
            onClear={
              draft.keyword || filters.keyword
                ? () => {
                    setDraft({ ...draft, keyword: '' })
                    setFilters({ ...filters, current: 1, keyword: '' })
                    setError(null)
                    setDetail(null)
                  }
                : undefined
            }
            aria-label="请求关键词"
            placeholder="搜索操作名"
            value={draft.keyword}
            onChange={(keyword) => setDraft({ ...draft, keyword })}
          />
          <Button variant="outline" type="submit" disabled={q.isFetching}>
            查询
          </Button>
          {(filters.action || filters.adminId) && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDraft({ ...initial, pageSize: filters.pageSize })
                setFilters({ ...initial, pageSize: filters.pageSize })
                setError(null)
                setDetail(null)
              }}
            >
              清除筛选
            </Button>
          )}
        </form>
        {error != null && <ErrorBox error={error} />}
        {q.isPending ? (
          <Loading />
        ) : q.isError ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !q.data?.data.length ? (
          <Empty filtered={!!filters.action || !!filters.adminId || !!filters.keyword} />
        ) : (
          <Table columns={['text', 'text', 'text', 'text', 'text', 'actions']}>
            <TableHeader>
              <TableRow>
                {['操作类型', '管理员', '方法', 'IP', '时间', '操作'].map((s) => (
                  <TableHead key={s}>{s}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.data.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{auditActionLabel(row.action)}</TableCell>
                  <TableCell>{row.admin}</TableCell>
                  <TableCell>{row.method}</TableCell>
                  <TableCell>{row.ip}</TableCell>
                  <TableCell>{date(row.createdAt)}</TableCell>
                  <TableCell className="row-actions-cell">
                    <RowActions
                      label={`查看日志 ${row.id}`}
                      actions={[{ label: '查看详情', run: () => setDetail(row) }]}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {!q.isError && q.data && (
          <Pager
            page={filters.current}
            size={filters.pageSize}
            total={q.data.total}
            onPage={(n) => {
              setDetail(null)
              setFilters({ ...filters, current: n })
            }}
            onSize={(n) => {
              setDetail(null)
              setFilters({ ...filters, current: 1, pageSize: n })
            }}
          />
        )}
      </section>
      {cleanup && (
        <LogCleanup
          kind="audit"
          title="审计日志"
          onClose={() => setCleanup(false)}
          onDeleted={async () => {
            setDetail(null)
            await refreshLogPages(cache, ['audit'])
            setFilters((f) => ({ ...f, current: 1 }))
          }}
        />
      )}
      {detail && (
        <EditorDialog
          title={`审计日志 #${detail.id}`}
          description=""
          dirty={false}
          busy={false}
          onClose={() => setDetail(null)}
        >
          <dl className="detail-grid">
            <div>
              <dt>操作</dt>
              <dd>{auditActionLabel(detail.action)}</dd>
            </div>
            <div>
              <dt>方法</dt>
              <dd>{detail.method}</dd>
            </div>
            <div>
              <dt>管理员</dt>
              <dd>
                #{text(detail.adminId)} · {detail.admin}
              </dd>
            </div>
            <div>
              <dt>IP</dt>
              <dd>{detail.ip}</dd>
            </div>
            <div>
              <dt>时间</dt>
              <dd>{date(detail.createdAt)}</dd>
            </div>
            <div>
              <dt>请求路径</dt>
              <dd className="break-all">{detail.path}</dd>
            </div>
          </dl>
          <h3 className="mt-6 mb-2 font-medium">请求参数</h3>
          <pre
            className="max-w-full overflow-auto rounded-md border bg-muted/30 p-4 text-xs whitespace-pre-wrap break-all"
            data-audit-detail
          >
            {JSON.stringify(detail.request, null, 2)}
          </pre>
        </EditorDialog>
      )}
    </>
  )
}
