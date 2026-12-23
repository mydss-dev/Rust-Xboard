import { desktopNavigationOwner } from '@/lib/app-navigation'
import { type LucideIcon } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'

import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { startNavigationProgress } from '@/lib/navigation-progress'

type NavMainItem = {
  title: string
  url?: string
  icon?: LucideIcon
  onClick?: () => void
}

export function NavMain({
  items,
  label,
}: {
  items: NavMainItem[]
  label?: string
}) {
  const location = useLocation()

  return (
    <SidebarGroup className='sidebar-nav-group'>
      {label&&<SidebarGroupLabel>{label}</SidebarGroupLabel>}
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item) => {
            const displayTitle = item.title
            const isActive = item.url ? desktopNavigationOwner(location.pathname+location.search) === item.url : false

            return (
            <SidebarMenuItem key={item.title}>
              {item.url ? (
                <SidebarMenuButton
                  asChild
                  size='lg'
                  isActive={isActive}
                  tooltip={displayTitle}
                  className='sidebar-nav-link'
                >
                  <Link to={item.url} aria-current={isActive?'page':undefined} onClick={() => startNavigationProgress()}>
                    {item.icon && <item.icon />}
                    <span>{displayTitle}</span>
                  </Link>
                </SidebarMenuButton>
              ) : (
                <SidebarMenuButton
                  size='lg'
                  onClick={item.onClick}
                  tooltip={displayTitle}
                  className='sidebar-nav-link'
                >
                  {item.icon && <item.icon />}
                  <span>{displayTitle}</span>
                </SidebarMenuButton>
              )}
            </SidebarMenuItem>
            )
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}
