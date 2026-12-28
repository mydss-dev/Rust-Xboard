import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { XboardApi, type RecordData } from '../src/api/client'
import { ProtocolFields } from '../src/features/node-protocol'
import { certificateFields } from '../src/domain/node-advanced-fields'
import { createNode, newNode, protocolDefaults } from '../src/domain/node-operations'
import { nodePayload } from '../src/domain/node'
import { transportTemplateText } from '../src/domain/protocol'

const render = (type: string, settings = protocolDefaults(type)) =>
  renderToStaticMarkup(<ProtocolFields type={type} settings={settings} allowKeyGeneration onChange={() => {}} />)
const valid = (type = 'vless') => ({
  ...newNode(type), name: 'fixture', host: 'fixture.invalid', port: '10443', server_port: '443',
})
const client = (fetcher: typeof fetch) =>
  new XboardApi({ apiOrigin: 'https://fixture.invalid', securePath: 'test' }, '', fetcher)

it('uses upstream creation defaults without filling either port', () => {
  expect(newNode()).toMatchObject({ port: '', server_port: '' })
  expect(protocolDefaults('tuic')).toMatchObject({ version: 5, congestion_control: 'bbr', alpn: ['h3'], udp_relay_mode: 'native' })
  expect(protocolDefaults('naive').tls).toBe(0)
  expect(protocolDefaults('vless').multiplex).toMatchObject({
    enabled: false, protocol: 'smux', max_connections: 4, brutal: { up_mbps: 100, down_mbps: 100 },
  })
  expect(() => nodePayload({ ...valid(), port: '' }, {})).toThrow('port')
})

it.each(['vless', 'vmess', 'trojan'])('restores transport selection and one transport config editor for %s', (type) => {
  const html = render(type, { ...protocolDefaults(type), network: 'xhttp' })
  expect(html).toContain('value="xhttp"')
  expect(html).toContain('使用 XHTTP 模板')
  expect(html).toContain('传输参数（JSON）')
  expect(html.includes('value="kcp"')).toBe(type === 'vless')
})

it.each([
  [undefined, '未配置'],
  [null, '未配置'],
  [{}, '未配置'],
  ['  {  }  ', '未配置'],
  ['{', '未配置'],
  [{ header: { type: 'none' } }, '已配置'],
  ['{"header":{"type":"none"}}', '已配置'],
])('shows the transport configuration status for %j', (network_settings, status) => {
  const html = render('vless', { network: 'tcp', network_settings })
  const summary = html.match(/<summary[^>]*>传输配置[\s\S]*?<\/summary>/)?.[0]
  expect(summary).toContain('group-open:hidden')
  expect(summary).toContain(status + '</span>')
})

it('blocks invalid transport JSON before any request and saves valid JSON as an object', async () => {
  const f = vi.fn<typeof fetch>()
  const node = (raw: string) => ({
    ...valid(), protocol_settings: { ...protocolDefaults('vless'), network: 'xhttp', network_settings: raw },
  })
  await expect(createNode(client(f), node('{bad'))).rejects.toThrow('JSON 格式')
  await expect(createNode(client(f), node('["not-a-map"]'))).rejects.toThrow('JSON 对象')
  expect(f).not.toHaveBeenCalled()
  const text = transportTemplateText('xhttp')
  expect(nodePayload(node(text), {}).protocol_settings).toMatchObject({
    network: 'xhttp', network_settings: { mode: 'auto', path: '/yourpath', extra: { xPaddingBytes: '100-1000' } },
  })
  expect(nodePayload(node(''), {}).protocol_settings).toMatchObject({ network_settings: null })
})

