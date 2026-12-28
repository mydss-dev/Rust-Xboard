import { type RecordData, XboardApi } from '@/api/client'
import { nodePayload, nodeKeys, nodeRequestDefaults, nodeTransportReadbackShape, prepareRealityKeys } from '@/domain/node'
import { canonical, pick, equivalent, ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
import { requestValue } from '@/domain/request-text'
const nodeProtocolLabels = {
  shadowsocks: 'Shadowsocks',
  vless: 'VLess',
  vmess: 'VMess',
  trojan: 'Trojan',
  hysteria: 'Hysteria',
  tuic: 'TUIC',
  anytls: 'AnyTLS',
  socks: 'SOCKS',
  http: 'HTTP',
  naive: 'Naive',
  mieru: 'Mieru',
} as const
export const nodeTypes = Object.keys(nodeProtocolLabels)
export function nodeProtocolLabel(type: string): string {
  return Object.hasOwn(nodeProtocolLabels, type)
    ? nodeProtocolLabels[type as keyof typeof nodeProtocolLabels]
    : type
}
export function protocolDefaults(type: string): RecordData {
  const multiplex = {
    enabled: false, protocol: 'smux', max_connections: 4, padding: false,
    brutal: { enabled: false, up_mbps: 100, down_mbps: 100 },
  }
  const values: Record<string, RecordData> = {
    shadowsocks: { cipher: 'aes-128-gcm', plugin: '' },
    vless: { tls: 0, network: 'tcp', multiplex },
    vmess: { tls: 0, network: 'tcp', multiplex },
    trojan: { tls: 1, network: 'tcp', multiplex },
    hysteria: { version: 2, obfs: { open: false, type: 'salamander' } },
    tuic: { version: 5, congestion_control: 'bbr', alpn: ['h3'], udp_relay_mode: 'native' },
    anytls: {},
    socks: { tls: 0 },
    http: { tls: 0 },
    naive: { tls: 0 },
    mieru: { transport: 'TCP' },
  }
  if (!values[type]) throw Error('不支持的节点协议')
  return structuredClone(values[type])
}
export function newNode(type = 'vless'): RecordData {
  return {
    type,
    name: '',
    host: '',
    port: '',
    server_port: '',
    rate: 1,
    show: false,
    enabled: true,
    group_ids: [],
    route_ids: [],
    parent_id: null,
    machine_id: null,
    transfer_enable: 0,
    tags: [],
    rate_time_enable: false,
    rate_time_ranges: [],
    custom_outbounds: [],
    custom_routes: [],
    cert_config: null,
    protocol_settings: protocolDefaults(type),
  }
}
export async function duplicateNode(api: XboardApi, original: RecordData) {
  const before = await api.list('server/manage/getNodes')
  const source = before.find((row) => row.id === original.id)
  if (!source) throw Error('节点已不存在')
  return verifiedMutation({
    write: () => api.admin('server/manage/copy', { id: original.id }),
    read: () => api.list('server/manage/getNodes'),
    verify: (rows) => {
      const added = rows.filter((row) => !before.some((old) => old.id === row.id))
      if (added.length !== 1) throw new ReadbackError(['无法唯一确认复制的节点'])
      const expected: RecordData = {
        ...pick(source, nodeKeys),
        show: false,
        enabled: false,
        relay_port: null,
        code: null,
        u: 0,
        d: 0,
      }
      delete expected.id
      const diff = subset(expected, added[0])
      if (diff.length) throw new ReadbackError(diff)
    },
  })
}
function subset(expected: unknown, actual: unknown, path = ''): string[] {
  if (
    expected &&
    typeof expected === 'object' &&
    !Array.isArray(expected) &&
    actual &&
    typeof actual === 'object' &&
    !Array.isArray(actual)
  )
    return Object.entries(expected).flatMap(([key, value]) =>
      subset(value, (actual as RecordData)[key], path ? path + '.' + key : key),
    )
  if (
    typeof expected === 'number' &&
    actual != null &&
    actual !== '' &&
    Number(actual) === expected
  )
    return []
  if (
    typeof expected === 'boolean' &&
    [0, 1, '0', '1', true, false].includes(actual as never) &&
    (actual === true || actual === 1 || actual === '1') === expected
  )
    return []
  if (typeof expected === 'string' && typeof actual === 'number' && String(actual) === expected)
    return []
  return canonical(expected) === canonical(actual) ? [] : [path]
}
export async function createNode(api: XboardApi, input: RecordData) {
  const validated = nodePayload(input, {})
  delete validated.id
  if (!nodeTypes.includes(String(validated.type))) throw Error('不支持的节点协议')
  const payload = await prepareRealityKeys(validated)
  const before = await api.list('server/manage/getNodes')
  return verifiedMutation({
    write: () => api.admin('server/manage/save', payload),
    read: async () => {
      const rows = await api.list('server/manage/getNodes'),
        fresh = rows.filter((r) => !before.some((b) => b.id === r.id))
      if (fresh.length !== 1) throw new ReadbackError(['无法唯一确认新增节点'])
      return fresh[0]
    },
    verify: (saved) => {
      const actual = nodeTransportReadbackShape(saved)
      const compare = (expected: RecordData) => subset(nodeTransportReadbackShape(expected), actual)
      if (!compare(payload).length) return
      const request = requestValue(payload) as RecordData
      if (!compare(request).length) return
      const diff = compare(nodeRequestDefaults(request))
      if (diff.length) throw new ReadbackError(diff)
    },
  })
}
export async function updateNodes(api: XboardApi, originals: RecordData[], changes: RecordData) {
  if (!originals.length) throw Error('请选择节点')
  const payload = pick(changes, ['show', 'enabled', 'machine_id'])
  if (!Object.keys(payload).length) throw Error('没有可更新的字段')
  const before = await api.list('server/manage/getNodes')
  for (const original of originals) {
    const fresh = before.find((n) => n.id === original.id)
    if (!fresh || equivalent(pick(original, Object.keys(payload)), fresh).length)
      throw Error('节点状态已变化，请刷新后重试')
  }
  return verifiedMutation({
    write: () =>
      api.admin('server/manage/batchUpdate', {
        ids: originals.map((n) => n.id),
        ...payload,
        ...(payload.show != null ? { show: payload.show ? 1 : 0 } : {}),
      }),
    read: () => api.list('server/manage/getNodes'),
    verify: (rows) => {
      for (const original of originals) {
        const saved = rows.find((r) => r.id === original.id)
        if (!saved || equivalent(payload, saved).length)
          throw new ReadbackError(['节点 ' + original.id + ' 状态'])
      }
    },
  })
}
export async function deleteNodes(api: XboardApi, originals: RecordData[]) {
  if (!originals.length) throw Error('请选择节点')
  const current = await api.list('server/manage/getNodes')
  for (const original of originals) {
    const fresh = current.find((n) => n.id === original.id)
    if (!fresh || canonical(pick(original, nodeKeys)) !== canonical(pick(fresh, nodeKeys)))
      throw Error('节点配置已变化，请刷新后再删除')
  }
  const ids = originals.map((n) => n.id)
  return verifiedMutation({
    write: () => api.admin('server/manage/batchDelete', { ids }),
    read: () => api.list('server/manage/getNodes'),
    verify: (rows) => {
      if (rows.some((n) => ids.includes(n.id))) throw new ReadbackError(['仍有节点未删除'])
    },
  })
}
export async function resetNodeTraffic(api: XboardApi, ids: unknown[]) {
  if (!ids.length) throw Error('请选择节点')
  return verifiedMutation({
    write: () => api.admin('server/manage/batchResetTraffic', { ids }),
    read: () => api.list('server/manage/getNodes'),
    verify: (rows) => {
      for (const id of ids) {
        const saved = rows.find((n) => n.id === id)
        if (!saved || Number(saved.u) !== 0 || Number(saved.d) !== 0)
          throw new ReadbackError(['节点 ' + id + ' 流量'])
      }
    },
  })
}
export async function sortNodes(api: XboardApi, original: RecordData[], desiredIds: unknown[]) {
  if (
    desiredIds.length !== original.length ||
    new Set(desiredIds).size !== original.length ||
    desiredIds.some((id) => !original.some((n) => n.id === id))
  )
    throw Error('排序需要包含完整节点集合')
  const fresh = await api.list('server/manage/getNodes')
  if (canonical(fresh.map((n) => n.id)) !== canonical(original.map((n) => n.id)))
    throw Error('节点列表顺序已变化，请刷新后再排序')
  return verifiedMutation({
    write: () =>
      api.admin(
        'server/manage/sort',
        desiredIds.map((id, i) => ({ id, order: i + 1 })),
      ),
    read: () => api.list('server/manage/getNodes'),
    verify: (rows) => {
      if (canonical(rows.map((n) => n.id)) !== canonical(desiredIds))
        throw new ReadbackError(['节点顺序'])
    },
  })
}
