import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { confirmAction } from '@/components/confirm-action'
import { ErrorBox } from '@/components/common'
import { OperationFeedback } from '@/components/editor-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useOperation } from '@/hooks/use-operation'
import {
  fetchRedisCache,
  changeRedisCache,
  redisCacheControls,
  type RedisCacheChange,
} from '@/domain/redis-cache'

export function RedisCacheSettings({ formBusy }: { formBusy: boolean }) {
  const { api } = useSession()
  const cache = useQueryClient()
  const key = ['system', 'redis-cache']
  const operation = useOperation(() => cache.cancelQueries({ queryKey: key }))
  const confirming = useRef(false)
  const [confirmBusy, setConfirmBusy] = useState(false)
  const status = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchRedisCache(api, signal),
    refetchInterval: operation.busy || operation.reviewRequired || confirmBusy ? false : 15_000,
    retry: false,
  })
  const data = status.isSuccess ? status.data : undefined
  const busy = formBusy || operation.busy || operation.reviewRequired || confirmBusy
  const controls = data ? redisCacheControls(data) : null

  async function change(payload: RedisCacheChange) {
    if (!data || busy || confirming.current) return
    confirming.current = true
    setConfirmBusy(true)
    try {
      const modeChange = payload.cluster !== undefined
      const label = modeChange
        ? payload.cluster
          ? 'Redis Cluster'
          : 'Redis 单节点'
        : payload.enabled
          ? '启用 Redis 缓存'
          : '关闭 Redis 缓存'
      if (
        !(await confirmAction({
          title: modeChange ? '切换 Redis 模式？' : label + '？',
          description: modeChange
            ? '将切换至 ' +
              label +
              '。' +
              (payload.enabled ? '已启用缓存时，后端会先验证连接。' : '当前缓存保持关闭。')
            : payload.enabled
              ? '后端将验证服务器已配置的 Redis 地址，连接成功后才启用。'
              : '缓存将切换至 PostgreSQL + 进程内缓存。',
          confirmLabel: '确认切换',
          destructive: false,
        }))
      )
        return
      const value = await operation.run(
        () => changeRedisCache(api, data, payload),
        (saved) => {
          cache.setQueryData(key, saved)
          toast.success(saved.message)
        },
      )
      if (!value) await status.refetch()
    } finally {
      confirming.current = false
      setConfirmBusy(false)
    }
  }

  async function review() {
    const result = await status.refetch()
    if (result.isSuccess) operation.reset()
  }

  return (
    <section className="settings-panel" aria-label="Redis 缓存">
      <div className="settings-section space-y-3">
        <div className="settings-section-heading">
          <h2 className="text-sm font-semibold">Redis 缓存</h2>
          {status.isPending ? (
            <Badge variant="secondary">正在查询</Badge>
          ) : data ? (
            <Badge
              variant="outline"
              className={
                data.state === 'active'
                  ? 'border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                  : data.state === 'fallback'
                    ? 'border-amber-600/30 bg-amber-500/10 text-amber-700 dark:text-amber-400'
                    : ''
              }
            >
              {data.state === 'active'
                ? '已连接'
                : data.state === 'fallback'
                  ? '已回退'
                  : data.configured
                    ? '未启用'
                    : '未配置'}
            </Badge>
          ) : (
            <Badge variant="outline">状态未知</Badge>
          )}
        </div>
        {status.isError ? <ErrorBox error={status.error} retry={() => void review()} /> : null}
        {data && (
          <>
            <div className="flex min-h-10 items-center justify-between gap-3">
              <div className="min-w-0">
                <label htmlFor="redis-cache-switch" className="text-sm font-medium">
                  启用 Redis 缓存
                </label>
                <p className="text-xs text-muted-foreground break-words">{data.message}</p>
                {data.state === 'fallback' && data.last_error && (
                  <p role="status" className="text-xs text-muted-foreground break-all">
                    {data.last_error}
                  </p>
                )}
              </div>
              <Switch
                id="redis-cache-switch"
                checked={data.enabled}
                disabled={busy || !controls?.toggleEnabled}
                onCheckedChange={(enabled) => void change({ enabled })}
              />
            </div>
            <div className="flex min-h-10 items-center justify-between gap-3 border-t pt-3">
              <div className="min-w-0 flex flex-wrap items-center gap-2">
                <label htmlFor="redis-cluster-switch" className="text-sm font-medium">
                  Redis Cluster
                </label>
                <Badge variant="secondary">{data.cluster ? '集群' : '单节点'}</Badge>
                {!controls?.toggleMode && (
                  <Badge variant="outline">{data.cluster ? '单节点未配置' : '集群未配置'}</Badge>
                )}
              </div>
              <Switch
                id="redis-cluster-switch"
                checked={data.cluster}
                disabled={busy || !controls?.toggleMode}
                onCheckedChange={(cluster) => void change({ enabled: data.enabled, cluster })}
              />
            </div>
          </>
        )}
        <OperationFeedback
          operation={operation}
          reviewHint="切换结果尚未核对，请重新查询 Redis 状态后再操作。"
        />
        {operation.reviewRequired && (
          <Button variant="outline" disabled={status.isFetching} onClick={() => void review()}>
            重新查询状态
          </Button>
        )}
      </div>
    </section>
  )
}
