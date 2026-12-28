import { expect, it } from 'vitest'
import { newNode } from '../src/domain/node-operations'
import { nodePayload } from '../src/domain/node'
import { changeProtocolField } from '../src/domain/protocol'

const base = { ...newNode(), name: 'fixture', host: 'fixture.invalid', port: '443', server_port: '10443' }
it.each(['70000','1-80','0','NaN','1.5'])('rejects invalid actual listen port %s', (server_port) => {
  expect(() => nodePayload({ ...base, server_port }, {})).toThrow('服务端口')
})
it('permits a public Hysteria port range with a single local listen port', () => {
  const node = { ...base, type: 'hysteria', port: '443-450', protocol_settings: { version: 2 } }
  expect(nodePayload(node, {})).toMatchObject({ port: '443-450', server_port: 10443 })
})
it.each(['10443', 10443])('serializes service port %s as an integer for create and edit', (server_port) => {
  expect(nodePayload({ ...base, server_port }, {}).server_port).toBe(10443)
  expect(nodePayload({ ...base, id: 7 }, { server_port }).server_port).toBe(10443)
})
it('rejects plaintext TCP Vision without changing the configured Flow', () => {
  const bad = { tls: 0, network: 'tcp', flow: 'xtls-rprx-vision' }
  expect(() => nodePayload(base, { protocol_settings: bad })).toThrow('xtls-rprx-vision')
  expect(nodePayload(base, { protocol_settings: { ...bad, tls: 1 } }).protocol_settings)
    .toMatchObject({ flow: 'xtls-rprx-vision' })
})
it.each([{ encryption: 'fixture-client' }, { decryption: 'fixture-server' }])(
  'rejects one-sided VLESS encryption when enabling it', (part) => {
    expect(() => nodePayload(base, { protocol_settings: { tls: 1, network: 'tcp', encryption: { enabled: true, ...part } } }))
      .toThrow('同时填写')
  },
)
it('clears the effective Hysteria 1 password only on a deliberate switch-off', () => {
  const toggle = { key: 'obfs.open', label: '混淆' }
  const obfs = { open: true, type: 'salamander', password: 'saved-fixture' }
  expect(changeProtocolField({ version: 1, obfs }, toggle, false).obfs).toMatchObject({ open: false, password: null })
  expect(changeProtocolField({ version: 2, obfs }, toggle, false).obfs).toMatchObject({ open: false, password: 'saved-fixture' })
  expect(obfs.open).toBe(true)
})
