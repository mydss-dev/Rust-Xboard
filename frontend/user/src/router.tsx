import { RechargePage } from '@/pages/recharge-page'
import { SupportPage } from '@/pages/support-page'
import { lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/app-shell';
import { AuthLayout } from '@/components/auth-layout';
import { useAuth } from '@/features/auth/auth-context';

import { AnnouncementsPage } from "@/pages/announcements-page";
import { NotificationsPage } from "@/pages/notifications-page";
import { AccountSecurityPage } from "@/pages/account-security-page";
import { GiftCardPage } from "@/pages/gift-card-page";
import { ClientsPage } from "@/pages/clients-page";
import { DashboardPage } from "@/pages/dashboard-page";
import { InvitePage } from "@/pages/invite-page";
import { KnowledgePage } from "@/pages/knowledge-page";
const LoginPage = lazy(() => import('@/pages/login-page').then((module) => ({ default: module.LoginPage })));
import { NodeStatusPage } from "@/pages/node-status-page";
import { OrdersPage } from "@/pages/orders-page";
const ForgotPasswordPage = lazy(() => import('@/pages/forgot-password-page').then((module) => ({ default: module.ForgotPasswordPage })));
const RegisterPage = lazy(() => import('@/pages/register-page').then((module) => ({ default: module.RegisterPage })));
import { PlansPage } from "@/pages/plans-page";
import { SettingsPage } from "@/pages/settings-page";
import { TicketsPage } from "@/pages/tickets-page";

function ProtectedLayout() {
  const { token, hydrated } = useAuth();
  if (!hydrated) {
    return <div className='flex min-h-screen items-center justify-center text-sm text-muted-foreground'>正在初始化用户中心…</div>;
  }
  if (!token) {
    return <Navigate to='/login' replace />;
  }
  return <AppShell />;
}

export function AppRouter() {
  const { token } = useAuth();

  return (
    <Routes>
      <Route element={<AuthLayout />}>
        <Route path='/login' element={<LoginPage />} />
        <Route path='/forgot-password' element={<ForgotPasswordPage />} />
        <Route path='/register' element={<RegisterPage />} />
      </Route>
      <Route element={<ProtectedLayout />}>
        <Route path='/announcements' element={<AnnouncementsPage />} />
        <Route path='/recharge' element={<RechargePage />} />
        <Route path='/usage' element={<Navigate to='/dashboard' replace />} />
        <Route path='/dashboard' element={<DashboardPage />} />
        <Route path='/clients' element={<ClientsPage />} />
        <Route path='/plans' element={<PlansPage />} />
        <Route path='/node-status' element={<NodeStatusPage />} />
        <Route path='/orders' element={<OrdersPage />} />
        <Route path='/invite' element={<InvitePage />} />
        <Route path='/support' element={<SupportPage />} />
        <Route path='/tickets' element={<TicketsPage />} />
        <Route path='/knowledge' element={<KnowledgePage />} />
        <Route path='/settings/notifications' element={<NotificationsPage/>}/>
        <Route path='/settings/security' element={<AccountSecurityPage/>}/>
        <Route path='/gift-card' element={<GiftCardPage/>}/>
        <Route path='/settings' element={<SettingsPage />} />
      </Route>
      <Route path='*' element={<Navigate to={token ? '/dashboard' : '/login'} replace />} />
    </Routes>
  );
}
