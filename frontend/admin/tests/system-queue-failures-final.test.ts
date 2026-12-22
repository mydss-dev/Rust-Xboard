import { expect, it } from 'vitest'
import { XboardApi } from '../src/api/client'
import { queueStats, queueWorkload } from '../src/domain/system'
import { parseQueueMasters } from '../src/domain/queue-masters'
import { failedJobSummary } from '../src/domain/failed-jobs'

const api = (data: unknown) =>
  new XboardApi(
    { apiOrigin: 'https://fixture.invalid', securePath: 'test' },
    '',
    async () => new Response(JSON.stringify({ data })),
  )
it.each(['邮件队列', 'redis:流量处理', 'notify team-01'])(
  'shows the same readable queue name across monitoring views (%s)',
  async (name) => {
    const stats = await queueStats(
      api({ queueWithMaxRuntime: name, queueWithMaxThroughput: name, wait: { [name]: 0 } }),
    )
    expect(stats.maxRuntime).toBe(name)
    expect(stats.maxThroughput).toBe(name)
    expect(stats.waits).toEqual([{ name, seconds: 0 }])
    expect((await queueWorkload(api([{ name, length: 0, wait: 0, processes: 1 }])))[0].name).toBe(
      name,
    )
    expect(failedJobSummary({ id: 1, queue: name, connection: name }).queue).toBe(name)
    expect(failedJobSummary({ id: 1, queue: name, connection: name }).connection).toBe(name)
    const master = 'worker:01'
    const rows = parseQueueMasters({
      [master]: {
        name: master,
        supervisors: [
          { name: 'supervisor', master, processes: { [name]: 1 }, options: { queue: name } },
        ],
      },
    })
    expect(rows[0].supervisors[0].processes[0].name).toBe(name)
    expect(rows[0].supervisors[0].queues).toBe(name)
  },
)
it('keeps zero counts and fractional rates/waits while refusing fractional or unsafe counts', async () => {
  const valid = await queueStats(
    api({
      failedJobs: 0,
      processes: 0,
      pausedMasters: 0,
      recentJobs: 0,
      jobsPerMinute: 2.5,
      wait: { mail: 12.5 },
      periods: { failedJobs: 10080, recentJobs: 60 },
    }),
  )
  expect(valid).toMatchObject({
    failedJobs: 0,
    processes: 0,
    pausedMasters: 0,
    recentJobs: 0,
    jobsPerMinute: 2.5,
    waits: [{ name: 'mail', seconds: 12.5 }],
  })
  const invalid = await queueStats(
    api({
      failedJobs: 0.5,
      processes: Number.MAX_SAFE_INTEGER + 1,
      pausedMasters: -1,
      recentJobs: 2.5,
      jobsPerMinute: Number.MAX_SAFE_INTEGER + 1,
      periods: { failedJobs: 0.5 },
      wait: { mail: Number.MAX_SAFE_INTEGER + 1 },
    }),
  )
  expect(invalid).toMatchObject({
    failedJobs: null,
    processes: null,
    pausedMasters: null,
    recentJobs: null,
    jobsPerMinute: null,
    failedPeriod: null,
    waits: [{ name: 'mail', seconds: null }],
  })
  expect(
    (
      await queueWorkload(
        api([{ name: 'mail', length: 0.5, processes: Number.MAX_SAFE_INTEGER + 1, wait: 12.5 }]),
      )
    )[0],
  ).toEqual({ name: 'mail', length: null, processes: null, wait: 12.5 })
})
it('continues to omit connection URLs and credential-shaped identifiers', async () => {
  const name = 'redis://user:private@host/db'
  expect((await queueStats(api({ queueWithMaxRuntime: name }))).maxRuntime).toBe('—')
  expect((await queueWorkload(api([{ name }])))[0].name).toBe('—')
  expect(failedJobSummary({ id: 1, queue: name }).queue).toBe('[未提供或已隐藏]')
})
