import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { runInNewContext } from 'node:vm'
import proxy from '../scripts/pages-proxy.mjs'
import { packagePages, assertProductionFiles } from '../scripts/build-pages.mjs'

afterEach(() => vi.unstubAllGlobals())

describe('Pages production packaging', () => {
  it('rejects development files accidentally copied into the published directory', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'xboard-pages-'))
    try {
      await mkdir(join(directory, 'tests'))
      await writeFile(join(directory, 'tests', 'smoke.js'), 'fixture')
      await expect(assertProductionFiles(directory)).rejects.toThrow(
        'Development file must not be published',
      )
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
  it('retains same-origin API/monitor routes and keeps unrelated bindings out of public settings', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'xboard-pages-'))
    try {
      await writeFile(
        join(directory, 'index.html'),
        '<head><title>Default</title></head><script src="/settings.js"></script><main>admin</main>',
      )
      await packagePages(directory, {
        XBOARD_API_BASE: 'https://backend.fixture.test/',
        XBOARD_ADMIN_PATH: 'admin-test',
        XBOARD_ADMIN_NAME: 'Fixture Admin',
        XBOARD_ADMIN_LOGO: 'https://logo.fixture.test/admin.svg',
        XBOARD_ADMIN_FAVICON: '/brand.ico',
        CF_PAGES_COMMIT_SHA: 'fixture-commit',
        PRIVATE_TEST_BINDING: 'must-not-be-published',
      })
      const settings = await readFile(join(directory, 'settings.js'), 'utf8')
      expect(settings).toContain('apiOrigin: window.location.origin')
      expect(settings).not.toContain('must-not-be-published')
      const html = await readFile(join(directory, 'index.html'), 'utf8')
      const configFile = html.match(/src="\/(settings\.[a-f0-9]{12}\.js)"/)?.[1]
      expect(configFile).toBeTruthy()
      expect(html).not.toContain('src="/settings.js"')
      expect(html).toContain('data-cfasync="false"')
      const context = {
        window: {
          location: { origin: 'https://admin.fixture.test' },
          settings: { secure_path: 'legacy-path' },
        },
      }
      runInNewContext(await readFile(join(directory, configFile!), 'utf8'), context)
      expect(context.window).toMatchObject({
        XBOARD_ADMIN_CONFIG: {
          apiOrigin: 'https://admin.fixture.test',
          securePath: 'admin-test',
          name: 'Fixture Admin',
          logo: 'https://logo.fixture.test/admin.svg',
          favicon: '/brand.ico',
        },
      })
      expect(html).toContain('<title>Fixture Admin · 管理控制台</title>')
      expect(JSON.parse(await readFile(join(directory, '_routes.json'), 'utf8')).include).toEqual([
        '/api/v1/guest/comm/config',
        '/api/v2',
        '/api/v2/*',
        '/monitor',
        '/monitor/*',
        '/uploads/ticket/*',
      ])
      expect(await readFile(join(directory, '_worker.js'), 'utf8')).toContain(
        "incoming.pathname !== '/api/v2'",
      )
      expect(JSON.parse(await readFile(join(directory, 'build-info.json'), 'utf8'))).toEqual({
        commit: 'fixture-commit',
      })
      expect(await readFile(join(directory, 'assets/404.html'), 'utf8')).toContain(
        'Asset not found',
      )
      await expect(readFile(join(directory, '404.html'))).rejects.toMatchObject({ code: 'ENOENT' })
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('rejects missing admin settings before touching the build', async () => {
    await expect(
      packagePages('not-a-build', { XBOARD_API_BASE: 'https://backend.fixture.test/' }),
    ).rejects.toThrow('Invalid Pages admin connection settings')
  })

  it('rejects credential-bearing upstream configuration', async () => {
    await expect(
      packagePages('not-a-build', {
        XBOARD_ADMIN_PATH: 'admin-test',
        XBOARD_API_BASE: 'https://user:password@backend.fixture.test/',
      }),
    ).rejects.toThrow('HTTPS origin')
  })

  it('rejects an index without a connection script before publishing incomplete settings', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'xboard-pages-'))
    try {
      await writeFile(join(directory, 'index.html'), '<main>missing connection</main>')
      await expect(
        packagePages(directory, {
          XBOARD_API_BASE: 'https://backend.fixture.test/',
          XBOARD_ADMIN_PATH: 'admin-test',
        }),
      ).rejects.toThrow('Expected one admin connection script')
      await expect(readFile(join(directory, 'settings.js'))).rejects.toMatchObject({
        code: 'ENOENT',
      })
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})

