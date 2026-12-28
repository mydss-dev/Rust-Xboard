import { apiClient } from '@/lib/api/client'
import { appConfig } from '@/lib/config'
import type { ApiEnvelope } from '@/lib/api/types'
export type AccountFeatures = { telegramEnabled: boolean; withdraw_methods: string[]; withdraw_close: boolean; currency: string | null; currency_symbol: string | null }
export async function getAccountFeatures(): Promise<AccountFeatures> {
  if (appConfig.enableMock) return { telegramEnabled: true, withdraw_methods: ['alipay', 'usdt', 'paypal'], withdraw_close: false, currency: 'CNY', currency_symbol: '¥' }
  const response = await apiClient.get<ApiEnvelope<Record<string, unknown>>>('/api/v1/user/comm/config')
  if (response.data.status != null && !['success', 'ok', '1', '200'].includes(String(response.data.status).toLowerCase())) throw new Error('服务配置暂不可用')
  const data = response.data.data
  if (!data || !('is_telegram' in data)) throw new Error('服务配置暂不可用')
  return {
    currency: typeof data.currency === 'string' && data.currency.trim() ? data.currency.trim() : null,
    currency_symbol: typeof data.currency_symbol === 'string' && data.currency_symbol.trim() ? data.currency_symbol.trim() : null,
    telegramEnabled: [true, 1, '1'].includes(data.is_telegram as string | number | boolean),
    withdraw_methods: Array.isArray(data.withdraw_methods) ? data.withdraw_methods.filter((value): value is string => typeof value === 'string' && !!value.trim()) : [],
    withdraw_close: [true, 1, '1'].includes(data.withdraw_close as string | number | boolean),
  }
}

export async function getTelegramBot() {
  if (appConfig.enableMock) return { username: 'demo_account_bot' }
  const response = await apiClient.get<ApiEnvelope<{ username?: unknown }>>('/api/v1/user/telegram/getBotInfo')
  const username = response.data.data?.username
  if (typeof username !== 'string' || !/^\w{5,32}$/.test(username)) throw new Error('机器人暂不可用')
  return { username }
}
