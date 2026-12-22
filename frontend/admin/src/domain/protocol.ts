import { isRecord, type RecordData } from '@/api/client'
import { type FieldSpec } from '@/domain/forms'
export function vlessFlowOptions(current: unknown): [string, string][] {
  const vision = 'xtls-rprx-vision'
  const disabledValue = current === 'none' ? 'none' : ''
  const options: [string, string][] = [
    [disabledValue, '不启用'],
    [vision, vision],
  ]
  if (typeof current === 'string' && current && current !== vision && current !== disabledValue)
    options.push([current, '当前设置：' + current])
  return options
}
export function changeProtocolField(source: RecordData, field: FieldSpec, value: unknown) {
  const typed =
    field.kind === 'number'
      ? value == null || value === ''
        ? null
        : field.key === 'reality_settings.server_port'
          ? String(value)
          : Number(value)
      : value
  const next = changeProtocolPath(source, field.key, typed)
  if (field.key === 'network' && typed !== source.network) next.network_settings = null
  if (field.key === 'plugin' && typed !== (source.plugin ?? '')) next.plugin_opts = null
  // v1 downlink treats the password itself as the enable flag.
  if ((field.key === 'obfs.open' && typed === false && Number(source.version) === 1) ||
      (field.key === 'version' && typed === 1 && isRecord(next.obfs) && !next.obfs.open))
    return changeProtocolPath(next, 'obfs.password', null)
  return next
}
export function changeProtocolPath(source: RecordData, path: string, value: unknown): RecordData {
  const result = structuredClone(source),
    keys = path.split('.')
  let cursor = result
  for (const key of keys.slice(0, -1)) {
    if (!isRecord(cursor[key])) cursor[key] = {}
    cursor = cursor[key] as RecordData
  }
  cursor[keys.at(-1)!] = value
  return result
}

const transportTemplates: Record<string, [string, RecordData]> = {
  tcp: ['TCP', { acceptProxyProtocol: false, header: { type: 'none' } }],
  'tcp-http': ['TCP + HTTP', {
    acceptProxyProtocol: false,
    header: { type: 'http', request: { version: '1.1', method: 'GET', path: ['/'], headers: { Host: ['www.example.com'] } }, response: { version: '1.1', status: '200', reason: 'OK' } },
  }],
  grpc: ['gRPC', { serviceName: 'GunService' }],
  ws: ['WebSocket', { path: '/', headers: { Host: 'v2ray.com' } }],
  h2: ['HTTP/2', { path: '/', host: ['www.google.com'] }],
  httpupgrade: ['HttpUpgrade', { acceptProxyProtocol: false, path: '/', host: 'xray.com', headers: { key: 'value' } }],
  xhttp: ['XHTTP', {
    host: 'example.com', path: '/yourpath', mode: 'auto',
    extra: {
      headers: {}, xPaddingBytes: '100-1000', noGRPCHeader: false, noSSEHeader: false,
      scMaxEachPostBytes: 1000000, scMinPostsIntervalMs: 30, scMaxBufferedPosts: 30,
      xmux: { maxConcurrency: '16-32', maxConnections: 0, cMaxReuseTimes: '64-128', cMaxLifetimeMs: 0, hMaxRequestTimes: '800-900', hKeepAlivePeriod: 0 },
      downloadSettings: { address: '', port: 443, network: 'xhttp', security: 'tls', tlsSettings: {}, xhttpSettings: { path: '/yourpath' }, sockopt: {} },
    },
  }],
}
export function transportTemplateOptions(network: string): [string, string][] {
  if (network === 'tcp') return [['tcp', 'TCP'], ['tcp-http', 'TCP + HTTP']]
  return Object.hasOwn(transportTemplates, network) ? [[network, transportTemplates[network][0]]] : []
}
export function transportTemplateText(key: string): string {
  return JSON.stringify(transportTemplates[key][1], null, 2)
}
export const anyTlsDefaultPadding = [
  'stop=8', '0=30-30', '1=100-400',
  '2=400-500,c,500-1000,c,500-1000,c,500-1000,c,500-1000',
  '3=9-9,500-1000', '4=500-1000', '5=500-1000', '6=500-1000', '7=500-1000',
]
export function protocolSettingsForSave(type: string, settings: RecordData): RecordData {
  const result = { ...settings }
  if (['vless', 'vmess', 'trojan'].includes(type) && typeof result.network_settings === 'string') {
    const raw = result.network_settings.trim()
    if (raw) {
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        throw Error('传输配置：JSON 格式错误')
      }
      if (!isRecord(parsed)) throw Error('传输配置必须是 JSON 对象')
      result.network_settings = parsed
    } else {
      result.network_settings = null
    }
  }
  if (type === 'anytls' && typeof result.padding_scheme === 'string')
    result.padding_scheme = result.padding_scheme.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  return result
}
