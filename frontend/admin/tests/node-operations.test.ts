import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  newNode,
  duplicateNode,
  createNode,
  updateNodes,
  sortNodes,
  nodeTypes,
  nodeProtocolLabel,
} from '../src/domain/node-operations'
import { nodePayload } from '../src/domain/node'
import { changeProtocolPath, vlessFlowOptions } from '../src/domain/protocol'
const json = (data: unknown) => new Response(JSON.stringify({ data }))
const api = (f: typeof fetch) =>
  new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'x' }, '', f)
it('preserves protocol ids while displaying their usual casing', () => {
  expect(nodeTypes.map((type) => [type, nodeProtocolLabel(type)])).toEqual([
    ['shadowsocks', 'Shadowsocks'],
    ['vless', 'VLess'],
    ['vmess', 'VMess'],
    ['trojan', 'Trojan'],
    ['hysteria', 'Hysteria'],
    ['tuic', 'TUIC'],
    ['anytls', 'AnyTLS'],
    ['socks', 'SOCKS'],
    ['http', 'HTTP'],
    ['naive', 'Naive'],
    ['mieru', 'Mieru'],
  ])
  expect(nodeProtocolLabel('custom')).toBe('custom')
})
it('starts every supported protocol off the subscription list with the backend enabled default', () => {
  for (const type of nodeTypes) {
    const node = newNode(type)
    expect(node).toMatchObject({
      type,
      enabled: true,
      show: false,
      machine_id: null,
      group_ids: [],
      port: '',
      server_port: '',
    })
    expect(() =>
      nodePayload({ ...node, name: 'fixture', host: 'fixture.invalid', port: '443', server_port: '443' }, {}),
    ).not.toThrow()
  }
})
it.each([null, 28043])('copies as disabled, clears relay port %s and retains machine and protocol settings', async (relay_port) => {
  const source = {
    ...newNode(), port: '443', server_port: '443',
    id: 7,
    name: 'live',
    show: true,
    enabled: true,
    machine_id: 3,
    relay_port,
    code: 'private',
    u: 10,
    d: 20,
    protocol_settings: { tls: 2, reality_settings: { private_key: 'fixture' } },
  }
  const copied = { ...source, id: 8, show: false, enabled: false, relay_port: null, code: null, u: 0, d: 0 },
    f = vi
      .fn()
      .mockResolvedValueOnce(json([source]))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(json([source, copied]))
  const rows = await duplicateNode(api(f), source)
  expect(rows[0]).toEqual(source)
  expect(rows[1]).toMatchObject({
    enabled: false,
    machine_id: 3,
    relay_port: null,
    name: 'live',
    show: false,
    code: null,
    u: 0,
    d: 0,
    protocol_settings: source.protocol_settings,
  })
  expect(f.mock.calls[1][0]).toContain('/server/manage/copy')
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ id: 7 })
})

it('does not confirm success if an older backend kept the copied node running', async () => {
  const source = { ...newNode(), id: 7, enabled: true, machine_id: 3, port: '10443', server_port: '10443', relay_port: null }
  const activeCopy = { ...source, id: 8, show: false, code: null, u: 0, d: 0 }
  const f = vi.fn().mockResolvedValueOnce(json([source])).mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([source, activeCopy]))
  await expect(duplicateNode(api(f), source)).rejects.toThrow('enabled')
  expect(f.mock.calls).toHaveLength(3)
})

it('rejects a copy that erroneously retains the original relay port', async () => {
  const source = { ...newNode(), id: 7, enabled: true, relay_port: 28043, port: '443', server_port: 443 }
  const copy = { ...source, id: 8, enabled: false, show: false, code: null, u: 0, d: 0 }
  const f = vi.fn().mockResolvedValueOnce(json([source])).mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([source, copy]))
  await expect(duplicateNode(api(f), source)).rejects.toThrow('relay_port')
})

