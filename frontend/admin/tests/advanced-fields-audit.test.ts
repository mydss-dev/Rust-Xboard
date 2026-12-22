import fs from 'node:fs'
import { expect, it } from 'vitest'
import { XboardApi, type RecordData } from '../src/api/client'
import { newNode, nodeTypes, createNode } from '../src/domain/node-operations'
import { saveNode } from '../src/domain/node'
import { saveGiftTemplate, newGiftTemplate } from '../src/domain/gift'
import { configField, configKnown } from '../src/domain/config-fields'
import { saveConfig } from '../src/domain/config'
import { requestValue } from '../src/domain/request-text'
import { requiresReview } from '../src/domain/mutation'
import { changeProtocolField } from '../src/domain/protocol'
import { validateConfigValue } from '../src/domain/config-fields'
import { displayedStructuredNumber, storedStructuredNumber } from '../src/domain/structured-fields'

const json = (data: unknown) => new Response(JSON.stringify({ data }))
const giftPage = (row: RecordData) =>
  new Response(
    JSON.stringify({ data: { data: [row], total: 1, current_page: 1, per_page: 1000, last_page: 1 } }),
  )
const client = (f: typeof fetch) =>
  new XboardApi({ apiOrigin: 'https://fixture.invalid', securePath: 'test' }, '', f)
const tls = {
  server_name: 'fixture.test',
  allow_insecure: false,
  ech: {
    enabled: false,
    config: null,
    key: null,
    query_server_name: '  ech.fixture.test  ',
    key_path: '/fixture/key',
    config_path: '/fixture/config',
  },
}
const extra = { zero: 0, off: false, unset: null, nested: ['unchanged', 0, false, null] }
it.each([
  ['7.25', 0.0725],
  ['7', 0.07],
  ['0.00001', 1e-7],
  ['100', 1],
] as const)('percentage %s roundtrips without long binary display tails', (display, stored) => {
  const spec = { key: 'rate', label: 'rate', storageScale: 0.01 }
  expect(displayedStructuredNumber(stored, spec)).toBe(Number(display))
  expect(storedStructuredNumber(display, spec)).toBe(stored)
})
const protocolCases: Record<string, RecordData> = {
  shadowsocks: {
    cipher: 'aes-128-gcm',
    obfs: 'http',
    obfs_settings: { host: '  ss.fixture.test  ', path: '/ss', extra },
    plugin: 'obfs-local',
    plugin_opts: 'obfs=http;obfs-host=fixture.test',
    extra,
  },
  vless: {
    tls: 2,
    network: 'ws',
    network_settings: { path: '  /ws  ', headers: { Host: 'ws.fixture.test', Extra: 'preserve' } },
    flow: 'xtls-rprx-vision',
    reality_settings: {
      server_name: 'reality.fixture.test',
      server_port: 443,
      public_key: 'A'.repeat(43),
      private_key: 'B'.repeat(42) + 'A',
      short_id: 'aabb',
      allow_insecure: false,
    },
    tls_settings: tls,
    encryption: { enabled: false, encryption: '', decryption: null },
    utls: { enabled: false, fingerprint: 'chrome' },
    multiplex: {
      enabled: true,
      protocol: 'smux',
      max_connections: 0,
      min_streams: 0,
      max_streams: 8,
      padding: false,
      brutal: { enabled: false, up_mbps: 0, down_mbps: 0 },
    },
    extra,
  },
  vmess: {
    tls: 1,
    network: 'grpc',
    network_settings: { serviceName: '  service  ' },
    tls_settings: tls,
    rules: [{ domain: ['fixture.test'], extra }],
    multiplex: { enabled: false, padding: false, extra },
    utls: { enabled: true, fingerprint: 'chrome' },
    extra,
  },
  trojan: {
    tls: 1,
    network: 'tcp',
    server_name: 'trojan.fixture.test',
    allow_insecure: false,
    tls_settings: tls,
    reality_settings: { private_key: 'fixture-private', allow_insecure: false },
    multiplex: { enabled: false, extra },
    utls: { enabled: false },
    extra,
  },
  hysteria: {
    version: 2,
    tls,
    alpn: 'h3',
    obfs: { open: false, type: 'salamander', password: 'fixture-password' },
    bandwidth: { up: 0, down: 100 },
    hop_interval: 0,
    extra,
  },
  tuic: {
    version: 5,
    tls,
    alpn: ['h3', 'h2'],
    congestion_control: 'bbr',
    udp_relay_mode: 'native',
    extra,
  },
  anytls: { tls, alpn: 'h2', padding_scheme: ['stop=8', '0=30-30'], extra },
  socks: { tls: 0, tls_settings: tls, extra },
  http: { tls: 1, tls_settings: tls, extra },
  naive: { tls: 1, tls_settings: tls, extra },
  mieru: {
    transport: 'TCP',
    traffic_pattern: '  fixture pattern  ',
    multiplex: { enabled: false, padding: false, extra },
    extra,
  },
}
it('uses original model types for numeric protocol selects and the Reality port', () => {
  const source = { tls: 1, reality_settings: { server_port: '443', extra } }
  expect(changeProtocolField(source, { key: 'tls', label: 'TLS', kind: 'number' }, '2').tls).toBe(2)
  expect(
    changeProtocolField(source, { key: 'version', label: 'version', kind: 'number' }, '2').version,
  ).toBe(2)
  expect(
    changeProtocolField(
      source,
      { key: 'reality_settings.server_port', label: 'port', kind: 'number' },
      8443,
    ).reality_settings,
  ).toEqual({ server_port: '8443', extra })
  expect(source).toEqual({ tls: 1, reality_settings: { server_port: '443', extra } })
})
it.each(['server_pull_interval', 'server_push_interval'])(
  '%s retains the original integer rule without an invented positive minimum',
  (key) => {
    expect(configField(key, 60).min).toBeUndefined()
    expect(validateConfigValue(key, 0, 60)).toBe(0)
    expect(() => validateConfigValue(key, 0.5, 60)).toThrow()
  },
)

