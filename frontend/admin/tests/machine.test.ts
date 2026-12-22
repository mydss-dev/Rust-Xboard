import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  machinePayload,
  saveMachine,
  resetMachineToken,
  machineCredentials,
  machineHistory,
  machineHeartbeatOnline,
  changeMachineNodes,
  removeMachine,
  installationPanel,
  machineVersion,
  machineCanUpgrade,
  machineUpgrade,
  machineUpgradeInProgress,
  compareMachineVersions,
  latestMachineRelease,
  requestMachineUpgrade,
} from '../src/domain/machine'
import { requiresReview } from '../src/domain/mutation'
const json = (data: unknown) => new Response(JSON.stringify({ data }))
const api = (f: typeof fetch) =>
  new XboardApi({ apiOrigin: 'https://backend.invalid', securePath: 'test' }, '', f)
const machine = { id: 3, name: 'fixture', notes: null, is_active: false, servers_count: 1 }
it('extracts the public panel address without executing a command or exposing embedded credentials', () => {
  expect(
    installationPanel(
      "curl fixture | bash -- --panel 'https://panel.invalid/' --token secret --machine-id 3",
    ),
  ).toBe('https://panel.invalid')
  expect(installationPanel('--panel https://panel.invalid/path?token=not-public')).toBe(
    'https://panel.invalid/path',
  )
  expect(installationPanel("--panel 'https://user:password@panel.invalid'")).toBeNull()
  expect(installationPanel('--token secret')).toBeNull()
})
it('classifies host liveness from the last heartbeat, independent of the access switch', () => {
  const heartbeat = 1_800_000_000
  const epoch = heartbeat * 1000
  expect(machineHeartbeatOnline(heartbeat, epoch + 10_000)).toBe(true)
  expect(machineHeartbeatOnline(heartbeat, epoch + 300_000)).toBe(true)
  expect(machineHeartbeatOnline(heartbeat, epoch + 300_001)).toBe(false)
  expect(machineHeartbeatOnline(null, epoch)).toBe(false)
  expect(machineHeartbeatOnline(undefined, epoch)).toBeNull()
  expect(machineHeartbeatOnline(String(heartbeat), epoch)).toBeNull()
  expect(machineHeartbeatOnline(heartbeat, epoch - 6000)).toBeNull()
})
it('only sends writable machine fields, preserving null and false', () => {
  expect(
    machinePayload({ ...machine, token: 'fixture', load_status: { cpu: 12 } }, { name: 'renamed' }),
  ).toEqual({ name: 'renamed', notes: null, is_active: false })
  expect(() => machinePayload(machine, { is_active: '0' })).toThrow()
  expect(() => machinePayload(machine, { name: ' ' })).toThrow()
})
it('creates by returned ID and never returns or caches credential-bearing creation receipts', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(
      json({ id: 3, token: 'fixture-token', install_command: 'fixture-command' }),
    )
    .mockResolvedValueOnce(json([machine]))
  const result = await saveMachine(api(f), { name: 'fixture', notes: null, is_active: false }, {})
  expect(result).toEqual(machine)
  expect(result).not.toHaveProperty('token')
  expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({
    name: 'fixture',
    notes: null,
    is_active: false,
  })
})
it('locks uncertain creation if the successful response does not identify the machine', async () => {
  const f = vi.fn().mockResolvedValueOnce(json(true))
  try {
    await saveMachine(api(f), { name: 'fixture', is_active: false }, {})
    expect.fail()
  } catch (e) {
    expect(requiresReview(e)).toBe(true)
  }
  expect(f).toHaveBeenCalledOnce()
})
it('blocks overwriting stale machine configuration before POST', async () => {
  const f = vi.fn().mockResolvedValue(json([{ ...machine, is_active: true }]))
  await expect(saveMachine(api(f), machine, { name: 'new' })).rejects.toThrow('配置已变化')
  expect(f).toHaveBeenCalledOnce()
})
it('requires reset receipt, fresh readback and a changed token to all agree', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([machine]))
    .mockResolvedValueOnce(json({ token: 'before' }))
    .mockResolvedValueOnce(json({ token: 'after' }))
    .mockResolvedValueOnce(json({ token: 'after' }))
  expect(await resetMachineToken(api(f), machine)).toBe('after')
  expect(f.mock.calls[2][0]).toContain('/resetToken')
  expect(JSON.parse(f.mock.calls[2][1].body)).toEqual({ id: 3 })
})
it('blocks resetting again after a malformed successful reset response', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([machine]))
    .mockResolvedValueOnce(json({ token: 'before' }))
    .mockResolvedValueOnce(json({}))
  try {
    await resetMachineToken(api(f), machine)
    expect.fail()
  } catch (e) {
    expect(requiresReview(e)).toBe(true)
  }
})
it('rejects unchanged reset readback even if HTTP succeeded', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([machine]))
    .mockResolvedValueOnce(json({ token: 'same' }))
    .mockResolvedValueOnce(json({ token: 'same' }))
    .mockResolvedValueOnce(json({ token: 'same' }))
  await expect(resetMachineToken(api(f), machine)).rejects.toThrow('令牌未更新')
})
it('loads install information with read-only GET and rejects a command from a different token', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json({ token: 'fixture-token' }))
    .mockResolvedValueOnce(
      json({ command: 'curl fixture | bash -- --token fixture-token --machine-id 3' }),
    )
  expect((await machineCredentials(api(f), 3)).token).toBe('fixture-token')
  expect(f.mock.calls.every(([, opts]) => opts.method === 'GET' && !opts.body)).toBe(true)
  const other = vi
    .fn()
    .mockResolvedValueOnce(json({ token: 'new-token' }))
    .mockResolvedValueOnce(json({ command: 'old-token --machine-id 3' }))
  await expect(machineCredentials(api(other), 3)).rejects.toThrow('不一致')
})
it.each([
  '--token fixture-token-extra --machine-id 3',
  '--token fixture-token --machine-id 30',
  '--panel https://fixture.invalid/fixture-token --token other --machine-id 3',
  '--token fixture-token --token other --machine-id 3',
  '--token fixture-token --machine-id 3 --machine-id 30',
])('rejects an install command with mismatched or ambiguous credentials: %s', async (command) => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json({ token: 'fixture-token' }))
    .mockResolvedValueOnce(json({ command }))
  await expect(machineCredentials(api(f), 3)).rejects.toThrow('不一致')
})
it.each(["'fixture-token'", '"fixture-token"', 'fixture-token'])(
  'accepts the backend install arguments with token %s',
  async (value) => {
    const command = 'curl fixture | bash -- --token ' + value + ' --machine-id 3'
    const f = vi
      .fn()
      .mockResolvedValueOnce(json({ token: 'fixture-token' }))
      .mockResolvedValueOnce(json({ command }))
    expect((await machineCredentials(api(f), 3)).command).toBe(command)
  },
)
it('bounds history windows and uses the actual machine_id / range_hours / limit contract', async () => {
  const f = vi.fn().mockResolvedValue(json([]))
  await machineHistory(api(f), 3, 24)
  expect(f.mock.calls[0][0]).toContain('history?machine_id=3&range_hours=24&limit=1440')
  await expect(machineHistory(api(f), 3, 25)).rejects.toThrow('1 至 24')
})
it('attaches exactly selected node IDs without changing protocol or enable status', async () => {
  const node = {
    id: 9,
    machine_id: null,
    enabled: false,
    protocol_settings: { nested: 'preserve' },
  }
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([machine]))
    .mockResolvedValueOnce(json([node]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([{ ...node, machine_id: 3 }]))
  await changeMachineNodes(api(f), machine, [node])
  expect(JSON.parse(f.mock.calls[2][1].body)).toEqual({ ids: [9], machine_id: 3 })
})
it('rejects detaching a node belonging to another machine before any node write', async () => {
  const f = vi.fn().mockResolvedValue(json([machine]))
  await expect(
    changeMachineNodes(api(f), machine, [{ id: 9, machine_id: 4 }], true),
  ).rejects.toThrow('不属于该机器')
  expect(f).toHaveBeenCalledOnce()
})
it('refuses deleting when node membership changed after the preview', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([machine]))
    .mockResolvedValueOnce(json([{ id: 9, machine_id: 3 }]))
  await expect(removeMachine(api(f), machine, [])).rejects.toThrow('关联节点范围已变化')
  expect(f).toHaveBeenCalledTimes(2)
})
it('checks deletion removes the machine and detaches nodes without deleting their records', async () => {
  const node = { id: 9, machine_id: 3 }
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([machine]))
    .mockResolvedValueOnce(json([node]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([]))
    .mockResolvedValueOnce(json([{ ...node, machine_id: null }]))
  const result = await removeMachine(api(f), machine, [9])
  expect(result.nodes).toEqual([{ id: 9, machine_id: null }])
  expect(JSON.parse(f.mock.calls[2][1].body)).toEqual({ id: 3 })
})
it('reports node loss during machine deletion instead of treating it as successful detach', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([machine]))
    .mockResolvedValueOnce(json([{ id: 9, machine_id: 3 }]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([]))
    .mockResolvedValueOnce(json([]))
  await expect(removeMachine(api(f), machine, [9])).rejects.toThrow('未解除关联')
})

