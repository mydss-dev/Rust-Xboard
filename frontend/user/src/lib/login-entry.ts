// Original XBoard links may use a hash route. Only accept the known login
// entry and keep redirects confined to actual local protected pages.
const protectedRoutes = new Set(['/dashboard', '/announcements', '/recharge', '/clients', '/plans', '/node-status', '/orders', '/invite', '/tickets', '/knowledge', '/settings', '/settings/notifications', '/settings/security', '/gift-card'])
export function readLoginEntry(location: Pick<Location, 'search' | 'hash'>) {
  const query = new URLSearchParams(location.search)
  const hash = location.hash.startsWith('#/login?') ? new URLSearchParams(location.hash.slice(8)) : new URLSearchParams()
  const verify = query.get('verify') ?? hash.get('verify')
  const target = '/' + (query.get('redirect') ?? hash.get('redirect') ?? '').replace(/^\//, '')
  return { verify, redirect: protectedRoutes.has(target) ? target : '/dashboard' }
}
export function legacyLoginEntry(location: Pick<Location, 'search' | 'hash'>) {
  if (!location.hash.startsWith('#/login?')) return null
  const params = new URLSearchParams(location.hash.slice(8))
  return params.has('verify') ? '/login?' + params.toString() : null
}
