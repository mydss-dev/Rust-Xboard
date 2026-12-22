import { expect, it } from 'vitest'
import { XboardApi, type RecordData } from '../src/api/client'
import { createNode, newNode } from '../src/domain/node-operations'
import { saveNode, ReadbackError } from '../src/domain/node'
import { transportTemplateText } from '../src/domain/protocol'

const reply = (data: unknown) => Response.json({ data })
const base = { ...newNode(), name: 'fixture', host: 'fixture.invalid', port: '443', server_port: '443' }

// Model the PHP associative JSON shape only; the API contract fixture must not
// mirror the admin normalization or silently repair any submitted field.
function phpNetworkShape(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(phpNetworkShape)
  if (typeof value !== 'object' || value === null) return value
  const entries = Object.entries(value)
  return entries.length ? Object.fromEntries(entries.map(([key, item]) => [key, phpNetworkShape(item)])) : []
}
function fixture(original?: RecordData, serverRoundTrip: (row: RecordData) => RecordData = (row) => row) {
  const writes: RecordData[] = []
  let saved = original
  const api = new XboardApi({ apiOrigin: 'https://fixture.invalid', securePath: 'fixture' }, '', async (_url, options) => {
    if (options?.method === 'POST') {
      const submitted = JSON.parse(String(options.body)) as RecordData
      writes.push(submitted)
      saved = serverRoundTrip({ ...structuredClone(submitted), id: original?.id ?? 19 })
      return reply(true)
    }
    return reply(saved ? [saved] : [])
  })
  return { api, writes }
}

const transportDraft = {
  ...base.protocol_settings as RecordData, network: 'xhttp', network_settings: transportTemplateText('xhttp'),
}
function transportResponse(row: RecordData, change?: (extra: RecordData) => void) {
  const settings = row.protocol_settings as RecordData
  const network = phpNetworkShape(settings.network_settings) as RecordData
  change?.(network.extra as RecordData)
  return { ...row, protocol_settings: { ...settings, network_settings: network } }
}

it('verifies creation from the unmodified XHTTP template when PHP returns nested empty arrays', async () => {
  const { api, writes } = fixture(undefined, transportResponse)
  const saved = await createNode(api, { ...base, protocol_settings: transportDraft })
  expect(writes).toHaveLength(1)
  expect(writes[0].protocol_settings).toMatchObject({ network_settings: { extra: { headers: {} } } })
  expect(saved.protocol_settings).toMatchObject({
    network_settings: { extra: { headers: [], downloadSettings: { tlsSettings: [], sockopt: [] } } },
  })
})

it('verifies XHTTP edit on the same wire contract without loosening optimistic concurrency', async () => {
  const original = { ...base, id: 20 }
  const { api, writes } = fixture(original, transportResponse)
  const saved = await saveNode(api, original, { protocol_settings: transportDraft })
  expect(writes).toHaveLength(1)
  expect(saved.id).toBe(20)
  expect(saved.protocol_settings).toMatchObject({ network: 'xhttp', network_settings: { path: '/yourpath' } })
})

it.each([
  ['drops an empty map field', (extra: RecordData) => { delete extra.headers }],
  ['changes a nonempty value', (extra: RecordData) => { extra.xPaddingBytes = '1-2' }],
  ['replaces an empty map with a nonempty list', (extra: RecordData) => { extra.headers = ['unexpected'] }],
] as const)('flags transport readback if it %s', async (_label, change) => {
  const newCase = fixture(undefined, (row) => transportResponse(row, change))
  await expect(createNode(newCase.api, { ...base, protocol_settings: transportDraft })).rejects.toBeInstanceOf(ReadbackError)
  const original = { ...base, id: 20 }
  const editCase = fixture(original, (row) => transportResponse(row, change))
  await expect(saveNode(editCase.api, original, { protocol_settings: transportDraft })).rejects.toBeInstanceOf(ReadbackError)
})

function makeRealityEdit(patch: RecordData = {}, adjust?: (reality: RecordData) => void) {
  const original = { ...base, id: 22, protocol_settings: { tls: 0, network: 'tcp', reality_settings: null } }
  const { api, writes } = fixture(original, (row) => {
    const settings = row.protocol_settings as RecordData
    const reality = { allow_insecure: false, server_port: null, short_id: null, ...settings.reality_settings as RecordData }
    adjust?.(reality)
    return { ...row, protocol_settings: { ...settings, reality_settings: reality } }
  })
  const changes = {
    protocol_settings: {
      ...original.protocol_settings, tls: 2, reality_settings: { server_name: 'target.fixture.invalid', ...patch },
    },
  }
  return { api, writes, original, changes }
}

it('accepts model defaults for omitted Reality fields after actual browser-side key generation', async () => {
  const { api, writes, original, changes } = makeRealityEdit()
  const saved = await saveNode(api, original, changes)
  expect(writes).toHaveLength(1)
  const sent = (writes[0].protocol_settings as RecordData).reality_settings
  expect(sent).not.toHaveProperty('server_port')
  expect(sent).not.toHaveProperty('allow_insecure')
  expect(saved.protocol_settings).toMatchObject({
    reality_settings: { ...sent as RecordData, allow_insecure: false, server_port: null },
  })
})

it.each([
  ['alters the saved target', {}, (reality: RecordData) => { reality.server_name = 'other.fixture.invalid' }],
  ['drops the generated public key', {}, (reality: RecordData) => { delete reality.public_key }],
  ['replaces an explicit custom port', { server_port: '8443' }, (reality: RecordData) => { reality.server_port = null }],
  ['omits an explicit false', { allow_insecure: false }, (reality: RecordData) => { delete reality.allow_insecure }],
  ['returns a different default', {}, (reality: RecordData) => { reality.allow_insecure = true }],
] as const)('flags Reality readback if it %s', async (_label, patch, adjust) => {
  const { api, writes, original, changes } = makeRealityEdit(patch, adjust)
  await expect(saveNode(api, original, changes)).rejects.toBeInstanceOf(ReadbackError)
  expect(writes).toHaveLength(1)
})
