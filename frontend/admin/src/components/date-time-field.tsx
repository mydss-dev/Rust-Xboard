import { useId, useState } from 'react'
import * as Popover from '@radix-ui/react-popover'
import { CalendarDays } from 'lucide-react'
import { DateRangeCalendar } from '@/components/date-range-calendar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { localDateTime } from '@/domain/forms'
import { localDay } from '@/domain/statistics'

function validDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false
  const parsed = new Date(day + 'T12:00:00')
  return Number.isFinite(parsed.getTime()) && localDay(parsed) === day
}

export function DateTimeField({
  label,
  required = false,
  disabled = false,
  clearLabel = '清除',
  dateOnly = false,
  emptyLabel = dateOnly ? '选择日期' : '选择日期和时间',
  id: controlId,
  describedBy,
  value,
  onChange,
}: {
  label: string
  required?: boolean
  disabled?: boolean
  clearLabel?: string
  emptyLabel?: string
  dateOnly?: boolean
  id?: string
  describedBy?: string
  value: string
  onChange: (value: string) => void
}) {
  const generatedId = useId()
  const id = controlId ?? generatedId
  const [open, setOpen] = useState(false)
  const [day, setDay] = useState('')
  const [time, setTime] = useState('')
  const [calendarDay, setCalendarDay] = useState('')
  const [error, setError] = useState('')
  const today = localDay(new Date())

  function close() {
    setOpen(false)
  }

  function start() {
    const [datePart, timePart] = value.split('T')
    const initialDay = validDay(datePart) ? datePart : today
    setDay(initialDay)
    setTime(timePart || '00:00')
    setCalendarDay(initialDay)
    setError('')
    setOpen(true)
  }

  function apply() {
    if (dateOnly) {
      if (!validDay(day)) {
        setError('请输入有效的日期。')
        return
      }
      if (day !== value) onChange(day)
      close()
      return
    }
    const next = day + 'T' + time
    const timestamp = new Date(next).getTime() / 1000
    if (!validDay(day) || !/^\d{2}:\d{2}$/.test(time) || localDateTime(timestamp) !== next) {
      setError('请输入有效的日期和时间。')
      return
    }
    if (next !== value) onChange(next)
    close()
  }

  return (
    <Popover.Root open={open} onOpenChange={(next) => (next ? start() : close())}>
      <Popover.Trigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          className="w-full justify-between tabular-nums"
          disabled={disabled}
          aria-label={label + '：' + (value ? value.replace('T', ' ') : emptyLabel)}
          aria-describedby={describedBy}
        >
          {value ? value.replaceAll('-', '/').replace('T', ' ') : emptyLabel}
          <CalendarDays aria-hidden="true" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          id={id + '-selection'}
          aria-label={label}
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="z-[60] w-80 max-w-[calc(100vw-1.5rem)] max-h-[var(--radix-popover-content-available-height)] space-y-3 overflow-y-auto rounded-lg border bg-popover p-3 text-popover-foreground shadow-md"
        >
          <DateRangeCalendar
            key={calendarDay}
            initialDate={calendarDay}
            selectedDay={day}
            onSelectDay={(value) => {
              setDay(value)
              setError('')
            }}
          />
          <div
            className={dateOnly ? undefined : 'grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-2'}
          >
            <label className="grid min-w-0 gap-1 text-xs">
              日期
              <Input
                placeholder="YYYY-MM-DD"
                value={day}
                onChange={(event) => {
                  const next = event.target.value
                  setDay(next)
                  setError('')
                  // Move the calendar before the user presses a footer button.
                  // Changing month on blur can shift the button between pointer down and up.
                  if (validDay(next) && next.slice(0, 7) !== calendarDay.slice(0, 7))
                    setCalendarDay(next)
                }}
              />
            </label>
            {!dateOnly && (
              <label className="grid min-w-0 gap-1 text-xs">
                本地时间
                <Input
                  placeholder="HH:mm"
                  value={time}
                  onChange={(event) => {
                    setTime(event.target.value)
                    setError('')
                  }}
                />
              </label>
            )}
          </div>
          {error && (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setDay(today)
                setCalendarDay(today)
                setError('')
              }}
            >
              今天
            </Button>
            {!required && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (value) onChange('')
                  close()
                }}
              >
                {clearLabel}
              </Button>
            )}
            <Button type="button" size="sm" onClick={apply}>
              确定
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