it('shows the active uTLS dropdown and agreed Reality controls, not TLS controls for plain VMess', () => {
  const plain = render('vmess', { tls: 0, network: 'tcp', utls: { enabled: true } })
  expect(plain).not.toContain('指纹')
  expect(plain).not.toContain('开启 uTLS')
  expect(plain).not.toContain('开启 ECH')
  const reality = render('vless', { tls: 2, network: 'tcp', utls: { enabled: true } })
  expect(reality).toContain('<option value="chrome" selected="">Chrome</option>')
  expect(reality).toContain('xtls-rprx-vision')
  const position = (label: string) => reality.indexOf(`aria-label="${label}"`)
  const keysDisclosure = (html: string) =>
    html.match(/<details class="group rounded-lg border p-4"><summary[^>]*>密钥配置[\s\S]*?<\/details>/)?.[0]
  const emptyKeys = keysDisclosure(reality)
  expect(emptyKeys).toContain('Reality 公钥')
  expect(emptyKeys).toContain('Reality 私钥')
  expect(emptyKeys).toContain('aria-label="Short ID"')
  expect(emptyKeys).toContain('placeholder="留空自动生成"')
  expect(emptyKeys?.split('</summary>')[0]).toContain('未配置')
  expect(emptyKeys?.split('</summary>')[0]).not.toContain('留空自动生成')
  expect(reality).toContain('证书校验')
  expect(emptyKeys).not.toContain('允许不安全')
  expect(emptyKeys).not.toContain('aria-label="流控"')
  expect(position('允许不安全')).toBeLessThan(position('Short ID'))
  expect(position('流控')).toBeLessThan(position('Short ID'))
  expect(position('允许不安全')).toBeLessThan(position('开启 uTLS'))
  const configured = keysDisclosure(render('vless', { tls: 2, reality_settings: {
    public_key: 'fixture-public', private_key: 'fixture-private', short_id: '0102',
  } }))
  expect(configured).toContain('已配置')
  expect(configured?.split('</summary>')[0]).not.toContain('fixture-')
  expect(position('开启 uTLS')).toBeLessThan(position('指纹'))
  expect(position('开启 uTLS')).toBeLessThan(position('Short ID'))
  expect(reality).toContain('握手设置')
  expect(reality).not.toMatch(/<summary[^>]*>uTLS/)
  const disabled = render('vless', { tls: 2, network: 'tcp', utls: { enabled: false, fingerprint: 'firefox' } })
  expect(disabled).toContain('aria-label="开启 uTLS"')
  expect(disabled).not.toContain('aria-label="指纹"')
  const chosen = render('vless', { tls: 2, network: 'tcp', utls: { enabled: true, fingerprint: 'firefox' } })
  expect(chosen).toContain('<option value="firefox" selected="">Firefox</option>')
  expect(reality).toContain('留空自动生成')
  expect(reality).not.toContain('开启 ECH')
  expect(render('trojan')).not.toContain('关闭 TLS')
})

it.each(['vless', 'vmess', 'trojan', 'http', 'naive', 'hysteria', 'tuic', 'anytls'])(
  'puts %s certificate verification in the shared labeled switch layout',
  (type) => {
    const html = render(type, { ...protocolDefaults(type), tls: 1 })
    expect(html).toContain('field field-switch-group')
    expect(html).toContain('证书校验')
    expect(html).toContain('aria-label="允许不安全 TLS"')
  },
)

it('restores protocol-specific fields without new or unsavable controls', () => {
  expect(render('shadowsocks')).toContain('v2ray-plugin')
  expect(render('shadowsocks')).toContain('aes-192-gcm')
  const plugin = render('shadowsocks', { ...protocolDefaults('shadowsocks'), plugin: 'shadow-tls' })
  expect(plugin).toContain('插件参数')
  expect(plugin).not.toContain('指纹')
  expect(render('hysteria', { version: 2, obfs: { open: true, type: 'salamander' } })).toContain('Salamander')
  expect(render('hysteria', { version: 1 })).not.toContain('ALPN')
  expect(render('hysteria')).toContain('跳端口间隔')
  expect(render('tuic')).toContain('UDP 中继方式')
  expect(render('tuic')).toContain('ALPN')
  expect(render('mieru')).toContain('Traffic Pattern')
  expect(render('mieru')).not.toContain('多路复用')
  expect(certificateFields({}).flatMap((field) => field.options ?? []).map(([value]) => value))
    .toEqual(['none', 'http', 'dns', 'self', 'content'])
  expect(certificateFields({ cert_mode: 'file' }).map((field) => field.key))
    .toEqual(['cert_mode', 'cert_file', 'key_file'])
})

