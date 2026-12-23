import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { useIsMobile } from '@/hooks/use-mobile'
import { formatBytes } from '@/lib/format'
import { trafficWindow, type TrafficDay } from '@/lib/traffic'
import type { TrafficLog } from '@/lib/api/types'
import { Card } from '@/components/ui/card'

function dateLabel(value: string) {
  return new Date(value + 'T12:00:00').toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

export function ChartAreaInteractive({ trafficLogs, updatedAtLabel, compact = false }: { trafficLogs: TrafficLog[]; updatedAtLabel: string; compact?: boolean }) {
  const mobile = useIsMobile()
  const plotRef = useRef<SVGSVGElement>(null)
  const [plotWidth, setPlotWidth] = useState(760)
  useEffect(() => {
    const plot = plotRef.current
    if (!plot) return
    const observer = new ResizeObserver(([entry]) => setPlotWidth(Math.max(240, Math.round(entry.contentRect.width))))
    observer.observe(plot)
    return () => observer.disconnect()
  }, [])
  const [selectedRange, setSelectedRange] = useState<number | null>(null)
  const range = selectedRange ?? (mobile ? 7 : 30)
  const days = useMemo(() => trafficWindow(trafficLogs, range), [trafficLogs, range])
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const active = days.find(day => day.date === selectedDate) ?? [...days].reverse().find(day => day.total != null) ?? days[days.length - 1]
  const reported = days.filter(day => day.total != null)
  const download = reported.reduce((sum, day) => sum + (day.download ?? 0), 0)
  const upload = reported.reduce((sum, day) => sum + (day.upload ?? 0), 0)
  const width = plotWidth, height = mobile ? 220 : compact ? 190 : 260, left = 48, right = 12, top = 20, bottom = 30
  const ceiling = Math.max(...days.flatMap(day => [day.download ?? 0, day.upload ?? 0]), 1)
  const x = (index: number) => left + index / Math.max(days.length - 1, 1) * (width - left - right)
  const y = (value: number) => top + (1 - value / ceiling) * (height - top - bottom)
  function path(field: 'upload' | 'download') {
    let connected = false
    return days.map((day, index) => {
      const value = day[field]
      if (value == null) { connected = false; return '' }
      const command = connected ? 'L' : 'M'
      connected = true
      return command + x(index) + ',' + y(value)
    }).join(' ')
  }
  function selectPoint(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const position = (event.clientX - rect.left) / rect.width * width
    const index = Math.max(0, Math.min(days.length - 1, Math.round((position - left) / (width - left - right) * (days.length - 1))))
    setSelectedDate(days[index].date)
  }
  const activeIndex = days.findIndex(day => day.date === active.date)
  const valueText = (value: number | null) => value == null ? '未上报' : formatBytes(value)
  return <Card className='traffic-chart gap-0 py-0'>
    <header className='traffic-chart-header'>
      <div><h3>下载与上传</h3><p>最近 {range} 天 · 更新于 {updatedAtLabel}</p></div>
      <div className='ios-filter traffic-range' aria-label='流量时间范围'>{[7, 14, 30].map(value =>
        <button key={value} type='button' aria-pressed={range === value} onClick={() => setSelectedRange(value)}>{value} 天</button>)}</div>
    </header>
    <dl className='traffic-totals'><div><dt><i className='traffic-dot is-download'/>下载合计</dt><dd>{reported.length ? formatBytes(download) : '—'}</dd></div><div><dt><i className='traffic-dot is-upload'/>上传合计</dt><dd>{reported.length ? formatBytes(upload) : '—'}</dd></div></dl>
    <div className='traffic-plot'>
      <svg ref={plotRef} viewBox={'0 0 ' + width + ' ' + height} role='img' aria-label='最近流量趋势图' onPointerMove={selectPoint} onPointerDown={selectPoint}>
        {[0, .5, 1].map(ratio => <g key={ratio}><line x1={left} x2={width - right} y1={y(ceiling * ratio)} y2={y(ceiling * ratio)} stroke='var(--border)' strokeDasharray='3 5'/><text x={left - 6} y={y(ceiling * ratio) + 4} textAnchor='end' fill='var(--muted-foreground)' fontSize='11'>{formatBytes(ceiling * ratio)}</text></g>)}
        {!!reported.length && <><path d={path('download')} stroke='var(--chart-1)' strokeWidth='2.5' fill='none'/><path d={path('upload')} stroke='var(--chart-2)' strokeWidth='2.5' fill='none'/></>}
        {days.map((day, index) => <g key={day.date}>
          {(['download', 'upload'] as const).map(field => day[field] != null && <circle key={field} cx={x(index)} cy={y(day[field]!)} r={day.date === active.date ? 4.5 : 2.5} fill={field === 'download' ? 'var(--chart-1)' : 'var(--chart-2)'}/>)}
          {(index === 0 || index === days.length - 1 || index === Math.floor(days.length / 2)) && <text x={x(index)} y={height - 8} textAnchor={index === 0 ? 'start' : index === days.length - 1 ? 'end' : 'middle'} fill='var(--muted-foreground)' fontSize='12'>{dateLabel(day.date)}</text>}
        </g>)}
        <line x1={x(activeIndex)} x2={x(activeIndex)} y1={top} y2={height - bottom} stroke='var(--muted-foreground)' strokeOpacity='.4' strokeDasharray='3 5'/>
        {!reported.length && <text x={width / 2} y={height / 2} textAnchor='middle' fill='var(--muted-foreground)' fontSize='16'>所选时段暂无流量记录</text>}
      </svg>
    </div>
    <div className='traffic-day-detail'><label><span className='sr-only'>查看日期明细</span><select aria-label='查看日期明细' value={active.date} onChange={event => setSelectedDate(event.target.value)}>{days.map((day: TrafficDay) => <option key={day.date} value={day.date}>{dateLabel(day.date)}</option>)}</select></label><p>下载 <strong>{valueText(active.download)}</strong><span>上传 <strong>{valueText(active.upload)}</strong></span></p></div>
    <p className='traffic-coverage'>{reported.length} / {range} 天有记录{reported.length < range ? ' · 未上报日期保留断点' : ''}</p>
  </Card>
}
