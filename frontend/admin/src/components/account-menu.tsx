import { AdminTwoFactorDialog } from '@/features/admin-two-factor'
import { useState } from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { useQuery } from '@tanstack/react-query'
import { LogOut, UserRound, ShieldCheck } from 'lucide-react'
import { useSession } from '@/app/session'
import { Button } from '@/components/ui/button'
import { EditorDialog } from '@/components/editor-dialog'
import { ErrorBox } from '@/components/common'
import { Loading } from '@/components/loading'
import { date } from '@/domain/format'
import { isRecord } from '@/api/client'

export function AccountMenu() {
  const { api, profile, logout } = useSession()
  const [open, setOpen] = useState(false)
  const [twoFactor, setTwoFactor] = useState(false)
  const info = useQuery({
    queryKey: ['account-profile'],
    queryFn: ({ signal }) => api.request('/api/v2/user/info', undefined, { signal }),
    enabled: open,
    staleTime: 0,
  })
  const data = isRecord(info.data) ? info.data : {}
  const itemClass =
    'flex min-h-11 cursor-default items-center gap-2 rounded-sm px-3 py-2 text-sm outline-none data-[highlighted]:bg-accent'
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="account-trigger"
            aria-label="账户菜单"
          >
            <span className="account-avatar" aria-hidden="true">
              管
            </span>
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={8}
            collisionPadding={12}
            className="account-menu z-[70] w-64 max-w-[calc(100vw-24px)] rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
          >
            <DropdownMenu.Label className="truncate px-3 py-2 text-sm text-muted-foreground">
              {profile?.email}
            </DropdownMenu.Label>
            <DropdownMenu.Separator className="my-1 h-px bg-border" />
            <DropdownMenu.Item className={itemClass} onSelect={() => setOpen(true)}>
              <UserRound size={16} />
              个人资料
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={()=>setTwoFactor(true)}><ShieldCheck size={16}/>双重验证</DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={logout}>
              <LogOut size={16} />
              退出登录
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {twoFactor && <AdminTwoFactorDialog onClose={()=>setTwoFactor(false)}/>}
      {open && (
        <EditorDialog
          title="个人资料"
          description=""
          dirty={false}
          busy={false}
          onClose={() => setOpen(false)}
          size="compact"
          className="account-profile-dialog"
          stableLayout
        >
          {info.isPending ? (
            <Loading />
          ) : info.error ? (
            <ErrorBox error={info.error} retry={() => void info.refetch()} />
          ) : (
            <dl className="detail-grid account-profile">
              <div className="col-span-full">
                <dt>邮箱</dt>
                <dd>{String(data.email ?? profile?.email ?? '—')}</dd>
              </div>
              <div>
                <dt>注册时间</dt>
                <dd>{date(data.created_at)}</dd>
              </div>
              <div>
                <dt>最近登录</dt>
                <dd>{date(data.last_login_at)}</dd>
              </div>
            </dl>
          )}
        </EditorDialog>
      )}
    </>
  )
}
