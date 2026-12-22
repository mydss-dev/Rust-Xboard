import { RowActions } from '@/components/row-actions'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { failedJobs, failedPage, type FailedJob } from '@/domain/failed-jobs'
import { date } from '@/domain/format'
import { Pager, Loading, ErrorBox } from '@/components/common'
import { EditorDialog } from '@/components/editor-dialog'

import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
const labels: Record<string, string> = {
  failed: '失败',
  pending: '待执行',
  reserved: '执行中',
  completed: '已完成',
  released: '已释放',
  unknown: '未知',
}
function taskName(name: string) {
  const short = name.split('\\').at(-1) ?? name
  return (
    (
      {
        TrafficFetchJob: '流量处理',
        SendEmailJob: '邮件发送',
        OrderHandleJob: '订单处理',
      } as Record<string, string>
    )[short] ?? short
  )
}
export function FailedJobs() {
  const { api } = useSession(),
    [page, setPage] = useState(1),
    [selected, setSelected] = useState<{ row: FailedJob; readAt: number } | null>(null),
    q = useQuery({
      queryKey: ['system', 'failed-jobs'],
      queryFn: ({ signal }) => failedJobs(api, signal),
    }),
    shown = q.data ? failedPage(q.data.rows, page, 10) : null,
    detail = selected?.row
  useEffect(() => {
    if (shown && shown.page !== page) setPage(shown.page)
  }, [shown?.page, page])
  return (
    <section className="data-panel" aria-label="失败任务">
      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} retry={() => q.refetch()} />
      ) : q.data && shown ? (
        <>
          {q.data.coverage !== 'complete' && (
            <p className="p-4 text-sm text-muted-foreground" role="status">
              接口统计 {q.data.total} 条，仅能核对实际返回的 {q.data.returned} 条。
            </p>
          )}
          {shown.rows.length ? (
            <Table
              columns={['text', 'text', 'text', 'text', 'text', 'text', 'text', 'actions']}
              className="min-w-[960px]"
            >
              <TableHeader>
                <TableRow>
                  {[
                    '任务ID',
                    '任务',
                    '队列',
                    '连接',
                    '失败时间',
                    '异常分类',
                    'SQLSTATE',
                    '操作',
                  ].map((s) => (
                    <TableHead key={s}>{s}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap font-mono text-xs" title={r.id}>
                      {r.id.length > 20 ? r.id.slice(0, 8) + '…' + r.id.slice(-6) : r.id}
                    </TableCell>
                    <TableCell className="max-w-56 truncate whitespace-nowrap" title={r.name}>
                      {taskName(r.name)}
                    </TableCell>
                    <TableCell>{r.queue}</TableCell>
                    <TableCell>{r.connection}</TableCell>
                    <TableCell>{date(r.failedAt)}</TableCell>
                    <TableCell>{r.category}</TableCell>
                    <TableCell>{r.sqlState || '—'}</TableCell>
                    <TableCell className="row-actions-cell">
                      <RowActions
                        label={'查看失败任务 ' + r.id}
                        actions={[
                          {
                            label: '查看详情',
                            run: () => setSelected({ row: r, readAt: q.dataUpdatedAt }),
                          },
                        ]}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <div className="p-8 text-center">
              <p>
                {q.data.coverage === 'complete' ? '本次查询没有失败任务' : '当前窗口没有可显示记录'}
              </p>
            </div>
          )}
          <Pager
            page={shown.page}
            size={10}
            total={q.data.returned}
            onPage={(n) => {
              setSelected(null)
              setPage(n)
            }}
          />
        </>
      ) : null}
      {detail && (
        <EditorDialog
          title="失败任务详情"
          description={'查询于 ' + date(selected!.readAt / 1000)}
          dirty={false}
          busy={false}
          onClose={() => setSelected(null)}
        >
          <dl className="detail-grid break-words">
            <div>
              <dt>任务ID</dt>
              <dd className="break-all font-mono text-xs">{detail.id}</dd>
            </div>
            <div>
              <dt>任务</dt>
              <dd className="break-all font-mono text-xs">{detail.name}</dd>
            </div>
            <div>
              <dt>队列 / 连接</dt>
              <dd>
                {detail.queue} / {detail.connection}
              </dd>
            </div>
            <div>
              <dt>失败时间</dt>
              <dd>{date(detail.failedAt)}</dd>
            </div>
            <div>
              <dt>记录状态</dt>
              <dd>{labels[detail.status]}</dd>
            </div>
            <div>
              <dt>异常类别</dt>
              <dd>{detail.category}</dd>
            </div>
            <div>
              <dt>异常类型</dt>
              <dd className="break-all font-mono text-xs">{detail.exceptionClass}</dd>
            </div>
            <div>
              <dt>SQLSTATE</dt>
              <dd>{detail.sqlState ?? '未识别到'}</dd>
            </div>
          </dl>
        </EditorDialog>
      )}
    </section>
  )
}
