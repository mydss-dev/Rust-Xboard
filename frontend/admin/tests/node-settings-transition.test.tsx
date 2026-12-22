import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { type RecordData, XboardApi } from '../src/api/client'
import { ProtocolFields } from '../src/features/node-protocol'
import { createNode, newNode } from '../src/domain/node-operations'
import { canGenerateRealityShortId, ReadbackError, saveNode } from '../src/domain/node'
import { changeProtocolField } from '../src/domain/protocol'

const base = { ...newNode(), name: 'fixture', host: 'fixture.invalid', port: '443', server_port: '443' }
const keys = { public_key: 'A'.repeat(43), private_key: 'B'.repeat(42) + 'A' }
const manual = { server_name: 'target.fixture.invalid', ...keys }
const original = { ...base, id: 1, protocol_settings: { tls: 1, network: 'tcp', reality_settings: null } }
function fixture(node?: RecordData, persist = (row: RecordData) => row) {
  let loaded = node
  const writes: RecordData[] = []
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    if (init?.method === 'POST') {
      const write = JSON.parse(String(init.body))
      writes.push(write)
      loaded = persist({ ...write, id: node?.id ?? 2 })
      return Response.json({ data: true })
    }
    return Response.json({ data: loaded ? [loaded] : [] })
  })
  return { api: new XboardApi({ apiOrigin: 'https://fixture.invalid', securePath: 'fixture' }, '', fetcher), writes, fetcher }
}
const networkField = { key: 'network', label: '传输协议' }

it('clears the old H2 settings before saving XHTTP, preserving the unchanged original', async () => {
  const start = {
    tls: 0, network: 'h2', network_settings: { host: ['target.fixture.invalid'], path: '/legacy' },
    tls_settings: { server_name: 'kept.fixture.invalid' },
  }
  const node = { ...original, protocol_settings: start }
  const f = fixture(node)
  const same = changeProtocolField(start, networkField, 'h2')
  expect(same).toEqual(start)
  const settings = changeProtocolField(start, networkField, 'xhttp')
  await saveNode(f.api, node, { protocol_settings: settings })
  expect(f.writes[0].protocol_settings).toEqual({
    tls: 0, network: 'xhttp', network_settings: null, tls_settings: start.tls_settings,
  })
  expect(start.network_settings.host).toEqual(['target.fixture.invalid'])
})

it.each([
  [{ ...manual, private_key: null }, '一并填写'],
  [{ ...manual, private_key: 'not-a-valid-key' }, '私钥格式不正确'],
])('rejects a preexisting invalid key pair when first activating Reality', async (reality_settings, error) => {
  const node = { ...original, protocol_settings: { ...original.protocol_settings, reality_settings } }
  const f = fixture(node)
  await expect(saveNode(f.api, node, { protocol_settings: { ...node.protocol_settings, tls: 2 } })).rejects.toThrow(error)
  expect(f.fetcher).not.toHaveBeenCalled()
})

it('generates a blank Short ID on first activation using existing keys, without replacing them', async () => {
  const node = { ...original, protocol_settings: { ...original.protocol_settings, reality_settings: { ...manual, short_id: null } } }
  const f = fixture(node)
  const protocol_settings = { ...node.protocol_settings, tls: 2 }
  expect(canGenerateRealityShortId('vless', protocol_settings, node)).toBe(true)
  const saved = await saveNode(f.api, node, { protocol_settings })
  expect(saved.protocol_settings).toMatchObject({
    reality_settings: { ...manual, short_id: expect.stringMatching(/^[0-9a-f]{16}$/) },
  })
})

it('generates a blank Short ID on create with a manual pair and shows the same form behavior', async () => {
  const protocol_settings = { tls: 2, network: 'tcp', reality_settings: { ...manual, short_id: '' } }
  const f = fixture()
  const html = renderToStaticMarkup(<ProtocolFields type="vless" settings={protocol_settings}
    allowShortIdGeneration={canGenerateRealityShortId('vless', protocol_settings)} onChange={() => {}} />)
  expect(html).toContain('placeholder="留空自动生成"')
  expect(html.match(/placeholder="留空自动生成"/g)).toHaveLength(1)
  expect(html).not.toContain('Short ID 留空自动生成</span>')
  const saved = await createNode(f.api, { ...base, protocol_settings })
  expect(saved.protocol_settings).toMatchObject({
    reality_settings: { ...manual, short_id: expect.stringMatching(/^[a-f0-9]{16}$/) },
  })
})

it('preserves stored Short IDs and never rotates one implicitly when editing or clearing', async () => {
  const settings = { tls: 2, network: 'tcp', reality_settings: { ...manual, short_id: '1234' } }
  const node = { ...original, protocol_settings: settings }
  const f = fixture(node)
  const renamed = await saveNode(f.api, node, { name: 'renamed' })
  expect(renamed.protocol_settings).toEqual(settings)
  const changes = { protocol_settings: { ...settings, reality_settings: { ...manual, short_id: '' } } }
  expect(canGenerateRealityShortId('vless', changes.protocol_settings, node)).toBe(false)
  await expect(saveNode(f.api, renamed, changes)).rejects.toThrow('不能清空已有的 Short ID')
  expect(f.writes).toHaveLength(1)
})

it('leaves legacy blank Short ID alone on an unrelated edit', async () => {
  const node = { ...original, protocol_settings: { tls: 2, network: 'tcp', reality_settings: { ...manual, short_id: null } } }
  const f = fixture(node)
  const saved = await saveNode(f.api, node, { name: 'renamed' })
  expect(saved.protocol_settings).toEqual(node.protocol_settings)
})

it.each(['abc', 'zz', '1234567890abcdef12'])('rejects invalid Short ID %s before a write', async (short_id) => {
  const f = fixture()
  await expect(createNode(f.api, { ...base, protocol_settings: { tls: 2, network: 'tcp', reality_settings: { ...manual, short_id } } }))
    .rejects.toThrow('十六进制')
  expect(f.fetcher).not.toHaveBeenCalled()
})

function normalTls(adjust?: (tls: RecordData) => void) {
  const node = { ...original, protocol_settings: { tls: 0, network: 'tcp', tls_settings: null } }
  const f = fixture(node, (row) => {
    const protocol = row.protocol_settings as RecordData
    const tls = { allow_insecure: false, ech: null, ...protocol.tls_settings as RecordData }
    adjust?.(tls)
    return { ...row, protocol_settings: { ...protocol, tls_settings: tls } }
  })
  return { ...f, node, changes: {protocol_settings: { tls: 1, network: 'tcp', tls_settings: { server_name: 'target.fixture.invalid' } }} }
}
it('verifies ordinary TLS activation after the model fills only its exact omitted defaults', async () => {
  const f = normalTls()
  const saved = await saveNode(f.api, f.node, f.changes)
  expect(saved.protocol_settings).toMatchObject({
    tls: 1, tls_settings: { server_name: 'target.fixture.invalid', allow_insecure: false, ech: null },
  })
})
it.each([
  (tls: RecordData) => { tls.allow_insecure = true },
  (tls: RecordData) => { delete tls.server_name },
])('still flags changed defaults or lost ordinary TLS data', async (adjust) => {
  const f = normalTls(adjust)
  await expect(saveNode(f.api, f.node, f.changes)).rejects.toBeInstanceOf(ReadbackError)
})
