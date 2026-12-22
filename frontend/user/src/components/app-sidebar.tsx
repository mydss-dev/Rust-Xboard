import type { ComponentProps } from 'react'
import { Link } from 'react-router-dom'
import { IconCreditCard, IconDashboard, IconInnerShadowTop, IconLink, IconRoute, IconReceipt, IconPercentage, IconLifebuoy } from '@tabler/icons-react'
import { NavMain } from '@/components/nav-main'
import { NavUser } from '@/components/nav-user'
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { useAuth } from '@/features/auth/auth-context'
import { appConfig } from '@/lib/config'

export function AppSidebar(props: ComponentProps<typeof Sidebar>) {
  const { user, logout } = useAuth()
  return <Sidebar collapsible='offcanvas' {...props}>
    <SidebarHeader><SidebarMenu><SidebarMenuItem><SidebarMenuButton asChild className='sidebar-brand'><Link to='/dashboard'><IconInnerShadowTop className='size-5'/><span>{appConfig.appName}</span></Link></SidebarMenuButton></SidebarMenuItem></SidebarMenu></SidebarHeader>
    <SidebarContent>
      <NavMain label='服务' items={[
        { title: '服务总览', url: '/dashboard', icon: IconDashboard },
        { title: '订阅中心', url: '/clients', icon: IconLink },
        { title: '订购套餐', url: '/plans', icon: IconCreditCard },
        { title: '节点状态', url: '/node-status', icon: IconRoute },
      ]}/>
      <NavMain label='账户服务' items={[
        { title: '订单中心', url: '/orders', icon: IconReceipt },
        { title: '邀请返利', url: '/invite', icon: IconPercentage },
        { title: '支持中心', url: '/support', icon: IconLifebuoy },
      ]}/>
    </SidebarContent>
    <SidebarFooter><NavUser user={{ name: '账户中心', email: user?.email ?? '账户', avatar: user?.avatar_url ?? undefined }} onLogout={logout}/></SidebarFooter>
  </Sidebar>
}
