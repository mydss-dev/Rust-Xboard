import { useId, useState, type ReactNode } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { isRecord, type RecordData } from '@/api/client'
import { Field } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { type FieldSpec } from '@/domain/forms'
import {
  anyTlsDefaultPadding, changeProtocolField, changeProtocolPath, transportTemplateOptions,
  transportTemplateText, vlessFlowOptions,
} from '@/domain/protocol'
import { hasNoRealityKeys } from '@/domain/node'
import { protocolAdvancedSections } from '@/domain/node-advanced-fields'
function readPath(record: RecordData, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((value, key) => (isRecord(value) ? value[key] : undefined), record)
}
function RealityPrivateKey({
  spec,
  value,
  onChange,
}: {
  spec: FieldSpec
  value: unknown
  onChange: (value: unknown) => void
}) {
  const id = useId()
  const [revealed, setRevealed] = useState(false)
  // Use a masked text field where supported so password managers don't see a login form.
  // Fall back to a native mask rather than displaying the key in clear text.
  const maskedText = globalThis.CSS?.supports('-webkit-text-security', 'disc') === true
  return (
    <div className="field">
      <label htmlFor={id}>{spec.label}</label>
      <div className="relative">
        <Input
          id={id}
          type={revealed || maskedText ? 'text' : 'password'}
          autoComplete={maskedText ? 'off' : 'new-password'}
          autoCapitalize="none"
          spellCheck={false}
          placeholder={spec.placeholder}
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => onChange(event.target.value)}
          className={!revealed && maskedText ? 'pr-11 [-webkit-text-security:disc]' : 'pr-11'}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute right-0 top-0 h-full w-10"
          aria-label={revealed ? '隐藏 Reality 私钥' : '显示 Reality 私钥'}
          onClick={() => setRevealed((current) => !current)}
        >
          {revealed ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </Button>
      </div>
    </div>
  )
}
const ciphers = [
  'aes-128-gcm', 'aes-192-gcm', 'aes-256-gcm', 'chacha20-ietf-poly1305',
  '2022-blake3-aes-128-gcm', '2022-blake3-aes-256-gcm', '2022-blake3-chacha20-poly1305',
]
const customCipher = '__custom__'
function CipherField({ value, onChange }: { value: unknown; onChange: (value: string) => void }) {
  const id = useId()
  const [customSelected, setCustomSelected] = useState(false)
  const cipher = typeof value === 'string' ? value : ''
  const custom = customSelected || (cipher !== '' && !ciphers.includes(cipher))
  return (
    <div className="field">
      <label htmlFor={id}>加密方式<span aria-hidden="true"> *</span></label>
      <select
        id={id}
        className="native-select"
        required
        value={custom ? customCipher : cipher}
        onChange={(event) => {
          const next = event.target.value
          setCustomSelected(next === customCipher)
          onChange(next === customCipher ? '' : next)
        }}
      >
        <option value="" disabled>请选择加密方式</option>
        {ciphers.map((preset) => <option key={preset} value={preset}>{preset}</option>)}
        <option value={customCipher}>自定义…</option>
      </select>
      {custom && (
        <Input
          aria-label="自定义加密方式"
          placeholder="输入加密方式"
          required
          autoComplete="off"
          spellCheck={false}
          value={cipher}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </div>
  )
}
function ConfigurationStatus({ configured }: { configured: boolean }) {
  return (
    <span className="ml-2 text-xs font-normal text-muted-foreground group-open:hidden">
      {configured ? '已配置' : '未配置'}
    </span>
  )
}
function hasTransportConfiguration(raw: unknown) {
  try {
    const parsed: unknown = typeof raw === 'string' && raw.trim() ? JSON.parse(raw) : raw
    return isRecord(parsed) && Object.keys(parsed).length > 0
  } catch {
    // Invalid drafts are handled by the existing save validation.
    return false
  }
}
function NetworkFields({ settings, onChange }: { settings: RecordData; onChange: (settings: RecordData) => void }) {
  const network = String(settings.network ?? '')
  const templates = transportTemplateOptions(network)
  const raw = settings.network_settings
  const value = typeof raw === 'string' ? raw : isRecord(raw) ? JSON.stringify(raw, null, 2) : ''
  const update = (next: unknown) => onChange(changeProtocolPath(settings, 'network_settings', next))
  return (
    <details className="group rounded-lg border p-4">
      <summary className="cursor-pointer text-sm font-medium">
        传输配置
        <ConfigurationStatus configured={hasTransportConfiguration(raw)} />
      </summary>
      <div className="mt-4 space-y-3">
        {templates.length > 0 && <div className="flex flex-wrap gap-2">
          {templates.map(([key, label]) => (
            <Button key={key} type="button" variant="outline" size="sm" onClick={() => update(transportTemplateText(key))}>
              使用 {label} 模板
            </Button>
          ))}
        </div>}
        <Field spec={{ key: 'network_settings', label: '传输参数（JSON）', kind: 'json', jsonEditor: 'raw' }} value={value} onChange={update} />
      </div>
    </details>
  )
}
const alpnOptions: Record<string, string> = { h3: 'HTTP/3', h2: 'HTTP/2', 'http/1.1': 'HTTP/1.1' }
function TuicAlpn({ value, onChange }: { value: unknown; onChange: (values: string[]) => void }) {
  const selected = Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">ALPN</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {[...new Set([...Object.keys(alpnOptions), ...selected])].map((option) => (
          <label key={option} className="flex items-center gap-2 text-sm">
            <Checkbox checked={selected.includes(option)} onCheckedChange={(checked) => onChange(
              checked === true ? [...selected, option] : selected.filter((item) => item !== option),
            )} />
            {alpnOptions[option] ?? option}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
export function ProtocolFields({
  type,
  settings,
  allowKeyGeneration = false,
  allowShortIdGeneration = false,
  managed = false,
  onChange,
  echAction,
}: {
  type: string
  settings: RecordData
  allowKeyGeneration?: boolean
  allowShortIdGeneration?: boolean
  managed?: boolean
  onChange: (settings: RecordData) => void
  echAction?: ReactNode
}) {
  const fields: FieldSpec[] = []
  const generatePlaceholder =
    allowKeyGeneration && hasNoRealityKeys(settings) ? '留空自动生成' : undefined
  const tlsMode = Number(settings.tls)
  const realityActive = tlsMode === 2 && ['vless', 'trojan'].includes(type)
  const realityCredentials: FieldSpec[] = [
    {
      key: 'reality_settings.public_key',
      label: 'Reality 公钥',
      placeholder: generatePlaceholder ?? '与私钥配对填写',
      autoComplete: 'off',
    },
    {
      key: 'reality_settings.private_key',
      label: 'Reality 私钥',
      placeholder: generatePlaceholder ?? '与公钥配对填写',
    },
    {
      key: 'reality_settings.short_id',
      label: 'Short ID',
      placeholder: allowShortIdGeneration ? '留空自动生成' : '例如：a1b2c3d4',
      autoComplete: 'off',
    },
  ]
  const realityKeysPresent = realityCredentials.slice(0, 2).every(({ key }) => Boolean(readPath(settings, key)))
  const realityShortId = readPath(settings, 'reality_settings.short_id')
  const hasShortId = Array.isArray(realityShortId) ? realityShortId.length > 0 : Boolean(realityShortId)
  const tlsActive = ['hysteria', 'tuic', 'anytls'].includes(type) || tlsMode === 1
  const hasTransport = ['vless', 'vmess', 'trojan'].includes(type)
  if (['vless', 'vmess', 'trojan', 'http', 'naive'].includes(type)) {
    const modes: [string, string][] = [
      ['0', '关闭 TLS'],
      ['1', 'TLS'],
    ]
    if (type === 'trojan') modes.shift()
    if (['vless', 'trojan'].includes(type)) modes.push(['2', 'Reality'])
    fields.push({ key: 'tls', label: '安全层', kind: 'number', options: modes, required: type !== 'trojan' })
    if (hasTransport) {
      const networks = ['tcp', 'ws', 'grpc', 'h2', 'httpupgrade', 'xhttp']
      if (type === 'vless') networks.push('kcp')
      if (settings.network && !networks.includes(String(settings.network)))
        networks.push(String(settings.network))
      fields.push({
        key: 'network',
        label: '传输协议',
        required: true,
        options: networks.map((n) => [n, n.toUpperCase()]),
      })
    }
    if (realityActive)
      fields.push(
        { key: 'reality_settings.server_name', label: '伪装域名', required: true, placeholder: '例如：www.example.com' },
        {
          key: 'reality_settings.server_port',
          label: '目标端口',
          placeholder: '留空默认 443',
          kind: 'number',
          integer: true,
          min: 1,
          max: 65535,
        },
        { key: 'reality_settings.allow_insecure', label: '允许不安全', kind: 'boolean' },
      )
    else if (tlsMode === 1)
      fields.push(
        { key: 'tls_settings.server_name', label: 'TLS SNI', placeholder: '选填' },
        { key: 'tls_settings.allow_insecure', label: '允许不安全 TLS', kind: 'boolean' },
      )
    if (type === 'vless')
      fields.push({
        key: 'flow',
        label: '流控',
        options: vlessFlowOptions(settings.flow),
      })
  }
  // Managed Xboard-Node has no SIP003 inbound implementation. Only retain
  // the control when an existing value needs to be explicitly cleared.
  if (type === 'shadowsocks' && (!managed || (settings.plugin && settings.plugin !== 'none'))) {
    fields.push({
      key: 'plugin', label: '插件',
      options: [
        [settings.plugin === 'none' ? 'none' : '', '无'],
        ...(!managed ? [
          ['obfs', 'Simple Obfs'], ['v2ray-plugin', 'V2Ray Plugin'], ['gost-plugin', 'Gost Plugin'],
          ['shadow-tls', 'Shadow TLS'], ['restls', 'ResTLS'], ['kcptun', 'KCPTun'],
        ] as [string, string][] : []),
      ],
    })
    if (!managed && settings.plugin && settings.plugin !== 'none')
      fields.push({
        key: 'plugin_opts', label: '插件参数', required: true,
        placeholder: settings.plugin === 'obfs' || settings.plugin === 'obfs-local'
          ? '例如：obfs=http;obfs-host=example.com'
          : undefined,
      })
  }
  if (['hysteria', 'tuic', 'anytls'].includes(type))
    fields.push(
      { key: 'tls.server_name', label: 'TLS SNI', placeholder: '选填' },
      { key: 'tls.allow_insecure', label: '允许不安全 TLS', kind: 'boolean' },
    )
  if (type === 'hysteria') {
    fields.push(
      {
        key: 'version',
        label: '协议版本',
        required: true,
        kind: 'number',
        options: [
          ['1', 'Hysteria 1'],
          ['2', 'Hysteria 2'],
        ],
      },
      { key: 'bandwidth.up', label: '上行带宽（Mbps）', placeholder: '选填', kind: 'number', integer: true, min: 0 },
      { key: 'bandwidth.down', label: '下行带宽（Mbps）', placeholder: '选填', kind: 'number', integer: true, min: 0 },
      { key: 'hop_interval', label: '跳端口间隔（秒）', placeholder: '例如：30', kind: 'number', integer: true },
      { key: 'obfs.open', label: '开启混淆', kind: 'boolean' },
    )
    if ([true, 1, '1'].includes(readPath(settings, 'obfs.open') as boolean | number | string)) {
      if (Number(settings.version) === 2)
        fields.push({ key: 'obfs.type', label: '混淆类型', options: [['salamander', 'Salamander']] })
      fields.push({ key: 'obfs.password', label: '混淆密码', autoComplete: 'off', required: true })
    }
  }
  if (type === 'tuic')
    fields.push({
      key: 'version', label: '协议版本', kind: 'number', options: managed ? [['5', 'TUIC 5']] : [['5', 'TUIC 5'], ['4', 'TUIC 4']],
    }, {
      key: 'congestion_control',
      label: '拥塞控制',
      options: [
        ['cubic', 'CUBIC'],
        ['bbr', 'BBR'],
        ['new_reno', 'New Reno'],
      ],
    }, {
      key: 'udp_relay_mode', label: 'UDP 中继方式', options: [['native', 'Native'], ['quic', 'QUIC']],
    })
  if (type === 'mieru')
    fields.push({
      key: 'transport',
      label: '传输方式',
      required: true,
      options: [
        ['TCP', 'TCP'],
        ['UDP', 'UDP'],
      ],
    }, { key: 'traffic_pattern', label: 'Traffic Pattern', placeholder: '选填' })
  const advancedSections = protocolAdvancedSections(type)
  const utlsSection = advancedSections.find(({ fields }) => fields[0].key === 'utls.enabled')
  const renderAdvanced = (spec: FieldSpec) => (
    <Field
      key={spec.key}
      keepRequiredMark
      switchHeading={spec.key === 'utls.enabled' ? '握手设置' : undefined}
      spec={spec.key.endsWith('.ech.key')
        ? { ...spec, required: !String(readPath(settings, spec.key + '_path') ?? '').trim() }
        : spec}
      value={spec.key === 'utls.fingerprint' ? readPath(settings, spec.key) || 'chrome' : readPath(settings, spec.key)}
      onChange={(value) => onChange(changeProtocolField(settings, spec, value))}
    />
  )
  const enabled = (spec: FieldSpec) => {
    const flag = readPath(settings, spec.key)
    return flag === true || flag === 1 || flag === '1'
  }
  const renderProtocolField = (spec: FieldSpec) => {
  const onFieldChange = (value: unknown) => {
    const next = changeProtocolField(settings, spec, value)
    if (type === 'trojan' && spec.key === 'tls_settings.server_name')
      next.server_name = value
    if (spec.key === 'obfs.open' && value === true && Number(settings.version) === 2 && !readPath(next, 'obfs.type'))
      return onChange(changeProtocolPath(next, 'obfs.type', 'salamander'))
    onChange(next)
  }
  const value = readPath(settings, spec.key) ?? ({
    'plugin': '', 'obfs.type': 'salamander', 'udp_relay_mode': 'native',
  } as RecordData)[spec.key]
  if (spec.key === 'reality_settings.private_key')
    return (
      <RealityPrivateKey
        key={spec.key}
        spec={spec}
        value={value}
        onChange={onFieldChange}
      />
    )
  const switchHeading = spec.key.endsWith('.allow_insecure')
    ? '证书校验'
    : spec.key === 'obfs.open' ? '混淆' : undefined
  return (
    <Field
      key={spec.key}
      keepRequiredMark
      switchHeading={switchHeading}
      spec={spec}
      value={value}
      onChange={onFieldChange}
    />
  )
  }
  return (
    <div className="space-y-5">
      <div className="form-grid">
        {type === 'shadowsocks' && <CipherField value={settings.cipher} onChange={(cipher) => onChange({ ...settings, cipher })} />}
        {fields.map(renderProtocolField)}
      </div>
      {utlsSection && (tlsActive || realityActive) && (
        <div className="form-grid">
          {renderAdvanced(utlsSection.fields[0])}
          {enabled(utlsSection.fields[0]) && utlsSection.fields.slice(1).map(renderAdvanced)}
        </div>
      )}
      {realityActive && (
        <details className="group rounded-lg border p-4">
          <summary className="cursor-pointer text-sm font-medium">
            密钥配置
            <ConfigurationStatus configured={realityKeysPresent && hasShortId} />
          </summary>
          <div className="form-grid mt-4">{realityCredentials.map(renderProtocolField)}</div>
        </details>
      )}
      {hasTransport && <NetworkFields settings={settings} onChange={onChange} />}
      {type === 'tuic' && <TuicAlpn value={settings.alpn} onChange={(alpn) => onChange({ ...settings, alpn })} />}
      {type === 'anytls' && (
        <div className="space-y-2">
          <Field
            spec={{ key: 'padding_scheme', label: '填充方案', kind: 'textarea', placeholder: '每行一条，例如：stop=8' }}
            value={Array.isArray(settings.padding_scheme) ? settings.padding_scheme.join('\n') : settings.padding_scheme}
            onChange={(padding_scheme) => onChange({ ...settings, padding_scheme })}
          />
          <Button type="button" variant="outline" size="sm" onClick={() => onChange({ ...settings, padding_scheme: [...anyTlsDefaultPadding] })}>
            使用默认方案
          </Button>
        </div>
      )}
      {advancedSections.map(({ label, fields: [toggle, ...options] }) => {
        if (toggle.key === 'utls.enabled') return null
        if (toggle.key.endsWith('.ech.enabled') && !(type === 'trojan' || tlsActive)) return null
        const active = enabled(toggle)
        const multiplex = toggle.key === 'multiplex.enabled'
        const brutal = options.find((field) => field.key === 'multiplex.brutal.enabled')
        const ech = toggle.key.endsWith('.ech.enabled')
        return (
          <details key={toggle.key} className="group rounded-lg border p-4">
            <summary className="cursor-pointer text-sm font-medium">
              {label}
              <span className="ml-2 text-xs font-normal text-muted-foreground group-open:hidden">
                {active ? '已开启' : '已关闭'}
              </span>
            </summary>
            <div className="mt-4 space-y-4">
              {renderAdvanced(toggle)}
              {active &&
                (multiplex ? (
                  <>
                    <div className="form-grid">
                      {options
                        .filter(
                          (field) =>
                            !field.key.startsWith('multiplex.brutal.') && field.kind !== 'boolean',
                        )
                        .map(renderAdvanced)}
                    </div>
                    <div className="form-grid">
                      {options.filter((field) => field.kind === 'boolean').map(renderAdvanced)}
                    </div>
                    {brutal && enabled(brutal) && (
                      <div className="form-grid">
                        {options
                          .filter(
                            (field) =>
                              field.key.startsWith('multiplex.brutal.') && field.kind !== 'boolean',
                          )
                          .map(renderAdvanced)}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="space-y-4">{options.map(renderAdvanced)}</div>
                ))}
              {ech && tlsActive && echAction && <div>{echAction}</div>}
            </div>
          </details>
        )
      })}
    </div>
  )
}
