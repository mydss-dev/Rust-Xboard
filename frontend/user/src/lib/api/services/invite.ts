import { normalizeCommissionDetails, normalizeInviteStat, normalizeInviteCode, type RawInviteCode, type RawInviteFetchData } from '@/lib/api/normalizers/invite'
import axios from 'axios';
import { apiClient } from '@/lib/api/client';
import { appConfig } from '@/lib/config';
import { mockInvite } from '@/lib/api/mock';
import type { ApiEnvelope } from '@/lib/api/types';

type ApiStatus = string | number | undefined

type InviteSaveResult = boolean | RawInviteCode | null | undefined

type ApiFailureEnvelope = {
  message?: string
  data?: unknown
  status?: string | number
  error?: string | null
}

export type WithdrawCommissionInput = {
  method: string
  account: string
}

export type TransferCommissionInput = {
  amount: number
}

function isApiSuccess(status: ApiStatus) {
  if (status == null) return true
  if (typeof status === 'number') return status === 1 || status === 200
  const normalized = status.toLowerCase()
  return normalized === 'success' || normalized === 'ok'
}

function getApiErrorMessage<T>(response: ApiEnvelope<T>, fallback: string) {
  if (!isApiSuccess(response.status)) {
    return response.message || fallback
  }
  return null
}

function assertApiSuccess<T>(response: ApiEnvelope<T>, fallback: string) {
  const errorMessage = getApiErrorMessage(response, fallback)
  if (errorMessage) {
    throw new Error(errorMessage)
  }
  return response.data
}

function getAxiosErrorMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError<ApiFailureEnvelope>(error)) {
    const apiMessage = error.response?.data?.message || error.response?.data?.error
    if (apiMessage) return apiMessage
    if (error.response?.status) return `${fallback}（HTTP ${error.response.status}）`
  }

  if (error instanceof Error && error.message) {
    return error.message
  }

  return fallback
}

function normalizeInviteSaveResponse(response: ApiEnvelope<InviteSaveResult>) {
  assertApiSuccess(response, '生成邀请码失败')

  const payload = response.data
  if (payload == null || payload === false) {
    throw new Error(response.message || '生成邀请码失败')
  }

  if (typeof payload === 'object' && 'code' in payload && typeof payload.code === 'string') {
    return normalizeInviteCode(payload)
  }

  return { success: true }
}

export async function getInviteStat() {
  if (appConfig.enableMock) return { ...mockInvite, codes: mockInvite.codes.map(item => ({ ...item })), stat: { ...mockInvite.stat } };
  const response = await apiClient.get<ApiEnvelope<RawInviteFetchData>>('/api/v1/user/invite/fetch');
  const payload = assertApiSuccess(response.data, '获取邀请码信息失败')
  return normalizeInviteStat(payload ?? {});
}

export {getAccountFeatures as getCommissionConfig} from '@/lib/api/services/account-features'

export async function getCommissionDetails(page=1){
 if(appConfig.enableMock)return {items:mockInvite.records??[],total:mockInvite.records?.length??0,page:1,pages:1}
 const response=await apiClient.get('/api/v1/user/invite/details',{params:{current:page,page_size:10}})
 return normalizeCommissionDetails(response.data,page)
}

export async function generateInviteCode() {
  if (appConfig.enableMock) {
    if (mockInvite.codes.length >= 5) throw new Error('有效邀请码已达到数量限制')
    const code = { code: 'DEMO' + crypto.randomUUID().replaceAll('-', '').slice(0, 4).toUpperCase(), pv: 0, status: 0, created_at: Math.floor(Date.now()/1000) }
    mockInvite.codes.unshift(code)
    return code
  }

  try {
    const response = await apiClient.get<ApiEnvelope<InviteSaveResult>>('/api/v1/user/invite/save')
    return normalizeInviteSaveResponse(response.data)
  } catch (error) {
    throw new Error(getAxiosErrorMessage(error, '生成邀请码失败'))
  }
}

export async function withdrawCommission(input: WithdrawCommissionInput) {
  if (appConfig.enableMock) return { success: true }

  try {
    const response = await apiClient.post<ApiEnvelope<boolean>>('/api/v1/user/ticket/withdraw', {
      withdraw_method: input.method,
      withdraw_account: input.account,
    })
    const payload = assertApiSuccess(response.data, '提交提现申请失败')
    if (payload === false) throw new Error(response.data.message || '提交提现申请失败')
    return { success: true }
  } catch (error) {
    throw new Error(getAxiosErrorMessage(error, '提交提现申请失败'))
  }
}

export async function transferCommission(input: TransferCommissionInput) {
  if (appConfig.enableMock) return { success: true }

  try {
    const response = await apiClient.post<ApiEnvelope<boolean>>('/api/v1/user/transfer', {
      transfer_amount: input.amount,
    })
    const payload = assertApiSuccess(response.data, '佣金划转失败')
    if (payload === false) throw new Error(response.data.message || '佣金划转失败')
    return { success: true }
  } catch (error) {
    throw new Error(getAxiosErrorMessage(error, '佣金划转失败'))
  }
}
