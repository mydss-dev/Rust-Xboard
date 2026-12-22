import { createPortal } from 'react-dom'
import { ActionSelect, type MenuAction } from '@/components/action-select'
import { Button } from '@/components/ui/button'

export function SelectionToolbar({
  count,
  noun,
  disabled = false,
  onClear,
  actions,
  scopeActions = [],
  anchor,
}: {
  count: number
  noun: string
  disabled?: boolean
  onClear: () => void
  actions: MenuAction[]
  scopeActions?: MenuAction[]
  anchor: HTMLElement | null
}) {
  if (!anchor) return null
  return createPortal(
    <div
      role="region"
      aria-label={`${noun}列表操作`}
      data-refresh-paused={count > 0 ? 'true' : undefined}
      className="selection-toolbar flex max-w-full items-center justify-end gap-2"
    >
      {count > 0 && (
        <span className="whitespace-nowrap text-sm text-muted-foreground" aria-live="polite">
          已选 {count} 项
        </span>
      )}
      {count > 0 && (
        <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={onClear}>
          清空选择
        </Button>
      )}
      <ActionSelect
        label={`批量${noun}操作`}
        placeholder="批量操作"
        variant={count ? 'default' : 'outline'}
        disabled={disabled || (!count && !scopeActions.length)}
        actions={count ? actions : scopeActions}
      />
    </div>,
    anchor,
  )
}
