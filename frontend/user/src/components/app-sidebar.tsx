import type { ComponentProps } from 'react'
import { Link } from 'react-router-dom'
import { IconBook, IconCreditCard, IconDashboard, IconInnerShadowTop, IconLink, IconRoute, IconReceipt, IconPercentage, IconTicket } from '@tabler/icons-react'
import { NavMain } from '@/components/nav-main'
import { NavUser } from '@/components/nav-user'
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { useAuth } from '@/features/auth/auth-context'
import { appConfig } from '@/lib/config'

export function AppSidebar(props: ComponentProps<typeof Sidebar>) {
  const { user, logout } = useAuth()
  return <Sidebar collapsible='offcanvas' {...props}>
    <SidebarHeader><SidebarMenu><SidebarMenuItem><SidebarMenuButton asChild className='sidebar-brand'><Link to='/dashboard'><span className='sidebar-brand-mark'><IconInnerShadowTop className='size-5'/></span><span className='sidebar-brand-copy'><strong>{appConfig.appName}</strong><small>用户中心</small></span></Link></SidebarMenuButton></SidebarMenuItem></SidebarMenu></SidebarHeader>
    <SidebarContent>
      <NavMain label='服务' items={[
        { title: '服务总览', url: '/dashboard', icon: IconDashboard },
        { title: '订阅中心', url: '/clients', icon: IconLink },
        { title: '订购套餐', url: '/plans', icon: IconCreditCard },
        { title: '节点状态', url: '/node-status', icon: IconRoute },
      ]}/>
      <NavMain label='账户' items={[
        { title: '订单中心', url: '/orders', icon: IconReceipt },
        { title: '邀请返利', url: '/invite', icon: IconPercentage },
      ]}/>
      <NavMain label='支持' items={[
        { title: '工单支持', url: '/tickets', icon: IconTicket },
        { title: '帮助文档', url: '/knowledge', icon: IconBook },
      ]}/>
    </SidebarContent>
    <SidebarFooter><NavUser user={{ name: '账户中心', email: user?.email ?? '账户', avatar: user?.avatar_url ?? undefined }} onLogout={logout}/></SidebarFooter>
  </Sidebar>
}
