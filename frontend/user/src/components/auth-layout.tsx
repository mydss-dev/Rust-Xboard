import { Suspense } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { BrandLogo } from '@/components/brand-logo'
import { RouteChunkErrorBoundary } from '@/components/route-chunk-error-boundary'
import { ThemeToggle } from '@/components/theme-toggle'
export function AuthLayout() {
  const location = useLocation()
  const background = import.meta.env.VITE_AUTH_BACKGROUND
  return (
    <div className='ios-auth'>
      {background && (
        <img
          className='ios-auth-background'
          src={background}
          referrerPolicy='no-referrer'
          alt=''
          onError={event => { event.currentTarget.hidden = true }}
        />
      )}
      <header className='ios-auth-header'><BrandLogo/><ThemeToggle/></header>
      <main className='ios-auth-main'>
        <div className='ios-auth-card'>
          <RouteChunkErrorBoundary resetKey={location.pathname + location.search}>
            <Suspense fallback={<div className='ios-page-loading' role='status'>页面加载中…</div>}>
              <Outlet/>
            </Suspense>
          </RouteChunkErrorBoundary>
        </div>
      </main>
    </div>
  )
}
