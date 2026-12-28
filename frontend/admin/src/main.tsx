import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  Outlet,
  lazyRouteComponent,
} from '@tanstack/react-router'
import { Toaster } from 'sonner'
import { SessionProvider, useSession } from '@/app/session'
import { Shell } from '@/app/shell'
import { Login } from '@/features/login'
import { Button } from '@/components/ui/button'
import { ErrorBox, Loading } from '@/components/common'
import { ConfirmationHost } from '@/components/confirm-action'
import { AutoRefreshHost } from '@/app/auto-refresh-host'
import './styles/index.css'
import { applyBrand } from '@/app/runtime-config'
const securePath = window.__XBOARD_SECURE_PATH__
const basepath = securePath ? '/' + securePath : '/'
if (securePath) {
  window.XBOARD_ADMIN_CONFIG = {
    ...window.XBOARD_ADMIN_CONFIG,
    apiOrigin: window.location.origin,
    securePath,
    favicon:
      window.XBOARD_ADMIN_CONFIG?.favicon ||
      window.XBOARD_ADMIN_CONFIG?.logo ||
      basepath + '/favicon.svg',
  }
}
applyBrand()
const Dashboard = lazyRouteComponent(() => import('@/features/dashboard'), 'Dashboard')
const Nodes = lazyRouteComponent(() => import('@/features/nodes'), 'Nodes')
const Plans = lazyRouteComponent(() => import('@/features/plans'), 'Plans')
const Machines = lazyRouteComponent(() => import('@/features/machines'), 'Machines')
const Payments = lazyRouteComponent(() => import('@/features/payments'), 'Payments')
const Reconciliation = lazyRouteComponent(
  () => import('@/features/reconciliation'),
  'Reconciliation',
)
const ContentPage = lazyRouteComponent(() => import('@/features/content'), 'ContentPage')
const PagedList = lazyRouteComponent(() => import('@/features/paged-list'), 'PagedList')
const ResourcePage = lazyRouteComponent(() => import('@/features/resource'), 'ResourcePage')
const Settings = lazyRouteComponent(() => import('@/features/settings'), 'Settings')
const SubscriptionTemplates = lazyRouteComponent(
  () => import('@/features/subscription-templates'),
  'SubscriptionTemplates',
)
const MailTemplates = lazyRouteComponent(() => import('@/features/mail-templates'), 'MailTemplates')
const Themes = lazyRouteComponent(() => import('@/features/themes'), 'Themes')
const RevenueStatistics = lazyRouteComponent(
  () => import('@/features/statistics'),
  'RevenueStatistics',
)
const TrafficStatistics = lazyRouteComponent(
  () => import('@/features/statistics'),
  'TrafficStatistics',
)
const TrafficRecords = lazyRouteComponent(
  () => import('@/features/traffic-records'),
  'TrafficRecords',
)
const Audit = lazyRouteComponent(() => import('@/features/audit'), 'Audit')
const SubscribeGuard = lazyRouteComponent(
  () => import('@/features/subscribe-security'),
  'SubscribeGuard',
)
const SubscribeRisk = lazyRouteComponent(
  () => import('@/features/subscribe-security'),
  'SubscribeRisk',
)
const TelegramSuite = lazyRouteComponent(() => import('@/features/telegram-suite'), 'TelegramSuite')
const IpBan = lazyRouteComponent(() => import('@/features/ip-ban'), 'IpBan')
const SystemLogs = lazyRouteComponent(() => import('@/features/system-logs'), 'SystemLogs')
const System = lazyRouteComponent(() => import('@/features/system'), 'System')
const Plugins = lazyRouteComponent(() => import('@/features/plugins'), 'Plugins')
const PluginExtensions = lazyRouteComponent(
  () => import('@/features/plugin-extensions'),
  'PluginExtensions',
)
const PluginExtensionPage = lazyRouteComponent(
  () => import('@/features/plugin-extensions'),
  'PluginExtensionPage',
)
const Tickets = lazyRouteComponent(() => import('@/features/tickets'), 'Tickets')
const Coupons = lazyRouteComponent(() => import('@/features/coupons'), 'Coupons')
const GiftCards = lazyRouteComponent(() => import('@/features/gift-cards'), 'GiftCards')
function Root() {
  const s = useSession()
  if (s.state === 'signed-out') return <Login />
  if (s.state === 'checking') return <Loading fullPage />
  if (s.state === 'error')
    return (
      <main className="mx-auto max-w-xl p-10">
        <ErrorBox error={Error(s.error)} retry={s.retry} />
        <Button variant="outline" className="mt-5" onClick={s.logout}>
          返回登录
        </Button>
      </main>
    )
  return (
    <Shell>
      <Outlet />
    </Shell>
  )
}
const root = createRootRoute({
  component: Root,
  pendingComponent: () => <Loading fullPage />,
  errorComponent: () => (
    <div className="p-10">
      <h1 className="mb-5 text-xl font-semibold">页面加载失败</h1>
      <Button variant="outline" onClick={() => window.location.reload()}>
        重新加载
      </Button>
      <a className="ml-4 text-sm underline" href={basepath}>
        返回仪表盘
      </a>
    </div>
  ),
  notFoundComponent: () => (
    <div className="p-10">
      <h1>页面不存在</h1>
      <a href={basepath}>返回仪表盘</a>
    </div>
  ),
})
const routes = [
  createRoute({ getParentRoute: () => root, path: '/', component: Dashboard }),
  createRoute({ getParentRoute: () => root, path: '/nodes', component: Nodes }),
  createRoute({ getParentRoute: () => root, path: '/plans', component: Plans }),
  createRoute({ getParentRoute: () => root, path: '/machines', component: Machines }),
  createRoute({ getParentRoute: () => root, path: '/payments', component: Payments }),
  createRoute({ getParentRoute: () => root, path: '/reconciliation', component: Reconciliation }),
  createRoute({
    getParentRoute: () => root,
    path: '/notices',
    component: () => <ContentPage kind="notice" />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/knowledge',
    component: () => <ContentPage kind="knowledge" />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/users',
    component: () => <PagedList resource="user" />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/orders',
    validateSearch: (search: Record<string, unknown>) => ({
      user_id:
        Number.isSafeInteger(Number(search.user_id)) && Number(search.user_id) > 0
          ? Number(search.user_id)
          : undefined,
      order_id:
        Number.isSafeInteger(Number(search.order_id)) && Number(search.order_id) > 0
          ? Number(search.order_id)
          : undefined,
    }),
    component: () => <PagedList resource="order" />,
  }),
  createRoute({ getParentRoute: () => root, path: '/settings', component: Settings }),
  createRoute({
    getParentRoute: () => root,
    path: '/subscription-templates',
    component: SubscriptionTemplates,
  }),
  createRoute({ getParentRoute: () => root, path: '/mail-templates', component: MailTemplates }),
  createRoute({ getParentRoute: () => root, path: '/themes', component: Themes }),
  createRoute({
    getParentRoute: () => root,
    path: '/statistics/revenue',
    component: RevenueStatistics,
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/statistics/traffic',
    component: TrafficStatistics,
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/traffic-records',
    component: TrafficRecords,
  }),
  createRoute({ getParentRoute: () => root, path: '/plugins', component: Plugins }),
  createRoute({
    getParentRoute: () => root,
    path: '/plugin-extensions',
    component: PluginExtensions,
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/plugin-extensions/$pluginCode/$',
    component: PluginExtensionPage,
  }),
  createRoute({ getParentRoute: () => root, path: '/tickets', component: Tickets }),
  createRoute({ getParentRoute: () => root, path: '/coupons', component: Coupons }),
  createRoute({ getParentRoute: () => root, path: '/gift-cards', component: GiftCards }),
  ...['routes', 'groups'].map((name) =>
    createRoute({
      getParentRoute: () => root,
      path: `/${name}`,
      component: () => <ResourcePage name={name} />,
    }),
  ),
  createRoute({ getParentRoute: () => root, path: '/subscribe-guard', component: SubscribeGuard }),
  createRoute({ getParentRoute: () => root, path: '/subscribe-risk', component: SubscribeRisk }),
  createRoute({ getParentRoute: () => root, path: '/telegram-suite', component: TelegramSuite }),
  createRoute({ getParentRoute: () => root, path: '/ip-ban', component: IpBan }),
  createRoute({
    getParentRoute: () => root,
    path: '/job-logs',
    component: () => <SystemLogs kind="job" key="job" />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/login-logs',
    component: () => <SystemLogs kind="login" key="login" />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/mail-logs',
    component: () => <SystemLogs kind="mail" key="mail" />,
  }),
  createRoute({ getParentRoute: () => root, path: '/audit', component: Audit }),
  createRoute({ getParentRoute: () => root, path: '/system', component: System }),
]
const router = createRouter({
  basepath,
  routeTree: root.addChildren(routes),
  defaultPreload: 'intent',
  defaultPendingComponent: Loading,
  defaultPendingMs: 150,
  defaultPendingMinMs: 0,
})
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      staleTime: 10000,
    },
    mutations: { retry: false },
  },
})
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <AutoRefreshHost />
      <SessionProvider>
        <RouterProvider router={router} />
        <ConfirmationHost />
        <Toaster richColors closeButton position="top-right" />
      </SessionProvider>
    </QueryClientProvider>
  </React.StrictMode>,
)
