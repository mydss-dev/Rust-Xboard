import { expect, it } from 'vitest'
import { type RecordData, XboardApi } from '../src/api/client'
import {
  certificateDraft,
  certificateFields,
  protocolAdvancedSections,
} from '../src/domain/node-advanced-fields'
import { newNode, nodeTypes, createNode } from '../src/domain/node-operations'
import { changeProtocolField } from '../src/domain/protocol'
import { saveNode } from '../src/domain/node'
import { canonical } from '../src/domain/records'
import { requestValue } from '../src/domain/request-text'
import { requiresReview } from '../src/domain/mutation'
import { parseDraft, type FieldSpec } from '../src/domain/forms'

it.each(['utls.fingerprint', 'multiplex.protocol'])(
  '%s accepts the exact model default after clearing, without changing the request',
  async (path) => {
    const source: RecordData = {
      ...newNode('vless'), port: '443', server_port: '443',
      id: 1,
      name: 'node',
      host: 'fixture.test',
      protocol_settings: {
        tls: 1,
        network: 'tcp',
        utls: { enabled: false, fingerprint: 'firefox' },
        multiplex: { enabled: false, protocol: 'h2mux' },
      },
    }
    const settings = changeProtocolField(
      source.protocol_settings as RecordData,
      { key: path, label: path },
      '',
    )
    const f = transport(source, (row) => {
      const s = row.protocol_settings as RecordData
      if (path === 'utls.fingerprint') (s.utls as RecordData).fingerprint = 'chrome'
      else (s.multiplex as RecordData).protocol = 'yamux'
    })
    const saved = await saveNode(f.api, source, { protocol_settings: settings })
    expect(pathValue(f.writes[0].protocol_settings as RecordData, path)).toBe('')
    expect(pathValue(saved.protocol_settings as RecordData, path)).toBe(
      path === 'utls.fingerprint' ? 'chrome' : 'yamux',
    )
  },
)
it('new nodes accept original protocol model defaults after empty values, while keeping nondefault readback strict', async () => {
  let rows: RecordData[] = []
  const api = new XboardApi(
    { apiOrigin: 'https://fixture.invalid', securePath: 'test' },
    '',
    async (_url, init) => {
      if (init?.method === 'POST') {
        const p = requestValue(JSON.parse(String(init.body))) as RecordData
        const settings = p.protocol_settings as RecordData
        ;(settings.utls as RecordData).fingerprint = 'chrome'
        ;(settings.multiplex as RecordData).protocol = 'yamux'
        rows = [{ ...p, id: 9 }]
        return new Response(JSON.stringify({ data: true }))
      }
      return new Response(JSON.stringify({ data: rows }))
    },
  )
  const saved = await createNode(api, {
    ...newNode('vless'), port: '443', server_port: '443',
    name: 'created',
    host: 'fixture.test',
    protocol_settings: {
      tls: 1,
      network: 'tcp',
      utls: { enabled: false, fingerprint: '' },
      multiplex: { enabled: false, protocol: '' },
    },
  })
  expect(saved.protocol_settings).toMatchObject({
    utls: { fingerprint: 'chrome' },
    multiplex: { protocol: 'yamux' },
  })
  const f = transport(
    {
      ...newNode(), port: '443', server_port: '443',
      id: 1,
      name: 'node',
      host: 'fixture.test',
      protocol_settings: { tls: 1, network: 'tcp', utls: { fingerprint: 'firefox' } },
    },
    (row) => {
      ;(row.protocol_settings as RecordData).utls = { fingerprint: 'chrome' }
    },
  )
  expect(requiresReview(await saveNode(f.api, f.row(), { name: 'changed' }).catch((e) => e))).toBe(
    true,
  )
})

const extra = { zero: 0, off: false, unset: null }
const pathValue = (r: RecordData, path: string) =>
  path
    .split('.')
    .reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as RecordData)[k] : undefined), r)
