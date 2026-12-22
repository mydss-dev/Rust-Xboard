import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { ChevronDown, MoreHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
export type MenuAction = {
  label: string
  run: () => void
  disabled?: boolean
  destructive?: boolean
}
type Action = MenuAction
export function ActionSelect({
  label,
  disabled = false,
  actions,
  placeholder = '更多操作',
  align = 'end',
  side = 'bottom',
  variant = 'outline',
  compactOnMobile = false,
}: {
  label: string
  disabled?: boolean
  actions: Action[]
  placeholder?: string
  align?: 'start' | 'end'
  side?: 'top' | 'bottom'
  variant?: 'outline' | 'default' | 'ghost'
  compactOnMobile?: boolean
}) {
  const dangerous = (action: Action) => action.destructive ?? /删除|卸载|销毁/.test(action.label)
  const regular = actions.filter((action) => !dangerous(action))
  const destructive = actions.filter(dangerous)
  const item = (action: Action) => (
    <DropdownMenu.Item
      key={action.label}
      disabled={action.disabled}
      onSelect={() => action.run()}
      className={
        'relative flex cursor-default select-none items-center rounded-sm px-3 py-2 text-sm outline-none max-sm:min-h-11 data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-40 ' +
        (dangerous(action) ? 'text-destructive data-[highlighted]:bg-destructive/10' : '')
      }
    >
      {action.label}
    </DropdownMenu.Item>
  )
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          type="button"
          variant={variant}
          disabled={disabled}
          aria-label={label}
          className={
            'action-menu-trigger h-9 justify-between gap-2' +
            (compactOnMobile ? ' action-menu-compact' : '')
          }
        >
          <span className="action-menu-label">{placeholder}</span>
          <ChevronDown
            aria-hidden="true"
            className="action-menu-chevron size-4 text-muted-foreground"
          />
          {compactOnMobile && (
            <MoreHorizontal aria-hidden="true" className="action-menu-mobile-icon size-5" />
          )}
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          aria-label={label + '菜单'}
          align={align}
          side={side}
          sideOffset={6}
          collisionPadding={12}
          loop
          className="z-[70] max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-44 max-w-[calc(100vw-24px)] overflow-y-auto overscroll-contain rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {regular.map(item)}
          {!!regular.length && !!destructive.length && (
            <DropdownMenu.Separator className="my-1 h-px bg-border" />
          )}
          {destructive.map(item)}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
