import fs from 'node:fs';import ts from 'typescript';import test from 'node:test';import assert from 'node:assert/strict';
const code=ts.transpileModule(fs.readFileSync(new URL('../src/lib/subscription-lifecycle.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {subscriptionLifecycle:life,canResetTraffic}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const now=Date.UTC(2026,10,30,4),future=now/1000+10*86400;
test('reset_day means days remaining and never a calendar day of the month',()=>{const s=life({plan:'Plan',subscribe_url:'',expired_at:future,next_reset_at:null,reset_day:12},null,now);assert.equal(s.resetLabel,'约 12 天后重置');assert.equal(s.resetAt,null);assert.equal(s.resetDetail,'具体时间暂未提供')});
test('only null expiry is perpetual; zero expiry is expired',()=>{assert.equal(life({plan:'Plan',subscribe_url:'',expired_at:null,reset_day:null},null,now).expiryLabel,'长期有效');assert.equal(life({plan:'Plan',subscribe_url:'',expired_at:0},null,now).expiryLabel,'已到期');assert.equal(life({plan:'Plan',subscribe_url:''},null,now).expiryLabel,'暂未提供')});
test('exact reset timestamp and short expiry countdown preserve server values',()=>{const s=life({plan:'Plan',subscribe_url:'',expired_at:now/1000+18*3600,next_reset_at:future},null,now);assert.equal(s.expiryLabel,'剩余 18 小时');assert.equal(s.resetAt,future);assert.equal(s.resetLabel,'10 天后重置')});
test('expired plans and due resets are distinct from no automatic reset',()=>{assert.equal(life({plan:'Plan',subscribe_url:'',expired_at:0,next_reset_at:future},null,now).resetLabel,'已停止重置');assert.equal(life({plan:'Plan',subscribe_url:'',expired_at:future,reset_day:0},null,now).resetLabel,'等待重置');assert.equal(life({plan:'Plan',subscribe_url:'',expired_at:future,reset_day:null},null,now).resetLabel,'不自动重置')});
test('an unsubscribed user does not inherit a misleading perpetual subscription',()=>{const s=life({subscribe_url:'',expired_at:null,reset_day:null},null,now);assert.equal(s.hasPlan,false);assert.equal(s.expiryLabel,'尚未订阅');assert.equal(s.resetLabel,'尚未订阅')});

const plan = { id: 2, name: 'Plan', month_price: 1280, reset_price: 880 }
const active = { plan_id: 2, transfer_enable: 100, expired_at: future, u: 1, d: 99 }
const user = { banned: false }
test('current recurring plans with exhausted traffic can buy a reset, including lifetime plans', () => {
  assert.equal(canResetTraffic(plan, active, user, now), true)
  assert.equal(canResetTraffic({ ...plan, reset_price: 0 }, { ...active, expired_at: null }, user, now), true)
  assert.equal(canResetTraffic(plan, { ...active, d: 10 }, user, now), true)
})
test('other plans, missing prices or quota, banned, expired and unknown subscriptions cannot reset', () => {
  for (const patch of [{ plan_id: 3 }, { plan_id: null }, { expired_at: 0 }, { expired_at: now / 1000 }, { expired_at: undefined }, { transfer_enable: 0 }])
    assert.equal(canResetTraffic(plan, { ...active, ...patch }, user, now), false)
  for (const reset_price of [undefined, null, -10, 1.5])
    assert.equal(canResetTraffic({ ...plan, reset_price }, active, user, now), false)
  assert.equal(canResetTraffic(plan, active, { banned: true }, now), false)
  assert.equal(canResetTraffic(plan, active, null, now), false)
  assert.equal(canResetTraffic(plan, null, user, now), false)
})
