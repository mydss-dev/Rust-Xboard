// Preserve the existing Pages API and monitor proxy when publishing the new admin.
export default {
  async fetch(request, env) {
    const incoming = new URL(request.url)
    if (
      incoming.pathname !== '/api/v2' &&
      !incoming.pathname.startsWith('/api/v2/') &&
      incoming.pathname !== '/monitor' &&
      !incoming.pathname.startsWith('/monitor/')
    )
      return env.ASSETS.fetch(request)

    const upstream = new URL(env.XBOARD_API_BASE)
    upstream.pathname = incoming.pathname
    upstream.search = incoming.search
    const response = await fetch(new Request(upstream, request), {
      redirect: 'manual',
      cf: { cacheEverything: false, cacheTtl: 0 },
    })
    const headers = new Headers(response.headers)
    headers.set('Cache-Control', 'private, no-store')
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  },
}
