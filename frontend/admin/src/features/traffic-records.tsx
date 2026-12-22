import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { localDay } from '@/domain/statistics'
import {
  resetLogs,
  exportResetLogs,
  resetTypes,
  resetSources,
  resetSourceLabel,
  resetQuery,
  type ResetFilters,
} from '@/domain/traffic-records'
import { traffic, date, text } from '@/domain/format'
import {
  Refresh,
  ErrorBox,
  Loading,
  Empty,
  Pager,
  NativeSelect,
  SearchBox,
} from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DateTimeField } from '@/components/date-time-field'
import { PageLayout, PageActions } from '@/components/page-layout'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
import { toast } from 'sonner'
const initial: ResetFilters = {
  page: 1,
  size: 20,
  userId: '',
  email: '',
  type: '',
  source: '',
  start: '',
  end: '',
}
function ResetRecords() {
  const { api } = useSession(),
    [filter, setFilter] = useState(initial),
    [draft, setDraft] = useState(initial),
    [exporting, setExporting] = useState(false),
    [error, setError] = useState<unknown>(null),
    q = useQuery({
      queryKey: ['reset-logs', filter],
      queryFn: ({ signal }) => resetLogs(api, filter, signal),
    })
  async function download() {
    if (exporting) return
    setExporting(true)
    setError(null)
    try {
      const { blob, count } = await exportResetLogs(api, filter),
        url = URL.createObjectURL(blob),
        link = document.createElement('a')
      link.href = url
      link.download = 'traffic-reset-logs-' + localDay(new Date()) + '.csv'
      document.body.append(link)
      try {
        link.click()
        toast.success('已导出 ' + count + ' 条日志')
      } finally {
        link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
    } catch (e) {
      setError(e)
    } finally {
      setExporting(false)
    }
  }
  useEffect(() => {
    if (q.data && filter.page > q.data.lastPage)
      setFilter((f) => ({ ...f, page: q.data!.lastPage }))
  }, [q.data, filter.page])
  const hasFilters = Boolean(
    filter.userId || filter.email || filter.type || filter.source || filter.start || filter.end,
  )
  return (
    <>
      <section className="data-panel">
        <form
          className="grid grid-cols-2 items-end gap-3 border-b p-4 xl:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault()
            try {
              resetQuery(draft)
              setError(null)
              setFilter({ ...draft, page: 1, size: filter.size })
            } catch (e) {
              setError(e)
            }
          }}
        >
          <div className="grid gap-2 text-sm [&_select]:w-full">
            <span>重置类型</span>
            <NativeSelect
              label="重置类型"
              value={draft.type}
              onChange={(type) => {
                setDraft((d) => ({ ...d, type }))
                setFilter((f) => ({ ...f, type, page: 1 }))
                setError(null)
              }}
              options={[['', '全部类型'], ...resetTypes]}
            />
          </div>
          <div className="grid gap-2 text-sm [&_select]:w-full">
            <span>触发来源</span>
            <NativeSelect
              label="触发来源"
              value={draft.source}
              onChange={(source) => {
                setDraft((d) => ({ ...d, source }))
                setFilter((f) => ({ ...f, source, page: 1 }))
                setError(null)
              }}
              options={[['', '全部来源'], ...resetSources]}
            />
          </div>
          <label className="grid gap-2 text-sm">
            <span>用户 ID</span>
            <Input
              aria-label="日志用户 ID"
              inputMode="numeric"
              placeholder="用户 ID"
              value={draft.userId}
              onChange={(e) => setDraft({ ...draft, userId: e.target.value })}
            />
          </label>
          <label className="grid gap-2 text-sm">
            <span>邮箱</span>
            <SearchBox
              aria-label="日志邮箱关键词"
              placeholder="邮箱关键词"
              value={draft.email}
              onChange={(email) => setDraft({ ...draft, email })}
            />
          </label>
          <div className="grid min-w-0 gap-2 text-sm">
            <span>开始日期</span>
            <DateTimeField
              dateOnly
              label="日志开始日期"
              value={draft.start}
              onChange={(start) => setDraft((previous) => ({ ...previous, start }))}
            />
          </div>
          <div className="grid min-w-0 gap-2 text-sm">
            <span>结束日期</span>
            <DateTimeField
              dateOnly
              label="日志结束日期"
              value={draft.end}
              onChange={(end) => setDraft((previous) => ({ ...previous, end }))}
            />
          </div>
          <div className="col-span-2 flex flex-wrap justify-end gap-2">
            <Button variant="outline" type="submit" disabled={q.isFetching}>
              查询
            </Button>
            {hasFilters && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setDraft({ ...initial, size: filter.size })
                  setFilter({ ...initial, size: filter.size })
                  setError(null)
                }}
              >
                清除筛选
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={exporting || q.isFetching || !q.data?.total}
              onClick={download}
            >
              {exporting ? '导出中…' : '导出日志'}
            </Button>
          </div>
        </form>
        <PageActions>
          <Refresh
            errors={[q.error]}
            busy={q.isFetching}
            onClick={() => {
              void q.refetch()
            }}
          />
        </PageActions>
        {error !== null && <ErrorBox error={error} />}
        {q.isPending ? (
          <Loading />
        ) : q.isError ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !q.data.rows.length ? (
          <Empty filtered={hasFilters} />
        ) : (
          <Table columns={['text', 'text', 'text', 'text', 'text', 'metric', 'metric']}>
            <TableHeader>
              <TableRow>
                {['日志ID', '用户', '重置时间', '类型', '来源', '重置前', '重置后'].map((v) => (
                  <TableHead key={v}>{v}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.rows.map((r, i) => (
                <TableRow key={r.id ?? i}>
                  <TableCell className="text-muted-foreground">{text(r.id)}</TableCell>
                  <TableCell>
                    {r.user}
                    {r.userId != null && (
                      <span className="ml-2 text-xs text-muted-foreground">#{r.userId}</span>
                    )}
                  </TableCell>
                  <TableCell>{date(r.time)}</TableCell>
                  <TableCell>{resetTypes.find(([k]) => k === r.type)?.[1] ?? r.type}</TableCell>
                  <TableCell>{resetSourceLabel(r.source)}</TableCell>
                  <TableCell>{traffic(r.old.total)}</TableCell>
                  <TableCell>{traffic(r.next.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {q.data && !q.isError && (
          <Pager
            page={filter.page}
            size={filter.size}
            total={q.data.total}
            onPage={(n) => setFilter({ ...filter, page: n })}
            onSize={(n) => setFilter({ ...filter, size: n, page: 1 })}
          />
        )}
      </section>
    </>
  )
}
export function TrafficRecords() {
  return (
    <PageLayout title="流量重置日志" description="">
      <ResetRecords />
    </PageLayout>
  )
}
