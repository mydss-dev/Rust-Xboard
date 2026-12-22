import { Suspense } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { BrandLogo } from '@/components/brand-logo'
import { RouteChunkErrorBoundary } from '@/components/route-chunk-error-boundary'
import { ThemeToggle } from '@/components/theme-toggle'
export function AuthLayout() {
  const location=useLocation()
  return <div className='ios-auth'><header className='ios-auth-header'><BrandLogo/><ThemeToggle/></header><main className='ios-auth-main'><div className='ios-auth-card'><RouteChunkErrorBoundary resetKey={location.pathname+location.search}><Suspense fallback={<div className='ios-page-loading' role='status'>页面加载中…</div>}><Outlet/></Suspense></RouteChunkErrorBoundary></div></main></div>
}
