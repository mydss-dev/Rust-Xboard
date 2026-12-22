import { money } from '@/domain/format'

const dayIndex = (date: string) => Date.parse(date + 'T00:00:00Z') / 86_400_000

export function MetricTrend({
  dates,
  values,
  amount,
  range,
}: {
  dates: string[]
  values: number[]
  amount: boolean
  range?: { start: string; end: string }
}) {
  const peak = values.reduce((highest, value) => Math.max(highest, value), 0),
    max = peak || (range && amount ? 100 : 1),
    format = (value: number) => (amount ? money(value, 'cent') : String(value)),
    unit = amount ? '元' : '笔',
    first = range?.start ?? dates[0],
    last = range?.end ?? dates.at(-1),
    span = range ? dayIndex(range.end) - dayIndex(range.start) : values.length - 1,
    points = values.map((value, index) => {
      const date = dates[index]
      const offset = range ? dayIndex(date) - dayIndex(range.start) : index
      return {
        date,
        offset,
        x: span > 0 ? 8 + (offset * 784) / span : 400,
        y: 180 - (value / max) * 150,
        value,
      }
    }),
    runs: (typeof points)[] = []

  // Missing days occupy space on the axis but are not plotted as zero or joined across.
  for (const point of points) {
    const current = runs.at(-1)
    if (current && point.offset === current.at(-1)!.offset + 1) current.push(point)
    else runs.push([point])
  }

  return (
    <>
      <div className="mb-1 text-xs text-muted-foreground">
        {format(max)} {unit}
      </div>
      <svg
        viewBox="0 0 800 200"
        preserveAspectRatio="none"
        role="img"
        aria-label={'每日趋势，单位：' + unit}
        className="h-48 w-full"
      >
        <line x1="8" y1="180" x2="792" y2="180" stroke="currentColor" opacity=".2" />
        {runs
          .filter((run) => run.length > 1)
          .map((run) => (
            <polyline
              key={run[0].date}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              points={run.map(({ x, y }) => `${x},${y}`).join(' ')}
            />
          ))}
        {points.map(({ date, x, y, value }) => (
          <circle key={date} cx={x} cy={y} r={values.length === 1 ? 3 : 2} fill="currentColor">
            <title>
              {date}：{format(value)} {unit}
            </title>
          </circle>
        ))}
      </svg>
      <div
        className={
          first === last
            ? 'text-center text-xs text-muted-foreground'
            : 'flex justify-between text-xs text-muted-foreground'
        }
      >
        <span>{first}</span>
        {first !== last && <span>{last}</span>}
      </div>
    </>
  )
}
