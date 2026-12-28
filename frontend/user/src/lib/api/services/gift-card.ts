import axios from 'axios'
import { apiClient } from '@/lib/api/client'
import { appConfig } from '@/lib/config'
import { mockUser } from '@/lib/api/mock'
import { normalizeGiftHistory,normalizeGiftPreview,normalizeGiftRedeem,type GiftRewards } from '@/lib/api/normalizers/gift-card'
import type { ApiEnvelope } from '@/lib/api/types'
export class GiftRedeemUncertainError extends Error {}
const usedDemoCodes=new Set<string>()
const demoHistory:Array<Record<string,unknown>>=[]
function unwrap<T>(envelope:ApiEnvelope<T>):T{
 if(envelope.status!=null&&!['success','ok','1','200'].includes(String(envelope.status).toLowerCase()))throw new Error(envelope.message||'操作未完成，请重试')
 return envelope.data
}
export async function getGiftCardTypes(){
 if(appConfig.enableMock)return {types:{1:'通用礼品卡',2:'套餐礼品卡',3:'盲盒礼品卡'}}
 const response=await apiClient.get<ApiEnvelope<{types:Record<string,string>}>>('/api/v1/user/gift-card/types')
 const result=unwrap(response.data)
 if(!result?.types||typeof result.types!=='object')throw new Error('礼品卡服务暂不可用')
 return result
}
export async function checkGiftCard(code:string){
 if(appConfig.enableMock){
  if(!['DEMO2026','MYSTERY2026','BLOCKED2026'].includes(code))throw new Error('兑换码不存在或已失效')
  const mystery=code==='MYSTERY2026'
  return normalizeGiftPreview({code_info:{template:{name:mystery?'随机礼品卡示例':'账户余额礼品卡',description:'本地演示，不使用真实礼品卡。',card_type:mystery?3:1,type_name:mystery?'盲盒礼品卡':'通用礼品卡'},expires_at:null,usage_count:usedDemoCodes.has(code)?1:0,max_usage:1},reward_preview:{balance:1000},can_redeem:!usedDemoCodes.has(code)&&code!=='BLOCKED2026',reason:usedDemoCodes.has(code)?'此礼品卡已兑换':code==='BLOCKED2026'?'当前账户不满足使用条件':null})
 }
 const response=await apiClient.post<ApiEnvelope<unknown>>('/api/v1/user/gift-card/check',{code})
 return normalizeGiftPreview(unwrap(response.data))
}
export async function redeemGiftCard(code:string):Promise<{message?:string;template_name?:string;rewards:GiftRewards;inviteRewards:GiftRewards}>{
 if(appConfig.enableMock){
  if(usedDemoCodes.has(code)||!['DEMO2026','MYSTERY2026'].includes(code))throw new Error('此礼品卡不可兑换')
  usedDemoCodes.add(code)
  const rewards={balance:code==='MYSTERY2026'?2000:1000}
  mockUser.balance+=rewards.balance
  demoHistory.unshift({id:demoHistory.length+1,code:'DEMO****',template_name:code==='MYSTERY2026'?'随机礼品卡示例':'账户余额礼品卡',template_type_name:code==='MYSTERY2026'?'盲盒礼品卡':'通用礼品卡',rewards_given:rewards,created_at:Math.floor(Date.now()/1000)})
  return {message:'兑换成功',template_name:code==='MYSTERY2026'?'随机礼品卡示例':'账户余额礼品卡',rewards,inviteRewards:{}}
 }
 try{
  const response=await apiClient.post<ApiEnvelope<{message?:string;template_name?:string;rewards:GiftRewards}>>('/api/v1/user/gift-card/redeem',{code})
  return normalizeGiftRedeem(unwrap(response.data))
 }catch(error){
  if(axios.isAxiosError(error)&&(!error.response||(error.response.status>=500)))throw new GiftRedeemUncertainError('兑换结果尚未确认，请先查看兑换记录，再重新查询礼品卡状态。')
  throw error
 }
}
export async function getGiftCardHistory(page:number){
 if(appConfig.enableMock)return normalizeGiftHistory({data:demoHistory.slice((page-1)*10,page*10),pagination:{current_page:page,last_page:Math.max(1,Math.ceil(demoHistory.length/10)),total:demoHistory.length}})
 const response=await apiClient.get('/api/v1/user/gift-card/history',{params:{page,per_page:10}})
 unwrap(response.data)
 return normalizeGiftHistory(response.data)
}
