import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { LayoutDashboard, ChevronRight, Blocks, Moon, Sun, Search, X } from 'lucide-react'
import {
  navigation,
  navigationAliases,
  menuTarget,
  sectionForPath,
  sectionPreferences,
  expandSection,
  sectionExpanded,
  navigationLabel,
  type NavigationItem,
  type NavigationSection,
} from '@/app/navigation'
import { useSession } from '@/app/session'
import { siteBrand } from '@/app/runtime-config'
import { BrandMark } from '@/components/brand-mark'
import { AccountMenu } from '@/components/account-menu'
import { useQuery } from '@tanstack/react-query'
import { extensionCatalog } from '@/domain/plugin-extensions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
const PREFERENCES = 'xboard-admin:nav-sections:v1'
function storedSections() {
  try {
    return sectionPreferences(JSON.parse(localStorage.getItem(PREFERENCES) ?? 'null'))
  } catch {
    return {}
  }
}
function Menu() {
  const { api } = useSession(),
    sidebar = useSidebar()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const extensions = useQuery({
    queryKey: ['plugin-extension-catalog'],
    queryFn: () => extensionCatalog(api),
  })
  const pluginGroups: NavigationSection[] = []
  for (const entry of extensions.data ?? []) {
    if (!entry.installed || !entry.enabled || entry.kind !== 'crud') continue
    const id = 'plugin:' + entry.code
    let group = pluginGroups.find((g) => g.id === id)
    if (!group) {
      group = { id, label: entry.pluginName, icon: Blocks, items: [] }
      pluginGroups.push(group)
    }
    group.items.push(['/plugin-extensions/' + entry.code + '/' + entry.path, entry.title, Blocks])
  }
  const owner =
    pluginGroups.find((g) => g.items.some(([to]) => to === pathname))?.id ??
    sectionForPath(pathname)
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() =>
    expandSection(storedSections(), owner),
  )
  useEffect(() => {
    setExpanded((previous) => expandSection(previous, owner))
  }, [pathname, owner])
  const iconOnly = sidebar.state === 'collapsed' && !sidebar.isMobile
  const [search, setSearch] = useState('')
  const searchInput = useRef<HTMLInputElement>(null)
  const focusSearch = useRef(false)
  useEffect(() => {
    if (!iconOnly && focusSearch.current) {
      focusSearch.current = false
      searchInput.current?.focus({ preventScroll: true })
    }
  }, [iconOnly])
  const needle = search.trim().toLowerCase()
  const searching = !!needle && !iconOnly
  const overview: NavigationItem = ['/', navigationLabel('/'), LayoutDashboard]
  const matches = [
    ...(overview[1].includes(needle) || overview[0] === needle ? [overview] : []),
    ...[...navigation, ...pluginGroups].flatMap((group) =>
      group.items.filter(([path, label]) =>
        [group.label, path, label, ...(navigationAliases[path] ?? [])].some((text) =>
          text.toLowerCase().includes(needle),
        ),
      ),
    ),
  ]
  function toggle(id: string) {
    setExpanded((previous) => {
      const next = { ...previous, [id]: !sectionExpanded(previous, id) }
      // Persist manual choices only; automatic route expansion does not reset them.
      try {
        const preferences = storedSections()
        localStorage.setItem(PREFERENCES, JSON.stringify({ ...preferences, [id]: next[id] }))
      } catch {
        /* Navigation remains usable when storage is unavailable. */
      }
      return next
    })
  }
  function item([to, label, Icon]: NavigationItem) {
    const active =
      pathname === to || (!pluginGroups.some((g) => g.id === owner) && menuTarget(pathname) === to)
    return (
      <SidebarMenuItem key={to}>
        <SidebarMenuButton className="nav-leaf" asChild isActive={active} tooltip={label}>
          <Link
            to={to}
            aria-label={label}
            aria-current={active ? 'page' : undefined}
            onClick={() => {
              setSearch('')
              sidebar.setOpenMobile(false)
            }}
          >
            <Icon />
            <span>{label}</span>
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    )
  }
  return (
    <>
      <div className="nav-search">
        {iconOnly ? (
          <SidebarMenuButton
            type="button"
            className="nav-leaf"
            aria-label="搜索菜单"
            tooltip="搜索菜单"
            onClick={() => {
              focusSearch.current = true
              sidebar.setOpen(true)
            }}
          >
            <Search />
            <span>搜索菜单</span>
          </SidebarMenuButton>
        ) : (
          <div className="relative">
            <Search
              aria-hidden="true"
              size={15}
              className="pointer-events-none absolute left-2.5 top-2.5 text-muted-foreground"
            />
            <Input
              ref={searchInput}
              type="text"
              role="searchbox"
              aria-label="搜索菜单"
              placeholder="搜索菜单或页面"
              autoComplete="off"
              className="pl-8 pr-9"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && search) {
                  event.preventDefault()
                  event.stopPropagation()
                  setSearch('')
                }
              }}
            />
            {!!search && (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="absolute right-1 top-1 h-7 w-7"
                aria-label="清除菜单搜索"
                onClick={() => {
                  setSearch('')
                  searchInput.current?.focus()
                }}
              >
                <X size={14} />
              </Button>
            )}
          </div>
        )}
      </div>
      <nav aria-label="管理导航">
        {searching ? (
          <SidebarGroup>
            <SidebarMenu>{matches.map(item)}</SidebarMenu>
            {!matches.length && (
              <p role="status" className="px-2 py-4 text-sm text-muted-foreground">
                没有找到匹配的菜单
              </p>
            )}
          </SidebarGroup>
        ) : (
          <>
            <SidebarGroup>
              <SidebarMenu>{item(overview)}</SidebarMenu>
            </SidebarGroup>
            {[...navigation, ...pluginGroups].map((group) => {
              const open = iconOnly || sectionExpanded(expanded, group.id),
                current = owner === group.id,
                menuId = 'nav-' + group.id,
                GroupIcon = group.icon
              return (
                <SidebarGroup key={group.id} className="nav-section" data-current={current}>
                  {!iconOnly && (
                    <SidebarMenuButton
                      type="button"
                      className="nav-section-toggle"
                      isActive={current && !open}
                      aria-label={group.label}
                      aria-expanded={open}
                      aria-controls={menuId}
                      aria-current={current && !open ? 'true' : undefined}
                      data-current={current}
                      onClick={() => toggle(group.id)}
                    >
                      <GroupIcon />
                      <span className="min-w-0 flex-1 truncate">{group.label}</span>
                      <ChevronRight
                        size={14}
                        className={'nav-chevron ' + (open ? 'rotate-90' : '')}
                      />
                    </SidebarMenuButton>
                  )}
                  <SidebarMenu
                    id={menuId}
                    style={{ display: open ? undefined : 'none' }}
                    className={iconOnly ? '' : 'nav-section-items'}
                  >
                    {group.items.map(item)}
                  </SidebarMenu>
                </SidebarGroup>
              )
            })}
          </>
        )}
      </nav>
    </>
  )
}
export function Shell({ children }: { children: ReactNode }) {
  const brand = siteBrand()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const label = navigationLabel(path)
  const [dark, setDark] = useState(() => localStorage.getItem('xboard-admin:theme') === 'dark')
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem('xboard-admin:theme', dark ? 'dark' : 'light')
  }, [dark])
  return (
    <TooltipProvider>
      <SidebarProvider>
        <a href="#main" className="skip-link">
          跳转到主要内容
        </a>
        <Sidebar collapsible="icon">
          <SidebarHeader>
            <div className="brand h-12 px-2">
              <BrandMark />
              <div className="brand-copy">
                <strong>{brand.name}</strong>
                <span>{brand.subtitle}</span>
              </div>
            </div>
          </SidebarHeader>
          <SidebarContent>
            <Menu />
          </SidebarContent>
        </Sidebar>
        <SidebarInset className="min-w-0">
          <header className="topbar">
            <div className="topbar-breadcrumb flex min-w-0 items-center gap-3">
              <SidebarTrigger aria-label="切换导航" />
              <span className="workspace-crumb h-4 w-px bg-border" />
              <span className="workspace-crumb text-sm text-muted-foreground">工作空间</span>
              <span className="workspace-crumb text-muted-foreground">/</span>
              <span className="truncate text-sm font-medium">{label}</span>
            </div>
            <div className="topbar-account flex shrink-0 items-center gap-2">
              <Button
                size="icon"
                variant="ghost"
                aria-label={dark ? '切换浅色模式' : '切换深色模式'}
                onClick={() => setDark(!dark)}
              >
                {dark ? <Sun size={18} /> : <Moon size={18} />}
              </Button>
              <AccountMenu />
            </div>
          </header>
          <main id="main" className="main-content">
            {children}
          </main>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  )
}
