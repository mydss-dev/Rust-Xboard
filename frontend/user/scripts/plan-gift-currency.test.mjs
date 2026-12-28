import fs from 'node:fs'
import ts from 'typescript'
import test from 'node:test'
import assert from 'node:assert/strict'
async function load(file) {
  const code = ts.transpileModule(fs.readFileSync(new URL('../src/'+file+'.ts', import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText
  return import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))
}
const {splitPlanOffers,planOrderPayload} = await load('lib/plan-order')
const {normalizeSubscribeInfo} = await load('lib/api/normalizers/subscribe')
const {findResetPlan} = await load('lib/subscription-lifecycle')
const {formatCurrency} = await load('lib/format')
const {normalizeGiftPreview,normalizeGiftHistory,normalizeGiftRedeem} = await load('lib/api/normalizers/gift-card')
const plan = {id: 4, name: 'Mixed', month_price: 200, onetime_price: 0, reset_price: 500}
test('PublicPlanDto mixed periods expose both offers, zero prices remain purchasable', () => {
  const {recurring,oneTime}=splitPlanOffers([plan,{id: 5,name:'one',onetime_price:900},{id:6,name:'invalid',onetime_price:-1,month_price:0.5}])
  assert.deepEqual(recurring.map(p=>p.id),[4])
  assert.deepEqual(oneTime.map(p=>p.id),[4,5])
  assert.deepEqual(planOrderPayload(oneTime[0].id,'onetime_price',''),{plan_id:4,period:'onetime_price'})
})
test('getSubscribe current plan reset is independent of catalogue visibility, renewal and capacity', () => {
  const now=Date.UTC(2026,11,28)
  const subscribe=normalizeSubscribeInfo({subscribe_url:'',plan_id:4,plan:{...plan,show:false,sell:false,renew:false,capacity_limit:'Sold out'},expired_at:now/1000+60,transfer_enable:100,u:50,d:50})
  assert.equal(subscribe.plan,'Mixed')
  assert.equal(findResetPlan([],subscribe,{banned:false},now)?.reset_price,500)
  assert.deepEqual(planOrderPayload(findResetPlan([],subscribe,{banned:false},now).id,'reset_price',''),{plan_id:4,period:'reset_price'})
  assert.equal(findResetPlan([],subscribe,{banned:true},now),undefined)
  assert.equal(findResetPlan([], {...subscribe,expired_at:now/1000}, {banned:false},now),undefined)
  assert.equal(findResetPlan([], {...subscribe,plan_id:5}, {banned:false},now),undefined)
  assert.equal(findResetPlan([{...plan,reset_price:99}], {...subscribe,currentPlan:{...plan,reset_price:null}}, {banned:false},now),undefined)
  assert.equal(normalizeSubscribeInfo({plan_id:7,plan}).currentPlan,null)
})
test('comm/config currency symbol or code formats integer cents without currency-dependent scaling', () => {
  assert.equal(formatCurrency(105,{currency:'USD',currency_symbol:'$'}),'$1.05')
  assert.equal(formatCurrency(12345,{currency:'JPY',currency_symbol:'JP¥'}),'JP¥123.45')
  assert.equal(formatCurrency(-500,{currency:'EUR',currency_symbol:'€'}),'-€5.00')
  assert.equal(formatCurrency(100,{currency:'USDT'}),'USDT 1.00')
  assert.equal(formatCurrency(0,{currency:'CNY',currency_symbol:'¥'}),'¥0.00')
  assert.equal(formatCurrency(1000),'10.00（币种未确认）')
  assert.equal(formatCurrency(2.5,{currency:'USD'}),'--')
})
test('gift contracts preserve only actual inviter rewards and recorded multiplier; blind-box uses card_type', () => {
  const preview=normalizeGiftPreview({code_info:{template:{card_type:3,name:'Mystery'},plan_info:{name:'Plan'}},reward_preview:{transfer_enable:2.5},can_redeem:false})
  assert.equal(preview.type,3)
  assert.equal(preview.canRedeem,false)
  assert.equal(preview.rewards.transfer_enable,2.5)
  const redeemed=normalizeGiftRedeem({message:'成功',template_name:'Gift',rewards:{balance:1500,transfer_enable:2684354560},invite_rewards:{balance:300,transfer_enable:536870912},notes:'PRIVATE'})
  assert.deepEqual(redeemed.inviteRewards,{balance:300,transfer_enable:536870912})
  assert.equal('notes' in redeemed,false)
  assert.throws(()=>normalizeGiftRedeem({message:'ok'}))
  assert.deepEqual(normalizeGiftRedeem({rewards:{balance:100},invite_rewards:null}).inviteRewards,{})
  const h=normalizeGiftHistory({data:[{id:1,rewards_given:redeemed.rewards,invite_rewards:redeemed.inviteRewards,multiplier_applied:1.5,notes:'PRIVATE'},{id:2,rewards_given:{balance:100},invite_rewards:null,multiplier_applied:1}]})
  assert.equal(h.items[0].multiplier,1.5)
  assert.deepEqual(h.items[0].inviteRewards,redeemed.inviteRewards)
  assert.equal('notes' in h.items[0],false)
  assert.deepEqual(h.items[1].inviteRewards,{})
})