function transport(original: RecordData, alter?: (r: RecordData) => void) {
  let row = structuredClone(original)
  const writes: RecordData[] = []
  const api = new XboardApi(
    { apiOrigin: 'https://fixture.invalid', securePath: 'test' },
    '',
    async (_url, init) => {
      if (init?.method === 'POST') {
        const p = JSON.parse(String(init.body))
        writes.push(p)
        row = requestValue(p) as RecordData
        alter?.(row)
        return new Response(JSON.stringify({ data: true }))
      }
      return new Response(JSON.stringify({ data: [row] }))
    },
  )
  return { api, writes, row: () => row }
}
const cases = nodeTypes.flatMap((type) =>
  protocolAdvancedSections(type).flatMap((s) =>
    s.fields.map((field) => ({ type, field, path: field.key })),
  ),
)
it.each(cases)(
  '$type / $path changes only the selected leaf and preserves sibling configuration',
  async ({ type, field }) => {
    const settings: RecordData = {
      ...(newNode(type).protocol_settings as RecordData),
      network_settings: { headers: { extension: extra } },
      multiplex: {
        enabled: false,
        protocol: 'yamux',
        max_connections: 0,
        padding: false,
        brutal: { enabled: false, up_mbps: 0, down_mbps: 0 },
      },
      utls: { enabled: false, fingerprint: 'chrome' },
      tls_settings: {
        server_name: 'unchanged.test',
        ech: { enabled: false, config: null, key: 'existing-fixture-key', query_server_name: null },
      },
      encryption: { enabled: false, encryption: 'fixture-client', decryption: 'fixture-server' },
    }
    if (['hysteria', 'tuic', 'anytls'].includes(type))
      settings.tls = {
        server_name: 'unchanged.test',
        ech: { enabled: false, config: null, key: 'existing-fixture-key', query_server_name: null },
      }
    const value =
      field.kind === 'boolean'
        ? true
        : field.kind === 'number'
          ? 17
          : field.key.endsWith('.protocol')
            ? 'h2mux'
            : '  new  value  '
    const next = changeProtocolField(settings, field, value),
      original = {
        ...newNode(type), port: '443', server_port: '443',
        id: 1,
        name: 'node',
        host: 'fixture.test',
        protocol_settings: settings,
        cert_config: { cert_mode: 'none', extension: extra },
      },
      f = transport(original)
    const saved = await saveNode(f.api, original, { protocol_settings: next })
    expect(f.writes).toHaveLength(1)
    expect(pathValue(f.writes[0].protocol_settings as RecordData, field.key)).toBe(value)
    expect(saved.protocol_settings).toEqual(requestValue(next))
    expect((saved.cert_config as RecordData).extension).toEqual(extra)
    expect(canonical(settings)).toBe(canonical(original.protocol_settings))
  },
)
it('does not expose model-commented stream limits or unvalidated ECH paths as supported controls', () => {
  expect(cases.length).toBe(62)
  expect(protocolAdvancedSections('socks')).toEqual([])
  expect(
    cases.map((c) => c.path).filter((p) => /min_streams|max_streams|key_path|config_path/.test(p)),
  ).toEqual([])
  expect(protocolAdvancedSections('shadowsocks')).toEqual([])
  expect(protocolAdvancedSections('mieru')).toEqual([])
})
const certCases = ['none', 'http', 'dns', 'self', 'content', 'file'].flatMap((mode) =>
  certificateFields({ cert_mode: mode }).map((field) => ({ mode, field, path: field.key })),
)
it.each(certCases)(
  'certificate $mode / $path saves the selected root configuration without protocol duplication',
  async ({ mode, field }) => {
    const config: RecordData = {
      cert_mode: mode,
      domain: 'fixture.test',
      email: 'admin@fixture.test',
      dns_provider: 'cloudflare',
      dns_env: { FIXTURE_TOKEN: 'old', extension: 'preserve' },
      http_port: 80,
      cert_content: 'old cert',
      key_content: 'old key',
      cert_file: '/tls/cert.pem',
      key_file: '/tls/key.pem',
      extension: extra,
    }
    const value =
      field.kind === 'json'
        ? JSON.stringify({ FIXTURE_TOKEN: 'new', extension: 'preserve' })
        : field.kind === 'number'
          ? 8080
          : field.key === 'cert_mode'
            ? 'file'
            : '  changed  content  '
    const updated = JSON.parse(certificateDraft(config, field, value)),
      source = {
        ...newNode('vless'), port: '443', server_port: '443',
        id: 1,
        name: 'node',
        host: 'fixture.test',
        cert_config: config,
      },
      f = transport(source)
    const saved = await saveNode(f.api, source, { cert_config: updated })
    expect(f.writes).toHaveLength(1)
    expect(saved.cert_config).toEqual(requestValue(updated))
    expect(saved.protocol_settings).not.toHaveProperty('cert_config')
    expect((saved.cert_config as RecordData).extension).toEqual(extra)
  },
)
it('retains legacy certificate mode keys and does not rewrite unknown extension values', () => {
  const config = { mode: 'content', cert_content: 'before', extension: extra }
  const fields = certificateFields(config)
  expect(fields[0].key).toBe('mode')
  expect(
    JSON.parse(certificateDraft(config, fields.find((f) => f.key === 'cert_content')!, 'new')),
  ).toEqual({ ...config, cert_content: 'new' })
})
it('keeps an invalid DNS raw edit visible and prevents a parsed save', () => {
  const config = { cert_mode: 'dns', domain: 'fixture.test', dns_env: { TOKEN: 'old' } },
    field = certificateFields(config).find((f) => f.key === 'dns_env')!
  const draft = certificateDraft(config, field, '{bad')
  expect(draft).toContain('{bad')
  expect(() =>
    parseDraft({ cert_config: draft }, [
      { key: 'cert_config', label: '证书', kind: 'json', jsonShape: 'object' },
    ]),
  ).toThrow('JSON')
  expect(config.dns_env).toEqual({ TOKEN: 'old' })
})
it.each(['multiplex', 'utls', 'tls_settings', 'encryption', 'cert_config'])(
  'requires review if the backend drops a changed %s configuration',
  async (key) => {
    const source: RecordData = {
      ...newNode('vless'), port: '443', server_port: '443',
      id: 1,
      name: 'node',
      host: 'fixture.test',
      protocol_settings: {
        tls: 1,
        network: 'tcp',
        multiplex: { enabled: true },
        utls: { enabled: true },
        tls_settings: { ech: { enabled: true } },
        encryption: { enabled: true },
      },
      cert_config: { cert_mode: 'file', cert_content: 'new' },
    }
    const f = transport(source, (row) => {
      if (key === 'cert_config') delete row.cert_config
      else delete (row.protocol_settings as RecordData)[key]
    })
    expect(requiresReview(await saveNode(f.api, source, { name: 'changed' }).catch((e) => e))).toBe(
      true,
    )
    expect(f.writes).toHaveLength(1)
  },
)
