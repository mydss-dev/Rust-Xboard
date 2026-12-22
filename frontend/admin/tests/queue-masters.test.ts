import { expect, it, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import { parseQueueMasters, queueMasters } from '../src/domain/queue-masters'
const config = { apiOrigin: 'https://backend.invalid', securePath: 'fixture' }
const master = {
  name: 'worker:abc',
  pid: '12',
  status: 'running',
  environment: 'production',
  supervisors: [
    {
      name: 'worker:abc:default',
      master: 'worker:abc',
      pid: '13',
      status: 'running',
      processes: { 'redis:default': 2, 'redis:mail': 3 },
      options: {
        queue: 'default,mail',
        password: 'canary-password',
        command: 'canary-command',
        connection: 'canary-connection',
      },
      other: 'canary-other',
    },
    {
      name: 'worker:abc:pending',
      master: 'worker:abc',
      status: 'inactive',
      processes: [],
      options: { queue: 'pending' },
    },
  ],
  secret: 'canary-secret',
}
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
it('reads native Horizon master maps and inactive presets without retaining options', () => {
  const rows = parseQueueMasters({ 'worker:abc': master })
  expect(rows[0]).toMatchObject({
    name: 'worker:abc',
    pid: 12,
    status: 'running',
    environment: 'production',
    processCount: 5,
  })
  expect(rows[0].supervisors[0]).toMatchObject({
    queues: 'default, mail',
    pid: 13,
    processCount: 5,
  })
  expect(rows[0].supervisors[1]).toMatchObject({ pid: null, status: 'inactive', processCount: 0 })
  expect(JSON.stringify(rows)).not.toContain('canary')
})
it.each([[], {}])('accepts both empty collection serializations (%j)', (value) =>
  expect(parseQueueMasters(value)).toEqual([]),
)
it.each([
  null,
  [master],
  { data: [] },
  { wrong: master },
  { 'worker:abc': { ...master, supervisors: null } },
])('rejects malformed root/identity (%j)', (value) =>
  expect(() => parseQueueMasters(value)).toThrow(),
)
it.each([
  { master: 'other' },
  { name: 'worker:abc:pending' },
  { processes: null },
  { processes: [1] },
  { processes: { default: -1 } },
  { processes: { default: '1.5' } },
  { processes: { default: Number.MAX_SAFE_INTEGER, mail: 1 } },
])('fails closed on corrupt supervisor ownership/counts (%j)', (patch) => {
  expect(() =>
    parseQueueMasters({
      'worker:abc': {
        ...master,
        supervisors: [{ ...master.supervisors[0], ...patch }, master.supervisors[1]],
      },
    }),
  ).toThrow()
})
it('keeps paused/unknown status distinct and hides code-invalid free text', () => {
  const rows = parseQueueMasters({
    'worker:abc': {
      ...master,
      status: 'paused',
      environment: 'https://canary.invalid',
      supervisors: [
        {
          ...master.supervisors[0],
          status: 'unexpected',
          options: { queue: 'https://canary.invalid' },
          processes: { 'https://canary.invalid': 1 },
        },
      ],
    },
  })
  expect(rows[0].status).toBe('paused')
  expect(rows[0].supervisors[0].status).toBe('unknown')
  expect(JSON.stringify(rows)).not.toContain('canary')
})
it('reads a raw object using authenticated GET without an envelope or write', async () => {
  const f = vi.fn(async () => json({ 'worker:abc': master })),
    api = new XboardApi(config, 'Bearer fixture', f)
  expect((await queueMasters(api))[0].processCount).toBe(5)
  expect(f.mock.calls[0][0]).toBe('https://backend.invalid/api/v2/fixture/system/getQueueMasters')
  expect(f.mock.calls[0][1]).toMatchObject({
    method: 'GET',
    headers: { Authorization: 'Bearer fixture' },
    credentials: 'omit',
  })
  expect(f.mock.calls[0][1].body).toBeUndefined()
})
it('accepts a raw empty array through transport', async () => {
  expect(await queueMasters(new XboardApi(config, '', async () => json([])))).toEqual([])
})
it.each(['application/json', 'text/html'])(
  'preserves a valid admin session on Horizon-only 403 (%s)',
  async (type) => {
    const lost = vi.fn(),
      f = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(type === 'text/html' ? '<html>canary</html>' : '{"message":"canary"}', {
            status: 403,
            headers: { 'content-type': type },
          }),
        )
        .mockResolvedValueOnce(json({ data: [] }))
    await expect(queueMasters(new XboardApi(config, 'Bearer fixture', f, lost))).rejects.toThrow(
      '管理会话有效',
    )
    expect(lost).not.toHaveBeenCalled()
    expect(f).toHaveBeenCalledTimes(2)
    expect(f.mock.calls[1][0]).toMatch(/server\/group\/fetch$/)
  },
)
it('expires the session when ordinary admin permission also fails', async () => {
  const lost = vi.fn(),
    f = vi.fn(async () => json({ message: 'Unauthorized' }, 403))
  await expect(queueMasters(new XboardApi(config, 'Bearer fixture', f, lost))).rejects.toThrow(
    '无法确认管理权限',
  )
  expect(lost).toHaveBeenCalledOnce()
  expect(f).toHaveBeenCalledTimes(2)
})
it('expires a 401 immediately without a second request', async () => {
  const lost = vi.fn(),
    f = vi.fn(async () => json({ message: 'Unauthorized' }, 401))
  await expect(queueMasters(new XboardApi(config, 'Bearer fixture', f, lost))).rejects.toThrow()
  expect(lost).toHaveBeenCalledOnce()
  expect(f).toHaveBeenCalledOnce()
})
it('does not retain error messages or validation bodies', async () => {
  const f = vi.fn(async () =>
    json({ message: 'canary-private', errors: { token: ['canary-secret'] } }, 500),
  )
  try {
    await queueMasters(new XboardApi(config, '', f))
    expect.fail()
  } catch (error) {
    expect(JSON.stringify(error)).not.toContain('canary')
  }
  expect(f).toHaveBeenCalledOnce()
})
it('does not turn an aborted read into a permission recheck', async () => {
  const abort = new AbortController()
  abort.abort()
  const f = vi.fn(async () => {
    throw new DOMException('abort', 'AbortError')
  })
  await expect(queueMasters(new XboardApi(config, '', f), abort.signal)).rejects.toMatchObject({
    name: 'AbortError',
  })
  expect(f).toHaveBeenCalledOnce()
})
