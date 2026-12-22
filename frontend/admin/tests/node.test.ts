import { describe, it, expect, vi } from 'vitest'
import { XboardApi, type RecordData } from '../src/api/client'
import { nodePayload, saveNode, ReadbackError, canonical } from '../src/domain/node'
const node: RecordData = {
  id: 9,
  type: 'vless',
  name: 'original',
  host: 'node.example',
  port: '443',
  server_port: 10443,
  rate: '1.00',
  show: false,
  enabled: false,
  group_ids: ['1'],
  route_ids: [3],
  parent_id: null,
  machine_id: null,
  protocol_settings: {
    tls: 2,
    network: 'ws',
    network_settings: { path: '/x', headers: { Host: 'origin.example' } },
    reality_settings: { private_key: 'fixture-not-a-secret', short_id: 'aabbccdd' },
    tls_settings: { ech: { enabled: true, key_path: '/tmp/fixture', config_path: '/tmp/config' } },
    encryption: { enabled: true, encryption: 'public-fixture', decryption: 'private-fixture' },
    multiplex: { padding: true, brutal: { enabled: true, up_mbps: 100 } },
  },
  custom_outbounds: [{ tag: 'out', settings: { nested: [1, 2, 3] } }],
  custom_routes: [{ domain: ['example.test'], outboundTag: 'out' }],
  cert_config: { mode: 'dns', advanced: { provider: 'fixture' } },
  rate_time_enable: true,
  rate_time_ranges: [{ start: '09:00', end: '18:00', rate: 0 }],
  transfer_enable: 0,
  tags: ['a'],
  metrics: { sensitive: 'runtime' },
  parent: { id: 4 },
  groups: [{ id: 1, name: 'group' }],
}
const response = (n: RecordData) =>
  new Response(JSON.stringify({ data: [n] }), { headers: { 'content-type': 'application/json' } })
describe('node preservation and verification', () => {
  it('preserves nested fields, nulls, zeros and false flags when changing a name', () => {
    const saved = nodePayload(node, { name: 'renamed', rate: 0 })
    expect(saved.protocol_settings).toEqual(node.protocol_settings)
    expect(saved.custom_outbounds).toEqual(node.custom_outbounds)
    expect(saved.cert_config).toEqual(node.cert_config)
    expect(saved.rate).toBe(0)
    expect(saved.transfer_enable).toBe(0)
    expect(saved.enabled).toBe(false)
    expect(saved.parent_id).toBeNull()
    expect(saved).not.toHaveProperty('metrics')
    expect(saved).not.toHaveProperty('groups')
    expect(node.name).toBe('original')
  })
  it('saves and clears the public relay port without changing regular node ports', async () => {
    const original = { ...node, relay_port: null }
    const f = vi.fn().mockResolvedValueOnce(response(original))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: true })))
      .mockResolvedValueOnce(response({ ...original, relay_port: '28043' }))
    const api = new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'x' }, '', f)
    expect((await saveNode(api, original, { relay_port: 28043 })).relay_port).toBe('28043')
    const sent = JSON.parse(f.mock.calls[1][1].body)
    expect(sent).toMatchObject({ relay_port: 28043, port: node.port, server_port: node.server_port })
    expect(nodePayload({ ...original, relay_port: 28043 }, { relay_port: null }).relay_port).toBeNull()
  })
  it('rejects malformed settings before making a request', () => {
    expect(() => nodePayload(node, { protocol_settings: [] })).toThrow()
    expect(() => nodePayload(node, { host: '' })).toThrow()
    expect(() => nodePayload(node, { rate: -1 })).toThrow()
    expect(() => nodePayload(node, { transfer_enable: 9e18 })).toThrow('精度丢失')
  })
  it('detects concurrent configuration changes before POST', async () => {
    const f = vi.fn(async () => response({ ...node, rate: 2 }))
    const api = new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'x' }, '', f)
    await expect(saveNode(api, node, { name: 'new' })).rejects.toThrow('其他操作更新')
    expect(f).toHaveBeenCalledOnce()
  })
  it('reads back complete configuration, accepts numeric backend normalization', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(response(node))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: true })))
      .mockResolvedValueOnce(response({ ...node, name: 'new', rate: '0.00', server_port: '10443' }))
    const api = new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'x' }, '', f)
    expect((await saveNode(api, node, { name: 'new', rate: 0 })).name).toBe('new')
    expect(f).toHaveBeenCalledTimes(3)
    const sent = JSON.parse(f.mock.calls[1][1].body)
    expect(sent.protocol_settings).toEqual(node.protocol_settings)
  })
  it('reports silent advanced-field loss after a successful POST', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(response(node))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: true })))
      .mockResolvedValueOnce(response({ ...node, name: 'new', custom_outbounds: [] }))
    const api = new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'x' }, '', f)
    await expect(saveNode(api, node, { name: 'new' })).rejects.toBeInstanceOf(ReadbackError)
  })
  it('compares object keys independently from insertion order', () =>
    expect(canonical({ b: 1, a: { z: 2, y: 3 } })).toBe(canonical({ a: { y: 3, z: 2 }, b: 1 })))
})

