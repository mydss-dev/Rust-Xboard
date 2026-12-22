import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { XboardApi, type RecordData } from '../src/api/client'
import { ProtocolFields } from '../src/features/node-protocol'
import { certificateFields } from '../src/domain/node-advanced-fields'
import { createNode, newNode } from '../src/domain/node-operations'
import { nodePayload, saveNode } from '../src/domain/node'

const draft = (type = 'vless'): RecordData => ({
  ...newNode(type), port: '443', server_port: '443', name: 'fixture', host: 'fixture.invalid',
})
const api = (f: typeof fetch) =>
  new XboardApi({ apiOrigin: 'https://fixture.invalid', securePath: 'test' }, '', f)

it('marks the reality target required, not an automatically generated key', () => {
  const html = renderToStaticMarkup(<ProtocolFields type="vless" settings={{ tls: 2, network: 'tcp' }} allowKeyGeneration onChange={() => {}} />)
  expect(html).toMatch(/伪装域名<span[^>]*> \*<\/span>/)
  expect(html).not.toMatch(/Reality 公钥<span[^>]*> \*<\/span>/)
  expect(html).toContain('留空自动生成')
})

it.each([
  [{ cert_mode: 'content', cert_content: 'fixture' }, '证书私钥不能为空'],
  [{ cert_mode: 'file', cert_file: '/tls/cert.pem' }, '私钥文件路径不能为空'],
  [{ cert_mode: 'dns', domain: 'fixture.invalid' }, 'DNS 服务商不能为空'],
  [{ cert_mode: 'http' }, '证书域名不能为空'],
])('rejects missing certificate requirements before a request', async (cert_config, error) => {
  const f = vi.fn<typeof fetch>()
  await expect(createNode(api(f), { ...draft(), cert_config })).rejects.toThrow(error)
  expect(f).not.toHaveBeenCalled()
})

it('sends pasted certificate content as content and never as file paths', async () => {
  let saved: RecordData | undefined
  const f = vi.fn<typeof fetch>(async (_url, init) => {
    if (init?.method === 'POST') {
      saved = JSON.parse(String(init.body))
      return Response.json({ data: true })
    }
    return Response.json({ data: saved ? [{ ...saved, id: 4 }] : [] })
  })
  const specs = certificateFields({})
  const content = specs[0].options?.find(([, label]) => label === '证书内容')?.[0]
  expect(content).toBe('content')
  const cert_config = { cert_mode: content, cert_content: 'cert fixture', key_content: 'key fixture' }
  await createNode(api(f), { ...draft(), cert_config })
  expect(saved?.cert_config).toEqual(cert_config)
})

it('blocks missing targets and out-of-range target ports before sending', async () => {
  const f = vi.fn<typeof fetch>()
  const input = (reality_settings: RecordData) => ({
    ...draft(), protocol_settings: { tls: 2, network: 'tcp', reality_settings },
  })
  await expect(createNode(api(f), input({}))).rejects.toThrow('目标域名不能为空')
  await expect(createNode(api(f), input({ server_name: 'target.fixture.invalid', server_port: '65536' })))
    .rejects.toThrow('目标端口')
  expect(f).not.toHaveBeenCalled()
})

it('does not offer or save new SOCKS TLS while allowing old subscription settings to survive unrelated edits', async () => {
  const f = vi.fn<typeof fetch>()
  const input = { ...draft('socks'), protocol_settings: { tls: 1 } }
  await expect(createNode(api(f), input)).rejects.toThrow('不支持')
  await expect(saveNode(api(f), { ...draft('socks'), id: 1 }, input)).rejects.toThrow('不支持')
  expect(f).not.toHaveBeenCalled()
  const original = { ...input, id: 1 }
  expect(nodePayload(original, { name: 'new name' }).protocol_settings).toEqual({ tls: 1 })
  expect(renderToStaticMarkup(<ProtocolFields type="socks" settings={{ tls: 0 }} onChange={() => {}} />)).not.toContain('TLS')
  expect(renderToStaticMarkup(<ProtocolFields type="socks" settings={{ tls: 1 }} onChange={() => {}} />)).not.toContain('TLS')
})

it('preserves zero as a valid multiplier and blocks a blank time-window multiplier', () => {
  expect(nodePayload(draft(), { rate: 0 }).rate).toBe(0)
  expect(() => nodePayload(draft(), { rate: null })).toThrow('倍率')
  expect(() => nodePayload(draft(), { rate_time_ranges: [{ start: '09:00', end: '18:00', rate: null }] })).toThrow('分时倍率')
})