it('does not guess an unreported running version or offer an offline or unsupported upgrade', () => {
  const row = { ...machine, is_active: true, version: 'v1.13.2', upgrade_capable: true }
  expect(machineVersion(null)).toBeNull()
  expect(machineVersion('  ')).toBeNull()
  expect(machineVersion('v1.13-mydss.5')).toBe('v1.13-mydss.5')
  expect(machineCanUpgrade(row, true, 'v1.13.10')).toBe(true)
  expect(machineCanUpgrade(row, true, 'v1.13.2')).toBe(false)
  expect(machineCanUpgrade(row, true, 'v1.12.99')).toBe(false)
  expect(machineCanUpgrade(row, null, 'v1.13.10')).toBe(false)
  expect(machineCanUpgrade(row, false, 'v1.13.10')).toBe(false)
  expect(machineCanUpgrade({ ...row, is_active: false }, true, 'v1.13.10')).toBe(false)
  expect(machineCanUpgrade({ ...row, upgrade_capable: false }, true, 'v1.13.10')).toBe(false)
  expect(machineCanUpgrade({ ...row, version: null }, true, 'v1.13.10')).toBe(false)
  expect(compareMachineVersions('v1.13.2-beta', 'v1.13.10')).toBeNull()
})

it('uses only server-reported upgrade state and blocks another request while it is active', () => {
  const row = { ...machine, is_active: true, version: 'v1.13.2', upgrade_capable: true }
  const job = { id: 'new-id', version: 'v1.13.3', state: 'running' }
  expect(machineUpgrade(row)).toBeNull()
  expect(machineUpgrade({ ...row, upgrade: job })).toEqual(job)
  expect(machineUpgrade({ ...row, upgrade: { ...job, state: 'unexpected' } })).toBeNull()
  expect(machineUpgradeInProgress({ ...row, upgrade: job })).toBe(true)
  expect(machineCanUpgrade({ ...row, upgrade: job }, true, 'v1.13.3')).toBe(false)
  expect(machineCanUpgrade({ ...row, upgrade: { ...job, state: 'failed' } }, true, 'v1.13.3')).toBe(
    true,
  )
})

