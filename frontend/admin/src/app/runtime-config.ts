import { connection, type Connection } from '@/api/client'

export function configuredConnection(
  runtime: Window['XBOARD_ADMIN_CONFIG'],
  origin: string,
): Connection {
  const config = {
    apiOrigin: runtime?.apiOrigin?.trim() || origin,
    securePath: runtime?.securePath?.trim() || '',
  }
  try {
    return connection(config)
  } catch {
    return config
  }
}
export function configurationError(config: Connection) {
  try {
    connection(config)
    return null
  } catch {
    return '站点连接配置未完成，请联系部署人员检查配置文件。'
  }
}
export function configuredBrand(runtime: Window['XBOARD_ADMIN_CONFIG']) {
  return {
    name: runtime?.name?.trim() || 'XBoard',
    subtitle: runtime?.subtitle?.trim() || '管理控制台',
    logo: runtime?.logo?.trim() || '',
    favicon: runtime?.favicon?.trim() || runtime?.logo?.trim() || '/favicon.svg',
  }
}
export const siteBrand = () => configuredBrand(window.XBOARD_ADMIN_CONFIG)
export function applyBrand() {
  const brand = siteBrand()
  document.title = `${brand.name} · ${brand.subtitle}`
  let icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (!icon) {
    icon = document.createElement('link')
    icon.rel = 'icon'
    document.head.append(icon)
  }
  icon.href = brand.favicon
}
