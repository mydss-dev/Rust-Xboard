import { Link, useLocation } from 'react-router-dom'
import { useTheme } from 'next-themes'
import { ChevronsUpDown, LogOut, ShieldCheck, Sun, Moon, Monitor } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { desktopNavigationOwner } from '@/lib/app-navigation'

export function NavUser({ user, onLogout }: { user: { name: string; email: string; avatar?: string }; onLogout?: () => void }) {
  const location = useLocation()
  const { setTheme } = useTheme()
  const selected = desktopNavigationOwner(location.pathname + location.search) === '/settings'
  return <div className={'sidebar-account ' + (selected ? 'is-active' : '')}>
    <Link to='/settings' aria-label='账户中心' aria-current={selected ? 'page' : undefined} className='sidebar-account-main'>
      <Avatar className='size-9 rounded-full'><AvatarImage src={user.avatar} alt=''/><AvatarFallback>{user.email.slice(0, 1).toUpperCase()}</AvatarFallback></Avatar><span className='sidebar-account-copy'><strong>{user.name}</strong><span title={user.email}>{user.email}</span></span>
    </Link>
    <DropdownMenu><DropdownMenuTrigger asChild><button type='button' className='sidebar-account-menu' aria-label='账户快捷操作'><ChevronsUpDown className='size-4'/></button></DropdownMenuTrigger><DropdownMenuContent side='right' align='end' sideOffset={8} className='min-w-44'>
      <DropdownMenuItem asChild><Link to='/settings/security'><ShieldCheck className='size-4'/>账户与安全</Link></DropdownMenuItem><DropdownMenuSeparator/>
      <DropdownMenuItem onSelect={() => setTheme('light')}><Sun className='size-4'/>浅色外观</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setTheme('dark')}><Moon className='size-4'/>深色外观</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setTheme('system')}><Monitor className='size-4'/>跟随系统</DropdownMenuItem><DropdownMenuSeparator/>
      <DropdownMenuItem variant='destructive' onSelect={onLogout}><LogOut className='size-4'/>退出登录</DropdownMenuItem>
    </DropdownMenuContent></DropdownMenu>
  </div>
}
