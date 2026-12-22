import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { resetContext, resetSingleUser } from '@/domain/admin-actions'
import { requiresReview } from '@/domain/mutation'
import { resetTypes, resetSourceLabel } from '@/domain/traffic-records'
import { date, traffic, text } from '@/domain/format'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog } from '@/components/editor-dialog'
import { Loading, ErrorBox, Empty, Pager } from '@/components/common'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table'
import { ActionFeedback } from '@/features/admin-action-feedback'
import { toast } from 'sonner'
export function TrafficResetDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation()
  const [tab, setTab] = useState('reset'),
    [page, setPage] = useState(1),
    [size, setSize] = useState(10)
  const q = useQuery({
    queryKey: ['user-reset-context', id],
    queryFn: () => resetContext(api, id),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const context = q.data,
    snapshot = context?.snapshot
  const frozen =
    q.isFetching ||
    operation.busy ||
    operation.reviewRequired ||
    operation.verified ||
    q.isError ||
    !!context?.unavailable
  return (
    <EditorDialog
      stableLayout
      title="重置流量"
      description=""
      dirty={!!snapshot}
      busy={operation.busy}
      blocked={frozen || !snapshot}
      onClose={onClose}
      backLabel="取消"
      reloadNeeded={operation.reviewRequired}
      reloadPreservesDraft
      onReload={() => {
        setPage(1)
        void q.refetch()
      }}
      onSave={
        tab === 'reset'
          ? async () => {
              if (!snapshot || frozen) return
              const result = await operation.run(async () => {
                try {
                  return await resetSingleUser(api, snapshot)
                } catch (error) {
                  if (!requiresReview(error)) await q.refetch()
                  throw error
                }
              })
              // A cache refresh failure must never make a verified reset retryable.
              if (result) {
                cache.removeQueries({
                  queryKey: ['user-detail', Number(id)],
                  exact: true,
                  type: 'inactive',
                })
                for (const key of [
                  'user',
                  'reset-logs',
                  'reset-counts',
                  'user-reset-history',
                  'user-traffic',
                ])
                  void cache.invalidateQueries({ queryKey: [key] })
                toast.success('已清零已用流量')
                onClose()
              }
            }
          : undefined
      }
      saveLabel="确认重置"
      busyLabel="清零中…"
    >
      {q.isPending || q.isFetching ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox error={q.error} retry={() => void q.refetch()} />
      ) : (
        context &&
        snapshot && (
          <>
            <p className="mb-4 break-all text-sm">
              {String(snapshot.user.email)}{' '}
              <span className="text-muted-foreground"> · ID {id}</span>
            </p>
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList>
                <TabsTrigger value="reset">重置流量</TabsTrigger>
                <TabsTrigger value="history">重置历史</TabsTrigger>
              </TabsList>
              <TabsContent value="reset" className="space-y-4">
                <dl className="grid grid-cols-2 gap-4 rounded-md border p-4 text-sm">
                  <div>
                    <dt className="text-muted-foreground">已用流量</dt>
                    <dd className="mt-1 font-medium">
                      {traffic(Number(snapshot.user.u) + Number(snapshot.user.d))}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">总流量</dt>
                    <dd className="mt-1">{traffic(Number(snapshot.user.transfer_enable))}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">到期时间</dt>
                    <dd className="mt-1">
                      {snapshot.user.expired_at === null
                        ? '长期有效'
                        : date(snapshot.user.expired_at)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">累计重置</dt>
                    <dd className="mt-1">{String(snapshot.user.reset_count)} 次</dd>
                  </div>
                </dl>
                {context.unavailable ? (
                  <p className="text-sm text-muted-foreground">{context.unavailable}</p>
                ) : (
                  <p className="text-sm">清零上传和下载用量，套餐额度保持不变。此操作无法撤回。</p>
                )}
              </TabsContent>
              <TabsContent value="history" className="space-y-4">
                <dl className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <dt className="text-muted-foreground">最近重置</dt>
                    <dd className="mt-1">
                      {snapshot.user.last_reset_at ? date(snapshot.user.last_reset_at) : '从未重置'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">下次重置</dt>
                    <dd className="mt-1">
                      {snapshot.user.next_reset_at
                        ? date(snapshot.user.next_reset_at)
                        : '无定时重置'}
                    </dd>
                  </div>
                </dl>
                {Number(snapshot.user.reset_count) > 50 && (
                  <p className="text-xs text-muted-foreground">仅展示最近50条记录。</p>
                )}
                {!context.history.length ? (
                  <Empty />
                ) : (
                  <>
                    <Table columns={['text', 'text', 'text', 'metric']} className="min-w-[520px]">
                      <TableHeader>
                        <TableRow>
                          {['重置时间', '类型', '来源', '重置前流量'].map((h) => (
                            <TableHead key={h}>{h}</TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {context.history.slice((page - 1) * size, page * size).map((r) => (
                          <TableRow key={r.id}>
                            <TableCell>{date(r.time)}</TableCell>
                            <TableCell>
                              {resetTypes.find(([key]) => key === r.type)?.[1] ?? text(r.type)}
                            </TableCell>
                            <TableCell>{resetSourceLabel(r.source)}</TableCell>
                            <TableCell>{traffic(r.old.total)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    <Pager
                      page={page}
                      size={size}
                      total={context.history.length}
                      onPage={setPage}
                      onSize={(n) => {
                        setSize(n)
                        setPage(1)
                      }}
                    />
                  </>
                )}
              </TabsContent>
            </Tabs>
          </>
        )
      )}
      <ActionFeedback operation={operation} success="已清零已用流量。" />
    </EditorDialog>
  )
}