it('checks latest using GET only and sends an explicit upgrade for the selected machine and version', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json({ version: 'v1.13.3' }))
    .mockResolvedValueOnce(json(true))
  const version = await latestMachineRelease(api(f))
  expect(f).toHaveBeenCalledOnce()
  expect(f.mock.calls[0][0]).toBe(
    'https://backend.invalid/api/v2/test/server/machine/latest-release',
  )
  expect(f.mock.calls[0][1].method).toBe('GET')
  expect(f.mock.calls[0][1].body).toBeUndefined()
  await requestMachineUpgrade(api(f), 3, version)
  expect(f.mock.calls[1][0]).toBe('https://backend.invalid/api/v2/test/server/machine/upgrade')
  expect(f.mock.calls[1][1].method).toBe('POST')
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ id: 3, version: 'v1.13.3' })
})

it('does not accept prereleases, arbitrary URLs, or a malformed latest release', async () => {
  const f = vi.fn().mockResolvedValueOnce(json({ version: 'v1.13.3-rc.1' }))
  await expect(latestMachineRelease(api(f))).rejects.toThrow('未取得有效的最新正式版')
  await expect(requestMachineUpgrade(api(f), 3, 'https://fixture.invalid/')).rejects.toThrow()
  await expect(requestMachineUpgrade(api(f), -1, 'v1.13.3')).rejects.toThrow()
  expect(f).toHaveBeenCalledOnce()
})
