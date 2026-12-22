import { it, expect, vi } from 'vitest'
import { XboardApi, ApiError } from '../src/api/client'
import { QueryClient } from '@tanstack/react-query'
import {
  failedDiagnostic,
  failedJobSummary,
  parseFailedJobs,
  failedJobs,
  failedPage,
} from '../src/domain/failed-jobs'
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  record = (n = 1) => ({
    id: uuid(n),
    name: 'App\\Jobs\\TrafficFetchJob',
    queue: 'traffic_fetch',
    connection: 'redis',
    status: 'failed',
    failed_at: '1796218200.123456',
    payload: '{"data":{"command":"CANARY_COMMAND"}}',
    context: { innocent: 'CANARY_CONTEXT' },
    exception:
      'Illuminate\\Database\\QueryException: SQLSTATE[42S02]: Base table not found; SQL select * from private where password="CANARY_PASSWORD" in /private/CANARY_PATH.php:12\n#0 driver->execute("CANARY_ARGUMENT")',
    retried_by: [{ id: 'CANARY_RETRY' }],
    innocent: 'CANARY_EXTRA',
  }),
  window = (data: unknown[] = [], total = data.length) => ({
    data,
    total,
    current: 1,
    page_size: 50,
  }),
  makeApi = (f: typeof fetch, onUnauthorized = () => {}) =>
    new XboardApi(
      { apiOrigin: 'https://fixture.invalid', securePath: 'fixture' },
      'Bearer fixture-only',
      f,
      onUnauthorized,
    ),
  json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
