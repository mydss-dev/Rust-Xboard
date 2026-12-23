import fs from 'node:fs';
import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';
async function load(name){const code=ts.transpileModule(fs.readFileSync(new URL('../src/lib/api/normalizers/'+name+'.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;return import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))}
const {normalizeNodeStatus:node}=await load('node-status');
const {normalizeInviteStat:invite}=await load('invite');
test('missing online signals and configuration flags stay unknown',()=>{for(const input of [{},{available:true},{status:1},{online:'unexpected'},{online:200}]){const n=node({name:'测试',updated_at:1760000000,...input},0);assert.equal(n.online,null);assert.equal(n.last_checked,null)}});
test('explicit online signals preserve true and false',()=>{for(const v of [true,1,'true',' Online '])assert.equal(node({online:v},0).online,true);for(const v of [false,0,'false','offline'])assert.equal(node({is_online:v},0).online,false);assert.equal(node({last_checked:1700000000},0).last_checked,1700000000)});
test('missing records are distinct from supported empty records',()=>{assert.equal(invite({stat:[]}).recordsAvailable,false);for(const field of ['records','commission_logs','commission_log']){const result=invite({stat:[],[field]:[]});assert.equal(result.recordsAvailable,true);assert.deepEqual(result.records,[])}});
test('record aliases preserve amounts and sort newest first',()=>{const result=invite({stat:[3,12345,678],commission_logs:[{id:1,amount:123,created_at:10},{id:2,get_amount:456,created_at:20}]});assert.equal(result.stat.commission_total,12345);assert.equal(result.stat.commission_balance,0);assert.equal(result.stat.commission_pending,678);assert.deepEqual(result.records.map(x=>x.amount),[456,123])});

const {getTelegramUrl}=await load('../../support-links');
test('Telegram links accept configured contacts and invites, reject placeholders and unsafe URLs',()=>{for(const url of ['https://t.me/contact_name','https://t.me/+InviteCode','https://telegram.me/community'])assert.equal(getTelegramUrl(url),url);for(const url of ['', 'https://t.me/your_support','https://t.me/your_group','javascript:alert(1)','https://t.me.evil.test/name','https://user:pass@t.me/name','http://t.me/name','https://t.me/'])assert.equal(getTelegramUrl(url),null)});

const {normalizeGiftPreview,normalizeGiftHistory}=await load('gift-card');
test('gift eligibility is explicit and missing preview data never grants redemption',()=>{assert.throws(()=>normalizeGiftPreview({}));assert.equal(normalizeGiftPreview({code_info:{template:{name:'Card'}},reward_preview:{balance:1000}}).canRedeem,false);const p=normalizeGiftPreview({code_info:{template:{type:3,name:'Random'}},reward_preview:{balance:1000},can_redeem:true});assert.equal(p.type,3);assert.equal(p.canRedeem,true)});
test('gift history preserves pagination and masks codes while ignoring backend notes',()=>{const h=normalizeGiftHistory({data:[{id:1,code:'SECRET12345678',template_name:'Gift',notes:'internal',rewards_given:{balance:1000}}],pagination:{current_page:2,last_page:3,total:21}});assert.equal(h.page,2);assert.equal(h.pages,3);assert.equal(h.total,21);assert.equal(h.items[0].code,'•••• 5678');assert.equal(h.items[0].rewards.balance,1000);assert.equal('notes' in h.items[0],false)});

test('XBoard available balance comes from stat[4], never lifetime earnings',()=>{const value=invite({stat:[3,50000,100,20,2300]});assert.equal(value.stat.commission_balance,2300);assert.equal(value.stat.commission_total,50000);assert.equal(value.stat.commission_pending,100)});
const {normalizeCommissionDetails}=await load('invite');
test('independent commission endpoint preserves pagination and omits internal data',()=>{const value=normalizeCommissionDetails({data:[{id:1,get_amount:250,trade_no:'ORDER',created_at:10,notes:'PRIVATE'}],total:21},2);assert.equal(value.pages,3);assert.equal(value.page,2);assert.equal(value.items[0].amount,250);assert.equal(value.items[0].status,null);assert.equal('notes' in value.items[0],false)});
const {normalizeSessions}=await load('sessions');
test('sessions read device, current marker and Unix seconds without exposing tokens',()=>{
 const value=normalizeSessions([{id:4,device:'Chrome',is_current:true,created_at:1795564800,token:'DO_NOT_EXPOSE',tokenable_id:99},{id:7,device:'Other'}])
 assert.equal(value[0].current,true)
 assert.equal(value[0].name,'Chrome')
 assert.equal(value[0].createdAt,1795564800)
 assert.equal(value[1].current,false)
 assert.equal('token' in value[0],false)
 assert.equal('tokenable_id' in value[0],false)
 assert.throws(()=>normalizeSessions({}))
})

test('only the current session may use the local browser when device metadata is missing', () => {
  const sessions = normalizeSessions([
    { id: 1, device: '未知设备', created_at: 50 },
    { id: 2, device: '未知设备', is_current: true },
    { id: 3, device: 'iPhone · Safari', created_at: 40 },
  ], 'Mozilla/5.0 (Windows NT 10.0) Chrome/100 Safari/537.36 Edg/100')
  assert.deepEqual(sessions.map(s => s.name), ['Windows · Edge', '设备信息未记录', 'iPhone · Safari'])
  assert.equal(sessions[1].createdAt, 50)
  assert.equal(normalizeSessions([{ id: 1 }], 'Chrome')[0].name, '设备信息未记录')
})