it.each(nodeTypes)(
  '%s: edits advanced settings with boundary normalization, original request and 0/false/null preserved',
  async (type) => {
    let row = {
      ...newNode(type), port: '443', server_port: '443',
      id: 1,
      name: 'original',
      host: 'fixture.test',
      protocol_settings: structuredClone(protocolCases[type]),
      custom_outbounds: [{ tag: 'out', extra }],
      custom_routes: [{ outbound: 'out', extra }],
      cert_config: { mode: 'file', extra },
    }
    const writes: RecordData[] = []
    const api = client(async (_url, init) => {
      if (init?.method === 'POST') {
        const p = JSON.parse(String(init.body))
        writes.push(p)
        row = requestValue(p) as typeof row
        return json(true)
      }
      return json([row])
    })
    const result = await saveNode(api, structuredClone(row), { name: '  renamed  ' })
    expect(writes).toHaveLength(1)
    expect(writes[0].name).toBe('  renamed  ')
    expect(result.name).toBe('renamed')
    expect(result.protocol_settings).toEqual(requestValue(protocolCases[type]))
    expect(result.custom_outbounds).toEqual(row.custom_outbounds)
  },
)
it.each(nodeTypes)(
  '%s: creates a unique record with normalized nested values and intact advanced fields',
  async (type) => {
    let rows: RecordData[] = []
    const api = client(async (_url, init) => {
      if (init?.method === 'POST') {
        rows = [{ ...(requestValue(JSON.parse(String(init.body))) as RecordData), id: 9 }]
        return json(true)
      }
      return json(rows)
    })
    const saved = await createNode(api, {
      ...newNode(type), port: '443', server_port: '443',
      name: '  created  ',
      host: 'fixture.test',
      protocol_settings: protocolCases[type],
    })
    expect(saved).toMatchObject({
      id: 9,
      name: 'created',
      protocol_settings: requestValue(protocolCases[type]),
    })
  },
)
it('does not accept changed internal protocol text as middleware normalization', async () => {
  let row: RecordData = {
    ...newNode('vless'), port: '443', server_port: '443',
    id: 1,
    name: 'node',
    host: 'fixture.test',
    protocol_settings: { tls: 1, network: 'tcp', tls_settings: { server_name: 'two  words' } },
  }
  const api = client(async (_u, init) => {
    if (init?.method === 'POST') {
      row = requestValue(JSON.parse(String(init.body))) as RecordData
      ;(row.protocol_settings as RecordData).tls_settings = { server_name: 'two words' }
      return json(true)
    }
    return json([row])
  })
  expect(
    requiresReview(await saveNode(api, structuredClone(row), { name: 'renamed' }).catch((e) => e)),
  ).toBe(true)
})
it.each([1, 2, 3])(
  'gift type %s: saves nested conditions/rewards/activity and accepts only boundary normalization',
  async (type) => {
    let row: RecordData = {
      ...newGiftTemplate(),
      id: 8,
      name: 'gift',
      type,
      description: null,
      rewards:
        type === 2
          ? { plan_id: 1, plan_validity_days: 30, extra }
          : type === 3
            ? {
                random_rewards: [
                  { weight: 1, balance: 123, extra },
                  { weight: 3, transfer_enable: 1073741825, reset_package: false, extra },
                ],
                extra,
              }
            : { balance: 123, transfer_enable: 1073741825, invite_reward_rate: 0.125, extra },
      conditions: { allowed_plans: null, new_user_only: false, new_user_max_days: 0, extra },
      limits: { max_use_per_user: 0, cooldown_hours: 0, extra },
      special_config: {
        festival_bonus: 1.5,
        start_time: 1796300000,
        end_time: 1796400000,
        label: '  activity  ',
        extra,
      },
    }
    const writes: RecordData[] = []
    const api = client(async (_u, init) => {
      if (init?.method === 'POST') {
        const p = JSON.parse(String(init.body))
        writes.push(p)
        row = requestValue(p) as RecordData
        return json(row)
      }
      return giftPage(row)
    })
    const saved = await saveGiftTemplate(api, structuredClone(row), {
      description: '  two  words  ',
    })
    expect(writes).toHaveLength(1)
    expect(writes[0].description).toBe('  two  words  ')
    expect(saved.description).toBe('two  words')
    expect(saved.rewards).toEqual(row.rewards)
    expect(saved.conditions).toMatchObject({
      allowed_plans: null,
      new_user_only: false,
      new_user_max_days: 0,
      extra,
    })
  },
)
it('gift readback rejects a lost blind-box candidate and internally changed text', async () => {
  for (const lostCandidate of [false, true]) {
    let row: RecordData = {
      ...newGiftTemplate(),
      id: 8,
      name: 'gift',
      type: 3,
      rewards: {
        random_rewards: [
          { weight: 1, balance: 123 },
          { weight: 2, balance: 456 },
        ],
      },
    }
    const api = client(async (_u, init) => {
      if (init?.method === 'POST') {
        row = requestValue(JSON.parse(String(init.body))) as RecordData
        if (lostCandidate)
          (row.rewards as RecordData).random_rewards = [{ weight: 1, balance: 123 }]
        else row.description = 'two words'
        return json(row)
      }
      return giftPage(row)
    })
    expect(
      requiresReview(
        await saveGiftTemplate(api, structuredClone(row), { description: '  two  words  ' }).catch(
          (e) => e,
        ),
      ),
    ).toBe(true)
  }
})