it('keeps only job identity, metadata and derived diagnostic codes before caching', () => {
  const safe = failedJobSummary(record())
  expect(safe).toEqual({
    id: uuid(1),
    name: 'App\\Jobs\\TrafficFetchJob',
    queue: 'traffic_fetch',
    connection: 'redis',
    status: 'failed',
    failedAt: 1796218200.123456,
    exceptionClass: 'Illuminate\\Database\\QueryException',
    category: '数据库异常',
    sqlState: '42S02',
    hasException: true,
  })
  expect(JSON.stringify(safe)).not.toContain('CANARY')
  for (const k of ['payload', 'context', 'retried_by', 'exception', 'innocent'])
    expect(safe).not.toHaveProperty(k)
})
it('hides arbitrary message/HTML/URI/DSN/path and stack arguments while preserving real diagnostic categories', () => {
  for (const ex of [
    'RuntimeException: Bearer CANARY_TOKEN; https://u:CANARY_PASSWORD@private.test/?secret=CANARY_QUERY\n#0 fn("CANARY_ARG")',
    '<img src="https://evil.invalid/CANARY">',
    'CANARY message',
    '',
  ])
    expect(JSON.stringify(failedDiagnostic(ex))).not.toContain('CANARY')
  expect(failedDiagnostic('PDOException: SQLSTATE[HY000] [2002] CANARY').category).toBe(
    '数据库异常',
  )
  expect(failedDiagnostic('Illuminate\\Queue\\TimeoutExceededException: CANARY').category).toBe(
    '执行或连接超时',
  )
  expect(failedDiagnostic('Illuminate\\Queue\\MaxAttemptsExceededException: CANARY').category).toBe(
    '超过最大尝试次数',
  )
  expect(failedDiagnostic('GuzzleHttp\\Exception\\ConnectException: CANARY').category).toBe(
    '连接或传输异常',
  )
  expect(
    failedDiagnostic('Illuminate\\Database\\Eloquent\\ModelNotFoundException: CANARY').category,
  ).toBe('关联记录或资源不存在')
  expect(failedDiagnostic(null).hasException).toBe(false)
})
it('does not execute or parse serialized job payloads, nested context or non-string exceptions', () => {
  const safe = failedJobSummary({
    ...record(),
    exception: { message: 'CANARY' },
    payload: 'O:99:"CANARY"',
    context: { deep: { message: 'CANARY' } },
  })
  expect(safe.exceptionClass).toBe('未提供异常')
  expect(safe.hasException).toBe(false)
  expect(JSON.stringify(safe)).not.toContain('CANARY')
})
it('normalizes only numeric seconds and code-like metadata, treating invalid or missing fields as unknown', () => {
  const raw = {
      ...record(),
      name: 'job CANARY@example.test',
      queue: 'redis://CANARY@private',
      connection: '<CANARY>',
      status: 'CANARY',
      failed_at: '2026-12-02 CANARY',
    },
    r = failedJobSummary(raw)
  expect(r.failedAt).toBeNull()
  expect(r.status).toBe('unknown')
  expect(JSON.stringify(r)).not.toContain('CANARY')
  for (const failed_at of [undefined, null, 0, -1, Infinity, 'NaN', 253402300800])
    expect(failedJobSummary({ ...record(), failed_at }).failedAt).toBeNull()
  expect(failedJobSummary({ ...record(), id: 123, failed_at: 1796218200 }).id).toBe('123')
})
it('rejects missing/ambiguous identity and duplicate rows rather than silently dropping failures', () => {
  for (const id of [undefined, null, {}, '', 'token-CANARY', -1, 9007199254740992])
    expect(() => failedJobSummary({ ...record(), id })).toThrow('ID')
  expect(() => parseFailedJobs(window([record(), record()]))).toThrow('重复')
})
it('loads exactly one read-only 50-row window with current/page_size, never an action or serialized payload POST', async () => {
  const f = vi.fn(async () => json({ data: window([record()], 137) })),
    r = await failedJobs(makeApi(f))
  expect(r.coverage).toBe('partial')
  expect(r.total).toBe(137)
  expect(r.returned).toBe(1)
  expect(String(f.mock.calls[0][0])).toBe(
    'https://fixture.invalid/api/v2/fixture/system/getHorizonFailedJobs?current=1&page_size=50',
  )
  const init = f.mock.calls[0][1] as RequestInit
  expect(init.method).toBe('GET')
  expect(init.body).toBeUndefined()
  expect(JSON.stringify(r)).not.toContain('CANARY')
})
it('paginates only the returned window without fabricating access to the reported total', () => {
  const r = parseFailedJobs(
      window(
        Array.from({ length: 50 }, (_, n) => record(n + 1)),
        137,
      ),
    ),
    p = failedPage(r.rows, 3, 20)
  expect(r.total).toBe(137)
  expect(r.returned).toBe(50)
  expect(r.coverage).toBe('partial')
  expect(p.lastPage).toBe(3)
  expect(p.rows.map((r) => r.id)).toEqual(Array.from({ length: 10 }, (_, n) => uuid(n + 41)))
  expect(failedPage(r.rows, 99, 20).page).toBe(3)
  expect(failedPage(r.rows, 1, 50).rows).toHaveLength(50)
  for (const [page, size] of [
    [0, 20],
    [1, 11],
    [1.5, 10],
  ])
    expect(() => failedPage(r.rows, page, size)).toThrow()
})
it('distinguishes a normal empty window, partial gaps and a reported count mismatch', () => {
  expect(parseFailedJobs(window()).coverage).toBe('complete')
  expect(parseFailedJobs(window([], 7)).coverage).toBe('partial')
  expect(parseFailedJobs(window([record()], 0)).coverage).toBe('inconsistent')
  expect(failedPage([], 8, 20)).toEqual({ rows: [], page: 1, lastPage: 1 })
})
it('rejects malformed envelopes, excessive window sizes and wrong echoed query values', () => {
  for (const value of [
    null,
    [],
    { ...window(), total: '0' },
    { ...window(), total: -1 },
    { ...window(), data: [null] },
    { ...window(), current: 2 },
    { ...window(), page_size: 20 },
    window(Array.from({ length: 51 }, (_, n) => record(n + 1))),
  ])
    expect(() => parseFailedJobs(value)).toThrow()
})
it('sanitizes backend errors as well as successful rows and preserves permission handling', async () => {
  const denied = vi.fn(),
    f = vi.fn(async () =>
      json({ message: 'CANARY_DB_PASSWORD', errors: { api_key: ['CANARY_FIELD'] } }, 403),
    ),
    e = await failedJobs(makeApi(f, denied)).catch((e) => e)
  expect(denied).toHaveBeenCalledOnce()
  expect(e).toBeInstanceOf(ApiError)
  expect(e.status).toBe(403)
  expect(e.message).toContain('HTTP 403')
  expect(e.message).not.toContain('CANARY')
  expect(e.fields).toEqual({})
  expect(e.uncertain).toBe(false)
  const offline = await failedJobs(
    makeApi(async () => {
      throw Error('CANARY_OFFLINE')
    }),
  ).catch((e) => e)
  expect(offline.message).not.toContain('CANARY')
  expect(offline.message).toContain('连接')
})
it('fails closed on non-JSON or unsupported endpoints without retaining raw debug output', async () => {
  for (const response of [
    new Response('CANARY_DEBUG', { status: 500 }),
    json({ message: 'CANARY_NOT_FOUND' }, 404),
  ]) {
    const e = await failedJobs(makeApi(async () => response)).catch((e) => e)
    expect(e.message).not.toContain('CANARY')
    expect(e.message).toContain('失败任务读取失败')
  }
})
it('passes abort signals through without a background retry', async () => {
  const c = new AbortController(),
    f = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      c.abort()
      throw new DOMException('Aborted', 'AbortError')
    })
  await expect(failedJobs(makeApi(f), c.signal)).rejects.toThrow('Aborted')
  expect(f).toHaveBeenCalledOnce()
})
it('stores sanitized results and errors in the query cache without retaining raw payload or server debug data', async () => {
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await cache.fetchQuery({
    queryKey: ['success'],
    queryFn: () => failedJobs(makeApi(async () => json({ data: window([record()]) }))),
  })
  await cache
    .fetchQuery({
      queryKey: ['failure'],
      queryFn: () =>
        failedJobs(
          makeApi(async () =>
            json({ message: 'CANARY_SERVER', errors: { password: ['CANARY_FIELD'] } }, 500),
          ),
        ),
    })
    .catch(() => {})
  const states = cache
    .getQueryCache()
    .getAll()
    .map((q) => ({ data: q.state.data, error: q.state.error }))
  expect(JSON.stringify(states)).not.toContain('CANARY')
  expect(states[0].data).not.toHaveProperty('payload')
  expect((states[1].error as ApiError).message).toContain('HTTP 500')
  cache.clear()
})
