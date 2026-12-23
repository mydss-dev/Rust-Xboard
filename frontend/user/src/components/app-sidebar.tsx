import type { ComponentProps } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, CreditCard, LayoutDashboard, CircleDot, Link as LinkIcon, Route, Receipt, Percent, Ticket } from 'lucide-react'
import { NavMain } from '@/components/nav-main'
import { NavUser } from '@/components/nav-user'
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { useAuth } from '@/features/auth/auth-context'
import { appConfig } from '@/lib/config'

export function AppSidebar(props: ComponentProps<typeof Sidebar>) {
  const { user, logout } = useAuth()
  return <Sidebar collapsible='offcanvas' {...props}>
    <SidebarHeader><SidebarMenu><SidebarMenuItem><SidebarMenuButton asChild className='sidebar-brand'><Link to='/dashboard'><span className='sidebar-brand-mark'><CircleDot className='size-5'/></span><span className='sidebar-brand-copy'><strong title={appConfig.appName}>{appConfig.appName}</strong><span className='sr-only'>用户中心</span></span></Link></SidebarMenuButton></SidebarMenuItem></SidebarMenu></SidebarHeader>
    <SidebarContent>
      <NavMain label='服务' items={[
        { title: '服务总览', url: '/dashboard', icon: LayoutDashboard },
        { title: '订阅中心', url: '/clients', icon: LinkIcon },
        { title: '订购套餐', url: '/plans', icon: CreditCard },
        { title: '节点状态', url: '/node-status', icon: Route },
      ]}/>
      <NavMain label='账户' items={[
        { title: '订单中心', url: '/orders', icon: Receipt },
        { title: '邀请返利', url: '/invite', icon: Percent },
      ]}/>
      <NavMain label='支持' items={[
        { title: '工单支持', url: '/tickets', icon: Ticket },
        { title: '帮助文档', url: '/knowledge', icon: BookOpen },
      ]}/>
    </SidebarContent>
    <SidebarFooter><NavUser user={{ name: '账户中心', email: user?.email ?? '账户', avatar: user?.avatar_url ?? undefined }} onLogout={logout}/></SidebarFooter>
  </Sidebar>
}
