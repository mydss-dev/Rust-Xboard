import type { NodeStatus } from '@/lib/api/types'
export type RawNodeStatus = Record<string, unknown>

function toNumber(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function toStringValue(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function normalizeNodeStatus(item: RawNodeStatus, index: number): NodeStatus {
  const name =
    toStringValue(item.name) ??
    toStringValue(item.server_name) ??
    toStringValue(item.show) ??
    toStringValue(item.host) ??
    `节点 ${index + 1}`

  const statusValue = item.online ?? item.is_online
  const normalized = typeof statusValue === 'string' ? statusValue.trim().toLowerCase() : statusValue
  const positive: unknown[] = [true,1,'1','true','online','ok','healthy']
  const negative: unknown[] = [false,0,'0','false','offline','down','unhealthy']
  const online = positive.includes(normalized) ? true : negative.includes(normalized) ? false : null

  const latency =
    toNumber(item.latency) ??
    toNumber(item.ping) ??
    toNumber(item.avg_ping) ??
    toNumber(item.delay)

  const load =
    toNumber(item.load) ??
    toNumber(item.cpu_load) ??
    toNumber(item.utilization)

  const loss =
    toNumber(item.loss) ??
    toNumber(item.packet_loss)

  const lastChecked =
    toNumber(item.last_check_at) ??
    toNumber(item.last_checked) ??
    toNumber(item.lastCheckAt)

  const tags = Array.isArray(item.tags)
    ? item.tags.map((entry) => toStringValue(entry)).filter(Boolean) as string[]
    : []

  return {
    id: toStringValue(item.id) ?? toNumber(item.id) ?? index + 1,
    name,
    location: toStringValue(item.location) ?? toStringValue(item.area) ?? toStringValue(item.country),
    group: toStringValue(item.group) ?? toStringValue(item.group_name) ?? toStringValue(item.type),
    network: toStringValue(item.network) ?? toStringValue(item.line) ?? toStringValue(item.route),
    tags,
    rate: toNumber(item.rate),
    online,
    latency,
    load,
    loss,
    last_checked: lastChecked,
    remarks: toStringValue(item.remarks) ?? toStringValue(item.description),
  }
}
