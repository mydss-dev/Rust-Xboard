import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { type RecordData, XboardApi } from '../src/api/client'
import { ProtocolFields } from '../src/features/node-protocol'
import { createNode, newNode } from '../src/domain/node-operations'
import { ReadbackError, saveNode } from '../src/domain/node'
import { changeProtocolField } from '../src/domain/protocol'

const root = { ...newNode(), id: 8, name: 'fixture', host: 'fixture.invalid', port: '443', server_port: '443' }
const set = (settings: RecordData, key: string, value: unknown) =>
  changeProtocolField(settings, { key, label: key }, value)
function fixture(initial?: RecordData, persist: (row: RecordData) => RecordData = (row) => row) {
  let row = initial
  const writes: RecordData[] = []
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    if (init?.method === 'POST') {
      const change = JSON.parse(String(init.body)) as RecordData
      writes.push(change)
      row = persist({ ...structuredClone(change), id: initial?.id ?? 9 })
      return Response.json({ data: true })
    }
    return Response.json({ data: row ? [row] : [] })
  })
  return { api: new XboardApi({ apiOrigin: 'https://fixture.invalid', securePath: 'fixture' }, '', fetcher), writes, fetcher }
}
const echDefaults = {
  enabled: false, config: null, query_server_name: null, key: null, key_path: null, config_path: null,
}
const muxDefaults = {
  enabled: false, protocol: 'yamux', max_connections: null, padding: false, brutal: null,
}
function echoResponse(key: string, adjust?: (ech: RecordData) => void) {
  return (row: RecordData) => {
    const protocol = row.protocol_settings as RecordData
    const tls = protocol[key] as RecordData
    const ech = { ...echDefaults, ...tls.ech as RecordData }
    adjust?.(ech)
    return { ...row, protocol_settings: { ...protocol, [key]: { ...tls, ech } } }
  }
}

it.each([['vless', 'tls_settings'], ['tuic', 'tls']] as const)(
  'rejects enabling %s ECH without key and accepts only real defaults after saving a key',
  async (type, tlsField) => {
    const old = { tls: 1, network: 'tcp', [tlsField]: { server_name: 'fixture.invalid', allow_insecure: false, ech: null } }
    const original = { ...root, type, protocol_settings: old }
    const f = fixture(original, echoResponse(tlsField))
    const enabled = set(old, tlsField + '.ech.enabled', true)
    await expect(saveNode(f.api, original, { protocol_settings: enabled })).rejects.toThrow('ECH')
    expect(f.fetcher).not.toHaveBeenCalled()
    const withKey = set(enabled, tlsField + '.ech.key', 'fixture-key')
    const saved = await saveNode(f.api, original, { protocol_settings: withKey })
    expect(f.writes).toHaveLength(1)
    expect(saved.protocol_settings).toMatchObject({
      [tlsField]: { ech: { ...echDefaults, enabled: true, key: 'fixture-key' } },
    })
  },
)

it('accepts an already configured ECH key path, but detects its disappearance after saving', async () => {
  const old = { tls: 1, network: 'tcp', tls_settings: { ech: { enabled: false, key_path: '/tls/fixture.pem' } } }
  const original = { ...root, protocol_settings: old }
  const protocol_settings = set(old, 'tls_settings.ech.enabled', true)
  const intact = fixture(original, echoResponse('tls_settings'))
  await expect(saveNode(intact.api, original, { protocol_settings })).resolves.toMatchObject({
    protocol_settings: { tls_settings: { ech: { key_path: '/tls/fixture.pem', enabled: true } } },
  })
  const dropped = fixture(original, echoResponse('tls_settings', (ech) => { delete ech.key_path }))
  await expect(saveNode(dropped.api, original, { protocol_settings })).rejects.toBeInstanceOf(ReadbackError)
  expect(dropped.writes).toHaveLength(1)
})

it('marks enabled ECH key required only when there is no saved key path', () => {
  const fields = (key_path?: string) => renderToStaticMarkup(<ProtocolFields type="vless"
    settings={{ tls: 1, network: 'tcp', tls_settings: { ech: { enabled: true, key_path } } }} onChange={() => {}} />)
  expect(fields()).toMatch(/aria-label="密钥"[^>]* required=""/)
  expect(fields('/tls/fixture.pem')).not.toMatch(/aria-label="密钥"[^>]* required=""/)
})