it('rejects new Reality login autofill before any node save request', async () => {
  const protocol = node.protocol_settings as RecordData
  const reality = protocol.reality_settings as RecordData
  const f = vi.fn()
  const api = new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'fixture' }, '', f)
  const changes = (key: string, value: string) => ({
    protocol_settings: { ...protocol, reality_settings: { ...reality, [key]: value } },
  })
  await expect(saveNode(api, node, changes('public_key', 'autofill@example.test'))).rejects.toThrow(
    'Reality 公钥格式不正确',
  )
  await expect(saveNode(api, node, changes('private_key', 'fixture-password'))).rejects.toThrow(
    'Reality 私钥格式不正确',
  )
  expect(f).not.toHaveBeenCalled()
  const placeholder = 'B'.repeat(42) + 'A'
  expect(nodePayload(node, changes('public_key', placeholder)).protocol_settings).toMatchObject({
    reality_settings: { private_key: reality.private_key, public_key: placeholder },
  })
  expect(nodePayload(node, { name: 'edited-other-field' }).protocol_settings).toEqual(protocol)
})

it('generates a missing Reality pair when saving a keyless existing node and preserves a custom Short ID', async () => {
  const original = {
    ...node,
    protocol_settings: { tls: 2, network: 'tcp', flow: '', reality_settings: { server_name: 'target.fixture.invalid', short_id: 'abcd', public_key: null, private_key: '' } },
  }
  let saved: RecordData = original
  const f = vi.fn<typeof fetch>(async (_url, init) => {
    if (init?.method === 'POST') {
      saved = JSON.parse(String(init.body))
      return Response.json({ data: true })
    }
    return response(saved)
  })
  const api = new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'fixture' }, '', f)
  const result = await saveNode(api, original, {})
  expect(result.protocol_settings).toMatchObject({
    flow: '',
    reality_settings: { short_id: 'abcd', public_key: expect.stringMatching(/^[\w-]{43}$/), private_key: expect.stringMatching(/^[\w-]{43}$/) },
  })
  expect(original.protocol_settings.reality_settings).toEqual({ server_name: 'target.fixture.invalid', short_id: 'abcd', public_key: null, private_key: '' })
  expect(f).toHaveBeenCalledTimes(3)
})

it('does not replace a saved Reality pair when both fields are cleared', async () => {
  const original = {
    ...node,
    protocol_settings: {
      tls: 2,
      network: 'tcp',
      reality_settings: { public_key: 'A'.repeat(43), private_key: 'B'.repeat(42) + 'A', short_id: 'abcd' },
    },
  }
  const f = vi.fn<typeof fetch>()
  const api = new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'fixture' }, '', f)
  await expect(saveNode(api, original, { protocol_settings: {
    ...original.protocol_settings, reality_settings: { public_key: '', private_key: '', short_id: 'abcd' },
  }})).rejects.toThrow('不能清空已有的 Reality 密钥')
  expect(f).not.toHaveBeenCalled()
  expect(nodePayload(original, { name: 'renamed' }).protocol_settings).toEqual(original.protocol_settings)
})
