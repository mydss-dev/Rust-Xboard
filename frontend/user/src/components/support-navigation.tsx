import { Link, useLocation } from 'react-router-dom'
export function SupportNavigation() {
  const { pathname } = useLocation()
  return <nav className='support-navigation' aria-label='支持中心导航'>{[['/support', '联系支持'], ['/tickets', '工单支持'], ['/knowledge', '帮助文档']].map(([url, label]) => <Link key={url} to={url} aria-current={pathname === url ? 'page' : undefined}>{label}</Link>)}</nav>
}
