import { apiClient } from '@/lib/api/client'
import { appConfig } from '@/lib/config'
import type { ApiEnvelope } from '@/lib/api/types'
export type RechargeOrder = { trade_no:string; amount:number; handling_amount:number; pay_amount:number; status:'pending'|'paid'; expires_at:number; paid_at:number|null; created_at:number }
export type RechargeConfig = { enabled:boolean; min_amount:number; max_amount:number; currency:string; methods:{id:number;name:string;handling_fee_fixed:number;handling_fee_percent:number}[] }
let demoOrders:RechargeOrder[]=[]
function data<T>(value:ApiEnvelope<T>):T{if(value.status!=null&&!['success','ok','1','200'].includes(String(value.status).toLowerCase()))throw new Error(value.message||'请求失败');if(value.data==null)throw new Error('服务返回数据不完整');return value.data}
export async function getRechargeConfig():Promise<RechargeConfig>{
 if(appConfig.enableMock)return {enabled:true,min_amount:1000,max_amount:1000000,currency:'CNY',methods:[{id:1,name:'支付宝',handling_fee_fixed:100,handling_fee_percent:0}]}
 return data((await apiClient.get<ApiEnvelope<RechargeConfig>>('/api/v1/user/recharge/config')).data)
}
export async function getRecharges(page=1){
 if(appConfig.enableMock)return {data:demoOrders,current_page:1,last_page:1}
 return data((await apiClient.get<ApiEnvelope<{data:RechargeOrder[];current_page:number;last_page:number}>>('/api/v1/user/recharge/fetch',{params:{page}})).data)
}
export async function getRecharge(trade_no:string){
 if(appConfig.enableMock){const order=demoOrders.find(item=>item.trade_no===trade_no);if(!order)throw new Error('充值订单不存在');return order}
 return data((await apiClient.get<ApiEnvelope<RechargeOrder>>('/api/v1/user/recharge/detail',{params:{trade_no}})).data)
}
export async function createRecharge(input:{amount:number;payment_id:number;request_key:string}){
 if(appConfig.enableMock){const existing=demoOrders.find(item=>item.trade_no==='DEMO-'+input.request_key);if(existing)return existing;const order:RechargeOrder={trade_no:'DEMO-'+input.request_key,amount:input.amount,handling_amount:100,pay_amount:input.amount+100,status:'pending',created_at:Math.floor(Date.now()/1000),expires_at:Math.floor(Date.now()/1000)+1800,paid_at:null};demoOrders=[order,...demoOrders];return order}
 return data((await apiClient.post<ApiEnvelope<RechargeOrder>>('/api/v1/user/recharge/create',input)).data)
}
export async function checkoutRecharge(trade_no:string){
 if(appConfig.enableMock)throw new Error('演示环境不发起真实支付')
 const result=data((await apiClient.post<ApiEnvelope<{type:number;data:string}>>('/api/v1/user/recharge/checkout',{trade_no})).data)
 if(result.type!==1||typeof result.data!=='string')throw new Error('当前支付方式暂不支持')
 const url=new URL(result.data);if(url.protocol!=='https:'||url.username||url.password)throw new Error('支付地址无效')
 return url.href
}
