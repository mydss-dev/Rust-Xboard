import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import assert from 'node:assert/strict'
import test from 'node:test'
test('actual plan and gift components render Rust response shapes, including hidden plan and absent rewards', async () => {
globalThis.localStorage = { getItem: () => 'local-fixture-token' }
globalThis.window = {matchMedia: () => ({matches:false}),history:{state:{idx:0}}}
const server = await createServer({server:{middlewareMode:true,hmr:false},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})
try {
 const {PlansPage}=await server.ssrLoadModule('/src/pages/plans-page.tsx')
 const {AuthProvider}=await server.ssrLoadModule('/src/features/auth/auth-context.tsx')
 const {AppNavigationProvider}=await server.ssrLoadModule('/src/features/navigation/navigation-context.tsx')
 const {GiftRewardSummary}=await server.ssrLoadModule('/src/components/gift-reward-summary.tsx')
 const now=Math.floor(Date.now()/1000)
 const cache=new QueryClient({defaultOptions:{queries:{staleTime:Infinity}}})
 cache.setQueryData(['account','user'],{banned:false,email:'local@example.invalid',balance:0})
 cache.setQueryData(['account','subscribe'],{plan_id:2,plan:'Hidden',currentPlan:{id:2,name:'Hidden',reset_price:500},transfer_enable:100,expired_at:now+3600})
 cache.setQueryData(['plans'],[{id:1,name:'Mixed',month_price:1000,onetime_price:2000}])
 cache.setQueryData(['orders'],[])
 cache.setQueryData(['user-config'],{currency:'USD',currency_symbol:'$'})
 const e=React.createElement
 const render=(child)=>renderToStaticMarkup(e(QueryClientProvider,{client:cache},e(MemoryRouter,{initialEntries:['/plans']},e(AppNavigationProvider,null,e(AuthProvider,null,child)))))
 const html=render(e(PlansPage))
 assert.match(html,/购买流量重置包 \$5.00/)
 assert.match(html,/周期套餐/)
 assert.match(html,/一次性套餐/)
 assert.equal((html.match(/>Mixed</g)||[]).length,2)
 assert.match(html,/\$10.00/)
 assert.match(html,/\$20.00/)
 cache.setQueryData(['account','subscribe'],{plan_id:2,plan:'Hidden',currentPlan:{id:2,name:'Hidden',reset_price:500},transfer_enable:100,expired_at:now-1})
 assert.doesNotMatch(render(e(PlansPage)),/购买流量重置包/)
 const preview=render(e(GiftRewardSummary,{rewards:{transfer_enable:2.5},preview:true}))
 assert.match(preview,/2.5 GB/)
 const history=render(e(GiftRewardSummary,{rewards:{balance:1500,transfer_enable:2684354560},inviteRewards:{balance:300,transfer_enable:536870912},multiplier:1.5}))
 assert.match(history,/\$15.00/)
 assert.match(history,/邀请人余额奖励/)
 assert.match(history,/\$3.00/)
 assert.match(history,/1.5×/)
 assert.match(history,/512.0 MB/)
 const ordinary=render(e(GiftRewardSummary,{rewards:{balance:100},inviteRewards:{},multiplier:1}))
 assert.doesNotMatch(ordinary,/邀请人|活动倍率/)
} finally { await server.close() }

})
