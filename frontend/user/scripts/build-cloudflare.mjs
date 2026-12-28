import { execFileSync } from 'node:child_process'
import { copyFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const subscription = process.env.XBOARD_SUBSCRIPTION_PATH
if (!subscription || !/^\/[\w-]+$/.test(subscription)) throw new Error('Set a valid XBOARD_SUBSCRIPTION_PATH in Cloudflare Pages')
const origin = new URL(process.env.XBOARD_API_BASE || '')
if (origin.protocol !== 'https:' || origin.username || origin.password) throw new Error('XBOARD_API_BASE must be an HTTPS origin without credentials')

// Only publish the public background URL, never the full Pages configuration.
const background = JSON.parse(process.env.XBOARD_FRONTEND_CONFIG || '{}').settings?.background_url
const env = {
  ...process.env,
  VITE_AUTH_BACKGROUND: typeof background === 'string' && background.startsWith('https://') ? background : '',
  VITE_APP_NAME: process.env.VITE_APP_NAME || 'Litchi',
  VITE_API_BASE_URL: '/',
  VITE_ENABLE_MOCK: 'false',
}
execFileSync(process.execPath, [path.join(root, 'node_modules/typescript/bin/tsc'), '-b'], { cwd: root, env, stdio: 'inherit' })
execFileSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build'], { cwd: root, env, stdio: 'inherit' })

for (const file of ['_worker.js', '_headers', '_redirects']) {
  copyFileSync(path.join(root, 'cloudflare', file), path.join(root, 'dist', file))
}
const paths = ['/api/v1', '/api/v2/server', '/uploads/ticket', subscription]
writeFileSync(path.join(root, 'dist/_routes.json'), JSON.stringify({ version: 1, include: [...paths.flatMap(route => [route, route + '/*']), '/ws'], exclude: [] }))
console.log('Built production frontend and preserved API, subscription and WebSocket routes.')
