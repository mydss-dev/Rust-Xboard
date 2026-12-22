import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import {
  userFilterFields,
  filterOperators,
  userConditionsQuery,
  type UserCondition,
} from '@/domain/user-filters'
import { EditorDialog } from '@/components/editor-dialog'
import { Field, ErrorBox } from '@/components/common'
import { Button } from '@/components/ui/button'
export function UserFiltersDialog({
  conditions,
  onClose,
  onApply,
}: {
  conditions: UserCondition[]
  onClose: () => void
  onApply: (value: UserCondition[]) => void
}) {
  const { api } = useSession(),
    [draft, setDraft] = useState(conditions),
    [error, setError] = useState<unknown>(null)
  const needsPlans = draft.some(
    (condition) =>
      condition.field === 'plan_id' && !['null', 'notnull'].includes(condition.operator),
  )
  const plans = useQuery({
    queryKey: ['resource', 'plans'],
    enabled: needsPlans,
    queryFn: ({ signal }) => api.list('plan/fetch', signal),
  })
  function change(index: number, value: Partial<UserCondition>) {
    setDraft((rows) => rows.map((row, i) => (i === index ? { ...row, ...value } : row)))
    setError(null)
  }
  return (
    <EditorDialog
      title="筛选用户"
      description=""
      size="wide"
      dirty
      busy={false}
      onClose={onClose}
      saveLabel="应用筛选"
      onSave={() => {
        try {
          userConditionsQuery(draft)
          onApply(draft)
          onClose()
        } catch (e) {
          setError(e)
        }
      }}
      auxiliaryActions={
        <Button type="button" variant="outline" onClick={() => setDraft([])}>
          清空条件
        </Button>
      }
    >
      <div className="space-y-5">
        {draft.map((c, index) => {
          const spec = userFilterFields.find(([key]) => key === c.field)!,
            kind = spec[2],
            noValue = ['null', 'notnull'].includes(c.operator)
          return (
            <section key={index} className="rounded-lg border p-4">
              <div className="mb-4 flex items-center justify-between">
                <span className="text-sm font-medium">条件 {index + 1}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setDraft((rows) => rows.filter((_, i) => i !== index))}
                >
                  移除条件
                </Button>
              </div>
              <div className="form-grid">
                <Field
                  spec={{
                    key: 'logic',
                    label: '条件关系',
                    options: [
                      ['and', '并且'],
                      ['or', '或者'],
                    ],
                    disabled: index === 0,
                  }}
                  value={index === 0 ? 'and' : c.logic}
                  onChange={(v) => change(index, { logic: v as 'and' | 'or' })}
                />
                <Field
                  spec={{
                    key: 'field',
                    label: '筛选字段',
                    options: userFilterFields.map(([key, label]) => [key, label]),
                  }}
                  value={c.field}
                  onChange={(v) => {
                    const field = String(v),
                      next = userFilterFields.find(([key]) => key === field)!
                    change(index, {
                      field,
                      operator: next[2] === 'text' ? 'like' : 'eq',
                      value: '',
                    })
                  }}
                />
                <Field
                  spec={{
                    key: 'operator',
                    label: '比较方式',
                    options: filterOperators
                      .filter(([op]) => kind === 'text' || !['like', 'notlike'].includes(op))
                      .map(([op, label]) => [op, label]),
                  }}
                  value={c.operator}
                  onChange={(v) => change(index, { operator: String(v) })}
                />
                {!noValue && (
                  <Field
                    spec={{
                      key: 'value',
                      label: spec[1],
                      kind:
                        kind === 'date'
                          ? 'datetime'
                          : ['number', 'traffic'].includes(kind)
                            ? 'number'
                            : 'text',
                      ...(kind === 'plan'
                        ? {
                            disabled: plans.isPending || !!plans.error,
                            options: [
                              [
                                '',
                                plans.isPending
                                  ? '正在读取套餐…'
                                  : plans.error
                                    ? '套餐加载失败'
                                    : '请选择套餐',
                              ],
                              ...(plans.data ?? []).map(
                                (p) => [String(p.id), String(p.name)] as [string, string],
                              ),
                            ],
                          }
                        : kind === 'flag'
                          ? {
                              options: [
                                ['', '请选择状态'],
                                ['0', c.field === 'banned' ? '正常' : '否'],
                                ['1', c.field === 'banned' ? '已封禁' : '是'],
                              ],
                            }
                          : {}),
                    }}
                    value={c.value}
                    onChange={(v) => change(index, { value: v == null ? '' : String(v) })}
                  />
                )}
              </div>
            </section>
          )
        })}
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            setDraft((rows) => [
              ...rows,
              { field: 'email', operator: 'like', value: '', logic: 'and' },
            ])
          }
        >
          添加条件
        </Button>
        {error != null && <ErrorBox error={error} />}
        {needsPlans && plans.error && (
          <ErrorBox error={plans.error} retry={() => void plans.refetch()} />
        )}
      </div>
    </EditorDialog>
  )
}
