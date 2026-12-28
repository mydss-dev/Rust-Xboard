import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { runtimeSettings, settingsEnvironment } from './runtime-settings.mjs'

export async function assertProductionFiles(directory, prefix = '') {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = prefix + entry.name
    if (
      /^(tests|scripts|docs|node_modules)(\/|$)|(^|\/)(fixtures|__mocks__)(\/|$)|\.(test|spec)\.[^.]+$|\.map$/.test(
        path,
      )
    )
      throw Error(`Development file must not be published: ${path}`)
    if (entry.isDirectory()) await assertProductionFiles(join(directory, entry.name), path + '/')
  }
}

export async function packagePages(directory = 'dist', env = settingsEnvironment()) {
  if (!/^[\w-]+$/.test(env.XBOARD_ADMIN_PATH ?? ''))
    throw Error('Invalid Pages admin connection settings')
  const origin = new URL(env.XBOARD_API_BASE ?? '')
  if (
    origin.protocol !== 'https:' ||
    origin.username ||
    origin.password ||
    origin.search ||
    origin.hash ||
    origin.pathname !== '/'
  )
    throw Error('Pages API must use an HTTPS origin')

  const html = await readFile(join(directory, 'index.html'), 'utf8')
  await assertProductionFiles(directory)
  const configTag = /<script\b[^>]*\bsrc=["']\/settings\.js["'][^>]*>\s*<\/script>/g
  if (html.match(configTag)?.length !== 1) throw Error('Expected one admin connection script')
  const settingsSource = runtimeSettings(env, true)
  const settingsFile = `settings.${createHash('sha256').update(settingsSource).digest('hex').slice(0, 12)}.js`
  const proxy = await readFile(new URL('./pages-proxy.mjs', import.meta.url), 'utf8')
  await writeFile(join(directory, 'settings.js'), settingsSource)
  await writeFile(join(directory, settingsFile), settingsSource)
  const escape = (s) =>
    s
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
  const title = `${env.XBOARD_ADMIN_NAME?.trim() || 'XBoard'} · ${env.XBOARD_ADMIN_SUBTITLE?.trim() || '管理控制台'}`
  const favicon =
    env.XBOARD_ADMIN_FAVICON?.trim() || env.XBOARD_ADMIN_LOGO?.trim() || '/favicon.svg'
  await writeFile(
    join(directory, 'index.html'),
    html
      .replace(configTag, `<script data-cfasync="false" src="/${settingsFile}"></script>`)
      .replace(/<title>[^<]*<\/title>/, `<title>${escape(title)}</title>`)
      .replace('</head>', `<link rel="icon" href="${escape(favicon)}" /></head>`),
  )
  await writeFile(join(directory, '_worker.js'), proxy)
  await writeFile(
    join(directory, '_routes.json'),
    JSON.stringify({
      version: 1,
      include: ['/api/v1/guest/comm/config', '/api/v2', '/api/v2/*', '/monitor', '/monitor/*', '/uploads/ticket/*'],
      exclude: [],
    }),
  )
  await writeFile(
    join(directory, '_headers'),
    ['/settings.js', `/${settingsFile}`, '/index.html', '/loading.css', '/build-info.json']
      .map((path) => `${path}\n  Cache-Control: no-cache\n`)
      .join(''),
  )
  await mkdir(join(directory, 'assets'), { recursive: true })
  await writeFile(
    join(directory, 'assets', '404.html'),
    '<!doctype html><html lang="en"><title>Not found</title><body>Asset not found</body></html>\n',
  )
  await writeFile(
    join(directory, 'build-info.json'),
    JSON.stringify({ commit: env.CF_PAGES_COMMIT_SHA || 'local' }) + '\n',
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await packagePages()
