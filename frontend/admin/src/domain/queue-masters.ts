import { ApiError, isRecord, type XboardApi } from '@/api/client'
import { monitorName as symbol } from '@/domain/monitor-name'
const hidden = '—'
function integer(v: unknown): number {
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) throw Error('进程数量格式不匹配')
  return n
}
const pid = (v: unknown) => (v == null ? null : integer(v) || null)
const state = (v: unknown) =>
  ['running', 'paused', 'inactive'].includes(String(v)) ? String(v) : 'unknown'
export function parseQueueMasters(value: unknown) {
  // Horizon returns a collection keyed by master name, without XBoard's data envelope.
  if (Array.isArray(value)) {
    if (value.length) throw Error('主进程响应应为名称索引对象')
    return []
  }
  if (!isRecord(value)) throw Error('主进程响应格式不匹配')
  const masters = Object.entries(value).map(([key, master]) => {
    if (!isRecord(master) || master.name !== key || !Array.isArray(master.supervisors))
      throw Error('主进程名称或监督进程格式不匹配')
    const names = new Set<string>()
    const supervisors = master.supervisors.map((raw) => {
      if (
        !isRecord(raw) ||
        typeof raw.name !== 'string' ||
        raw.master !== key ||
        names.has(raw.name)
      )
        throw Error('监督进程名称重复或归属不匹配')
      names.add(raw.name)
      const pools = raw.processes
      if (!(isRecord(pools) || (Array.isArray(pools) && pools.length === 0)))
        throw Error('工作进程格式不匹配')
      const processes = Object.entries(pools).map(([name, count]) => ({
        name: symbol(name),
        count: integer(count),
      }))
      const processCount = processes.reduce((n, p) => n + p.count, 0)
      if (!Number.isSafeInteger(processCount)) throw Error('工作进程总数超出范围')
      const options = isRecord(raw.options) ? raw.options : {}
      return {
        name: symbol(raw.name),
        pid: pid(raw.pid),
        status: state(raw.status),
        processes,
        processCount,
        queues:
          typeof options.queue === 'string'
            ? options.queue
                .split(',')
                .map((value) => symbol(value.trim()))
                .join(', ')
            : hidden,
      }
    })
    const processCount = supervisors.reduce((n, s) => n + s.processCount, 0)
    if (!Number.isSafeInteger(processCount)) throw Error('主进程工作总数超出范围')
    return {
      name: symbol(key),
      pid: pid(master.pid),
      status: state(master.status),
      environment: symbol(master.environment),
      supervisors,
      processCount,
    }
  })
  // Invalid identifying names must not turn into duplicate React keys.
  if (masters.some((m) => m.name === hidden)) throw Error('主进程标识格式不匹配')
  return masters.sort((a, b) => a.name.localeCompare(b.name))
}
export type QueueMaster = ReturnType<typeof parseQueueMasters>[number]
export async function queueMasters(api: XboardApi, signal?: AbortSignal) {
  try {
    return parseQueueMasters(
      await api.admin('system/getQueueMasters', undefined, {
        signal,
        response: 'json-value',
        deferForbidden: true,
      }),
    )
  } catch (error) {
    if (signal?.aborted) throw error
    if (error instanceof ApiError && error.status === 403) {
      // Horizon has an extra gate. Check ordinary admin access before expiring a valid session.
      try {
        await api.list('server/group/fetch', signal)
      } catch (adminError) {
        if (signal?.aborted) throw adminError
        throw new ApiError(
          '无法确认管理权限，请检查会话或稍后重试',
          adminError instanceof ApiError ? adminError.status : 0,
        )
      }
      throw new ApiError('当前管理会话有效，但没有 Horizon 进程查看权限', 403)
    }
    throw new ApiError(
      '主进程读取失败或返回格式不匹配，请重试',
      error instanceof ApiError ? error.status : 0,
    )
  }
}
