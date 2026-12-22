import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import { periodLabel, queueStats } from '../src/domain/system'
import { parseQueueMasters } from '../src/domain/queue-masters'
it('formats Horizon minute windows as exact human units without inventing missing periods', () => {
  expect(periodLabel(10080)).toBe('7天')
  expect(periodLabel(60)).toBe('1小时')
  expect(periodLabel(90)).toBe('90分钟')
  expect(periodLabel(0)).toBe('0分钟')
  expect(periodLabel(null)).toBe('—')
})
it('keeps actual queue names and zero-second waits without fabricating runtime values', async () => {
  const f = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          data: {
            queueWithMaxRuntime: 'traffic_fetch',
            queueWithMaxThroughput: 'mail',
            wait: { 'redis:default': 0, 'redis:mail': 12.5 },
            periods: { failedJobs: 10080, recentJobs: 60 },
          },
        }),
      ),
  )
  const api = new XboardApi({ apiOrigin: 'https://fixture.invalid', securePath: 'test' }, '', f),
    data = await queueStats(api)
  expect(data.maxRuntime).toBe('traffic_fetch')
  expect(data.maxThroughput).toBe('mail')
  expect(data.waits).toEqual([
    { name: 'redis:default', seconds: 0 },
    { name: 'redis:mail', seconds: 12.5 },
  ])
  expect(data).not.toHaveProperty('runtime')
  expect((f.mock.calls[0] as unknown as [string, RequestInit])[1]).toMatchObject({ method: 'GET' })
})
it('preserves readable Unicode process names and trims comma separated queue options', () => {
  const name = '服务器:worker',
    rows = parseQueueMasters({
      [name]: {
        name,
        pid: '10',
        status: 'running',
        environment: '生产环境',
        supervisors: [
          {
            name: name + ':mail',
            master: name,
            pid: '11',
            status: 'running',
            processes: { 'redis:邮件': 2 },
            options: { queue: 'default, mail ', token: 'never-retain' },
          },
        ],
      },
    })
  expect(rows[0].name).toBe(name)
  expect(rows[0].environment).toBe('生产环境')
  expect(rows[0].supervisors[0].queues).toBe('default, mail')
  expect(rows[0].processCount).toBe(2)
  expect(JSON.stringify(rows)).not.toContain('never-retain')
})
