import { isRecord, type RecordData } from '@/api/client'

export const nodeRuntimeStatus = {
  running: { label: '运行中', dot: 'bg-emerald-500' },
  connected: { label: '已连接', dot: 'bg-sky-500' },
  pending: { label: '待确认', dot: 'bg-amber-500' },
  offline: { label: '离线', dot: 'bg-rose-500' },
  disabled: { label: '已停用', dot: 'bg-muted-foreground/55' },
  unknown: { label: '未获取', dot: 'bg-muted-foreground/55' },
} as const

function timestamp(value: unknown): number {
  if (typeof value !== 'number' && typeof value !== 'string') return 0
  const seconds = Number(value)
  if (Number.isSafeInteger(seconds) && seconds > 0) return seconds
  return typeof value === 'string' ? Math.floor(Date.parse(value) / 1000) || 0 : 0
}

export function isNodeDisabled(node: RecordData) {
  return node.enabled === false || node.enabled === 0 || node.enabled === '0'
}

export function nodeRuntime(
  node: RecordData,
  serverNow: number,
  stale = false,
): keyof typeof nodeRuntimeStatus {
  if (isNodeDisabled(node)) return 'disabled'
  if (stale || ![true, 1, '1'].includes(node.enabled as never)) return 'unknown'
  if (![0, 1, 2, '0', '1', '2'].includes(node.available_status as never)) return 'unknown'
  const contact = Number(node.available_status)
  const changedAt = timestamp(node.updated_at)
  const checkedAt = timestamp(node.last_check_at)
  const sinceChange = serverNow - changedAt
  const managed = Boolean(node.machine_id)
  const newConfiguration = managed && changedAt > 0 && sinceChange >= 0 && sinceChange < 300
  if (contact === 0) return newConfiguration && checkedAt <= changedAt ? 'pending' : 'offline'

  const metrics = !node.parent_id && isRecord(node.metrics) ? node.metrics : null
  // For a managed node do not reuse cached kernel metrics from before the current save.
  if (
    metrics?.kernel_status === true &&
    timestamp(metrics.updated_at) > (managed ? changedAt : 0) &&
    (!managed || changedAt > 0)
  )
    return 'running'
  if ((managed && newConfiguration) || metrics?.kernel_status === false) return 'pending'
  return 'connected'
}
