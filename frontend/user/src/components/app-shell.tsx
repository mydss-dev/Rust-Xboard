import { Suspense,type CSSProperties } from 'react'
import { Outlet,useLocation } from 'react-router-dom'
import { LoginNotice } from '@/components/login-notice'
import { AppSidebar } from '@/components/app-sidebar'
import { MobileTabBar } from '@/components/mobile-tab-bar'
import { RouteChunkErrorBoundary } from '@/components/route-chunk-error-boundary'
import { SiteHeader } from '@/components/site-header'
import { SidebarInset,SidebarProvider } from '@/components/ui/sidebar'
import { AppNavigationProvider } from '@/features/navigation/navigation-context'
import { isRootPage } from '@/lib/app-navigation'
function Shell(){
 const location=useLocation()
 return <SidebarProvider className={'ios-shell '+(isRootPage(location.pathname)?'is-root-page':'is-task-page')+(location.pathname==='/dashboard'?' is-dashboard':'')} style={{'--sidebar-width':'248px','--header-height':'64px'} as CSSProperties}>
  <AppSidebar/>
  <SidebarInset className='ios-main'><SiteHeader/><main id='main-content' className='ios-content @container/main'><RouteChunkErrorBoundary resetKey={location.pathname+location.search}><Suspense fallback={<div className='ios-page-loading' role='status'>页面加载中…</div>}><Outlet/></Suspense></RouteChunkErrorBoundary></main></SidebarInset><MobileTabBar/>
 </SidebarProvider>
}
export function AppShell(){return <AppNavigationProvider><Shell/><LoginNotice/></AppNavigationProvider>}
