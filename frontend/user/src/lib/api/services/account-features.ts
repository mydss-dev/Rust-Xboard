import { apiClient } from '@/lib/api/client'
import { appConfig } from '@/lib/config'
import { getTelegramUrl } from '@/lib/support-links'
import type { ApiEnvelope } from '@/lib/api/types'
export type AccountFeatures = { telegramEnabled: boolean; telegramBindingVersion:number; rechargeEnabled:boolean; rechargeVersion:number; telegramDiscussUrl: string | null; withdraw_methods: string[]; withdraw_close: boolean }
export async function getAccountFeatures(): Promise<AccountFeatures> {
  if (appConfig.enableMock) return { telegramEnabled: true, telegramBindingVersion:1, rechargeEnabled:true, rechargeVersion:1, telegramDiscussUrl: null, withdraw_methods: ['alipay', 'usdt', 'paypal'], withdraw_close: false }
  const response = await apiClient.get<ApiEnvelope<Record<string, unknown>>>('/api/v1/user/comm/config')
  if (response.data.status != null && !['success', 'ok', '1', '200'].includes(String(response.data.status).toLowerCase())) throw new Error('服务配置暂不可用')
  const data = response.data.data
  if (!data || !('is_telegram' in data)) throw new Error('服务配置暂不可用')
  return {
    telegramBindingVersion:Number(data.telegram_binding_version)||0,
    rechargeVersion:Number(data.recharge_version)||0,
    rechargeEnabled:[true,1,'1'].includes(data.recharge_enabled as string|number|boolean),
    telegramEnabled: [true, 1, '1'].includes(data.is_telegram as string | number | boolean),
    telegramDiscussUrl: typeof data.telegram_discuss_link === 'string' ? getTelegramUrl(data.telegram_discuss_link) : null,
    withdraw_methods: Array.isArray(data.withdraw_methods) ? data.withdraw_methods.filter((value): value is string => typeof value === 'string' && !!value.trim()) : [],
    withdraw_close: [true, 1, '1'].includes(data.withdraw_close as string | number | boolean),
  }
}

export async function createTelegramBinding(){
  if(appConfig.enableMock)return {url:'https://t.me/demo_account_bot?start=bind_demo',expires_at:Math.floor(Date.now()/1000)+300}
  const response=await apiClient.post<ApiEnvelope<{url:string;expires_at:number}>>('/api/v1/user/telegram/createBindToken')
  const value=response.data.data
  if(!value||!/^https:\/\/t\.me\/\w{5,32}\?start=bind_[a-f0-9]{48}$/.test(value.url)||value.expires_at*1000<=Date.now())throw new Error('绑定链接暂不可用')
  return value
}
export async function unbindTelegram(password:string){
  if(appConfig.enableMock)return true
  const response=await apiClient.post<ApiEnvelope<boolean>>('/api/v1/user/telegram/unbind',{password})
  if(response.data.data!==true)throw new Error(response.data.message||'解绑失败')
  return true
}
export async function getTelegramBot() {
  if (appConfig.enableMock) return { username: 'demo_account_bot' }
  const response = await apiClient.get<ApiEnvelope<{ username?: unknown }>>('/api/v1/user/telegram/getBotInfo')
  const username = response.data.data?.username
  if (typeof username !== 'string' || !/^\w{5,32}$/.test(username)) throw new Error('机器人暂不可用')
  return { username }
}
