import { ActionSelect, type MenuAction } from '@/components/action-select'

export function RowActions({
  label,
  actions,
  disabled = false,
}: {
  label: string
  actions: MenuAction[]
  disabled?: boolean
}) {
  const primary = (action: MenuAction) =>
    /^(查看详情|查看对话|查看规则|查看优惠规则|编辑信息|编辑配置)$/.test(action.label)
  const ordered = [...actions.filter(primary), ...actions.filter((action) => !primary(action))]
  return (
    <div className="row-actions">
      <ActionSelect
        compactOnMobile
        variant="ghost"
        label={label}
        disabled={disabled || !actions.length}
        actions={ordered}
      />
    </div>
  )
}