describe('existing Pages proxy behavior', () => {
  it('preserves API write payload, authentication, query and backend error without SPA fallback', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response('{"message":"invalid"}', {
          status: 422,
          headers: { 'Content-Type': 'application/json', 'X-Backend': 'fixture' },
        }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const assets = vi.fn()
    const result = await proxy.fetch(
      new Request('https://admin.fixture.test/api/v2/admin-test/user/update?check=1', {
        method: 'POST',
        headers: { Authorization: 'Bearer fixture-only', 'Content-Type': 'application/json' },
        body: '{"id":7,"enabled":false}',
      }),
      { XBOARD_API_BASE: 'https://backend.fixture.test/', ASSETS: { fetch: assets } },
    )
    const upstream = fetchMock.mock.calls[0][0] as Request
    expect(upstream.url).toBe('https://backend.fixture.test/api/v2/admin-test/user/update?check=1')
    expect(upstream.method).toBe('POST')
    expect(upstream.headers.get('Authorization')).toBe('Bearer fixture-only')
    expect(await upstream.text()).toBe('{"id":7,"enabled":false}')
    expect(result.status).toBe(422)
    expect(await result.json()).toEqual({ message: 'invalid' })
    expect(result.headers.get('Cache-Control')).toBe('private, no-store')
    expect(result.headers.get('X-Backend')).toBe('fixture')
    expect(assets).not.toHaveBeenCalled()
  })

  it('preserves monitor routing and redirect status', async () => {
    const fetchMock = vi.fn(
      async () => new Response(null, { status: 302, headers: { Location: '/monitor/login' } }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const result = await proxy.fetch(
      new Request('https://admin.fixture.test/monitor/jobs?limit=5'),
      {
        XBOARD_API_BASE: 'https://backend.fixture.test/',
      },
    )
    expect((fetchMock.mock.calls[0][0] as Request).url).toBe(
      'https://backend.fixture.test/monitor/jobs?limit=5',
    )
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      redirect: 'manual',
      cf: { cacheEverything: false, cacheTtl: 0 },
    })
    expect(result.status).toBe(302)
    expect(result.headers.get('Location')).toBe('/monitor/login')
  })

  it('leaves frontend and user subscription paths to static assets', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const assets = vi.fn(async () => new Response('static'))
    for (const path of ['/orders', '/api/v1/client/subscribe', '/monitoring', '/api/v20/example']) {
      await proxy.fetch(new Request('https://admin.fixture.test' + path), {
        ASSETS: { fetch: assets },
      })
    }
    expect(fetchMock).not.toHaveBeenCalled()
    expect(assets).toHaveBeenCalledTimes(4)
  })
})

it('proxies only valid read-only ticket image routes and preserves the content type', async () => {
  const path = '/uploads/ticket/' + 'a'.repeat(32) + '.jpg'
  const fetchMock = vi.fn(async (_: Request) => new Response('image', {headers:{'Content-Type':'image/jpeg'}}))
  vi.stubGlobal('fetch', fetchMock)
  const assets = vi.fn()
  const env = {XBOARD_API_BASE: 'https://backend.fixture.test/', ASSETS:{fetch:assets}}
  const response = await proxy.fetch(new Request('https://admin.fixture.test'+path), env)
  expect(fetchMock.mock.calls[0][0].url).toBe('https://backend.fixture.test'+path)
  expect(response.headers.get('Content-Type')).toBe('image/jpeg')
  expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  expect((await proxy.fetch(new Request('https://admin.fixture.test'+path,{method:'POST'}),env)).status).toBe(405)
  expect((await proxy.fetch(new Request('https://admin.fixture.test/uploads/ticket/fake.svg'),env)).status).toBe(404)
  expect(assets).not.toHaveBeenCalled()
  expect(fetchMock).toHaveBeenCalledTimes(1)
})


it('proxies only the public admin auth config read required before login', async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({data:{is_admin_captcha:0}})))
  vi.stubGlobal('fetch', fetchMock)
  const assets = vi.fn(async () => new Response('SPA HTML'))
  const env = { XBOARD_API_BASE: 'https://backend.fixture.test/', ASSETS: { fetch: assets } }
  const route = 'https://admin.fixture.test/api/v1/guest/comm/config'
  const result = await proxy.fetch(new Request(route), env)
  expect((fetchMock.mock.calls[0][0] as Request).url).toBe('https://backend.fixture.test/api/v1/guest/comm/config')
  expect(await result.json()).toEqual({data:{is_admin_captcha:0}})
  expect(result.headers.get('Cache-Control')).toBe('private, no-store')
  expect((await proxy.fetch(new Request(route,{method:'POST'}),env)).status).toBe(405)
  await proxy.fetch(new Request('https://admin.fixture.test/api/v1/user/info'),env)
  expect(assets).toHaveBeenCalledTimes(1)
  expect(fetchMock).toHaveBeenCalledTimes(1)
})
