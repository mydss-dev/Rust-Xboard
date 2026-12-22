import { expect, it } from 'vitest'
import { nodeFormChanges, nodeFormView, nodePayload } from '../src/domain/node'
import { newNode } from '../src/domain/node-operations'
import { editableRouteActions, eligibleRouteExits, identityExitOptions, routeActions, routePayload } from '../src/domain/route-match'
it('edits GiB without rescaling untouched byte values and sends only real node fields', () => {
  const node = {
    ...newNode(), port: '443', server_port: '443',
    name: 'fixture',
    host: 'node.example.test',
    transfer_enable: 1073741825,
    code: 'custom-old',
  }
  expect(nodeFormView(node).transfer_gib).toBe(1073741825 / 1073741824)
  const unchanged = nodeFormChanges(node, {
    name: 'changed',
    transfer_gib: nodeFormView(node).transfer_gib,
    code: node.code,
  })
  expect(unchanged.transfer_enable).toBe(1073741825)
  expect(nodePayload(node, unchanged)).not.toHaveProperty('transfer_gib')
  expect(nodeFormChanges(node, { transfer_gib: 1.5, code: 'custom-new' })).toEqual({
    transfer_enable: 1610612736,
    code: 'custom-new',
  })
  expect(nodeFormChanges(node, { transfer_gib: 0, code: '' })).toEqual({
    transfer_enable: 0,
    code: null,
  })
  expect(nodeFormChanges(node, { transfer_gib: null })).toEqual({ transfer_enable: null })
  expect(() => nodeFormChanges(node, { transfer_gib: Number.MAX_SAFE_INTEGER })).toThrow('准确保存')
})
it('requires a DNS target without imposing an invented target syntax', () => {
  expect(() => routePayload({ match: ['example.test'], action: 'dns', action_value: '' })).toThrow(
    'DNS',
  )
  expect(
    routePayload({ match: ['example.test'], action: 'dns', action_value: 'custom-target' })
      .action_value,
  ).toBe('custom-target')
})
it('does not offer or save the retired tag forwarding action', () => {
  expect(routeActions.map(([key]) => key)).toEqual(['block', 'direct', 'dns', 'proxy_relay', 'proxy_node'])
  expect(() =>
    routePayload({ match: ['example.test'], action: 'proxy', action_value: 'old-tag' }),
  ).toThrow('路由动作')
})
it.each(['block', 'direct'])(
  'clears an unused target for %s and preserves nonempty match text, order and duplicates',
  (action) => {
    const match = ['  geosite:category-ai  ', '', 'example.test', 'example.test', 'custom:future']
    expect(routePayload({ remarks: 'fixture', match, action, action_value: 'old-proxy' })).toEqual({
      remarks: 'fixture',
      match: ['  geosite:category-ai  ', 'example.test', 'example.test', 'custom:future'],
      action,
      action_value: null,
      exit_node_id: null,
      exit_user_id: null,
    })
    expect(match).toHaveLength(5)
  },
)
it('rejects invalid route actions and empty matching scopes before submission', () => {
  expect(() => routePayload({ match: ['example.test'], action: 'invented' })).toThrow('路由动作')
  expect(() => routePayload({ match: [' ', ''], action: 'block' })).toThrow('非空')
})

it('saves the selected exit and account without a manually supplied label', () => {
  expect(
    routePayload({
      match: ['example.test'],
      action: 'proxy_node',
      action_value: 'stale',
      exit_node_id: 7,
      exit_user_id: 32,
    }),
  ).toEqual({
    match: ['example.test'],
    action: 'proxy_node',
    action_value: null,
    exit_node_id: 7,
    exit_user_id: 32,
  })
  expect(() =>
    routePayload({ match: ['example.test'], action: 'proxy_node', exit_node_id: 7 }),
  ).toThrow('专用出口账号')
  expect(
    eligibleRouteExits([
      { id: 7, type: 'vless', name: 'US', enabled: true, protocol_settings: { network: 'tcp' } },
      { id: 8, type: 'vless', name: 'WS', enabled: true, protocol_settings: { network: 'ws' } },
      { id: 9, type: 'vless', name: 'OFF', enabled: false },
    ]),
  ).toEqual([['7', 'US (#7)']])
})

it('keeps the current user for trusted relay and never sends the dedicated exit account', () => {
  expect(routePayload({ action: 'proxy_relay', match: ['example.test'], exit_node_id: '24', exit_user_id: '2' }))
    .toMatchObject({ action: 'proxy_relay', exit_node_id: 24, exit_user_id: null })
  expect(() => routePayload({ action: 'proxy_relay', match: ['example.test'] })).toThrow()
})

it('lists unconfigured relay destinations as unavailable without overriding server readiness', () => {
  expect(identityExitOptions([{ id: 24, name: 'JP' }], [
    { id: 24, name: 'JP', relay_port: 18443 },
    { id: 23, name: 'HK', relay_port: null },
    { id: 25, name: 'US', relay_port: 18443 },
  ])).toEqual([['24', 'JP (#24)'], ['23', 'HK (#23) · 未设置转发端口', true]])
})

it('excludes explicitly disabled relay exits even before readiness refreshes', () => {
  expect(identityExitOptions([{ id: 24, name: 'JP' }, { id: 31, name: 'Disabled ready' }], [
    { id: 24, name: 'JP', enabled: true, relay_port: 18443 },
    { id: 31, name: 'Disabled ready', enabled: false, relay_port: 18443 },
    { id: 32, name: 'Disabled unconfigured', enabled: 0, relay_port: null },
    { id: 33, name: 'Missing port', enabled: true, relay_port: null },
  ])).toEqual([['24', 'JP (#24)'], ['33', 'Missing port (#33) · 未设置转发端口', true]])
})

it('retains the selected tag action only when editing an existing tag route', () => {
  const old = { id: 1, action: 'proxy' }
  const payload = { action: 'proxy', action_value: 'outbound-tag', match: ['example.test'] }
  expect(editableRouteActions({}).map(([action]) => action)).not.toContain('proxy')
  expect(editableRouteActions(old).map(([action]) => action)).toContain('proxy')
  expect(routePayload(payload, old)).toMatchObject({ action: 'proxy', action_value: 'outbound-tag' })
  expect(() => routePayload({ ...payload, action_value: ' ' }, old)).toThrow('请填写出站标签')
  expect(() => routePayload(payload, { id: 2, action: 'direct' })).toThrow('路由动作')
})
