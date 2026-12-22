import { RowActions } from '@/components/row-actions'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { queueMasters, type QueueMaster } from '@/domain/queue-masters'
import { Refresh, Loading, ErrorBox, Empty, Pager } from '@/components/common'
import { EditorDialog } from '@/components/editor-dialog'
import { PageActions } from '@/components/page-layout'
import { date } from '@/domain/format'

import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
function Status({ value }: { value: string }) {
  return (
    <Badge variant="outline">
      {(
        { running: '运行中', paused: '已暂停', inactive: '未启动', unknown: '未知' } as Record<
          string,
          string
        >
      )[value] ?? '未知'}
    </Badge>
  )
}
export function QueueMasters() {
  const { api } = useSession(),
    [page, setPage] = useState(1),
    [size, setSize] = useState(10),
    [selected, setSelected] = useState<{ row: QueueMaster; readAt: number } | null>(null)
  const q = useQuery({
    queryKey: ['system', 'masters'],
    queryFn: ({ signal }) => queueMasters(api, signal),
    staleTime: 0,
  })
  const rows = q.data ?? [],
    last = Math.max(1, Math.ceil(rows.length / size)),
    detail = selected?.row
  useEffect(() => {
    if (!q.error && page > last) setPage(last)
  }, [last, page, q.error])
  return (
    <section className="data-panel" aria-label="队列主进程">
      <PageActions>
        {q.error && <Refresh manual busy={q.isFetching} onClick={() => void q.refetch()} />}
      </PageActions>
      <div className="flex flex-wrap items-start justify-between gap-3 p-5">
        <div>
          <h2 className="font-semibold">队列主进程</h2>
        </div>
      </div>
      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} />
      ) : !rows.length ? (
        <Empty />
      ) : (
        <>
          <Table columns={['text', 'text', 'text', 'status', 'metric', 'metric', 'actions']}>
            <TableHeader>
              <TableRow>
                {['主进程', '环境', '进程ID', '状态', '管理进程', '工作进程', '操作'].map((s) => (
                  <TableHead key={s}>{s}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice((page - 1) * size, page * size).map((row) => (
                <TableRow key={row.name}>
                  <TableCell className="font-mono text-xs">{row.name}</TableCell>
                  <TableCell>{row.environment}</TableCell>
                  <TableCell>{row.pid ?? '—'}</TableCell>
                  <TableCell>
                    <Status value={row.status} />
                  </TableCell>
                  <TableCell>{row.supervisors.length}</TableCell>
                  <TableCell>{row.processCount}</TableCell>
                  <TableCell className="row-actions-cell">
                    <RowActions
                      label={'查看主进程 ' + row.name}
                      actions={[
                        {
                          label: '查看详情',
                          run: () => setSelected({ row, readAt: q.dataUpdatedAt }),
                        },
                      ]}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Pager
            page={page}
            size={size}
            total={rows.length}
            onPage={setPage}
            onSize={(n) => {
              setSize(n)
              setPage(1)
            }}
          />
        </>
      )}
      {detail && (
        <EditorDialog
          title="主进程详情"
          description={detail.name + ' · ' + date(selected!.readAt / 1000)}
          dirty={false}
          busy={false}
          onClose={() => setSelected(null)}
        >
          <p className="mb-4 text-sm">
            环境：{detail.environment} · 进程ID：{detail.pid ?? '—'} ·{' '}
            <Status value={detail.status} />
          </p>
          {!detail.supervisors.length ? (
            <Empty />
          ) : (
            <Table columns={['text', 'status', 'text', 'text', 'metric']}>
              <TableHeader>
                <TableRow>
                  {['管理进程', '状态', '进程ID', '配置队列', '工作进程分布'].map((s) => (
                    <TableHead key={s}>{s}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {detail.supervisors.map((s, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-mono text-xs">{s.name}</TableCell>
                    <TableCell>
                      <Status value={s.status} />
                    </TableCell>
                    <TableCell>{s.pid ?? '—'}</TableCell>
                    <TableCell>{s.queues}</TableCell>
                    <TableCell>
                      {s.processes.length
                        ? s.processes.map((p) => p.name + '：' + p.count).join('；')
                        : '0'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </EditorDialog>
      )}
    </section>
  )
}
