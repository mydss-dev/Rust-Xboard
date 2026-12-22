import { type FieldSpec } from '@/domain/forms'
import { type RecordData } from '@/api/client'
import { changeStructuredKey } from '@/domain/structured-fields'

export function certificateDraft(config: RecordData, field: FieldSpec, value: unknown) {
  if (field.kind !== 'json')
    return JSON.stringify(changeStructuredKey(config, field.key, value), null, 2)
  try {
    return JSON.stringify(
      changeStructuredKey(config, field.key, JSON.parse(String(value))),
      null,
      2,
    )
  } catch {
    const rest = changeStructuredKey(config, field.key, undefined)
    return (
      JSON.stringify(rest).slice(0, -1) +
      (Object.keys(rest).length ? ',' : '') +
      JSON.stringify(field.key) +
      ':' +
      String(value) +
      '}'
    )
  }
}

export interface ProtocolSection {
  label: string
  fields: [FieldSpec, ...FieldSpec[]]
}
export function protocolAdvancedSections(type: string): ProtocolSection[] {
  const sections: ProtocolSection[] = []
  if (['vless', 'vmess', 'trojan'].includes(type))
    sections.push({
      label: '多路复用',
      fields: [
        { key: 'multiplex.enabled', label: '开启多路复用', kind: 'boolean' },
        {
          key: 'multiplex.protocol',
          label: '复用协议',
          options: [
            ['smux', 'SMUX'],
            ['yamux', 'YAMUX'],
            ['h2mux', 'H2MUX'],
          ],
        },
        {
          key: 'multiplex.max_connections',
          label: '最大物理连接数',
          placeholder: '选填',
          kind: 'number',
          integer: true,
        },
        { key: 'multiplex.padding', label: '开启复用填充', kind: 'boolean' },
        { key: 'multiplex.brutal.enabled', label: '开启 Brutal 加速', kind: 'boolean' },
        {
          key: 'multiplex.brutal.up_mbps',
          label: 'Brutal 上行（Mbps）',
          required: true,
          min: 1,
          placeholder: '例如：100',
          kind: 'number',
          integer: true,
        },
        {
          key: 'multiplex.brutal.down_mbps',
          label: 'Brutal 下行（Mbps）',
          required: true,
          min: 1,
          placeholder: '例如：100',
          kind: 'number',
          integer: true,
        },
      ],
    })
  if (['vless', 'vmess', 'trojan'].includes(type))
    sections.push({
      label: 'uTLS',
      fields: [
        { key: 'utls.enabled', label: '开启 uTLS', kind: 'boolean' },
        {
          key: 'utls.fingerprint', label: '指纹',
          options: [['chrome', 'Chrome'], ['firefox', 'Firefox'], ['safari', 'Safari'],
            ['ios', 'iOS'], ['edge', 'Edge'], ['random', 'Random']],
        },
      ],
    })
  const tlsKey = ['hysteria', 'tuic', 'anytls'].includes(type)
    ? 'tls'
    : ['vless', 'vmess', 'trojan', 'http', 'naive'].includes(type)
      ? 'tls_settings'
      : null
  if (tlsKey)
    sections.push({
      label: 'ECH',
      fields: [
        { key: tlsKey + '.ech.enabled', label: '开启 ECH', kind: 'boolean' },
        { key: tlsKey + '.ech.query_server_name', label: '查询域名', placeholder: '选填' },
        { key: tlsKey + '.ech.config', label: '配置', kind: 'textarea' },
        { key: tlsKey + '.ech.key', label: '密钥', kind: 'textarea' },
      ],
    })
  if (type === 'vless')
    sections.push({
      label: 'VLESS 加密',
      fields: [
        { key: 'encryption.enabled', label: '开启 VLESS 加密', kind: 'boolean' },
        { key: 'encryption.encryption', label: '客户端加密参数', kind: 'textarea', required: true },
        { key: 'encryption.decryption', label: '服务端解密参数', kind: 'textarea', required: true },
      ],
    })
  return sections
}
export function certificateFields(config: RecordData): FieldSpec[] {
  const modeKey =
    Object.hasOwn(config, 'cert_mode') || !Object.hasOwn(config, 'mode') ? 'cert_mode' : 'mode'
  const mode = String(config[modeKey] ?? 'none')
  const fields: FieldSpec[] = [
    {
      key: modeKey,
      label: '证书方式',
      options: [
        ['none', '不指定'],
        ['http', 'HTTP 验证'],
        ['dns', 'DNS 验证'],
        ['self', '自签证书'],
        ['content', '证书内容'],
      ],
    },
  ]
  if (['http', 'dns', 'self', 'content'].includes(mode))
    fields.push({ key: 'domain', label: '证书域名', required: mode === 'http' || mode === 'dns', placeholder: '例如：node.example.com' })
  if (['http', 'dns'].includes(mode)) fields.push({ key: 'email', label: '证书联系邮箱', placeholder: '例如：admin@example.com' })
  if (mode === 'http')
    fields.push({ key: 'http_port', label: 'HTTP 验证端口', placeholder: '选填，默认 80', kind: 'number', integer: true })
  if (mode === 'dns')
    fields.push(
      { key: 'dns_provider', label: 'DNS 服务商', required: true, placeholder: '填写 DNS 服务商标识' },
      { key: 'dns_env', label: 'DNS 环境变量', kind: 'json', jsonShape: 'object' },
    )
  if (mode === 'content')
    fields.push(
      { key: 'cert_content', label: '证书内容', required: true, placeholder: '粘贴 PEM 格式证书', kind: 'textarea' },
      { key: 'key_content', label: '证书私钥', required: true, placeholder: '粘贴 PEM 格式私钥', kind: 'textarea' },
    )
  if (mode === 'file')
    fields.push(
      { key: 'cert_file', label: '证书文件路径', required: true },
      { key: 'key_file', label: '私钥文件路径', required: true },
    )
  return fields
}
