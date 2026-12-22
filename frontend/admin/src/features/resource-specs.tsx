import { navigationLabel } from '@/app/navigation'
import { useState, type ReactNode } from 'react'
import { type TableColumnKind } from '@/components/ui/table'
import { isRecord, type RecordData } from '@/api/client'
import { type FieldSpec } from '@/domain/forms'
import { text } from '@/domain/format'
import { routeActions } from '@/domain/route-match'
type RouteTableNodes = { rows: RecordData[]; state: 'loading' | 'error' | 'ready' }
export function referencingNodes(nodes: RecordData[], routeId: unknown) {
  return nodes.filter((node) =>
    Array.isArray(node.route_ids) && node.route_ids.some((id) => String(id) === String(routeId)),
  )
}

function nodeName(node: RecordData) {
  return typeof node.name === 'string' && node.name.trim() ? node.name : `节点 #${node.id}`
}
function ReferencingNodeChips({ nodes }: { nodes: RecordData[] }) {
  const [expanded, setExpanded] = useState(false)
  const hasMore = nodes.length > 4
  const shown = hasMore && !expanded ? nodes.slice(0, 3) : nodes
  return (
    <div className="grid w-48 max-w-full grid-cols-2 gap-1">
      {shown.map((node) => (
        <span
          className={`min-w-0 rounded-full bg-muted px-2 py-0.5 text-xs text-foreground ${expanded ? 'break-all' : 'truncate'}`}
          key={String(node.id)}
          title={nodeName(node)}
        >
          {nodeName(node)}
        </span>
      ))}
      {hasMore && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={expanded ? '收起引用节点' : `显示全部 ${nodes.length} 个引用节点`}
          className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? '收起' : `+${nodes.length - shown.length}`}
        </button>
      )}
    </div>
  )
}

function latestConnectionState(row: RecordData, nodes: RecordData[]) {
  let latest: RecordData | undefined
  let timestamp = 0
  for (const node of nodes) {
    const raw = isRecord(row.relay_link_checks) ? row.relay_link_checks[String(node.id)] : null
    if (!isRecord(raw) || typeof raw.checked_at !== 'number' || raw.checked_at <= timestamp) continue
    latest = raw
    timestamp = raw.checked_at
  }
  if (!latest) return '未检测'
  const at = (value: unknown) =>
    typeof value === 'number' && value > 0
      ? new Date(value * 1000).toLocaleString('zh-CN', {
          month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
        })
      : ''
  const time = at(latest.checked_at)
  if (!time) return '未检测'
  if (latest.state === 'ok') return `最近握手成功 ${time}`
  const error = latest.state === 'unreachable' ? '端口连不上'
    : latest.state === 'certificate' ? '证书校验失败'
    : latest.state === 'handshake_failed' ? '握手失败' : null
  if (!error) return '未检测'
  const last = at(latest.last_success_at)
  return `${error} ${time}${last ? `（上次成功 ${last}）` : ''}`
}

export interface ResourceSpec {
  title: string
  description: string
  path: string
  save?: string
  drop?: string
  fields?: FieldSpec[]
  defaults?: RecordData
  columns: {
    label: string
    kind?: TableColumnKind
    render: (r: RecordData, exitLabels?: ReadonlyMap<string, string>, nodes?: RouteTableNodes) => ReactNode
  }[]
  detail?: string
  create?: boolean
}
const simple = (key: string, label: string) => ({
  label,
  kind: ['users_count', 'server_count'].includes(key) ? ('metric' as const) : ('text' as const),
  render: (r: RecordData) => text(r[key]),
})
const name = simple('name', '名称')
export const resourceSpecs: Record<string, ResourceSpec> = {
  groups: {
    title: navigationLabel('/groups'),
    description: '管理用户可访问的节点分组。',
    path: 'server/group/fetch',
    save: 'server/group/save',
    drop: 'server/group/drop',
    create: true,
    fields: [{ key: 'name', label: '权限组名称', required: true }],
    defaults: { name: '' },
    columns: [
      simple('id', 'ID'),
      name,
      simple('users_count', '用户数'),
      simple('server_count', '节点数'),
    ],
  },
  routes: {
    title: '路由规则',
    description: '配置匹配条件和流量动作，由节点引用规则 ID。',
    path: 'server/route/fetch',
    save: 'server/route/save',
    drop: 'server/route/drop',
    create: true,
    fields: [
      { key: 'remarks', label: '名称', required: true },
      {
        key: 'match',
        label: '匹配规则',
        kind: 'json',
        hint: '每行一条域名、IP或匹配规则。',
        required: true,
      },
      {
        key: 'action',
        label: '动作',
        options: routeActions,
        required: true,
      },
      { key: 'action_value', label: 'DNS 服务器' },
      { key: 'exit_node_id', label: '出口节点', kind: 'number', integer: true, min: 1 },
      {
        key: 'exit_user_id',
        label: '专用出口账号 ID',
        kind: 'number',
        integer: true,
        min: 1,
        help: '仅填你控制、且有出口节点权限的专用账号 ID。引用规则的节点会收到该账号的连接凭据。',
      },
    ],
    defaults: {
      remarks: '',
      match: [],
      action: 'block',
      action_value: null,
      exit_node_id: null,
      exit_user_id: null,
    },
    columns: [
      simple('id', 'ID'),
      simple('remarks', '名称'),
      {
        label: '匹配规则',
        render: (r) => {
          if (!Array.isArray(r.match) || !r.match.length) return '—'
          return (
            <div className="grid min-w-0 max-w-72 gap-1">
              {r.match.slice(0, 2).map((rule, index) => (
                <span className="truncate" key={index} title={String(rule)}>
                  {String(rule)}
                </span>
              ))}
              {r.match.length > 2 && (
                <span className="text-xs text-muted-foreground">共 {r.match.length} 条</span>
              )}
            </div>
          )
        },
      },
      {
        label: '动作',
        render: (r) =>
          r.action === 'proxy'
            ? '旧标签转发'
            : (routeActions.find(([key]) => key === r.action)?.[1] ?? text(r.action)),
      },
      {
        label: '引用节点',
        render: (r, _labels, nodes) => {
          if (nodes?.state === 'error') return '暂无法读取'
          if (nodes?.state !== 'ready') return '读取中…'
          const refs = referencingNodes(nodes.rows, r.id)
          return refs.length ? <ReferencingNodeChips nodes={refs} /> : '未引用'
        },
      },
      {
        label: '目标',
        render: (r, exitLabels, nodes) => {
          if (r.action !== 'proxy_node' && r.action !== 'proxy_relay') return text(r.action_value)
          const target = exitLabels?.get(String(r.exit_node_id)) ?? `节点 #${r.exit_node_id}`
          const refs = nodes?.state === 'ready' ? referencingNodes(nodes.rows, r.id) : []
          const status = r.action === 'proxy_relay' && isRecord(r.relay_link_checks) && refs.length > 0
            ? latestConnectionState(r, refs)
            : null
          return (
            <div className="grid min-w-0 gap-1">
              <span className="truncate" title={target}>{target}</span>
              {status && <span className="truncate text-xs text-muted-foreground" title={status}>{status}</span>}
            </div>
          )
        },
      },
    ],
  },
}
