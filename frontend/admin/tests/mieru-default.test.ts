import { expect, it } from 'vitest'
import { XboardApi } from '../src/api/client'
import { nodePayload, saveNode } from '../src/domain/node'
it('omits only the empty optional Mieru pattern and verifies the model default on save', async () => {
  const node = {
    id: 1,
    type: 'mieru',
    name: 'Mieru',
    host: 'fixture.invalid',
    port: '443',
    server_port: 443,
    rate: 1,
    protocol_settings: { transport: 'TCP', traffic_pattern: '', advanced_keep: { zero: 0 } },
  }
  const before = structuredClone(node)
  let current = { ...node }
  const writes: any[] = []
  const api = new XboardApi(
    { apiOrigin: 'http://fixture.invalid', securePath: 'test' },
    'Bearer fixture',
    async (url, init) => {
      if (init?.method === 'POST') {
        const p = JSON.parse(String(init.body))
        writes.push(p)
        current = {
          ...p,
          protocol_settings: {
            ...p.protocol_settings,
            traffic_pattern: p.protocol_settings.traffic_pattern ?? '',
          },
        }
        return Response.json({ data: true })
      }
      return Response.json({ data: [current] })
    },
  )
  const result = await saveNode(api, node, { name: 'Renamed' })
  expect(result.name).toBe('Renamed')
  expect(writes[0].protocol_settings).toEqual({ transport: 'TCP', advanced_keep: { zero: 0 } })
  expect(node).toEqual(before)
  expect(
    nodePayload(node, { protocol_settings: { transport: 'TCP', traffic_pattern: 'custom' } })
      .protocol_settings,
  ).toMatchObject({ traffic_pattern: 'custom' })
  expect(nodePayload({ ...node, type: 'vless', protocol_settings: { ...node.protocol_settings, tls: 0, network: 'tcp' } }, {}).protocol_settings).toMatchObject({
    traffic_pattern: '',
  })
})
