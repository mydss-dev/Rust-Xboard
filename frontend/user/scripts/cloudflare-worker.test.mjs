import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../cloudflare/_worker.js'

function environment() {
  return {
    XBOARD_API_BASE: 'https://backend.example',
    XBOARD_SUBSCRIPTION_PATH: '/subscription-test',
    ASSETS: { fetch: async request => new Response('asset:' + new URL(request.url).pathname) },
  }
}

test('same-origin API proxy preserves authorization, query, method, body and manual redirects', async t => {
  let received
  t.mock.method(globalThis, 'fetch', async request => {
    received = { url: request.url, method: request.method, body: await request.text(), authorization: request.headers.get('authorization'), redirect: request.redirect }
    return Response.json({ ok: true })
  })
  const result = await worker.fetch(new Request('https://frontend.example/api/v1/order?example=1', { method: 'POST', headers: { Authorization: 'test-only-opaque-value' }, body: '{"test":true}' }), environment())
  assert.deepEqual(received, { url: 'https://backend.example/api/v1/order?example=1', method: 'POST', body: '{"test":true}', authorization: 'test-only-opaque-value', redirect: 'manual' })
  assert.equal(result.headers.get('cache-control'), 'private, no-store')
  assert.deepEqual(await result.json(), { ok: true })
})

test('configured subscription and machine routes retain their path boundaries', async t => {
  const forwarded = []
  t.mock.method(globalThis, 'fetch', async request => { forwarded.push(new URL(request.url).pathname); return new Response('proxy') })
  for (const route of ['/subscription-test', '/subscription-test/', '/subscription-test/child', '/api/v2/server', '/api/v2/server/node']) await worker.fetch(new Request('https://frontend.example' + route), environment())
  assert.deepEqual(forwarded, ['/subscription-test', '/subscription-test', '/subscription-test/child', '/api/v2/server', '/api/v2/server/node'])
  for (const route of ['/dashboard', '/subscription-test-other', '/api/v1-other', '/api/v2/server-other']) assert.equal(await (await worker.fetch(new Request('https://frontend.example' + route), environment())).text(), 'asset:' + route)
})

test('WebSocket upgrades pass through unchanged and ordinary ws requests are rejected', async t => {
  let calls = 0
  const upgraded = { websocket: 'test-upgrade' }
  t.mock.method(globalThis, 'fetch', async request => { calls++; assert.equal(request.headers.get('upgrade'), 'websocket'); return upgraded })
  assert.equal((await worker.fetch(new Request('https://frontend.example/ws'), environment())).status, 426)
  assert.equal(calls, 0)
  assert.equal(await worker.fetch(new Request('https://frontend.example/ws', { headers: { Upgrade: 'websocket' } }), environment()), upgraded)
  assert.equal(calls, 1)
})

test('missing backend configuration and failed upstream return explicit service errors', async t => {
  const missing = environment()
  delete missing.XBOARD_API_BASE
  assert.equal((await worker.fetch(new Request('https://frontend.example/api/v1/config'), missing)).status, 503)
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('unreachable') })
  assert.equal((await worker.fetch(new Request('https://frontend.example/api/v1/config'), environment())).status, 502)
})

test('subscription proxy stamps the actual public origin for each entry and overwrites spoofed markers', async t => {
  const received = []
  t.mock.method(globalThis, 'fetch', async request => {
    received.push({ origin: request.headers.get('x-xboard-public-origin'), url: request.url })
    return new Response('subscription')
  })
  for (const label of ['a', 'b', 'c', 'd']) {
    await worker.fetch(new Request(`https://${label}.example/subscription-test/token?flag=surge`, {
      headers: { 'X-Xboard-Public-Origin': 'https://attacker.example' },
    }), environment())
  }
  assert.deepEqual(received, ['a', 'b', 'c', 'd'].map(label => ({
    origin: `https://${label}.example`,
    url: 'https://backend.example/subscription-test/token?flag=surge',
  })))
})

test('ordinary API and machine requests cannot inject a public subscription marker', async t => {
  t.mock.method(globalThis, 'fetch', async request => {
    assert.equal(request.headers.has('x-xboard-public-origin'), false)
    return new Response('ok')
  })
  for (const route of ['/api/v1/user/info', '/api/v2/server/machine/nodes']) {
    await worker.fetch(new Request('https://frontend.example' + route, {
      headers: { 'X-Xboard-Public-Origin': 'https://attacker.example' },
    }), environment())
  }
})

test('ticket image delivery keeps valid image paths on backend and rejects invalid or write requests', async t => {
  const path = '/uploads/ticket/' + 'a'.repeat(32) + '.jpg'
  const fetch = t.mock.method(globalThis,'fetch',async request=>{
    assert.equal(new URL(request.url).pathname,path)
    return new Response('image',{headers:{'content-type':'image/jpeg'}})
  })
  const response=await worker.fetch(new Request('https://frontend.example'+path),environment())
  assert.equal(response.headers.get('content-type'),'image/jpeg')
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.equal((await worker.fetch(new Request('https://frontend.example'+path,{method:'POST'}),environment())).status,405)
  assert.equal((await worker.fetch(new Request('https://frontend.example/uploads/ticket/invalid.svg'),environment())).status,404)
  assert.equal(fetch.mock.callCount(),1)
})
