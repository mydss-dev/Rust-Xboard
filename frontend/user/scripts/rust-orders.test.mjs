import fs from 'node:fs'
import ts from 'typescript'
import test from 'node:test'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../src/lib/api/services/orders.ts', import.meta.url), 'utf8')
const code = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText
function orders(post) {
  const exports = {}
  new Function('exports', 'require', code)(exports, name => ({
    '@/lib/api/client': { apiClient: { post } },
    '@/lib/config': { appConfig: { enableMock: false } },
    '@/lib/api/mock': {},
  }[name]))
  return exports
}

test('topups send integer cents and have no plan', async () => {
  const writes = []
  const { createRecharge, orderName } = orders(async (...args) => {
    writes.push(args)
    return { data: { data: 'xb-trade' } }
  })
  for (const value of [99, 1000001, 100.5, NaN]) await assert.rejects(createRecharge(value))
  assert.equal(await createRecharge(1234), 'xb-trade')
  assert.deepEqual(writes, [['/api/v1/user/order/topup', { amount_cents: 1234 }]])
  assert.equal(orderName({period: 'topup'}), '余额充值')
  assert.equal(orderName({plan: {name: 'Plan'}}), 'Plan')
})

test('native checkout separates completed payments, QR data and redirects', async () => {
  const { checkoutOrder, parseCheckout } = orders(async (path, body) => {
    assert.equal(path, '/api/v1/user/order/checkout')
    assert.deepEqual(body, {trade_no: 'free'})
    return {data: {type: -1, data: true}}
  })
  assert.deepEqual(await checkoutOrder({trade_no: 'free'}), {kind:'paid'})
  assert.deepEqual(parseCheckout({type:0, data:'qr'}), {kind:'qr', value:'qr'})
  const url = 'https://pay.example.org/order'
  assert.deepEqual(parseCheckout({type:1, data:url}), {kind:'redirect', url})
  for (const data of ['javascript:alert(1)', 'https://user@pay.example.org/', false, null])
    assert.throws(() => parseCheckout({type:1, data}))
})
