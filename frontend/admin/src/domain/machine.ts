import { isRecord, type RecordData, XboardApi } from '@/api/client'
import { canonical, equivalent, pick, ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
import { requestValue } from '@/domain/request-text'
import { updateNodes } from '@/domain/node-operations'
export const machineKeys = ['name', 'notes', 'is_active'] as const
const prefix = 'server/machine/'
export const machines = (api: XboardApi) => api.list(prefix + 'fetch')
type UpgradeState = 'pending' | 'running' | 'succeeded' | 'failed'
type MachineUpgrade = { id: string; version: string; state: UpgradeState }
const stableRelease = /^v(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/

export function machineVersion(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function compareMachineVersions(current: unknown, latest: unknown): number | null {
  const left = typeof current === 'string' ? stableRelease.exec(current) : null
  const right = typeof latest === 'string' ? stableRelease.exec(latest) : null
  if (!left || !right) return null
  for (let index = 1; index <= 3; index++) {
    const delta = Number(left[index]) - Number(right[index])
    if (delta !== 0) return Math.sign(delta)
  }
  return 0
}

export function machineUpgrade(row: RecordData): MachineUpgrade | null {
  const info = row.upgrade
  if (
    !isRecord(info) ||
    typeof info.id !== 'string' ||
    !info.id ||
    typeof info.version !== 'string' ||
    !stableRelease.test(info.version)
  )
    return null
  const state = info.state
  if (state !== 'pending' && state !== 'running' && state !== 'succeeded' && state !== 'failed')
    return null
  return { id: info.id, version: info.version, state }
}

export function machineUpgradeInProgress(row: RecordData): boolean {
  const state = machineUpgrade(row)?.state
  return state === 'pending' || state === 'running'
}

export function machineCanUpgrade(
  row: RecordData,
  online: boolean | null,
  latest: string | null,
): boolean {
  if (
    online !== true ||
    row.is_active !== true ||
    row.upgrade_capable !== true ||
    machineUpgradeInProgress(row)
  )
    return false
  const version = machineVersion(row.version)
  if (!version || !stableRelease.test(version)) return false
  return latest === null || compareMachineVersions(version, latest) === -1
}

export async function latestMachineRelease(api: XboardApi, signal?: AbortSignal): Promise<string> {
  const data = await api.admin(prefix + 'latest-release', undefined, { signal })
  if (!isRecord(data) || typeof data.version !== 'string' || !stableRelease.test(data.version))
    throw Error('未取得有效的最新正式版')
  return data.version
}

export async function requestMachineUpgrade(api: XboardApi, id: unknown, version: string) {
  if (
    typeof id !== 'number' ||
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    !stableRelease.test(version)
  )
    throw Error('请选择有效的主机和正式版本')
  return api.admin(prefix + 'upgrade', { id, version })
}
// Match the five-minute liveness window used by the server's node status.
export function machineHeartbeatOnline(lastSeenAt: unknown, nowMs: number): boolean | null {
  if (lastSeenAt === null) return false
  if (typeof lastSeenAt !== 'number' || !Number.isSafeInteger(lastSeenAt) || lastSeenAt <= 0)
    return null
  const age = nowMs - lastSeenAt * 1000
  // Allow a small clock difference between the panel and the browser.
  if (!Number.isFinite(age) || age < -5000) return null
  return age <= 300_000
}
export function machinePayload(original: RecordData, changes: RecordData) {
  const p = pick({ ...original, ...changes }, machineKeys)
  if (typeof p.name !== 'string' || !p.name.trim() || p.name.trim().length > 255)
    throw Error('机器名称需要 1 至 255 个字符')
  p.name = p.name.trim()
  if (p.notes != null && typeof p.notes !== 'string') throw Error('备注必须是文本')
  if (typeof p.is_active !== 'boolean') throw Error('请选择有效的启用状态')
  return p
}
export async function freshMachine(api: XboardApi, original: RecordData) {
  const fresh = (await machines(api)).find((m) => m.id === original.id)
  if (!fresh) throw Error('机器已不存在')
  if (equivalent(pick(original, machineKeys), fresh).length)
    throw Error('机器配置已变化，请重新加载')
  return fresh
}
export async function saveMachine(api: XboardApi, original: RecordData, changes: RecordData) {
  const payload = machinePayload(original, changes)
  if (original.id != null) await freshMachine(api, original)
  let id = original.id
  return verifiedMutation({
    write: async () => {
      const result = await api.admin(prefix + 'save', { ...payload, ...(id != null ? { id } : {}) })
      if (id == null) {
        if (!isRecord(result) || !Number.isSafeInteger(result.id) || Number(result.id) <= 0)
          throw new ReadbackError(['未返回新增机器 ID'])
        id = result.id
      }
      return result
    },
    read: async () => {
      const row = (await machines(api)).find((m) => m.id === id)
      if (!row) throw new ReadbackError(['机器不存在'])
      return row
    },
    verify: (saved) => {
      const diff = equivalent(payload, saved).filter(
        (key) => !['name', 'notes'].includes(key) || requestValue(payload[key]) !== saved[key],
      )
      if (diff.length) throw new ReadbackError(diff)
    },
  })
}
function tokenValue(result: unknown): string {
  if (
    !isRecord(result) ||
    typeof result.token !== 'string' ||
    !result.token ||
    result.token.length > 1024
  )
    throw Error('令牌响应不完整')
  return result.token
}
export async function machineToken(api: XboardApi, id: unknown) {
  return tokenValue(await api.admin(prefix + 'getToken?id=' + encodeURIComponent(String(id))))
}
export async function machineCredentials(api: XboardApi, id: unknown) {
  const token = await machineToken(api, id),
    result = await api.admin(prefix + 'installCommand?id=' + encodeURIComponent(String(id)))
  if (
    !isRecord(result) ||
    typeof result.command !== 'string' ||
    commandArgument(result.command, 'token') !== token ||
    commandArgument(result.command, 'machine-id') !== String(id)
  )
    throw Error('安装信息与当前机器令牌不一致，请重新读取')
  return { token, command: result.command }
}
function commandArgument(command: string, name: 'token' | 'machine-id') {
  const matches = [
    ...command.matchAll(
      new RegExp('(?:^|\\s)--' + name + '\\s+(?:\'([^\']*)\'|"([^"]*)"|(\\S+))(?=\\s|$)', 'g'),
    ),
  ]
  return matches.length === 1 ? (matches[0][1] ?? matches[0][2] ?? matches[0][3]) : undefined
}
export function installationPanel(command: string): string | null {
  const match = command.match(/--panel\s+(?:'([^']*)'|"([^"]*)"|(\S+))/)
  try {
    const url = new URL(match?.[1] ?? match?.[2] ?? match?.[3] ?? '')
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null
    return url.origin + url.pathname.replace(/\/$/, '')
  } catch {
    return null
  }
}
export async function resetMachineToken(api: XboardApi, original: RecordData) {
  await freshMachine(api, original)
  const before = await machineToken(api, original.id)
  let receipt: string | undefined
  return verifiedMutation({
    write: async () => {
      const result = await api.admin(prefix + 'resetToken', { id: original.id })
      try {
        receipt = tokenValue(result)
      } catch {
        throw new ReadbackError(['重置响应未提供可核对的令牌'])
      }
      return result
    },
    read: () => machineToken(api, original.id),
    verify: (saved) => {
      if (saved === before || saved !== receipt)
        throw new ReadbackError(['机器令牌未更新或与回读不一致'])
    },
  })
}
export async function machineNodes(api: XboardApi, id: unknown) {
  return api.list(prefix + 'nodes?machine_id=' + encodeURIComponent(String(id)))
}
export async function machineHistory(api: XboardApi, id: unknown, hours = 1) {
  if (!Number.isInteger(hours) || hours < 1 || hours > 24)
    throw Error('历史范围必须为 1 至 24 小时')
  return api.list(
    prefix +
      'history?machine_id=' +
      encodeURIComponent(String(id)) +
      '&range_hours=' +
      hours +
      '&limit=1440',
  )
}
export async function changeMachineNodes(
  api: XboardApi,
  machine: RecordData,
  originals: RecordData[],
  detach = false,
) {
  if (!originals.length || new Set(originals.map((n) => n.id)).size !== originals.length)
    throw Error('请选择明确且不重复的节点')
  await freshMachine(api, machine)
  if (detach && originals.some((n) => Number(n.machine_id) !== Number(machine.id)))
    throw Error('节点已不属于该机器，请重新加载')
  return updateNodes(api, originals, { machine_id: detach ? null : machine.id })
}
export async function removeMachine(
  api: XboardApi,
  original: RecordData,
  expectedNodeIds: unknown[],
) {
  const fresh = await freshMachine(api, original),
    all = await api.list('server/manage/getNodes'),
    linked = all.filter((n) => Number(n.machine_id) === Number(original.id)),
    expected = [...expectedNodeIds].sort((a, b) => Number(a) - Number(b)),
    ids = linked.map((n) => n.id).sort((a, b) => Number(a) - Number(b))
  if (canonical(ids) !== canonical(expected) || Number(fresh.servers_count) !== ids.length)
    throw Error('关联节点范围已变化，请重新预览后删除')
  return verifiedMutation({
    write: () => api.admin(prefix + 'drop', { id: original.id }),
    read: async () => ({
      machines: await machines(api),
      nodes: await api.list('server/manage/getNodes'),
    }),
    verify: (saved) => {
      if (saved.machines.some((m) => m.id === original.id))
        throw new ReadbackError(['机器仍然存在'])
      for (const id of ids) {
        const node = saved.nodes.find((n) => n.id === id)
        if (!node || node.machine_id != null)
          throw new ReadbackError(['节点 ' + id + ' 未解除关联'])
      }
      if (saved.nodes.some((n) => Number(n.machine_id) === Number(original.id)))
        throw new ReadbackError(['仍有节点关联该机器'])
    },
  })
}
