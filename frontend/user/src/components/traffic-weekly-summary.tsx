import { trafficWindow } from '@/lib/traffic'
import { formatBytes } from '@/lib/format'
import type { TrafficLog } from '@/lib/api/types'

export function TrafficWeeklySummary({ trafficLogs }: { trafficLogs: TrafficLog[] }) {
  const days = trafficWindow(trafficLogs, 7)
  const reported = days.filter(day => day.total != null)
  const total = reported.reduce((sum, day) => sum + (day.total ?? 0), 0)
  const max = Math.max(...days.map(day => day.total ?? 0), 1)
  return <section className='traffic-weekly ios-group' aria-label='最近一周用量'>
    <header><h3>最近一周</h3><p>已记录用量 <strong>{reported.length ? formatBytes(total) : '—'}</strong></p></header>
    <ol>{days.map(day => <li key={day.date}><time dateTime={day.date}>{new Date(day.date + 'T12:00:00').toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}</time><div className='traffic-week-bar'>{day.total != null && <span style={{ width: Math.max(day.total > 0 ? 2 : 0, day.total / max * 100) + '%' }}/>}</div><span>{day.total == null ? '未上报' : formatBytes(day.total)}</span></li>)}</ol>
    <p className='traffic-coverage'>{reported.length} / 7 天有记录</p>
  </section>
}
