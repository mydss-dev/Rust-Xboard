import { loadEnv } from 'vite'

export const settingsEnvironment = () => ({
  ...loadEnv('production', process.cwd(), 'XBOARD_'),
  ...process.env,
})

export function runtimeSettings(env, sameOrigin = false) {
  const name = env.XBOARD_ADMIN_NAME?.trim() || 'XBoard'
  const subtitle = env.XBOARD_ADMIN_SUBTITLE?.trim() || '管理控制台'
  const logo = env.XBOARD_ADMIN_LOGO?.trim() || ''
  const favicon = env.XBOARD_ADMIN_FAVICON?.trim() || ''
  for (const value of [logo, favicon]) {
    if (!value || (value.startsWith('/') && !value.startsWith('//'))) continue
    if (!['https:', 'http:'].includes(new URL(value).protocol))
      throw Error('Brand images must use an image path or HTTP(S) URL')
  }
  const config = { securePath: env.XBOARD_ADMIN_PATH?.trim() || '', name, subtitle, logo, favicon }
  return `window.XBOARD_ADMIN_CONFIG = { apiOrigin: ${sameOrigin ? 'window.location.origin' : JSON.stringify(env.XBOARD_API_BASE?.trim() || '')}, ...${JSON.stringify(config)} };\n`
}
