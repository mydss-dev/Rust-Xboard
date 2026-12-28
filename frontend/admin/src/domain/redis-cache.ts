import { isRecord, type XboardApi } from '../api/client'
import { verifiedMutation } from './mutation'

export type RedisCacheStatus = {
  configured: boolean
  enabled: boolean
  connected: boolean
  cluster: boolean
  cluster_configured: boolean
  standalone_configured: boolean
  state: 'disabled' | 'active' | 'fallback'
  message: string
  last_error?: string
}
export type RedisCacheChange = { enabled: boolean; cluster?: boolean }

export function parseRedisCacheStatus(value: unknown): RedisCacheStatus {
  if (!isRecord(value)) throw Error('Redis 状态格式不匹配')
  for (const key of [
    'configured',
    'enabled',
    'connected',
    'cluster',
    'cluster_configured',
    'standalone_configured',
  ])
    if (typeof value[key] !== 'boolean') throw Error('Redis 状态字段不完整：' + key)
  if (
    !['disabled', 'active', 'fallback'].includes(String(value.state)) ||
    typeof value.message !== 'string' ||
    !value.message.trim() ||
    (value.last_error != null && typeof value.last_error !== 'string') ||
    (value.state === 'disabled' && (value.enabled || value.connected)) ||
    (value.state === 'active' && (!value.enabled || !value.connected || !value.configured)) ||
    (value.state === 'fallback' && (!value.enabled || value.connected)) ||
    value.configured !== (value.cluster ? value.cluster_configured : value.standalone_configured)
  )
    throw Error('Redis 状态不一致，请重新查询')
  return value as RedisCacheStatus
}

export async function fetchRedisCache(api: XboardApi, signal?: AbortSignal) {
  return parseRedisCacheStatus(await api.admin('system/redisCache', undefined, { signal }))
}

export function redisCacheControls(status: RedisCacheStatus) {
  return {
    // Even without a configured endpoint, an enabled fallback may be disabled.
    toggleEnabled: status.enabled || status.configured,
    toggleMode: status.cluster ? status.standalone_configured : status.cluster_configured,
  }
}

export async function changeRedisCache(
  api: XboardApi,
  previous: RedisCacheStatus,
  change: RedisCacheChange,
) {
  const current = await fetchRedisCache(api)
  if (
    ['enabled', 'cluster', 'configured', 'cluster_configured', 'standalone_configured'].some(
      (key) => current[key as keyof RedisCacheStatus] !== previous[key as keyof RedisCacheStatus],
    )
  )
    throw Error('Redis 配置状态已改变，请核对最新状态后再操作')
  const targetCluster = change.cluster ?? current.cluster
  if (
    change.cluster !== undefined &&
    targetCluster !== current.cluster &&
    !(targetCluster ? current.cluster_configured : current.standalone_configured)
  )
    throw Error('目标 Redis 模式尚未配置')
  if (
    change.enabled &&
    !(targetCluster ? current.cluster_configured : current.standalone_configured)
  )
    throw Error('尚未配置 Redis 地址，无法开启')
  return verifiedMutation({
    write: () => api.admin('system/redisCache', change),
    read: () => fetchRedisCache(api),
    verify: (saved) => {
      if (saved.enabled !== change.enabled || saved.cluster !== targetCluster)
        throw Error('Redis 切换结果与请求不一致，请重新查询')
      if (change.enabled && saved.state !== 'active')
        throw Error('Redis 已启用但当前未连接，请核对回退状态')
    },
  })
}