it('accepts backend protocol defaults on create without ignoring input loss', async () => {
  const draft = {
    ...newNode(), port: '443', server_port: '443', name: 'fixture', host: 'fixture.invalid',
    protocol_settings: { tls: 0, network: 'tcp' },
  }
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(
      json([
        {
          ...draft,
          id: 11,
          rate: '1.00',
          protocol_settings: { tls: 0, network: 'tcp', multiplex: { enabled: false } },
        },
      ]),
    )
  expect((await createNode(api(f), draft)).id).toBe(11)
  expect(JSON.parse(f.mock.calls[1][1].body)).toMatchObject({ port: '443', server_port: 443 })
})
it('does not accept losing an explicitly submitted multiplex default', async () => {
  const draft = { ...newNode(), port: '443', server_port: '443', name: 'fixture', host: 'fixture.invalid' }
  const f = vi.fn()
    .mockResolvedValueOnce(json([]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([{ ...draft, id: 11, protocol_settings: { tls: 0, network: 'tcp' } }]))
  await expect(createNode(api(f), draft)).rejects.toThrow('protocol_settings.multiplex')
})
it('updates only selected IDs and sends explicit false values', async () => {
  const original = { ...newNode(), port: '443', server_port: '443', id: 11, show: true }
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([original]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([{ ...original, show: false }]))
  await updateNodes(api(f), [original], { show: false })
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ ids: [11], show: 0 })
})
it('sorts the full node set using the actual root-array contract', async () => {
  const nodes = [{ id: 1 }, { id: 2 }]
  const f = vi
    .fn()
    .mockResolvedValueOnce(json(nodes))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([...nodes].reverse()))
  await sortNodes(api(f), nodes, [2, 1])
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual([
    { id: 2, order: 1 },
    { id: 1, order: 2 },
  ])
})
it('rejects incomplete sort sets before any request', async () => {
  const f = vi.fn()
  await expect(sortNodes(api(f), [{ id: 1 }, { id: 2 }], [1])).rejects.toThrow('完整节点集合')
  expect(f).not.toHaveBeenCalled()
})
it('structured protocol edits preserve hidden ECH, Reality and custom fields', () => {
  const source = {
    tls_settings: { server_name: 'old', ech: { key_path: '/tmp/fixture', enabled: true } },
    reality_settings: { private_key: 'fixture' },
    multiplex: { brutal: { enabled: true } },
  }
  const updated = changeProtocolPath(source, 'tls_settings.server_name', 'new')
  expect(updated).toEqual({
    ...source,
    tls_settings: { ...source.tls_settings, server_name: 'new' },
  })
  expect(source.tls_settings.server_name).toBe('old')
})

it('creates a new Reality node with a matching key pair and Short ID when both keys are blank', async () => {
  let written: Record<string, unknown> | undefined
  const f = vi.fn<typeof fetch>(async (_url, init) => {
    if (init?.method === 'POST') {
      written = JSON.parse(String(init.body))
      return json(true)
    }
    return json(written ? [{ ...written, id: 61 }] : [])
  })
  const result = await createNode(api(f), {
    ...newNode(), port: '443', server_port: '443', name: 'fixture', host: 'fixture.invalid',
    protocol_settings: { tls: 2, network: 'tcp', flow: '', reality_settings: { server_name: 'target.fixture.invalid', public_key: '', private_key: '', short_id: '' } },
  })
  const settings = result.protocol_settings as { flow: string; reality_settings: Record<string, string> }
  const keys = settings.reality_settings
  const privateKey = await crypto.subtle.importKey('jwk', {
    kty: 'OKP', crv: 'X25519', x: keys.public_key, d: keys.private_key,
  }, 'X25519', true, ['deriveBits'])
  expect((await crypto.subtle.exportKey('jwk', privateKey)).x).toBe(keys.public_key)
  expect(keys.short_id).toMatch(/^[0-9a-f]{16}$/)
  expect(settings.flow).toBe('')
  expect(f).toHaveBeenCalledTimes(3)
})

it('does not make a request for a new Reality node with only one key', async () => {
  const f = vi.fn<typeof fetch>()
  await expect(createNode(api(f), {
    ...newNode('trojan'), port: '443', server_port: '443', name: 'fixture', host: 'fixture.invalid',
    protocol_settings: { tls: 2, network: 'tcp', reality_settings: { server_name: 'target.fixture.invalid', public_key: 'A'.repeat(43) } },
  })).rejects.toThrow('一并填写')
  expect(f).not.toHaveBeenCalled()
})

it('offers disabled and Vision for new nodes and retains an existing Flow exactly', () => {
  expect(vlessFlowOptions(undefined)).toEqual([['', '不启用'], ['xtls-rprx-vision', 'xtls-rprx-vision']])
  expect(vlessFlowOptions(null)).toEqual(vlessFlowOptions(''))
  expect(vlessFlowOptions('xtls-rprx-vision')).toHaveLength(2)
  expect(vlessFlowOptions('none')[0]).toEqual(['none', '不启用'])
  expect(vlessFlowOptions('xtls-rprx-direct')[2]).toEqual([
    'xtls-rprx-direct', '当前设置：xtls-rprx-direct',
  ])
})
