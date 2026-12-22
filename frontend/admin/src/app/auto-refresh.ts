import type { Query, QueryClient, QueryKey } from '@tanstack/react-query'

// Only known read endpoints participate. Editor details and configuration loaders
// deliberately stay out: fetching some theme configurations can initialize them.
export function refreshInterval(key: QueryKey): number | null {
  const [kind, section] = key
  if (
    kind === 'system' &&
    ['status', 'stats', 'workload', 'masters', 'failed-jobs'].includes(String(section))
  )
    return 15_000
  if (['overview', 'income', 'nodes', 'tickets'].includes(String(kind))) return 15_000
  if (kind === 'resource')
    return ['plans', 'groups', 'routes', 'machines'].includes(String(section)) ? 60_000 : null
  if (kind === 'content') return ['notice', 'knowledge'].includes(String(section)) ? 60_000 : null
  if (kind === 'gift')
    return ['templates', 'codes', 'usages', 'statistics'].includes(String(section)) ? 60_000 : null
  return [
    'user',
    'order',
    'coupons',
    'coupon-reports',
    'payment-summaries',
    'mail-templates',
    'plugins',
    'themes',
    'plugin-extension-catalog',
    'plugin-extension-records',
    'order-statistics',
    'traffic-ranking',
    'detailed-overview',
    'audit',
    'user-traffic',
    'reset-logs',
    'reset-counts',
    'user-reset-history',
  ].includes(String(kind))
    ? 60_000
    : null
}

const holds = new Map<symbol, { paused: boolean; recovery: boolean }>()
const listeners = new Set<() => void>()
export function holdRefresh(paused: boolean, recovery = false) {
  const token = Symbol()
  holds.set(token, { paused, recovery })
  listeners.forEach((notify) => notify())
  return () => {
    holds.delete(token)
    listeners.forEach((notify) => notify())
  }
}
export const refreshPaused = () => [...holds.values()].some((hold) => hold.paused)
export const recoveryNeeded = () => [...holds.values()].some((hold) => hold.recovery)
export const subscribeRefresh = (notify: () => void) => {
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
  }
}

const backgroundFailures = new WeakMap<Query, { count: number; dataUpdates: number }>()
export function queryNeedsReload(query: Query) {
  if (query.state.status !== 'error') return false
  if (query.state.data === undefined) return true
  const failure = backgroundFailures.get(query)
  // Direct/manual failures remain immediately actionable. A transient automatic
  // update keeps cached data visible; three consecutive failures expose recovery.
  return !failure || failure.count >= 3
}

export async function refreshVisibleQueries(
  client: QueryClient,
  paused: boolean,
  trigger: 'interval' | 'return' = 'interval',
  now = Date.now(),
) {
  if (paused || refreshPaused() || client.isMutating()) return
  const queries = client.getQueryCache().findAll({
    type: 'active',
    predicate(query) {
      const interval = refreshInterval(query.queryKey)
      if (!interval || query.state.fetchStatus !== 'idle') return false
      const updated = Math.max(query.state.dataUpdatedAt, query.state.errorUpdatedAt)
      return now - updated >= (trigger === 'return' ? 10_000 : interval)
    },
  })
  await Promise.all(
    queries.map(async (query) => {
      const previous = backgroundFailures.get(query)
      const failure =
        previous?.dataUpdates === query.state.dataUpdateCount
          ? previous
          : { count: 0, dataUpdates: query.state.dataUpdateCount }
      backgroundFailures.set(query, failure)
      try {
        await client.refetchQueries(
          { queryKey: query.queryKey, exact: true, type: 'active' },
          { cancelRefetch: false, throwOnError: true },
        )
        backgroundFailures.delete(query)
      } catch {
        failure.count++
      }
      listeners.forEach((notify) => notify())
    }),
  )
}
