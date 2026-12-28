export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);
    const pathname = incoming.pathname;
    const subscription = env.XBOARD_SUBSCRIPTION_PATH;
    const apiRoute = pathname === '/api/v1' || pathname.startsWith('/api/v1/');
    const machineRoute = pathname === '/api/v2/server' || pathname.startsWith('/api/v2/server/');
    const subscriptionRoute = subscription && (pathname === subscription || pathname.startsWith(subscription + '/'));
    const websocketRoute = pathname === '/ws';
    const imageRoute = /^\/uploads\/ticket\/[a-f0-9]{32}\.(?:png|jpe?g|gif|webp)$/i.test(pathname);
    if (pathname.startsWith('/uploads/ticket/') && !imageRoute) return new Response('Not found', {status:404})
    if (imageRoute && !['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', {status:405});
    if (!apiRoute && !machineRoute && !subscriptionRoute && !websocketRoute && !imageRoute) return env.ASSETS.fetch(request);
    if (!env.XBOARD_API_BASE) return Response.json({ status: 'fail', message: '后端地址尚未配置' }, { status: 503 });
    const upstream = new URL(env.XBOARD_API_BASE);
    upstream.pathname = subscription && pathname === subscription + '/' ? subscription : pathname;
    upstream.search = incoming.search;
    const headers = new Headers(request.headers);
    headers.delete('host');
    // Never forward a client-supplied entry marker. Laravel validates this origin
    // against its configured public subscription URLs before emitting it.
    headers.delete('x-xboard-public-origin');
    if (subscriptionRoute) headers.set('x-xboard-public-origin', incoming.origin);
    headers.set('origin', upstream.origin);
    headers.set('referer', upstream.origin + '/');
    try {
      if (websocketRoute && headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('WebSocket upgrade required', { status: 426 });
      const proxyRequest = new Request(new Request(upstream, request), { headers, redirect: 'manual' });
      if (websocketRoute) return fetch(proxyRequest);
      const response = await fetch(proxyRequest);
      const result = new Response(response.body, response);
      result.headers.set('cache-control', 'private, no-store');
      return result;
    } catch {
      return Response.json({status:'fail', message:'后端暂时无法连接，请稍后重试。'}, {status:502});
    }
  }
};
