import { useState, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import {
  logList,
  logQuery,
  logTitles,
  initialLogFilters,
  templateNames,
  type LogKind,
  type LogRow,
} from '@/domain/system-logs'
import { date, text } from '@/domain/format'
import { Button } from '@/components/ui/button'
import { DateTimeField } from '@/components/date-time-field'
import { ToolbarFilters } from '@/components/toolbar-filters'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from '@/components/ui/table'
import {
  PageTitle,
  Refresh,
  Loading,
  ErrorBox,
  Empty,
  NativeSelect,
  SearchBox,
  Pager,
} from '@/components/common'
import { RowActions } from '@/components/row-actions'
import { EditorDialog } from '@/components/editor-dialog'
import { LogCleanup } from './log-cleanup'
import { refreshLogPages } from '@/domain/system-logs'
const schemas = {
  job: [
    ['job_name', '任务'],
    ['queue', '队列'],
    ['attempts', '尝试次数'],
    ['duration_ms', '耗时'],
    ['started_at', '开始时间'],
    ['finished_at', '结束时间'],
    ['error', '失败原因'],
  ],
  login: [
    ['email', '邮箱'],
    ['user_id', '用户 ID'],
    ['ip', 'IP'],
    ['device', '设备'],
    ['created_at', '登录时间'],
    ['failure_reason', '失败原因'],
    ['user_agent', 'User-Agent'],
  ],
  mail: [
    ['email', '收件人'],
    ['subject', '主题'],
    ['template_name', '模板'],
    ['created_at', '发送时间'],
    ['error', '失败原因'],
  ],
}
function cell(row: LogRow, key: string) {
  if (key === 'duration_ms') return text(row[key]) + ' ms'
  if (key.endsWith('_at')) return date(row[key])
  return text(row[key])
}
export function SystemLogs({ kind }: { kind: LogKind }) {
  const { api } = useSession()
  const cache = useQueryClient()
  const [filters, setFilters] = useState(initialLogFilters),
    [draft, setDraft] = useState(initialLogFilters)
  const [error, setError] = useState<unknown>(null),
    [detail, setDetail] = useState<LogRow | null>(null),
    [cleanup, setCleanup] = useState(false)
  const q = useQuery({
    queryKey: ['system-logs', kind, filters],
    queryFn: ({ signal }) => logList(api, kind, filters, signal),
  })
  useEffect(() => {
    if (q.data && filters.current > q.data.lastPage)
      setFilters((f) => ({ ...f, current: q.data!.lastPage }))
  }, [q.data, filters.current])
  const title = logTitles[kind],
    columns = schemas[kind].filter(
      ([key]) =>
        key !== 'user_agent' && key !== 'user_id' && !(kind === 'job' && key === 'finished_at'),
    )
  function apply() {
    try {
      const next = { ...draft, current: 1, size: filters.size }
      logQuery(kind, next)
      setFilters(next)
      setError(null)
      setDetail(null)
    } catch (e) {
      setError(e)
    }
  }
  function reset() {
    const next = { ...initialLogFilters, size: filters.size }
    setDraft(next)
    setFilters(next)
    setError(null)
    setDetail(null)
  }
  return (
    <>
      <PageTitle
        title={title}
        description=""
        actions={
          <>
            <Refresh errors={[q.error]} busy={q.isFetching} onClick={() => void q.refetch()} />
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
            apply()
          }}
        >
          <SearchBox
            aria-label="搜索日志"
            placeholder={
              kind === 'job'
                ? '搜索任务或队列'
                : kind === 'login'
                  ? '搜索邮箱或 IP'
                  : '搜索邮箱或主题'
            }
            value={draft.keyword}
            onChange={(keyword) => setDraft((d) => ({ ...d, keyword }))}
          />
          <NativeSelect
            label="执行结果"
            value={draft.success}
            onChange={(success) => setDraft((d) => ({ ...d, success }))}
            options={[
              ['all', '全部结果'],
              ['success', '成功'],
              ['failure', '失败'],
            ]}
          />
          {kind === 'mail' && (
            <ToolbarFilters
              active={[draft.template, draft.start, draft.end].filter(Boolean).length}
            >
              <NativeSelect
                label="邮件模板"
                value={draft.template}
                onChange={(template) => setDraft((d) => ({ ...d, template }))}
                options={[
                  ['', '全部模板'],
                  ...templateNames.map((v) => [v, v] as [string, string]),
                ]}
              />
              <div className="w-36 min-w-0 max-sm:w-full">
                <DateTimeField
                  dateOnly
                  label="开始日期"
                  emptyLabel="开始日期"
                  value={draft.start}
                  onChange={(start) => setDraft((d) => ({ ...d, start }))}
                />
              </div>
              <div className="w-36 min-w-0 max-sm:w-full">
                <DateTimeField
                  dateOnly
                  label="结束日期"
                  emptyLabel="结束日期"
                  value={draft.end}
                  onChange={(end) => setDraft((d) => ({ ...d, end }))}
                />
              </div>
            </ToolbarFilters>
          )}
          <Button type="submit" variant="outline" disabled={q.isFetching}>
            查询
          </Button>
          <Button type="button" variant="outline" onClick={reset}>
            清除筛选
          </Button>
        </form>
        {error != null && <ErrorBox error={error} />}
        {q.isPending ? (
          <Loading />
        ) : q.isError ? (
          <ErrorBox error={q.error} retry={() => void q.refetch()} />
        ) : !q.data.data.length ? (
          <Empty
            filtered={
              !!filters.keyword ||
              filters.success !== 'all' ||
              !!filters.template ||
              !!filters.start ||
              !!filters.end
            }
          />
        ) : (
          <Table columns={[...columns.map(() => 'text' as const), 'status', 'actions']}>
            <TableHeader>
              <TableRow>
                {columns.map(([key, label]) => (
                  <TableHead key={key}>{label}</TableHead>
                ))}
                <TableHead>结果</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.data.map((row) => (
                <TableRow key={row.id}>
                  {columns.map(([key]) => (
                    <TableCell key={key}>
                      <span className="block max-w-64 truncate" title={cell(row, key)}>
                        {cell(row, key)}
                      </span>
                    </TableCell>
                  ))}
                  <TableCell>
                    <Badge variant={row.success ? 'outline' : 'destructive'}>
                      {row.success ? '成功' : '失败'}
                    </Badge>
                  </TableCell>
                  <TableCell className="row-actions-cell">
                    <RowActions
                      label={'查看日志 ' + row.id}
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
            size={filters.size}
            total={q.data.total}
            onPage={(current) => setFilters((f) => ({ ...f, current }))}
            onSize={(size) => setFilters((f) => ({ ...f, size, current: 1 }))}
          />
        )}
      </section>
      {detail && (
        <EditorDialog
          title={title + ' #' + detail.id}
          description=""
          dirty={false}
          busy={false}
          onClose={() => setDetail(null)}
        >
          <dl className="detail-grid">
            {schemas[kind].map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd className="whitespace-pre-wrap break-all">{cell(detail, key)}</dd>
              </div>
            ))}
            <div>
              <dt>结果</dt>
              <dd>{detail.success ? '成功' : '失败'}</dd>
            </div>
          </dl>
        </EditorDialog>
      )}
      {cleanup && (
        <LogCleanup
          kind={kind}
          title={title}
          onClose={() => setCleanup(false)}
          onDeleted={async () => {
            setDetail(null)
            await refreshLogPages(cache, ['system-logs', kind])
            setFilters((f) => ({ ...f, current: 1 }))
          }}
        />
      )}
    </>
  )
}
