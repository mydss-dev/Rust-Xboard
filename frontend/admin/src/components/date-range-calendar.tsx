import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { localDay } from '@/domain/statistics'

const weekdays = '一二三四五六日'
const atNoon = (day: string) => new Date(day + 'T12:00:00')
const monthOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1, 12)
const daysAfter = (date: Date, days: number) => {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

export function DateRangeCalendar({
  initialDate,
  onSelect,
  selectedDay,
  onSelectDay,
  autoFocus = false,
}: {
  initialDate: string
  autoFocus?: boolean
} & (
  | { onSelect: (start: string, end: string) => void; onSelectDay?: never; selectedDay?: never }
  | { onSelect?: never; onSelectDay: (day: string) => void; selectedDay: string }
)) {
  const [month, setMonth] = useState(() => monthOf(atNoon(initialDate)))
  const [active, setActive] = useState(initialDate)
  const [start, setStart] = useState('')
  const [hover, setHover] = useState('')
  const [error, setError] = useState('')
  const [refocus, setRefocus] = useState(autoFocus)
  const activeButton = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (refocus) {
      activeButton.current?.focus()
      setRefocus(false)
    }
  }, [active, refocus])

  const year = month.getFullYear(),
    calendarMonth = month.getMonth()
  const leading = (month.getDay() + 6) % 7
  const length = new Date(year, calendarMonth + 1, 0).getDate()
  const today = localDay(new Date())
  const preview = [start, hover || active].sort()

  function navigate(date: Date, focus = false) {
    setMonth(monthOf(date))
    setActive(localDay(date))
    setHover('')
    setRefocus(focus)
  }
  function select(day: string) {
    setError('')
    if (onSelectDay) {
      onSelectDay(day)
      return
    }
    if (!start) {
      setStart(day)
      setHover('')
      return
    }
    const [from, to] = [start, day].sort()
    try {
      onSelect?.(from, to)
      setStart('')
      setHover('')
    } catch (err) {
      setError(err instanceof Error ? err.message : '日期区间无效')
    }
  }

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="上个月"
          onClick={() => navigate(new Date(year, calendarMonth - 1, 1, 12))}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <p className="text-sm font-medium tabular-nums" aria-live="polite">
          {year} 年 {calendarMonth + 1} 月
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="下个月"
          onClick={() => navigate(new Date(year, calendarMonth + 1, 1, 12))}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
      <div className="grid grid-cols-7 text-center">
        {[...weekdays].map((day) => (
          <span key={day} className="pb-1 text-xs text-muted-foreground">
            {day}
          </span>
        ))}
        {Array.from({ length: leading }, (_, index) => (
          <span aria-hidden="true" key={`empty-${index}`} />
        ))}
        {Array.from({ length }, (_, index) => {
          const date = daysAfter(month, index)
          const day = localDay(date)
          const edge = day === selectedDay || day === start || (!!start && day === hover)
          const inRange = !!start && day >= preview[0] && day <= preview[1]
          return (
            <Button
              key={day}
              ref={active === day ? activeButton : undefined}
              type="button"
              variant={edge ? 'default' : inRange ? 'secondary' : 'ghost'}
              className={`h-9 min-w-0 px-0 tabular-nums ${day === today && !edge ? 'underline underline-offset-4' : ''}`}
              tabIndex={active === day ? 0 : -1}
              aria-label={day}
              aria-pressed={day === (selectedDay ?? start)}
              aria-current={day === today ? 'date' : undefined}
              onFocus={() => setActive(day)}
              onMouseEnter={() => setHover(day)}
              onMouseLeave={() => setHover('')}
              onClick={() => select(day)}
              onKeyDown={(event) => {
                const offsets: Record<string, number> = {
                  ArrowLeft: -1,
                  ArrowRight: 1,
                  ArrowUp: -7,
                  ArrowDown: 7,
                }
                if (!Object.hasOwn(offsets, event.key)) return
                event.preventDefault()
                navigate(daysAfter(date, offsets[event.key]), true)
              }}
            >
              {index + 1}
            </Button>
          )
        })}
      </div>
      {!onSelectDay && (
        <p className="px-1 text-xs text-muted-foreground" role="status">
          {start ? `已选 ${start}，请选择另一端日期` : '请选择开始日期'}
        </p>
      )}
      {error && (
        <p role="alert" className="px-1 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
