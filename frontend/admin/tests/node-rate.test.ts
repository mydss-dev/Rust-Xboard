import { expect, it } from 'vitest'
import { XboardApi, type RecordData } from '../src/api/client'
import { saveNode } from '../src/domain/node'

const config = { apiOrigin: 'https://fixture.invalid', securePath: 'test' }
const response = (data: unknown) => new Response(JSON.stringify({ data }))
const path = 'server/manage/getNodes'

it.each([[0, '0.00'], [1, '0.0001'], [10000, '1.00'], [12340, '1.234'], [12345, '1.2345']])(
  'uses %i basis points on both node reads', async (rate_bps, rate) => {
    const api = new XboardApi(config, '', async () => response([{ rate_bps, rate: '1.23' }]))
    expect(await api.admin(path)).toEqual([{ rate_bps, rate }])
    expect(await api.list(path)).toEqual([{ rate_bps, rate }])
  },
)
it.each([{ name: 'renamed' }, { rate: 0 }, { rate: 1.2301 }])(
  'keeps the exact rate through node save and readback for %o', async (changes) => {
    let row: RecordData = {
      id: 1, type: 'vless', name: 'fixture', host: 'example.invalid', port: '443', server_port: 443,
      rate: '1.23', rate_bps: 12345, protocol_settings: { network: 'tcp', tls: 0 },
    }
    const writes: RecordData[] = []
    const api = new XboardApi(config, '', async (url, init) => {
      if (String(url).endsWith(path)) return response([row])
      const body = JSON.parse(String(init?.body))
      writes.push(body)
      const bps = Math.round(Number(body.rate) * 10000)
      row = { ...row, ...body, rate_bps: bps, rate: (Math.floor(bps / 100) / 100).toFixed(2) }
      return response(true)
    })
    const [original] = await api.list(path)
    const saved = await saveNode(api, original, changes)
    const expected = 'rate' in changes ? changes.rate : 1.2345
    expect(writes).toHaveLength(1)
    expect(writes[0]).not.toHaveProperty('rate_bps')
    expect(Number(writes[0].rate)).toBe(expected)
    expect(Number(saved.rate)).toBe(expected)
  },
)