it('offers Shadowsocks cipher presets first and preserves a stored custom cipher', () => {
  const preset = render('shadowsocks')
  expect(preset).not.toContain('<datalist')
  expect(preset).toContain('<option value="aes-128-gcm" selected="">aes-128-gcm</option>')
  expect(preset).toContain('自定义…')
  expect(preset).not.toContain('aria-label="自定义加密方式"')
  const custom = render('shadowsocks', { cipher: 'stored-custom-cipher' })
  expect(custom).toContain('<option value="__custom__" selected="">自定义…</option>')
  expect(custom).toContain('aria-label="自定义加密方式"')
  expect(custom).toContain('value="stored-custom-cipher"')
})

it('requires active Hysteria obfs password and parses AnyTLS lines without altering a saved list', () => {
  expect(() => nodePayload(valid('hysteria'), {
    protocol_settings: { version: 2, obfs: { open: true, type: 'salamander' } },
  })).toThrow('混淆密码')
  expect(nodePayload(valid('anytls'), { protocol_settings: { padding_scheme: '\n stop=8\r\n4=500-1000\n' } }).protocol_settings)
    .toEqual({ padding_scheme: ['stop=8', '4=500-1000'] })
  const protocol_settings: RecordData = { padding_scheme: ['stop=5', '1=20-35'], unknown: true }
  expect(nodePayload({ ...valid('anytls'), id: 2, protocol_settings }, { name: 'renamed' }).protocol_settings)
    .toEqual(protocol_settings)
})

it('keeps required marks after a protocol field is filled without marking generated or inactive fields as required', () => {
  const html = render('vless', {
    tls: 2, network: 'tcp',
    multiplex: { enabled: true, brutal: { enabled: true, up_mbps: 100, down_mbps: 100 } },
  })
  expect(html).toContain('传输协议<span aria-hidden="true"> *</span>')
  expect(html).toContain('Brutal 上行（Mbps）<span aria-hidden="true"> *</span>')
  expect(html).toContain('Brutal 下行（Mbps）<span aria-hidden="true"> *</span>')
  expect(html).toContain('伪装域名<span aria-hidden="true"> *</span>')
  expect(html).not.toContain('目标端口<span aria-hidden="true"> *</span>')
  expect(html).not.toContain('Reality 公钥<span aria-hidden="true"> *</span>')
  expect(html).not.toContain('Reality 私钥<span aria-hidden="true"> *</span>')
  expect(html).not.toContain('Flow<span aria-hidden="true"> *</span>')
  expect(render('vless')).not.toContain('Brutal 上行（Mbps）')
})

it('only offers TUIC 5 for a machine-bound node without silently converting an existing version', () => {
  const managed = (version: number) => renderToStaticMarkup(<ProtocolFields type="tuic" settings={{ ...protocolDefaults('tuic'), version }} managed onChange={() => {}} />)
  expect(managed(5)).toContain('TUIC 5')
  expect(managed(5)).not.toContain('TUIC 4')
  expect(managed(4)).toContain('当前值：4')
  expect(render('tuic')).toContain('TUIC 4')
})

it('hides unsupported SS plugin choices on managed nodes but allows clearing an existing value', () => {
  const managed = (plugin: string) => renderToStaticMarkup(<ProtocolFields type="shadowsocks" settings={{ ...protocolDefaults('shadowsocks'), plugin }} managed onChange={() => {}} />)
  expect(managed('')).not.toContain('aria-label="插件"')
  expect(managed('obfs')).toContain('当前值：obfs')
  expect(managed('obfs')).not.toContain('插件参数')
  expect(managed('obfs')).not.toContain('V2Ray Plugin')
  expect(render('shadowsocks')).toContain('V2Ray Plugin')
})
