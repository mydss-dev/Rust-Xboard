import { type ReactNode } from 'react'
import { CalendarDays } from 'lucide-react'
import { type RecordData } from '@/api/client'
import { planPeriods } from '@/domain/plan'
import { Button } from '@/components/ui/button'
import { ChoiceCard } from '@/components/choice-card'
import { PlanScopeChoices } from '@/components/plan-scope-choices'

export function CouponScopeChoices({
  plans,
  planIds,
  periods,
  onPlans,
  onPeriods,
  disabled = false,
  planStatus,
}: {
  plans: RecordData[]
  planIds: unknown[] | null
  periods: unknown[] | null
  onPlans: (value: unknown[] | null) => void
  onPeriods: (value: unknown[] | null) => void
  disabled?: boolean
  planStatus?: ReactNode
}) {
  const selectedPlans = planIds ?? [],
    selectedPeriods = periods ?? []
  const periodChoices = [
    ...planPeriods,
    ...selectedPeriods
      .filter((v) => !planPeriods.some(([key]) => key === v))
      .map((v) => [String(v), `已保存周期 ${v}`] as [string, string]),
  ]
  return (
    <fieldset disabled={disabled} className="col-span-full min-w-0 space-y-4">
      {planStatus ?? (
        <PlanScopeChoices
          label="适用套餐"
          plans={plans}
          selectedPlans={selectedPlans}
          onPlans={onPlans}
          description="不选择则适用全部套餐，选择后仅限所选套餐。"
        />
      )}
      <section className="min-w-0 rounded-xl border p-4" aria-label="适用周期选择">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />
            适用周期
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-normal text-muted-foreground">
              {selectedPeriods.length ? `已选 ${selectedPeriods.length} 项` : '全部周期'}
            </span>
          </h3>
          {!!selectedPeriods.length && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground"
              onClick={() => onPeriods([])}
            >
              取消周期限制
            </Button>
          )}
        </div>
        <p className="mb-3 text-xs text-muted-foreground">可多选，不选择则适用全部周期。</p>
        <div className="grid grid-cols-2 gap-2 p-0.5 sm:grid-cols-4">
          {periodChoices.map(([key, name]) => (
            <ChoiceCard
              key={key}
              label={'适用周期 ' + name}
              displayLabel={name}
              compact
              checked={selectedPeriods.some((v) => String(v) === key)}
              onChange={(checked) =>
                onPeriods(
                  checked
                    ? [...selectedPeriods, key]
                    : selectedPeriods.filter((v) => String(v) !== key),
                )
              }
            />
          ))}
        </div>
      </section>
    </fieldset>
  )
}
