import fs from 'node:fs'
import ts from 'typescript'
import test from 'node:test'
import assert from 'node:assert/strict'
import {z} from 'zod'
const transpile = (name) => ts.transpileModule(fs.readFileSync(new URL('../src/'+name,import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
function auth(post,get=async()=>({data:{data:{is_email_verify:0,is_invite_force:0,is_captcha:0,is_login_with_mail_link:0}}})) {
 const writes=[],exports={}
 const imports={'zod':{z},'@/lib/api/client':{apiClient:{post,get}},'@/lib/config':{appConfig:{enableMock:false}},'@/lib/storage':{tokenStorage:{set:v=>writes.push(v)}},'@/lib/api/mock':{}}
 new Function('exports','require',transpile('lib/api/services/auth.ts'))(exports,k=>imports[k])
 return {exports,writes}
}
test('public config controls registration; no forced code when verification is off',async()=>{
 const requests=[]
 const {exports:a,writes}=auth(async (...args)=>{requests.push(args);return {data:{data:{auth_data:'Bearer new-session'}}}})
 const config=await a.getPublicAuthConfig()
 const values={email:'user@example.test',password:'password',confirmPassword:'password',email_code:'',invite_code:''}
 assert.equal(a.registerSchema.safeParse(values).success,true)
 await a.register(values,config)
 assert.equal(requests[0][0],'/api/v1/passport/auth/register')
 assert.deepEqual(JSON.parse(JSON.stringify(requests[0][1])),{email:values.email,password:values.password})
 assert.deepEqual(writes,['Bearer new-session'])
})
test('login CAPTCHA fields and challenge do not store an incomplete session',async()=>{
 const calls=[]
 const {exports:a,writes}=auth(async (...args)=>{calls.push(args);return {data:{data:args[0].endsWith('loginTwoFactor')?{auth_data:'Bearer session'}:{requires_two_factor:true,two_factor_token:'challenge',auth_data:''}}}})
 await assert.rejects(a.login({email:'user@example.test',password:'password',turnstile_token:'proof'}),e=>e instanceof a.TwoFactorRequired&&e.challenge==='challenge')
 assert.deepEqual(writes,[])
 await a.loginTwoFactor('challenge','recovery-code')
 assert.deepEqual(calls[0][1],{email:'user@example.test',password:'password',turnstile_token:'proof'})
 assert.deepEqual(calls[1],['/api/v1/passport/auth/loginTwoFactor',{two_factor_token:'challenge',code:'recovery-code'}])
 assert.deepEqual(writes,['Bearer session'])
})
test('invalid config fails closed and malformed session never gets stored',async()=>{
 const {exports:a,writes}=auth(async()=>({data:{data:{auth_data:''}}}),async()=>({data:{data:{}}}))
 await assert.rejects(a.getPublicAuthConfig())
 await assert.rejects(a.login({email:'u@example.test',password:'password'}))
 assert.deepEqual(writes,[])
})
test('captcha provider fields match Rust DTOs',()=>{
 const c={};new Function('exports',transpile('lib/captcha.ts'))(c)
 for(const [type,key,field] of [['turnstile','turnstile_site_key','turnstile_token'],['recaptcha','recaptcha_site_key','recaptcha_data'],['recaptcha-v3','recaptcha_v3_site_key','recaptcha_v3_token']]){
  assert.deepEqual(c.resolveCaptchaConfig({is_captcha:1,captcha_type:type,[key]:'key'}),{enabled:true,type,siteKey:'key'})
  assert.deepEqual(c.captchaRequestFields(type,'proof'),{[field]:'proof'})
 }
 assert.deepEqual(c.captchaRequestFields('turnstile',''),{})
})
test('email verification sends only the selected provider token and exposes failed delivery',async()=>{
 const calls=[]
 const {exports:a}=auth(async(...args)=>{calls.push(args);return {data:{data:calls.length===1}}})
 await a.sendRegisterEmailVerify('user@example.test',{recaptcha_data:'proof'})
 assert.deepEqual(calls[0],['/api/v1/passport/comm/sendEmailVerify',{email:'user@example.test',recaptcha_data:'proof'}])
 await assert.rejects(a.sendForgotPasswordEmailVerify('user@example.test',{recaptcha_v3_token:'proof'}),/验证码未发送/)
})
test('enabled email verification preserves the code and required invite as backend fields',async()=>{
 const calls=[]
 const {exports:a}=auth(async(...args)=>{calls.push(args);return {data:{data:{auth_data:'Bearer session'}}}})
 await a.register({email:'user@example.test',password:'password',confirmPassword:'password',email_code:'123456',invite_code:'invite'}, {is_email_verify:1,is_invite_force:1,is_captcha:1})
 assert.deepEqual(calls[0][1],{email:'user@example.test',password:'password',email_code:'123456',invite_code:'invite'})
})

test('new and legacy passwords obey the actual Rust byte and character boundaries',()=>{
 const {exports:a}=auth(async()=>({data:{}})); const email='user@example.test';
 const register=password=>a.registerSchema.safeParse({email,password,confirmPassword:password,email_code:''}).success
 assert.equal(a.loginSchema.safeParse({email,password:'abc'}).success,true)
 assert.equal(register('1234567'),false)
 assert.equal(register('12345678'),true)
 assert.equal(register('密码'.repeat(22)),false)
 assert.equal(a.forgotPasswordSchema.safeParse({email,password:'12345678',confirmPassword:'12345678',email_code:'1234'}).success,false)
})

test('mail link respects public config and posts only email, redirect and captcha', async () => {
 const calls=[]
 const {exports:a,writes}=auth(async (...args)=>{calls.push(args);return {data:{data:calls.length===1}}},async()=>({data:{data:{is_email_verify:0,is_invite_force:0,is_captcha:0,is_login_with_mail_link:1}}}))
 assert.equal((await a.getPublicAuthConfig()).is_login_with_mail_link,1)
 await a.sendLoginMailLink('u@example.test',{turnstile_token:'proof'})
 assert.deepEqual(calls[0],['/api/v1/passport/auth/loginWithMailLink',{email:'u@example.test',redirect:'/dashboard',turnstile_token:'proof'}])
 assert.deepEqual(writes,[])
 await assert.rejects(a.sendLoginMailLink('u@example.test'),/登录链接未发送/)
})
test('one-time token exchange never stores a 2FA challenge or replay failure', async () => {
 const calls=[]
 const {exports:a,writes}=auth(async()=>{},async(...args)=>{calls.push(args);if(calls.length===1)return {data:{data:{requires_two_factor:true,two_factor_token:'challenge'}}};if(calls.length===2)return {data:{data:{auth_data:'Bearer session'}}};throw new Error('Token error')})
 await assert.rejects(a.exchangeLoginToken('protected-token'),e=>e instanceof a.TwoFactorRequired&&e.challenge==='challenge')
 assert.deepEqual(writes,[])
 await a.exchangeLoginToken('ordinary-token')
 assert.deepEqual(calls[1],['/api/v1/passport/auth/token2Login',{params:{verify:'ordinary-token'}}])
 await assert.rejects(a.exchangeLoginToken('ordinary-token'),/Token error/)
 assert.deepEqual(writes,['Bearer session'])
})
test('invite visit posts actual backend DTO, invalid response is not success',async()=>{
 const calls=[]
 const {exports:a}=auth(async(...args)=>{calls.push(args);return {data:{data:calls.length===1}}})
 await a.recordInviteVisit('INV-1')
 assert.deepEqual(calls[0],['/api/v1/passport/comm/pv',{invite_code:'INV-1'}])
 await assert.rejects(a.recordInviteVisit('INV-1'))
})
test('plain and legacy hash token entries are accepted only for local destinations',()=>{
 const lib={};new Function('exports',transpile('lib/login-entry.ts'))(lib)
 assert.deepEqual(lib.readLoginEntry({search:'?verify=abc&redirect=plans',hash:''}),{verify:'abc',redirect:'/plans'})
 assert.deepEqual(lib.readLoginEntry({search:'',hash:'#/login?verify=abc&redirect=%2Forders'}),{verify:'abc',redirect:'/orders'})
 assert.deepEqual(lib.readLoginEntry({search:'?verify=abc&redirect=https%3A%2F%2Fevil.test',hash:''}),{verify:'abc',redirect:'/dashboard'})
 assert.equal(lib.legacyLoginEntry({search:'',hash:'#/login?verify=abc'}),'/login?verify=abc')
 assert.equal(lib.legacyLoginEntry({search:'',hash:'#/settings?verify=abc'}),null)
})
