import { useState, type ReactNode } from 'react'
import * as Popover from '@radix-ui/react-popover'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DateRangeCalendar } from '@/components/date-range-calendar'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import { PageActions } from '@/components/page-layout'

export type StatisticsRange = { start: string; end: string }
const rangePresets = [
  [7, '近 7 天'],
  [15, '近 15 天'],
  [30, '近 30 天'],
] as const
type RangePreset = (typeof rangePresets)[number][0] | 'custom'

export function StatisticsRangeToolbar({
  inputType,
  defaultPreset,
  range,
  recent,
  apply,
  children,
  label = '统计范围',
}: {
  inputType: 'date' | 'datetime-local'
  defaultPreset: RangePreset
  range: StatisticsRange
  recent: (days: number) => StatisticsRange
  apply: (range: StatisticsRange) => void
  children?: ReactNode
  label?: string
}) {
  const [preset, setPreset] = useState<RangePreset>(defaultPreset)
  const [open, setOpen] = useState(false)
  const [custom, setCustom] = useState(false)
  const [times, setTimes] = useState({ start: '00:00', end: '23:59' })
  const currentLabel =
    preset === 'custom' ? '自定义' : rangePresets.find(([days]) => days === preset)?.[1]
  const currentRange = `${range.start.replace('T', ' ')} 至 ${range.end.replace('T', ' ')}`

  const controls = (
    <>
      {children}
      <Popover.Root
        open={open}
        onOpenChange={(next) => {
          if (next) {
            setCustom(false)
          }
          setOpen(next)
        }}
      >
        <Popover.Trigger asChild>
          <Button
            type="button"
            variant="outline"
            aria-label={`${label}：${currentLabel}`}
            title={currentRange}
          >
            {currentLabel}
            <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground" />
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="end"
            sideOffset={6}
            collisionPadding={12}
            aria-label={label}
            className="z-50 w-72 max-w-[calc(100vw-1.5rem)] rounded-lg border bg-popover p-3 text-popover-foreground shadow-md"
          >
            {custom ? (
              <div className="grid gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">自定义区间</h2>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setCustom(false)}>
                    返回
                  </Button>
                </div>
                {inputType === 'datetime-local' && (
                  <div className="grid grid-cols-2 gap-2">
                    {(['start', 'end'] as const).map((key) => (
                      <label key={key} className="grid min-w-0 gap-1 text-xs">
                        {key === 'start' ? '开始时间' : '结束时间'}
                        <Input
                          type="time"
                          value={times[key]}
                          onChange={(event) => setTimes({ ...times, [key]: event.target.value })}
                        />
                      </label>
                    ))}
                  </div>
                )}
                <DateRangeCalendar
                  initialDate={range.end.slice(0, 10)}
                  autoFocus
                  onSelect={(start, end) => {
                    if (inputType === 'datetime-local') {
                      if (!times.start || !times.end) throw Error('请填写开始和结束时间')
                      apply({ start: start + 'T' + times.start, end: end + 'T' + times.end })
                    } else apply({ start, end })
                    setPreset('custom')
                    setOpen(false)
                  }}
                />
              </div>
            ) : (
              <>
                <p className="px-2 py-1 text-xs text-muted-foreground">{currentRange}</p>
                {rangePresets.map(([days, name]) => (
                  <Button
                    key={days}
                    type="button"
                    variant={preset === days ? 'secondary' : 'ghost'}
                    aria-pressed={preset === days}
                    className="w-full justify-start max-sm:min-h-11"
                    onClick={() => {
                      apply(recent(days))
                      setPreset(days)
                      setOpen(false)
                    }}
                  >
                    {name}
                  </Button>
                ))}
                <Button
                  type="button"
                  variant={preset === 'custom' ? 'secondary' : 'ghost'}
                  aria-pressed={preset === 'custom'}
                  className="w-full justify-start max-sm:min-h-11"
                  onClick={() => {
                    setTimes({
                      start: range.start.slice(11, 16) || '00:00',
                      end: range.end.slice(11, 16) || '23:59',
                    })
                    setCustom(true)
                  }}
                >
                  自定义
                </Button>
              </>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </>
  )
  return <PageActions>{controls}</PageActions>
}

export function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="py-0">
      <CardContent className="metric">
        <span>{label}</span>
        <strong className="block break-all">{value}</strong>
        {hint && <p>{hint}</p>}
      </CardContent>
    </Card>
  )
}
