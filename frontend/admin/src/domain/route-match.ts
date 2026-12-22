import type { RecordData } from '@/api/client'
import { requestText } from '@/domain/request-text'
export const routeActions: [string, string][] = [
  ['block', '禁止访问'],
  ['direct', '直连'],
  ['dns', '指定 DNS 解析'],
  ['proxy_relay', '转发到节点'],
  ['proxy_node', '转发到节点（专用账号）'],
]
export function editableRouteActions(original: RecordData): [string, string][] {
  const actions = routeActions.filter(([key]) => key !== 'proxy_node' || original.action === key)
  return original.id != null && original.action === 'proxy'
    ? [...actions, ['proxy', '指定出站（原有标签）']]
    : actions
}
export function routePayload(values: RecordData, original?: RecordData): RecordData {
  const match = routeMatches(values.match).filter((line) => requestText(line) !== '')
  if (!match.length) throw Error('匹配规则需要至少一条非空字符串')
  const tagForward = values.action === 'proxy' && original?.id != null && original.action === 'proxy'
  if (!tagForward && !routeActions.some(([key]) => key === values.action))
    throw Error('请选择有效的路由动作')
  const needsValue = tagForward || values.action === 'dns'
  if (needsValue && (typeof values.action_value !== 'string' || !requestText(values.action_value)))
    throw Error(tagForward ? '请填写出站标签' : '请填写 DNS 服务器')
  const legacy = values.action === 'proxy_node'
  const managed = legacy || values.action === 'proxy_relay'
  if (managed && !validRouteId(values.exit_node_id)) throw Error('请选择出口节点')
  if (legacy && !validRouteId(values.exit_user_id)) throw Error('请填写专用出口账号 ID')
  return {
    ...values,
    match,
    action_value: needsValue ? values.action_value : null,
    exit_node_id: managed ? Number(values.exit_node_id) : null,
    exit_user_id: legacy ? Number(values.exit_user_id) : null,
  }
}
function validRouteId(value: unknown) {
  return (
    (typeof value === 'string' || typeof value === 'number') &&
    /^\d+$/.test(String(value)) &&
    Number.isSafeInteger(Number(value)) &&
    Number(value) > 0
  )
}
export function readyIdentityExits(nodes: RecordData[]): [string, string][] {
  return nodes.flatMap((node) =>
    validRouteId(node.id) && typeof node.name === 'string'
      ? [[String(node.id), `${node.name} (#${node.id})`]]
      : [],
  )
}
export function isRouteExitDisabled(node: RecordData) {
  return node.enabled === false || node.enabled === 0 || node.enabled === '0'
}
export function identityExitOptions(ready: RecordData[], nodes: RecordData[]): [string, string, boolean?][] {
  const disabledIds = new Set(nodes.filter(isRouteExitDisabled).map((node) => String(node.id)))
  const available = readyIdentityExits(ready).filter(([id]) => !disabledIds.has(id))
  const readyIds = new Set(available.map(([id]) => id))
  const missing: [string, string, boolean][] = nodes.flatMap((node) =>
    validRouteId(node.id) &&
    typeof node.name === 'string' &&
    !readyIds.has(String(node.id)) &&
    !disabledIds.has(String(node.id)) &&
    (node.relay_port == null || node.relay_port === '')
      ? [[String(node.id), `${node.name} (#${node.id}) · 未设置转发端口`, true]]
      : [],
  )
  return [...available, ...missing]
}
export function eligibleRouteExits(nodes: RecordData[]): [string, string][] {
  return nodes.flatMap((node) => {
    if (
      node.type !== 'vless' ||
      ![true, 1, '1'].includes(node.enabled as boolean | number | string) ||
      !validRouteId(node.id)
    )
      return []
    const config = node.protocol_settings as RecordData | null
    if (config?.network && config.network !== 'tcp') return []
    return [[String(node.id), `${node.name} (#${node.id})`]]
  })
}
export function routeMatches(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string'))
    throw Error('匹配规则须为字符串数组，请用JSON模式修正；不会自动改写未知格式')
  return [...value]
}
export function changeRouteMatch(
  value: unknown,
  index: number,
  action: 'remove' | 'up' | 'down' | 'edit',
  text = '',
) {
  const rows = routeMatches(value)
  if (!Number.isInteger(index) || index < 0 || index >= rows.length) throw Error('匹配行已变化')
  if (action === 'edit') rows[index] = text
  else if (action === 'remove') rows.splice(index, 1)
  else {
    const to = index + (action === 'up' ? -1 : 1)
    if (to < 0 || to >= rows.length) return rows
    ;[rows[index], rows[to]] = [rows[to], rows[index]]
  }
  return rows
}
export function routeMatchKind(value: string) {
  return value.startsWith('geoip:')
    ? 'GeoIP'
    : value.startsWith('geosite:')
      ? 'GeoSite'
      : value.includes('/')
        ? 'IP/CIDR或原始规则'
        : '域名或原始规则'
}
