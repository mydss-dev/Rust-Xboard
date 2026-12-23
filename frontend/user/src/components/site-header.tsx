import { Link, useLocation } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { ThemeToggle } from '@/components/theme-toggle'
import { appConfig } from '@/lib/config'
import { pageTitles } from '@/lib/page-titles'
export function SiteHeader() {
  const { pathname } = useLocation()
  const parent = pathname === '/tickets' || pathname === '/knowledge' ? '/settings'
    : pathname === '/announcements' || pathname === '/gift-card' ? '/dashboard'
    : pathname === '/recharge' || pathname.startsWith('/settings/') ? '/settings' : null
  return <header className='ios-header'>{pathname === '/dashboard' ? <h1 className='desktop-overview-title'>{pageTitles[pathname]}</h1> : <nav className='desktop-page-path' aria-label='页面路径'>{parent && <><Link to={parent}>{pageTitles[parent]}</Link><ChevronRight className='size-3.5'/></>}<span>{pageTitles[pathname] ?? appConfig.appName}</span></nav>}<div className='ml-auto'><ThemeToggle/></div></header>
}