it('verifies first-time multiplex activation when the backend adds only its known defaults', async () => {
  const original = { ...root, protocol_settings: { tls: 1, network: 'tcp', multiplex: null } }
  const protocol_settings = set(original.protocol_settings, 'multiplex.enabled', true)
  const f = fixture(original, (row) => {
    const protocol = row.protocol_settings as RecordData
    return { ...row, protocol_settings: { ...protocol, multiplex: { ...muxDefaults, ...protocol.multiplex as RecordData } } }
  })
  await expect(saveNode(f.api, original, { protocol_settings })).resolves.toMatchObject({
    protocol_settings: { multiplex: { ...muxDefaults, enabled: true } },
  })
  expect(f.writes).toHaveLength(1)
})

it.each([
  [{ enabled: true }, '上行'],
  [{ enabled: true, up_mbps: 100 }, '下行'],
  [{ enabled: true, up_mbps: 0, down_mbps: 100 }, '上行'],
  [{ enabled: true, up_mbps: 100, down_mbps: 0.5 }, '下行'],
])('blocks invalid active Brutal bandwidth before a network call', async (brutal, direction) => {
  const original = { ...root, protocol_settings: { tls: 1, network: 'tcp', multiplex: { enabled: true, brutal: null } } }
  const f = fixture(original)
  await expect(saveNode(f.api, original, {
    protocol_settings: { ...original.protocol_settings, multiplex: { enabled: true, brutal } },
  })).rejects.toThrow('Brutal ' + direction)
  expect(f.fetcher).not.toHaveBeenCalled()
})

it('keeps saved ECH and Brutal settings intact when switching either feature off', async () => {
  const original = { ...root, protocol_settings: {
    tls: 1, network: 'tcp', tls_settings: { ech: { enabled: true, key: 'fixture-key' } },
    multiplex: { enabled: true, brutal: { enabled: true, up_mbps: 150, down_mbps: 300 } },
  } }
  const f = fixture(original)
  const off = set(set(original.protocol_settings, 'tls_settings.ech.enabled', false), 'multiplex.enabled', false)
  await expect(saveNode(f.api, original, { protocol_settings: off })).resolves.toMatchObject({
    protocol_settings: {
      tls_settings: { ech: { enabled: false, key: 'fixture-key' } },
      multiplex: { enabled: false, brutal: { enabled: true, up_mbps: 150, down_mbps: 300 } },
    },
  })
})

it('drops prior Shadowsocks parameters only on a real plugin switch and requires the new parameters', async () => {
  const old = { cipher: 'aes-128-gcm', plugin: 'obfs', plugin_opts: 'obfs=http;obfs-host=fixture.invalid' }
  const original = { ...root, type: 'shadowsocks', protocol_settings: old }
  const f = fixture(original)
  expect(set(old, 'plugin', 'obfs')).toEqual(old)
  const switched = set(old, 'plugin', 'shadow-tls')
  expect(switched.plugin_opts).toBeNull()
  await expect(saveNode(f.api, original, { protocol_settings: switched })).rejects.toThrow('插件参数')
  expect(f.fetcher).not.toHaveBeenCalled()
  const updated = set(switched, 'plugin_opts', 'host=target.fixture.invalid;password=fixture')
  const confirmed = await saveNode(f.api, original, { protocol_settings: updated })
  expect(confirmed.protocol_settings).toEqual(updated)
  expect(f.writes).toHaveLength(1)
  expect(old.plugin_opts).toBe('obfs=http;obfs-host=fixture.invalid')
})

it('does not allow creating a selected plugin with blank parameters', async () => {
  const f = fixture()
  const { id: _, ...draft } = root
  await expect(createNode(f.api, {
    ...draft, type: 'shadowsocks', protocol_settings: { cipher: 'aes-128-gcm', plugin: 'obfs' },
  })).rejects.toThrow('插件参数')
  expect(f.fetcher).not.toHaveBeenCalled()
})
