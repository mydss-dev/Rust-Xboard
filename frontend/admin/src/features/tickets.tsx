import { RowActions } from '@/components/row-actions'
import { ToolbarFilters } from '@/components/toolbar-filters'
import { navigationLabel } from '@/app/navigation'
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import {
  closeTicket,
  ticketDetail,
  ticketList,
  ticketQuery,
  type TicketFilters,
} from '@/domain/ticket'
import { useOperation } from '@/hooks/use-operation'
import { OperationFeedback } from '@/components/editor-dialog'
import { confirmAction } from '@/components/confirm-action'
import { date, text } from '@/domain/format'
import { TicketDialog } from '@/features/ticket-dialog'
import {
  PageTitle,
  Refresh,
  NativeSelect,
  Pager,
  Loading,
  ErrorBox,
  Empty,
} from '@/components/common'
import { Button } from '@/components/ui/button'
import { SearchBox } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
export function Tickets() {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation(),
    [filters, setFilters] = useState<TicketFilters>({
      current: 1,
      pageSize: 20,
      status: 'all',
      reply: 'all',
      level: 'all',
      keyword: '',
    }),
    [keyword, setKeyword] = useState(''),
    [error, setError] = useState<unknown>(null),
    [id, setId] = useState<unknown | null>(null),
    q = useQuery({
      queryKey: ['tickets', filters],
      queryFn: ({ signal }) => ticketList(api, filters, signal),
    })
  useEffect(() => {
    const data = q.data
    if (data && filters.current > data.last_page)
      setFilters((f) => ({ ...f, current: data.last_page }))
  }, [q.data, filters.current])
  function search(e: React.FormEvent) {
    e.preventDefault()
    try {
      const next = {
        ...filters,
        current: 1,
        keyword: keyword.trim(),
      }
      ticketQuery(next)
      setError(null)
      setFilters(next)
    } catch (e) {
      setError(e)
    }
  }
  function accept(_row: RecordData) {
    void cache.invalidateQueries({ queryKey: ['tickets'] })
  }
  async function finishTicket(row: RecordData) {
    if (
      !(await confirmAction({
        title: '结束工单？',
        description: `工单 #${row.id} · ${row.subject}`,
        confirmLabel: '结束工单',
        destructive: true,
      }))
    )
      return
    await operation.run(
      async () => closeTicket(api, await ticketDetail(api, row.id)),
      async () => {
        await cache.invalidateQueries({ queryKey: ['tickets'] })
        toast.success('已结束工单')
      },
    )
  }
  return (
    <>
      <PageTitle
        title={navigationLabel('/tickets')}
        description=""
        actions={
          <Refresh
            errors={[q.error, operation.error]}
            busy={q.isFetching || operation.busy}
            onClick={async () => {
              const result = await q.refetch()
              if (!result.error) operation.reset()
            }}
          />
        }
      />
      {error != null && <ErrorBox error={error} />}
      <OperationFeedback operation={{ ...operation, verified: false }} />
      <section className="data-panel">
        <form className="toolbar toolbar-filters-first" onSubmit={search}>
          <ToolbarFilters
            active={
              Number(filters.status !== 'all') +
              Number(filters.reply !== 'all') +
              Number((filters.level ?? 'all') !== 'all')
            }
          >
            <NativeSelect
              label="工单状态"
              value={filters.status}
              onChange={(v) =>
                setFilters({ ...filters, current: 1, status: v as TicketFilters['status'] })
              }
              options={[
                ['all', '全部工单'],
                ['0', '处理中'],
                ['1', '已关闭'],
              ]}
            />
            <NativeSelect
              label="回复状态"
              value={filters.reply}
              onChange={(v) =>
                setFilters({ ...filters, current: 1, reply: v as TicketFilters['reply'] })
              }
              options={[
                ['all', '全部回复状态'],
                ['0', '待回复'],
                ['1', '已回复'],
              ]}
            />
            <NativeSelect
              label="工单优先级"
              value={filters.level ?? 'all'}
              onChange={(level) =>
                setFilters({ ...filters, current: 1, level: level as TicketFilters['level'] })
              }
              options={[
                ['all', '全部优先级'],
                ['0', '低'],
                ['1', '中'],
                ['2', '高'],
              ]}
            />
            {(filters.status !== 'all' ||
              filters.reply !== 'all' ||
              (filters.level ?? 'all') !== 'all') && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setKeyword('')
                  setError(null)
                  setFilters({
                    ...filters,
                    current: 1,
                    status: 'all',
                    reply: 'all',
                    level: 'all',
                    keyword: '',
                  })
                }}
              >
                清除筛选
              </Button>
            )}
          </ToolbarFilters>
          <div className="toolbar-query-pair">
            <SearchBox
              value={keyword}
              onChange={setKeyword}
              onClear={
                keyword || filters.keyword
                  ? () => {
                      setKeyword('')
                      setError(null)
                      setFilters({ ...filters, current: 1, keyword: '' })
                    }
                  : undefined
              }
              placeholder="搜索工单主题或发起人邮箱"
            />
            <Button variant="outline" type="submit" className="shrink-0">
              查询
            </Button>
          </div>
        </form>
        {q.isPending ? (
          <Loading />
        ) : q.isLoadingError ? (
          <ErrorBox error={q.error} />
        ) : !q.data.data.length ? (
          <Empty
            filtered={
              !!filters.keyword ||
              filters.status !== 'all' ||
              filters.reply !== 'all' ||
              (filters.level != null && filters.level !== 'all')
            }
          />
        ) : (
          <Table
            columns={['text', 'text', 'text', 'status', 'status', 'status', 'text', 'actions']}
          >
            <TableHeader>
              <TableRow>
                {['ID', '主题', '用户邮箱', '优先级', '状态', '回复状态', '更新于', '操作'].map(
                  (t) => (
                    <TableHead key={t}>{t}</TableHead>
                  ),
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.data.map((r) => (
                <TableRow key={String(r.id)}>
                  <TableCell className="w-20 text-muted-foreground">{text(r.id)}</TableCell>
                  <TableCell className="max-w-sm whitespace-normal">
                    <strong className="font-medium">{text(r.subject)}</strong>
                  </TableCell>
                  <TableCell className="max-w-52 whitespace-normal break-all">
                    {text((r.user as RecordData | undefined)?.email)}
                  </TableCell>
                  <TableCell>
                    {r.level == null ? '未提供' : (['低', '中', '高'][Number(r.level)] ?? '未提供')}
                  </TableCell>
                  <TableCell>
                    <Badge variant={r.status === 0 ? 'secondary' : 'outline'}>
                      {r.status === 0 ? '处理中' : '已关闭'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {r.reply_status === 0 ? '待回复' : r.reply_status === 1 ? '已回复' : '未提供'}
                  </TableCell>
                  <TableCell>{date(r.updated_at)}</TableCell>
                  <TableCell className="row-actions-cell">
                    <RowActions
                      label={'查看工单 ' + r.id}
                      disabled={q.isFetching || operation.busy || operation.reviewRequired}
                      actions={[
                        { label: '查看对话', run: () => setId(r.id) },
                        ...(r.status === 0
                          ? [{ label: '结束工单', destructive: true, run: () => finishTicket(r) }]
                          : []),
                      ]}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {q.data && !q.isLoadingError && (
          <Pager
            page={filters.current}
            size={filters.pageSize}
            total={q.data.total}
            onPage={(v) => setFilters({ ...filters, current: v })}
            onSize={(v) => setFilters({ ...filters, current: 1, pageSize: v })}
          />
        )}
      </section>
      {id != null && <TicketDialog id={id} onClose={() => setId(null)} onChanged={accept} />}
    </>
  )
}
