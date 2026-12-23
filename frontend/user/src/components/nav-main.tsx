import { desktopNavigationOwner } from '@/lib/app-navigation'
import { type Icon } from "@tabler/icons-react"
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
  icon?: Icon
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
    <SidebarGroup className='sidebar-nav-group px-3 py-2'>
      {label&&<SidebarGroupLabel className='px-3 text-[11px] font-semibold tracking-[0.14em] text-sidebar-foreground/55 uppercase'>{label}</SidebarGroupLabel>}
      <SidebarGroupContent>
        <SidebarMenu className='space-y-0.5'>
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
                  className='rounded-2xl border border-transparent px-3.5 text-[15px] font-medium text-sidebar-foreground/78 shadow-none transition-all duration-200 hover:border-sidebar-border/70 hover:bg-white/70 hover:text-sidebar-foreground hover:shadow-none dark:hover:bg-white/6 data-[active=true]:border-sidebar-border/80 data-[active=true]:bg-white data-[active=true]:text-sidebar-foreground data-[active=true]:shadow-[0_10px_30px_-18px_rgba(15,23,42,0.42)] dark:data-[active=true]:bg-white/8 dark:data-[active=true]:shadow-none [&>svg]:size-[18px] [&>svg]:text-sidebar-foreground/70 data-[active=true]:[&>svg]:text-primary'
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
                  className='rounded-2xl border border-transparent px-3.5 text-[15px] font-medium text-sidebar-foreground/78 shadow-none transition-all duration-200 hover:border-sidebar-border/70 hover:bg-white/70 hover:text-sidebar-foreground hover:shadow-none dark:hover:bg-white/6 [&>svg]:size-[18px] [&>svg]:text-sidebar-foreground/70'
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
