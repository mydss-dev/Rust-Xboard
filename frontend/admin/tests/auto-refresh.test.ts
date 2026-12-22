import { afterEach, expect, it, vi } from 'vitest'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import {
  holdRefresh,
  queryNeedsReload,
  recoveryNeeded,
  refreshInterval,
  refreshVisibleQueries,
} from '../src/app/auto-refresh'

const clients: QueryClient[] = []
const cleanup: (() => void)[] = []
afterEach(() => {
  cleanup.splice(0).forEach((fn) => fn())
  clients.splice(0).forEach((client) => client.clear())
  vi.useRealTimers()
})
function setup(key: unknown[] = ['user', { page: 1 }], enabled = true) {
  vi.useFakeTimers()
  vi.setSystemTime(100_000)
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } },
  })
  clients.push(client)
  const fetch = vi.fn().mockResolvedValue(['updated'])
  client.setQueryData(key, ['original'])
  const observer = new QueryObserver(client, { queryKey: key, queryFn: fetch, enabled })
  cleanup.push(observer.subscribe(() => {}))
  return { client, fetch, key }
}

it('refreshes current lists after a minute without changing filters or fetching cached pages', async () => {
  const { client, fetch, key } = setup()
  const inactive = ['user', { page: 2 }]
  client.setQueryData(inactive, ['cached'])
  await refreshVisibleQueries(client, false, 'interval', 159_999)
  expect(fetch).not.toHaveBeenCalled()
  await refreshVisibleQueries(client, false, 'interval', 160_000)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(client.getQueryData(key)).toEqual(['updated'])
  expect(client.getQueryData(inactive)).toEqual(['cached'])
})

it('refreshes monitoring every 15 seconds and suppresses fresh focus requests', async () => {
  const { client, fetch } = setup(['system', 'status'])
  await refreshVisibleQueries(client, false, 'interval', 114_999)
  expect(fetch).not.toHaveBeenCalled()
  await refreshVisibleQueries(client, false, 'interval', 115_000)
  expect(fetch).toHaveBeenCalledTimes(1)
  await refreshVisibleQueries(client, false, 'return', 109_999)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('refreshes on return after 10 seconds, independently of the one minute interval', async () => {
  const { client, fetch } = setup()
  await refreshVisibleQueries(client, false, 'return', 110_000)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('pauses while hidden, offline, typing, selecting, or a dialog is open, then resumes', async () => {
  const { client, fetch } = setup()
  await refreshVisibleQueries(client, true, 'interval', 200_000)
  expect(fetch).not.toHaveBeenCalled()
  await refreshVisibleQueries(client, false, 'interval', 200_000)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('keeps nested draft, busy, and uncertain-write holds independent until all release', async () => {
  const { client, fetch } = setup()
  const releaseDraft = holdRefresh(true)
  const releaseReview = holdRefresh(true, true)
  cleanup.push(releaseDraft, releaseReview)
  releaseDraft()
  await refreshVisibleQueries(client, false, 'interval', 200_000)
  expect(fetch).not.toHaveBeenCalled()
  expect(recoveryNeeded()).toBe(true)
  releaseReview()
  expect(recoveryNeeded()).toBe(false)
  await refreshVisibleQueries(client, false, 'interval', 200_000)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('does not refresh editor details, generation choices, unknown endpoints, or disabled queries', async () => {
  for (const key of [
    ['user-detail', 1],
    ['order-detail', 2],
    ['gift', 'generation-template', 1],
    ['resource', 'unknown'],
    ['settings'],
    ['theme-config'],
    ['unreviewed-plugin-call'],
  ]) {
    expect(refreshInterval(key)).toBeNull()
  }
  const { client, fetch } = setup(['user-traffic', null], false)
  await refreshVisibleQueries(client, false, 'interval', 200_000)
  expect(fetch).not.toHaveBeenCalled()
})

it('does not duplicate in-flight requests', async () => {
  const { client, fetch, key } = setup()
  let complete!: (value: string[]) => void
  fetch.mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve
      }),
  )
  const first = refreshVisibleQueries(client, false, 'interval', 200_000)
  await refreshVisibleQueries(client, false, 'return', 200_000)
  expect(fetch).toHaveBeenCalledTimes(1)
  complete(['new'])
  await first
  expect(client.getQueryData(key)).toEqual(['new'])
})

it('throttles errors and leaves explicit recovery available without losing existing data', async () => {
  const { client, fetch, key } = setup()
  fetch.mockRejectedValueOnce(Error('offline'))
  vi.setSystemTime(160_000)
  await refreshVisibleQueries(client, false)
  expect(client.getQueryState(key)?.status).toBe('error')
  expect(client.getQueryData(key)).toEqual(['original'])
  await refreshVisibleQueries(client, false, 'return', 165_000)
  expect(fetch).toHaveBeenCalledTimes(1)
  await client.refetchQueries({ queryKey: key })
  expect(client.getQueryState(key)?.status).toBe('success')
})

it('surfaces recovery after three background failures, keeps cached data, and clears on success', async () => {
  const { client, fetch, key } = setup()
  const query = client.getQueryCache().find({ queryKey: key })!
  fetch.mockRejectedValue(Error('temporarily unavailable'))
  for (let attempt = 1; attempt <= 3; attempt++) {
    vi.setSystemTime(100_000 + attempt * 60_000)
    await refreshVisibleQueries(client, false)
    expect(client.getQueryData(key)).toEqual(['original'])
    expect(queryNeedsReload(query)).toBe(attempt === 3)
  }
  fetch.mockResolvedValue(['recovered'])
  await client.refetchQueries({ queryKey: key })
  expect(queryNeedsReload(query)).toBe(false)
  expect(client.getQueryData(key)).toEqual(['recovered'])
})

it('keeps initial-load failures immediately actionable', async () => {
  const { client, key, fetch } = setup()
  client.removeQueries({ queryKey: key })
  fetch.mockRejectedValue(Error('failed first load'))
  await expect(client.fetchQuery({ queryKey: key, queryFn: fetch })).rejects.toThrow(
    'failed first load',
  )
  expect(queryNeedsReload(client.getQueryCache().find({ queryKey: key })!)).toBe(true)
})
