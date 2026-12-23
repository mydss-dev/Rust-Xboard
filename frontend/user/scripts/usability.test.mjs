import fs from 'node:fs'
import ts from 'typescript'
import test from 'node:test'
import assert from 'node:assert/strict'
process.env.TZ = 'Asia/Shanghai'
async function load(file) {
  const source = fs.readFileSync(new URL('../src/lib/' + file + '.ts', import.meta.url), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
  return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
}
const { accountUsage, trafficWindow } = await load('traffic')
const log = (date, upload, download) => ({ record_at: new Date(date).getTime() / 1000, upload, download, total: upload + download, server_rate: 1 })
test('quota uses upload plus download and clamps exhausted quota', () => {
  assert.deepEqual(accountUsage({ transfer_enable: 100, u: 20, d: 30 }), { total: 100, used: 50, remaining: 50, rate: 50 })
  assert.deepEqual(accountUsage({ transfer_enable: 100, u: 80, d: 40 }), { total: 100, used: 120, remaining: 0, rate: 100 })
  assert.equal(accountUsage({ d: '50', u: '10' }, { transfer_enable: 100 }).used, 60)
})
test('calendar window excludes old and future records rather than taking last N entries', () => {
  const days = trafficWindow([log('2026-10-01T12:00:00+08:00', 1, 2), log('2026-11-30T12:00:00+08:00', 3, 4), log('2026-12-01T12:00:00+08:00', 9, 9)], 7, new Date('2026-11-30T15:00:00+08:00'))
  assert.equal(days.length, 7); assert.equal(days[0].date, '2026-11-24'); assert.equal(days[6].total, 7)
  assert.equal(days.filter(day => day.total != null).length, 1)
})
test('missing report is distinct from a measured zero and local midnight is respected', () => {
  const days = trafficWindow([log('2026-11-23T16:30:00Z', 0, 0), log('2026-11-30T00:30:00+08:00', 1, 2), log('2026-11-30T01:00:00+08:00', 2, 3)], 7, new Date('2026-11-30T15:00:00+08:00'))
  assert.equal(days[0].total, 0); assert.equal(days[1].total, null); assert.equal(days[6].total, 8)
})
const { clientGuideHref, clientGuides } = await load('client-guides')
test('tutorial links only target a real local guide', () => {
  assert.equal(new Set(clientGuides.map(guide => guide.id)).size, clientGuides.length)
  assert.equal(clientGuideHref('v2rayn'), '/knowledge#v2rayn')
  assert.equal(clientGuideHref('quantumult-x'), null)
})
const { clashClientDownloadUrl } = await load('client-downloads')
const { couponDiscount, orderDiscountBreakdown } = await load('coupon-discount')
test('coupon previews use cents, round percentage discounts and never exceed the order amount', () => {
  assert.equal(couponDiscount({ type: 1, value: 500 }, 2580), 500)
  assert.equal(couponDiscount({ type: 2, value: 15 }, 2580), 387)
  assert.equal(couponDiscount({ type: 2, value: 15 }, 1281), 192)
  assert.equal(couponDiscount({ type: 1, value: 5000 }, 2580), 2580)
  assert.equal(couponDiscount({ type: 2, value: 0 }, 0), 0)
})
test('invalid coupon responses cannot produce a misleading order preview', () => {
  for (const coupon of [{ type: 3, value: 20 }, { type: 1, value: -1 }, { type: 2, value: NaN }, { type: 1, value: 0.5 }]) assert.throws(() => couponDiscount(coupon, 2580))
  assert.throws(() => couponDiscount({ type: 2, value: 15 }, -100))
})
test('order previews include VIP and coupon discounts using the backend rounding and cap', () => {
  assert.deepEqual(orderDiscountBreakdown(10000, 0, 10), { coupon: 0, member: 1000, total: 1000, payable: 9000 })
  assert.deepEqual(orderDiscountBreakdown(10000, 2500, 10), { coupon: 2500, member: 1000, total: 3500, payable: 6500 })
  assert.deepEqual(orderDiscountBreakdown(10001, 0, 15), { coupon: 0, member: 1500, total: 1500, payable: 8501 })
  assert.deepEqual(orderDiscountBreakdown(10000, 8000, 50), { coupon: 8000, member: 2000, total: 10000, payable: 0 })
  assert.deepEqual(orderDiscountBreakdown(0, 0, 10), { coupon: 0, member: 0, total: 0, payable: 0 })
  assert.throws(() => orderDiscountBreakdown(10000, 0, 2.5))
})
test('unconfigured and legacy core downloads use official GUI guidance', () => {
  for (const value of [undefined, '', 'javascript:alert(1)', 'https://github.com/MetaCubeX/mihomo/releases/download/v1/core.zip']) {
    assert.equal(clashClientDownloadUrl(value, 'windows'), 'https://wiki.metacubex.one/startup/client/client/#windows')
  }
  assert.equal(clashClientDownloadUrl('https://example.com/installer.dmg', 'macos'), 'https://example.com/installer.dmg')
})
