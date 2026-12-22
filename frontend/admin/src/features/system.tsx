import { useId, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { systemStatus, queueStats, queueWorkload, periodLabel } from '@/domain/system'
import { FailedJobs } from '@/features/failed-jobs'
import { date, text } from '@/domain/format'
import { Refresh, Loading, ErrorBox, Empty } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EditorDialog } from '@/components/editor-dialog'
import { PageLayout, PageActions } from '@/components/page-layout'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'

export function QueueMonitor() {
  const { api } = useSession()
  const [showFailed, setShowFailed] = useState(false)
  const stats = useQuery({
    queryKey: ['system', 'stats'],
    queryFn: ({ signal }) => queueStats(api, signal),
    refetchInterval: 30_000,
  })
  const data = stats.data
  return (
    <Card aria-labelledby="queue-monitor-heading">
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle id="queue-monitor-heading">队列监控</CardTitle>
        <Refresh manual busy={stats.isFetching} onClick={() => void stats.refetch()} />
      </CardHeader>
      <CardContent>
        {stats.isPending ? (
          <Loading shape="metrics" count={4} />
        ) : stats.error || !data ? (
          <ErrorBox error={stats.error ?? Error('未取得队列统计')} />
        ) : (
          <>
            <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2 [&_dt]:text-muted-foreground [&_dd]:mt-1">
              <div>
                <dt>运行状态</dt>
                <dd>
                  <Badge variant={data.status === false ? 'destructive' : 'outline'}>
                    {data.status === true ? '正常' : data.status === false ? '异常' : '未知'}
                  </Badge>
                </dd>
              </div>
              <div>
                <dt>队列等待</dt>
                <dd>
                  {data.waits.length
                    ? data.waits.map(({ name, seconds }, i) => (
                        <div key={name + i} className="break-all">
                          {name} · {seconds == null ? '—' : text(seconds) + ' 秒'}
                        </div>
                      ))
                    : '—'}
                </dd>
              </div>
              {[
                [
                  data.recentPeriod == null
                    ? '最近任务'
                    : '近' + periodLabel(data.recentPeriod) + '任务',
                  text(data.recentJobs),
                ],
                ['每分钟处理', text(data.jobsPerMinute)],
                [
                  '工作进程',
                  text(data.processes) +
                    (data.pausedMasters == null ? '' : ' · 已暂停主进程 ' + data.pausedMasters),
                ],
                [
                  data.failedPeriod == null
                    ? '最近失败任务'
                    : '近' + periodLabel(data.failedPeriod) + '失败任务',
                  text(data.failedJobs),
                ],
                ['用时最长的队列', data.maxRuntime],
                ['处理量最高的队列', data.maxThroughput],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className="break-all">{value}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
        <Button
          className="mt-4"
          type="button"
          variant="outline"
          onClick={() => setShowFailed(true)}
        >
          查看失败任务
        </Button>
      </CardContent>
      {showFailed && (
        <EditorDialog
          stableLayout
          size="wide"
          title="失败任务"
          description=""
          dirty={false}
          busy={false}
          onClose={() => setShowFailed(false)}
        >
          <FailedJobs />
        </EditorDialog>
      )}
    </Card>
  )
}

function State({
  value,
  running = '正常',
  stopped,
}: {
  value: boolean | null | undefined
  running?: string
  stopped: string
}) {
  return (
    <Badge variant="outline">{value === true ? running : value === false ? stopped : '未知'}</Badge>
  )
}
function Overview() {
  const { api } = useSession(),
    status = useQuery({
      queryKey: ['system', 'status'],
      queryFn: ({ signal }) => systemStatus(api, signal),
    }),
    stats = useQuery({
      queryKey: ['system', 'stats'],
      queryFn: ({ signal }) => queueStats(api, signal),
      refetchInterval: 30_000,
    })
  return (
    <>
      <PageActions>
        {(status.error || stats.error) && (
          <Refresh
            manual
            busy={status.isFetching || stats.isFetching}
            onClick={() => {
              void status.refetch()
              void stats.refetch()
            }}
          />
        )}
      </PageActions>
      <section className="rounded-lg border p-5" aria-labelledby="system-service-heading">
        <h2 id="system-service-heading" className="mb-4 font-semibold">
          服务概况
        </h2>
        {status.isPending ? (
          <Loading shape="details" />
        ) : status.error ? (
          <ErrorBox error={status.error} />
        ) : (
          <dl className="grid gap-6 text-sm sm:grid-cols-3 [&_dt]:text-muted-foreground [&_dd]:mt-2">
            <div>
              <dt>定时任务</dt>
              <dd>
                <State value={status.data.schedule} stopped="未检测到运行" />
              </dd>
            </div>
            <div>
              <dt>队列服务</dt>
              <dd>
                <State value={status.data.horizon} running="运行中" stopped="未运行或已暂停" />
              </dd>
            </div>
            <div>
              <dt>定时任务最近运行</dt>
              <dd>{date(status.data.lastRuntime)}</dd>
            </div>
          </dl>
        )}
      </section>
      <section aria-label="队列统计">
        <h2 className="mb-4 font-semibold">队列统计</h2>
        {stats.isPending ? (
          <Loading shape="metrics" count={4} />
        ) : stats.error ? (
          <ErrorBox error={stats.error} />
        ) : (
          <>
            <div className="metric-grid">
              {[
                ['每分钟处理', text(stats.data.jobsPerMinute), ''],
                [
                  '最近失败任务',
                  text(stats.data.failedJobs),
                  stats.data.failedPeriod == null
                    ? ''
                    : '最近' + periodLabel(stats.data.failedPeriod),
                ],
                [
                  '最近任务',
                  text(stats.data.recentJobs),
                  stats.data.recentPeriod == null
                    ? ''
                    : '最近' + periodLabel(stats.data.recentPeriod),
                ],
                [
                  '工作进程',
                  text(stats.data.processes),
                  stats.data.pausedMasters == null
                    ? ''
                    : '暂停的主进程：' + stats.data.pausedMasters,
                ],
              ].map(([label, value, hint]) => (
                <Card className="py-0" key={label}>
                  <CardContent className="metric">
                    <span>{label}</span>
                    <strong>{value}</strong>
                    {hint && <p>{hint}</p>}
                  </CardContent>
                </Card>
              ))}
            </div>
            <dl className="grid gap-6 rounded-lg border p-4 text-sm sm:grid-cols-3 [&_dt]:text-muted-foreground [&_dd]:mt-2">
              <div>
                <dt>队列等待</dt>
                <dd>
                  {stats.data.waits.length
                    ? stats.data.waits.map((row) => (
                        <div key={row.name} className="break-all">
                          {row.name} · {text(row.seconds)} 秒
                        </div>
                      ))
                    : '—'}
                </dd>
              </div>
              <div>
                <dt>运行时间最高的队列</dt>
                <dd className="break-all">{stats.data.maxRuntime}</dd>
              </div>
              <div>
                <dt>处理量最高的队列</dt>
                <dd className="break-all">{stats.data.maxThroughput}</dd>
              </div>
            </dl>
          </>
        )}
      </section>
    </>
  )
}

function QueueProcesses() {
  const { api } = useSession()
  const workload = useQuery({
    queryKey: ['system', 'workload'],
    queryFn: ({ signal }) => queueWorkload(api, signal),
  })
  return (
    <div className="data-panel" aria-label="队列负载" role="region">
      {workload.isPending ? (
        <Loading />
      ) : workload.error ? (
        <ErrorBox error={workload.error} retry={() => workload.refetch()} />
      ) : !workload.data.length ? (
        <Empty />
      ) : (
        <Table columns={['text', 'metric', 'metric', 'metric']}>
          <TableHeader>
            <TableRow>
              {['队列', '待处理任务', '预计等待（秒）', '工作进程'].map((label) => (
                <TableHead key={label}>{label}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {workload.data.map((row, i) => (
              <TableRow key={row.name + i}>
                <TableCell className="font-mono text-xs">{row.name}</TableCell>
                <TableCell>{text(row.length)}</TableCell>
                <TableCell>{text(row.wait)}</TableCell>
                <TableCell>{text(row.processes)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}

function StatusDetails({
  title,
  openLabel,
  children,
}: {
  title: string
  openLabel: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const headingId = useId()
  return (
    <section className="rounded-lg border p-4 sm:p-5" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={headingId} className="font-semibold">
          {title}
        </h2>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? '收起' + title : openLabel}
        </Button>
      </div>
      <div id={panelId} hidden={!open} className={open ? 'mt-4 min-w-0' : undefined}>
        {open && children}
      </div>
    </section>
  )
}

export function System() {
  return (
    <PageLayout title="运行状态" description="">
      <div className="grid min-w-0 gap-5">
        <Overview />
        <StatusDetails title="队列进程" openLabel="查看队列负载">
          <QueueProcesses />
        </StatusDetails>
        <StatusDetails title="失败任务" openLabel="查看失败任务">
          <FailedJobs />
        </StatusDetails>
      </div>
    </PageLayout>
  )
}
