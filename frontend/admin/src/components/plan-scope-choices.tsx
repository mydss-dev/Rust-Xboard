import { Layers3 } from 'lucide-react'
import { type RecordData } from '@/api/client'
import { Button } from '@/components/ui/button'
import { ChoiceCard } from '@/components/choice-card'

export function PlanScopeChoices({
  label,
  plans,
  selectedPlans,
  onPlans,
  description,
  explicitEmpty = false,
}: {
  label: string
  plans: RecordData[]
  selectedPlans: unknown[]
  onPlans: (value: unknown[] | null) => void
  description?: string
  explicitEmpty?: boolean
}) {
  const planChoices = [
    ...plans,
    ...selectedPlans
      .filter((id) => !plans.some((p) => String(p.id) === String(id)))
      .map((id) => ({ id, name: `已保存套餐 #${id}（未返回）` })),
  ]
  return (
    <section className="min-w-0 rounded-xl border p-4" aria-label={label + '选择'}>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-medium">
          <Layers3 className="size-4 text-muted-foreground" aria-hidden="true" />
          {label}
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-normal text-muted-foreground">
            {selectedPlans.length
              ? `已选 ${selectedPlans.length} 项`
              : explicitEmpty
                ? '未允许现有套餐'
                : '全部套餐'}
          </span>
        </h3>
        {(selectedPlans.length > 0 || explicitEmpty) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-muted-foreground"
            onClick={() => onPlans(null)}
          >
            取消套餐限制
          </Button>
        )}
      </div>
      {description && <p className="mb-3 text-xs text-muted-foreground">{description}</p>}
      <div className="mt-2 grid max-h-56 gap-2 overflow-y-auto p-0.5 sm:grid-cols-2">
        {planChoices.map((p) => (
          <ChoiceCard
            key={String(p.id)}
            label={label + ' ' + p.name}
            displayLabel={String(p.name)}
            checked={selectedPlans.some((id) => String(id) === String(p.id))}
            onChange={(checked) =>
              onPlans(
                checked
                  ? [...selectedPlans, p.id]
                  : selectedPlans.filter((id) => String(id) !== String(p.id)),
              )
            }
          />
        ))}
        {!planChoices.length && <p className="py-3 text-sm text-muted-foreground">暂无可选套餐</p>}
      </div>
    </section>
  )
}
