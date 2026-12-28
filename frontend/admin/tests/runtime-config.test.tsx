import { afterEach, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { configuredBrand, configuredConnection, configurationError } from '@/app/runtime-config'
import { runtimeSettings } from '../scripts/runtime-settings.mjs'
import { Login } from '@/features/login'

vi.mock('@/app/session', () => ({
  useSession: () => ({
    config: { apiOrigin: 'https://admin.fixture.test', securePath: 'admin-path' },
    connect: vi.fn(),
  }),
}))
afterEach(() => vi.unstubAllGlobals())

it('uses the generated configuration without reading a previously saved browser connection', () => {
  vi.stubGlobal('localStorage', {
    getItem: () => {
      throw Error('Browser must not choose backend')
    },
  })
  expect(
    configuredConnection(
      { apiOrigin: 'https://configured.fixture.test', securePath: 'configured' },
      'https://admin.fixture.test',
    ),
  ).toEqual({ apiOrigin: 'https://configured.fixture.test', securePath: 'configured' })
  expect(
    configuredConnection({ securePath: 'configured' }, 'https://admin.fixture.test').apiOrigin,
  ).toBe('https://admin.fixture.test')
  expect(configurationError({ apiOrigin: 'https://admin.fixture.test', securePath: '' })).toContain(
    '配置',
  )
})
it('renders only account credentials on the production login and uses the configured brand', () => {
  vi.stubGlobal('window', { XBOARD_ADMIN_CONFIG: { name: 'Configured Admin', logo: '/brand.svg' } })
  const client=new QueryClient()
  client.setQueryData(['admin-public-auth-config','https://admin.fixture.test'],{is_admin_captcha:0})
  const html = renderToStaticMarkup(<QueryClientProvider client={client}><Login /></QueryClientProvider>)
  expect(html).toContain('Configured Admin')
  expect(html).toContain('src="/brand.svg"')
  expect(html.match(/<input /g)).toHaveLength(2)
  for (const text of ['后端连接设置', 'api-origin', 'secure-path', 'connection-settings'])
    expect(html).not.toContain(text)
})
it('maps all brand parameters without exposing unrelated environment variables', () => {
  const source = runtimeSettings(
    {
      XBOARD_API_BASE: 'https://backend.fixture.test',
      XBOARD_ADMIN_PATH: 'admin-path',
      XBOARD_ADMIN_NAME: 'Cloud <Admin>',
      XBOARD_ADMIN_LOGO: '/logo.svg',
      XBOARD_ADMIN_FAVICON: '/icon.png',
      XBOARD_ADMIN_SUBTITLE: 'Operations',
      PRIVATE_TEST_TOKEN: 'never-publish',
    },
    true,
  )
  expect(source).toContain('window.location.origin')
  expect(source).toContain('Cloud <Admin>')
  expect(source).not.toContain('never-publish')
  expect(configuredBrand({ name: 'Custom', logo: '/logo.svg' })).toEqual({
    name: 'Custom',
    subtitle: '管理控制台',
    logo: '/logo.svg',
    favicon: '/logo.svg',
  })
})
it('rejects active-script image URLs when generating settings', () => {
  expect(() => runtimeSettings({ XBOARD_ADMIN_LOGO: 'javascript:alert(1)' })).toThrow(
    'Brand images',
  )
})