// Frozen original contract; standalone npm test must not need a sibling backend checkout.
const configContract = JSON.parse(
  fs.readFileSync(new URL('./fixtures/config-mappings.json', import.meta.url), 'utf8'),
) as { source: { commit: string; sha256: string }; cases: { key: string; group: string }[] }
const configCases = configContract.cases
it('accounts for every actual configuration mapping instead of only a hand-picked subset', () => {
  expect(configContract.source.commit).toBe('b85bea16d0892decb4796352e92a431c173b6134')
  expect(configContract.source.sha256).toMatch(/^[a-f0-9]{64}$/)
  expect(new Set(configCases.map((c) => c.key)).size).toBe(configCases.length)
  expect(new Set(configCases.map((c) => c.group)).size).toBe(10)
  expect(configCases.length).toBeGreaterThan(80)
  expect(configCases.filter((c) => !configKnown(c.key))).toEqual([])
})
it.each(configCases)(
  'configuration $group / $key: original key, isolated change and unsubmitted extension preservation',
  async ({ key, group }) => {
    const field = configField(key, null)
    if (field.disabled) {
      expect(['frontend_theme', 'recaptcha_enable', 'frontend_admin_path']).toContain(key)
      return
    }
    let value: unknown =
      field.kind === 'boolean' ? true : field.kind === 'number' ? 2 : '  updated  '
    if (field.options) value = field.options.find(([v]) => v !== '')![0]
    if (field.kind === 'json') value = '["example.test","second.test"]'
    if (key === 'secure_path') value = 'fixture_new_path'
    if (key === 'server_token') value = 'fixture-token-at-least-16'
    if (/url$|_link$|^logo$/.test(key)) value = 'https://fixture.test/path'
    if (key === 'recaptcha_v3_score_threshold') value = 0.5
    if (key === 'email_from_address') value = 'admin@fixture.test'
    if (key === 'subscribe_template_singbox') value = '{"outbounds":[]}'
    let source: RecordData = {
      [group]: { [key]: null, unchanged_extension: { text: '  do not normalize  ', ...extra } },
    }
    const writes: RecordData[] = []
    const api = client(async (_url, init) => {
      if (init?.method === 'POST') {
        const p = JSON.parse(String(init.body))
        writes.push(p)
        Object.assign(source[group] as RecordData, requestValue(p))
        return json(true)
      }
      return json(source)
    })
    const saved = await saveConfig(api, structuredClone(source), { [key]: value })
    expect(writes).toHaveLength(1)
    expect(Object.keys(writes[0])).toEqual([key])
    expect((saved[group] as RecordData).unchanged_extension).toEqual({
      text: '  do not normalize  ',
      ...extra,
    })
  },
)
